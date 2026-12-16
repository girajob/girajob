import { createFileRoute } from "@tanstack/react-router";
import { moneyNumber, moneyText } from "@/lib/masks";
import { MoneyInput } from "@/components/money-input";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { BadgePercent, CircleDollarSign, CreditCard, RefreshCcw } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { EmptyState, Field, PageHeader, Spinner, StatCard, StatusPill } from "@/components/gj";
import { AdminOpenFees } from "@/components/admin-open-fees";
import { MpDiagnostics } from "@/components/mp-diagnostics";
import { AdminEarlyExits } from "@/components/admin-early-exits";
import { AdminPaymentDisputes } from "@/components/admin-payment-disputes";
import { brl, errMsg, fmtDate } from "@/lib/format";
import { GirajobPayouts } from "@/components/admin-payouts";
import { downloadText, monthRange, toCsv } from "@/lib/csv";
import { CHARGE_LABEL } from "@/lib/billing";

export const Route = createFileRoute("/_authenticated/admin/financeiro")({
  head: () => ({ meta: [{ title: "Financeiro — GiraJob" }] }),
  component: Financeiro,
});

type Stats = {
  payments_by_status: Record<string, number>;
  gross_pending: number; gross_paid: number; fees_paid: number;
  subscriptions_by_status: Record<string, number>;
  service_fee_pct: number;
  contractor_fee_pct: number;
};

const PAY_LABEL: Record<string, string> = { pending: "Pendente", paid: "Pago", failed: "Falhou", refunded: "Reembolsado", cancelled: "Cancelado" };
const SUB_LABEL: Record<string, string> = { pending: "Pendente", active: "Ativa", past_due: "Em atraso", cancelled: "Cancelada" };

