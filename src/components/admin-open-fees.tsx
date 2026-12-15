import { Fragment, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Receipt } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { Input } from "@/components/ui/input";
import { EmptyState, Field, Spinner } from "@/components/gj";
import { brl, errMsg, fmtDate } from "@/lib/format";

/** Financeiro → professionals with GiraJob usage fees still open (company paid them directly). */
const METHOD: Record<string, string> = { pix: "Pix", dinheiro: "dinheiro", outro: "outro meio" };

/** The events behind one worker's open fees. */
function FeeEvents({ pro }: { pro: string }) {
  const q = useQuery({
    queryKey: ["admin-pro-open-fee-rows", pro],
    queryFn: async () => { const { data, error } = await supabase.rpc("admin_pro_open_fee_rows", { _pro: pro }); if (error) throw error; return data ?? []; },
  });
  if (q.isLoading) return <p className="text-sm text-muted-foreground">Carregando eventos…</p>;
  if (q.isError || !q.data?.length) return <p className="text-sm text-muted-foreground">Nenhum evento encontrado.</p>;
  return (
    <table className="w-full text-sm">
      <thead className="text-left text-xs uppercase text-muted-foreground"><tr><th className="py-1 pr-3">Evento</th><th className="py-1 pr-3">Empresa</th><th className="py-1 pr-3">Data</th><th className="py-1 pr-3">Diária</th><th className="py-1 pr-3">Taxa</th><th className="py-1">Empresa pagou</th></tr></thead>
      <tbody>
        {q.data.map((e) => (
          <tr key={e.payment_id} className="border-t">
            <td className="py-1.5 pr-3 font-semibold">{e.title}</td>
            <td className="py-1.5 pr-3">{e.company}</td>
            <td className="py-1.5 pr-3">{fmtDate(e.starts_at)}</td>
            <td className="py-1.5 pr-3">{brl(e.gross)}</td>
            <td className="py-1.5 pr-3 font-semibold">{brl(e.fee)}</td>
            <td className="py-1.5">{e.paid_at ? `${fmtDate(e.paid_at)} · ${METHOD[e.paid_method ?? ""] ?? e.paid_method}` : "—"}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export function AdminOpenFees() {
  const qc = useQueryClient();
  const [limit, setLimit] = useState("");
  const [openId, setOpenId] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const list = useQuery({
    queryKey: ["admin-open-pro-fees"],
    queryFn: async () => {
      const { data, error } = await supabase.rpc("admin_open_pro_fees");
      if (error) throw error;
      return data;
    },
  });
  const current = useQuery({
    queryKey: ["pro-unpaid-fee-limit"],
    queryFn: async () => {
      const { data, error } = await supabase.rpc("pro_unpaid_fee_limit");
      if (error) throw error;
      return data;
    },
  });
  const blocksCheckin = useQuery({
    queryKey: ["pro-fee-blocks-checkin"],
    queryFn: async () => {
      const { data, error } = await supabase.rpc("pro_fee_blocks_checkin");
      if (error) throw error;
      return !!data;
    },
  });
  async function setBlocksCheckin(v: boolean) {
    const { error } = await supabase.rpc("set_platform_setting", { _key: "pro_fee_blocks_checkin", _value: v });
    if (error) { toast.error(errMsg(error)); return; }
    toast.success(v ? "Com taxa em atraso, a entrada no trabalho fica bloqueada" : "Taxa em atraso não bloqueia mais a entrada");
    qc.invalidateQueries({ queryKey: ["pro-fee-blocks-checkin"] });
  }
  async function saveLimit() {
    const n = Number(limit);
    if (!Number.isInteger(n) || n < 0 || n > 50) { toast.error("Use um número de 0 a 50 (0 desliga o bloqueio)"); return; }
    const { error } = await supabase.rpc("set_platform_setting", { _key: "pro_unpaid_fee_limit", _value: n });
    if (error) { toast.error(errMsg(error)); return; }
    toast.success(n === 0 ? "Bloqueio por taxa desligado" : `Bloqueia com ${n} taxa(s) em aberto`);
    setLimit("");
    qc.invalidateQueries({ queryKey: ["pro-unpaid-fee-limit"] });
    qc.invalidateQueries({ queryKey: ["admin-open-pro-fees"] });
  }
  async function settle(id: string, name: string) {
    if (!window.confirm(`Confirmar que ${name} pagou todas as taxas em aberto?`)) return;
    setBusy(id);
    const { data, error } = await supabase.rpc("admin_settle_pro_fees", { _professional: id });
    setBusy(null);
    if (error) { toast.error(errMsg(error)); return; }
    toast.success(`${data} taxa(s) quitada(s). ${name} já pode se candidatar.`);
    qc.invalidateQueries({ queryKey: ["admin-open-pro-fees"] });
  }
  const rows = list.data ?? [];
  const total = rows.reduce((s, r) => s + Number(r.open_amount), 0);
  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-lg font-extrabold">Profissionais com taxa em aberto</h2>
          <p className="text-sm text-muted-foreground">Quando a empresa paga direto, a taxa de uso fica com o profissional. {rows.length ? `${rows.length} pessoa(s) · ${brl(total)} a receber.` : ""}</p>
        </div>
        <form onSubmit={(e) => { e.preventDefault(); void saveLimit(); }} className="flex items-end gap-2">
          <Field label="Bloquear candidaturas com" hint={`Atual: ${current.data ?? 2} taxa(s) em atraso (depois do prazo) · 0 desliga`}>
            <Input value={limit} onChange={(e) => setLimit(e.target.value)} placeholder={String(current.data ?? 2)} className="w-24" inputMode="numeric" />
          </Field>
          <Button variant="cta" disabled={!limit.trim()}>Salvar</Button>
        </form>
        <GraceDays />
        <label className="flex max-w-xs items-start gap-2 text-sm">
          <Switch checked={!!blocksCheckin.data} disabled={blocksCheckin.isLoading} onCheckedChange={(v) => void setBlocksCheckin(v)} className="mt-0.5" />
          <span><strong>Bloquear a entrada no trabalho</strong> de quem tem taxa em atraso. A empresa ainda pode liberar pela portaria conferindo o documento.</span>
        </label>
      </div>
      {list.isLoading ? <Spinner /> : list.isError ? <p role="alert" className="text-sm text-destructive">Não foi possível carregar.</p> : !rows.length ? (
        <EmptyState icon={Receipt} title="Nenhuma taxa em aberto" text="Tudo em dia com os profissionais." />
      ) : (
        <div className="overflow-x-auto rounded-2xl border bg-card shadow-card">
          <table className="w-full min-w-[640px] text-sm">
            <thead className="bg-muted text-left text-xs uppercase text-muted-foreground">
              <tr><th className="p-3">Profissional</th><th className="p-3">Taxas</th><th className="p-3">Valor</th><th className="p-3">Mais antiga</th><th className="p-3"><span className="sr-only">Ações</span></th></tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <Fragment key={r.professional_id}>
                <tr className="border-t">
                  <td className="p-3"><strong>{r.name}</strong>{r.city ? <span className="text-muted-foreground"> · {r.city}</span> : null}
                    {r.blocked && <span className="ml-2 rounded-md bg-destructive-soft px-2 py-0.5 text-[11px] font-extrabold text-destructive">BLOQUEADO</span>}</td>
                  <td className="p-3">{r.open_count}</td>
                  <td className="p-3 font-semibold">{brl(r.open_amount)}</td>
                  <td className="p-3">{r.oldest_paid_at ? fmtDate(r.oldest_paid_at) : "—"}</td>
                  <td className="p-3 text-right whitespace-nowrap">
                    <Button size="sm" variant="ghost" aria-expanded={openId === r.professional_id} onClick={() => setOpenId(openId === r.professional_id ? null : r.professional_id)}>{openId === r.professional_id ? "Esconder eventos" : "Ver eventos"}</Button>
                    <Button size="sm" variant="outline" disabled={busy === r.professional_id} onClick={() => void settle(r.professional_id, r.name)}>Recebi o pagamento</Button>
                  </td>
                </tr>
                {openId === r.professional_id && <tr className="bg-muted/40"><td colSpan={5} className="p-3"><FeeEvents pro={r.professional_id} /></td></tr>}
                </Fragment>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

/** Days the worker has to pay the fee after the company marks the daily pay as paid (platform_settings 'taxa_prazo_dias'). */
function GraceDays() {
  const qc = useQueryClient();
  const [v, setV] = useState("");
  const cur = useQuery({
    queryKey: ["taxa-prazo-dias"],
    queryFn: async () => {
      const rpc = supabase.rpc.bind(supabase) as unknown as (fn: string) => PromiseLike<{ data: unknown; error: { message: string } | null }>;
      const { data, error } = await rpc("pro_fee_grace_days");
      if (error) throw error;
      return Number(data);
    },
  });
  async function save() {
    const n = Number(v);
    if (!Number.isInteger(n) || n < 0 || n > 30) { toast.error("Use um número de 0 a 30 dias"); return; }
    const { error } = await supabase.rpc("set_platform_setting", { _key: "taxa_prazo_dias", _value: n });
    if (error) { toast.error(errMsg(error)); return; }
    toast.success(n === 0 ? "A taxa vence assim que a empresa marca como paga" : `A taxa vence ${n} dia(s) depois do pagamento da diária`);
    setV("");
    void qc.invalidateQueries({ queryKey: ["taxa-prazo-dias"] });
  }
  return (
    <form onSubmit={(e) => { e.preventDefault(); void save(); }} className="flex items-end gap-2">
      <Field label="Prazo para pagar a taxa" hint={`Atual: ${cur.data ?? 3} dia(s) depois que a empresa marca a diária como paga`}>
        <Input value={v} onChange={(e) => setV(e.target.value)} placeholder={String(cur.data ?? 3)} className="w-24" inputMode="numeric" />
      </Field>
      <Button variant="cta" disabled={!v.trim()}>Salvar</Button>
    </form>
  );
}
