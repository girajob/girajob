import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { ChevronLeft, ChevronRight, CircleDollarSign, Landmark, ReceiptText, Users, Wallet } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { EmptyState, PageHeader, Spinner, StatCard, StatusPill } from "@/components/gj";
import { PayInstructionsButton } from "@/components/pay-instructions";
import { useMe } from "@/lib/session";
import { brl, fmtDate } from "@/lib/format";
import { chargeLabel, eventSituation, monthName, monthParam, monthSummary, type Finance } from "@/lib/finance";

export const Route = createFileRoute("/_authenticated/contratante/financeiro")({
  head: () => ({ meta: [{ title: "Financeiro — GiraJob" }] }),
  component: Financeiro,
});

const SUB_LABEL: Record<string, string> = { pending: "Pendente", active: "Ativa", past_due: "Em atraso", cancelled: "Cancelada" };
const TONE = { ok: "published", wait: "paused", off: "draft" } as const;

function Financeiro() {
  const { data: me } = useMe();
  const companyId = me?.company?.id ?? "";
  const now = new Date();
  const [ym, setYm] = useState({ y: now.getFullYear(), m: now.getMonth() });
  const month = monthParam(ym.y, ym.m);
  const shift = (d: number) => setYm(({ y, m }) => { const t = new Date(y, m + d, 1); return { y: t.getFullYear(), m: t.getMonth() }; });
  const isCurrent = ym.y === now.getFullYear() && ym.m === now.getMonth();

  const q = useQuery({
    queryKey: ["company-finance", companyId, month],
    enabled: !!companyId,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("company_finance", { _company: companyId, _month: month });
      if (error) throw error;
      return data as unknown as Finance;
    },
  });
  const f = q.data;
  const s = f ? monthSummary(f) : null;
  const openCharges = f?.charges.filter((c) => c.status !== "paid") ?? [];
  const paidCharges = f?.charges.filter((c) => c.status === "paid") ?? [];

  return (
    <div className="space-y-8">
      <PageHeader title="Financeiro" subtitle="Quanto a equipe custou no mês e o que a empresa tem com a GiraJob." />

      <div className="flex items-center gap-2">
        <Button variant="outline" size="icon" aria-label="Mês anterior" onClick={() => shift(-1)}><ChevronLeft /></Button>
        <span className="min-w-44 text-center text-lg font-extrabold">{monthName(ym.y, ym.m)}</span>
        <Button variant="outline" size="icon" aria-label="Próximo mês" disabled={isCurrent} onClick={() => shift(1)}><ChevronRight /></Button>
      </div>

      {q.isLoading || !f || !s ? (q.isError ? <p role="alert" className="text-destructive">Não foi possível carregar o financeiro.</p> : <Spinner />) : (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <StatCard label="Equipe no mês" value={brl(s.team)} icon={Users} hint={`${s.people} ${s.people === 1 ? "pessoa" : "pessoas"} em ${s.events} ${s.events === 1 ? "evento" : "eventos"}`} />
            <StatCard label="Já pago à equipe" value={brl(s.paid)} icon={Wallet} />
            <StatCard label="Falta pagar à equipe" value={brl(s.open)} icon={CircleDollarSign} hint="diárias e bônus" />
            <StatCard label="Em aberto com a GiraJob" value={brl(s.girajobOpen)} icon={Landmark} {...(s.girajobPaid ? { hint: `${brl(s.girajobPaid)} pago no mês` } : {})} />
          </div>

          <section>
            <h2 className="mb-1 text-lg font-extrabold">Com a GiraJob</h2>
            <p className="mb-3 text-sm text-muted-foreground">Depósitos dos eventos em que a GiraJob paga a equipe, taxas e o seu plano.</p>
            {!openCharges.length && !paidCharges.length ? (
              <p className="rounded-2xl border bg-card p-4 text-sm text-muted-foreground shadow-card">Nada a pagar para a GiraJob neste mês.</p>
            ) : (
              <ul className="divide-y rounded-2xl border bg-card shadow-card">
                {[...openCharges, ...paidCharges].map((c) => (
                  <li key={c.kind + c.id} className="flex flex-wrap items-center gap-3 p-3.5">
                    <ReceiptText className="size-5 shrink-0 text-muted-foreground" aria-hidden />
                    <span className="min-w-0 flex-1">
                      <span className="block font-semibold">{chargeLabel(c)}</span>
                      <span className="block text-sm text-muted-foreground">
                        {c.job_id ? <Link to="/contratante/vagas/$id" params={{ id: c.job_id }} className="underline-offset-2 hover:underline">{c.title}</Link> : c.title}
                        {c.date ? ` · evento em ${fmtDate(c.date)}` : ""}
                        {c.paid_at ? ` · pago em ${fmtDate(c.paid_at)}` : ""}
                      </span>
                    </span>
                    <span className="font-extrabold">{brl(c.amount)}</span>
                    <StatusPill status={c.status === "paid" ? "published" : "paused"} label={c.status === "paid" ? "Pago" : "A pagar"} />
                    {c.status !== "paid" && c.kind === "deposito" && <PayInstructionsButton paymentId={c.id} />}
                  </li>
                ))}
              </ul>
            )}
            <div className="mt-3 rounded-2xl border bg-card p-4 shadow-card">
              <h3 className="font-bold">Seu plano</h3>
              {!f.plans.length ? (
                <p className="text-sm text-muted-foreground">O plano é combinado com o comercial da GiraJob e aparece aqui quando for ativado.</p>
              ) : (
                <ul className="mt-1 space-y-1 text-sm">
                  {f.plans.map((p) => (
                    <li key={p.id} className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold">{p.plan}</span> · {brl(p.amount)}
                      <StatusPill status={p.status === "active" ? "published" : p.status === "past_due" ? "paused" : "draft"} label={SUB_LABEL[p.status] ?? p.status} />
                      {p.current_period_end && <span className="text-muted-foreground">vigência até {fmtDate(p.current_period_end)}</span>}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </section>

          <section>
            <div className="mb-3 flex flex-wrap items-end justify-between gap-2">
              <div>
                <h2 className="text-lg font-extrabold">Equipe por evento</h2>
                <p className="text-sm text-muted-foreground">Quanto cada evento custou e o que falta. Para pagar cada pessoa, use Pagamentos.</p>
              </div>
              <Button asChild variant="outline" size="sm"><Link to="/contratante/pagamentos">Ir para Pagamentos</Link></Button>
            </div>
            {!f.events.length ? (
              <EmptyState icon={CircleDollarSign} title="Nenhum evento neste mês" text="Os eventos publicados aparecem aqui com o custo da equipe." />
            ) : (
              <div className="overflow-x-auto rounded-2xl border bg-card shadow-card">
                <table className="w-full text-sm">
                  <thead className="bg-muted text-left text-xs uppercase text-muted-foreground">
                    <tr><th className="p-3">Evento</th><th className="p-3">Quem paga</th><th className="p-3 text-right">Pessoas</th><th className="p-3 text-right">Custo</th><th className="p-3 text-right">Pago</th><th className="p-3">Situação</th></tr>
                  </thead>
                  <tbody>
                    {f.events.map((e) => {
                      const sit = eventSituation(e);
                      return (
                        <tr key={e.job_id} className="border-t">
                          <td className="p-3">
                            <Link to="/contratante/vagas/$id" params={{ id: e.job_id }} className="font-semibold hover:underline">{e.title}</Link>
                            <span className="block text-xs text-muted-foreground">{fmtDate(e.starts_at)}</span>
                          </td>
                          <td className="p-3">{e.payer === "girajob" ? "GiraJob" : "Empresa"}</td>
                          <td className="p-3 text-right tabular-nums">{e.people}</td>
                          <td className="p-3 text-right font-semibold tabular-nums">{brl(e.cost)}</td>
                          <td className="p-3 text-right tabular-nums">{brl(e.paid)}</td>
                          <td className="p-3"><StatusPill status={TONE[sit.tone]} label={sit.label} /></td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
}