function Financeiro() {
  const qc = useQueryClient();
  const [fee, setFee] = useState("");
  const [mode, setMode] = useState<"percent" | "fixed" | null>(null);
  const [pix, setPix] = useState("");
  const [boleto, setBoleto] = useState("");
  const [wa, setWa] = useState("");
  const stats = useQuery({
    queryKey: ["admin-fin"],
    queryFn: async () => {
      const { data, error } = await supabase.rpc("admin_financial_stats");
      if (error) throw error;
      return data as unknown as Stats;
    },
  });
  // One month at a time, 15 rows to start with; the whole month goes to the CSV report.
  const [payMonth, setPayMonth] = useState(() => new Date(Date.now() - 3 * 3600_000).toISOString().slice(0, 7));
  const [payShown, setPayShown] = useState(15);
  const payments = useQuery({
    queryKey: ["admin-payments", payMonth],
    queryFn: async () => {
      const [from, to] = monthRange(payMonth);
      const { data, error } = await supabase
        .from("payments")
        .select("id, kind, status, method, gross_amount, fee_amount, net_amount, created_at, paid_at, description, companies(name)")
        .gte("created_at", from).lt("created_at", to)
        .order("created_at", { ascending: false })
        .limit(5000);
      if (error) throw error;
      return data;
    },
  });
  const payKind = (k: string) => k === "service" ? "Diária" : k === "payout_deposit" ? "Repasse GiraJob" : CHARGE_LABEL[k] ?? "Cobrança GiraJob";
  function exportPayments() {
    const rows = payments.data ?? [];
    downloadText(toCsv([
      ["Data", "Empresa", "Tipo", "Descrição", "Bruto (R$)", "Taxa (R$)", "Líquido (R$)", "Status", "Pago em"],
      ...rows.map((p) => [fmtDate(p.created_at), p.companies?.name ?? "", payKind(p.kind), (p as { description?: string | null }).description ?? "",
        Number(p.gross_amount ?? 0).toFixed(2).replace(".", ","), Number(p.fee_amount ?? 0).toFixed(2).replace(".", ","), Number(p.net_amount ?? 0).toFixed(2).replace(".", ","),
        PAY_LABEL[p.status] ?? p.status, (p as { paid_at?: string | null }).paid_at ? fmtDate((p as { paid_at: string }).paid_at) : ""]),
    ]), `pagamentos-${payMonth}.csv`);
  }
  const subs = useQuery({
    queryKey: ["admin-subs"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("subscriptions")
        .select("id, plan, status, amount, current_period_end, companies(name)")
        .order("created_at", { ascending: false })
        .limit(50);
      if (error) throw error;
      return data;
    },
  });

  const settings = useQuery({
    queryKey: ["admin-pay-settings"],
    queryFn: async () => {
      const { data, error } = await supabase.from("platform_settings").select("key, value").in("key", ["pix_key", "boleto_instructions", "service_fee_mode", "service_fee_fixed", "support_whatsapp"]);
      if (error) throw error;
      const map: Record<string, string> = {};
      for (const row of data ?? []) map[row.key] = typeof row.value === "string" ? row.value : JSON.stringify(row.value);
      return map;
    },
  });

  async function saveSetting(key: "pix_key" | "boleto_instructions" | "support_whatsapp", value: string) {
    const { error } = await supabase.rpc("set_platform_setting", { _key: key, _value: value.trim() });
    if (error) { toast.error(errMsg(error)); return; }
    toast.success(key === "support_whatsapp" ? "WhatsApp de atendimento salvo" : "Instrução de pagamento salva");
    qc.invalidateQueries({ queryKey: ["admin-pay-settings"] });
  }

  // Worker fee: a percentage of the daily pay or a fixed amount per worked day. Companies pay no per-person fee.
  async function saveWorkerFee(m: "percent" | "fixed", raw: string) {
    const v = m === "fixed" ? moneyNumber(raw) : Number(raw.replace(",", "."));
    if (!Number.isFinite(v) || v < 0 || (m === "percent" && v > 100)) { toast.error(m === "percent" ? "Informe um percentual entre 0 e 100" : "Informe um valor em reais"); return; }
    const calls = [
      supabase.rpc("set_platform_setting", { _key: "service_fee_mode", _value: m }),
      supabase.rpc("set_platform_setting", { _key: m === "percent" ? "service_fee_pct" : "service_fee_fixed", _value: v }),
    ];
    const results = await Promise.all(calls);
    const failed = results.find((r) => r.error);
    if (failed?.error) { toast.error(errMsg(failed.error)); return; }
    toast.success("Taxa atualizada. Vale para as próximas listas de pagamento.");
    setFee(""); setMode(null);
    qc.invalidateQueries({ queryKey: ["admin-fin"] });
    qc.invalidateQueries({ queryKey: ["admin-pay-settings"] });
  }

  const s = stats.data;
  return (
    <div className="space-y-6">
      <PageHeader title="Financeiro" subtitle="Pagamentos de serviços, assinaturas e taxa da plataforma" />
      {stats.isLoading || !s ? <Spinner /> : (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <StatCard label="A receber (bruto)" value={brl(s.gross_pending)} icon={CircleDollarSign} hint={`${s.payments_by_status["pending"] ?? 0} pagamento(s) pendente(s)`} />
            <StatCard label="Recebido (bruto)" value={brl(s.gross_paid)} icon={CreditCard} />
            <StatCard label="Taxas recebidas" value={brl(s.fees_paid)} icon={BadgePercent} />
            <StatCard label="Assinaturas ativas" value={s.subscriptions_by_status["active"] ?? 0} icon={RefreshCcw} hint={`${s.subscriptions_by_status["pending"] ?? 0} pendente(s)`} />
          </div>
          <WorkerFeeForm current={{ mode: settings.data?.["service_fee_mode"] === "fixed" ? "fixed" : "percent", pct: Number(s.service_fee_pct), fixed: Number(settings.data?.["service_fee_fixed"] ?? 0) }}
            mode={mode} setMode={setMode} value={fee} setValue={setFee} onSave={saveWorkerFee} />
          <div className="grid gap-3 md:grid-cols-2">
            <form onSubmit={(e) => { e.preventDefault(); saveSetting("support_whatsapp", wa.replace(/\D/g, "")); setWa(""); }} className="flex flex-wrap items-end gap-3 rounded-2xl border bg-card p-4 shadow-card">
              <Field label="WhatsApp de atendimento" hint={`Atual: ${settings.data?.["support_whatsapp"] || "não configurado"} — botão "Conversar no WhatsApp" em Fale com a GiraJob`}>
                <Input value={wa} onChange={(e) => setWa(e.target.value)} placeholder="(31) 99999-9999" className="w-56" inputMode="tel" />
              </Field>
              <Button variant="cta" disabled={!wa.trim()}>Salvar</Button>
            </form>
            <form onSubmit={(e) => { e.preventDefault(); saveSetting("pix_key", pix); }} className="flex flex-wrap items-end gap-3 rounded-2xl border bg-card p-4 shadow-card">
              <Field label="Chave Pix da GiraJob" hint={`Atual: ${settings.data?.["pix_key"] || "não configurada"} — exibida ao contratante nas cobranças`}>
                <Input value={pix} onChange={(e) => setPix(e.target.value)} placeholder="CNPJ, e-mail ou chave aleatória" className="w-64" />
              </Field>
              <Button variant="cta" disabled={!pix.trim()}>Salvar</Button>
            </form>
            <form onSubmit={(e) => { e.preventDefault(); saveSetting("boleto_instructions", boleto); }} className="flex flex-wrap items-end gap-3 rounded-2xl border bg-card p-4 shadow-card">
              <Field label="Instruções de boleto" hint="Texto exibido ao contratante quando o pagamento for por boleto">
                <Input value={boleto} onChange={(e) => setBoleto(e.target.value)} placeholder="Ex.: solicite o boleto pelo e-mail financeiro@…" className="w-64" />
              </Field>
              <Button variant="cta" disabled={!boleto.trim()}>Salvar</Button>
            </form>
          </div>
        </>
      )}
      <GirajobPayouts />
      <AdminPaymentDisputes />
      <MpDiagnostics />
      <AdminOpenFees />
      <AdminEarlyExits />
      <section>
        <div className="mb-3 flex flex-wrap items-end justify-between gap-2">
          <h2 className="text-lg font-extrabold">Pagamentos</h2>
          <div className="flex flex-wrap items-end gap-2">
            <Field label="Mês"><Input type="month" value={payMonth} onChange={(e) => { if (e.target.value) { setPayMonth(e.target.value); setPayShown(15); } }} className="w-40" /></Field>
            <Button variant="outline" onClick={exportPayments} disabled={!payments.data?.length}>Baixar relatório (CSV)</Button>
          </div>
        </div>
        {payments.isLoading ? <Spinner /> : !payments.data?.length ? (
          <EmptyState icon={CircleDollarSign} title="Nenhum pagamento neste mês" text="Escolha outro mês para ver os pagamentos." />
        ) : (
          <>
          <p className="mb-2 text-sm text-muted-foreground">{payments.data.length} no mês · mostrando {Math.min(payShown, payments.data.length)}</p>
          <ul className="space-y-2 sm:hidden">
            {payments.data.slice(0, payShown).map((p) => (
              <li key={p.id} className="rounded-2xl border bg-card p-3 shadow-card">
                <div className="flex items-start justify-between gap-2">
                  <p className="min-w-0 font-semibold">{p.companies?.name ?? "—"}</p>
                  <StatusPill status={p.status} label={PAY_LABEL[p.status]} />
                </div>
                <p className="text-sm text-muted-foreground">{payKind(p.kind)} · {fmtDate(p.created_at)}</p>
                <p className="text-sm">Bruto <strong>{brl(p.gross_amount)}</strong> · taxa {brl(p.fee_amount)} · líquido {brl(p.net_amount)}</p>
              </li>
            ))}
          </ul>
          <div className="hidden overflow-x-auto rounded-2xl border bg-card shadow-card sm:block">
            <table className="w-full text-sm">
              <thead className="bg-muted text-left text-xs uppercase text-muted-foreground">
                <tr><th className="p-3">Empresa</th><th className="p-3">Tipo</th><th className="p-3">Bruto</th><th className="p-3">Taxa</th><th className="p-3">Líquido</th><th className="p-3">Status</th><th className="p-3">Data</th></tr>
              </thead>
              <tbody>
                {payments.data.slice(0, payShown).map((p) => (
                  <tr key={p.id} className="border-t">
                    <td className="p-3 font-semibold">{p.companies?.name ?? "—"}</td>
                    <td className="p-3">{payKind(p.kind)}</td>
                    <td className="p-3">{brl(p.gross_amount)}</td>
                    <td className="p-3">{brl(p.fee_amount)}</td>
                    <td className="p-3">{brl(p.net_amount)}</td>
                    <td className="p-3"><StatusPill status={p.status} label={PAY_LABEL[p.status]} /></td>
                    <td className="p-3">{fmtDate(p.created_at)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {payments.data.length > payShown && (
            <Button variant="ghost" className="mt-2" onClick={() => setPayShown(payShown + 15)}>Mostrar mais 15</Button>
          )}
          </>
        )}
      </section>
      <section>
        <h2 className="mb-3 text-lg font-extrabold">Assinaturas</h2>
        {subs.isLoading ? <Spinner /> : !subs.data?.length ? (
          <EmptyState icon={RefreshCcw} title="Nenhuma assinatura" text="Os planos dos contratantes aparecem aqui quando a cobrança for ativada." />
        ) : (
          <div className="overflow-x-auto rounded-2xl border bg-card shadow-card">
            <table className="w-full text-sm">
              <thead className="bg-muted text-left text-xs uppercase text-muted-foreground">
                <tr><th className="p-3">Empresa</th><th className="p-3">Plano</th><th className="p-3">Valor</th><th className="p-3">Status</th><th className="p-3">Vigência</th></tr>
              </thead>
              <tbody>
                {subs.data.map((s2) => (
                  <tr key={s2.id} className="border-t">
                    <td className="p-3 font-semibold">{s2.companies?.name ?? "—"}</td>
                    <td className="p-3">{s2.plan}</td>
                    <td className="p-3">{brl(s2.amount)}</td>
                    <td className="p-3"><StatusPill status={s2.status} label={SUB_LABEL[s2.status]} /></td>
                    <td className="p-3">{s2.current_period_end ? fmtDate(s2.current_period_end) : "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}

function WorkerFeeForm({ current, mode, setMode, value, setValue, onSave }: {
  current: { mode: "percent" | "fixed"; pct: number; fixed: number };
  mode: "percent" | "fixed" | null; setMode: (m: "percent" | "fixed") => void; value: string; setValue: (v: string) => void;
  onSave: (m: "percent" | "fixed", raw: string) => void;
}) {
  const m = mode ?? current.mode;
  const now = current.mode === "fixed" ? `${brl(current.fixed)} por diária trabalhada` : `${current.pct}% da diária`;
  return (
    <form onSubmit={(e) => { e.preventDefault(); onSave(m, value); }} className="space-y-3 rounded-2xl border bg-card p-4 shadow-card">
      <div>
        <p className="font-bold">Taxa de uso do trabalhador</p>
        <p className="text-sm text-muted-foreground">Cobrada só de quem trabalhou. A empresa não paga taxa por pessoa: ela paga o plano ou a publicação avulsa. Atual: <strong className="text-foreground">{now}</strong>.</p>
      </div>
      <div className="flex flex-wrap items-end gap-3">
        <div className="inline-flex rounded-xl border p-1" role="radiogroup" aria-label="Forma de cobrança">
          {([["percent", "Percentual"], ["fixed", "Valor fixo"]] as const).map(([k, l]) => (
            <button key={k} type="button" role="radio" aria-checked={m === k} onClick={() => { setMode(k); setValue(""); }}
              className={`rounded-lg px-3 py-1.5 text-sm font-bold ${m === k ? "bg-primary text-primary-foreground" : "text-muted-foreground"}`}>{l}</button>
          ))}
        </div>
        <Field label={m === "percent" ? "Percentual da diária (%)" : "Valor por diária (R$)"}>
          {m === "fixed" ? <MoneyInput value={value} onValueChange={setValue} className="w-36" placeholder={current.fixed ? moneyText(current.fixed) : "0,00"} />
            : <Input value={value} onChange={(e) => setValue(e.target.value)} inputMode="decimal" className="w-36" placeholder={String(current.pct)} />}
        </Field>
        <Button variant="cta" disabled={!value.trim()}>Salvar</Button>
      </div>
      <p className="text-xs text-muted-foreground">{m === "percent" ? "Ex.: 10% de uma diária de R$ 150 = R$ 15." : "Ex.: R$ 12,00 em cada diária trabalhada, seja qual for o valor (nunca mais do que a própria diária)."}</p>
    </form>
  );
}
