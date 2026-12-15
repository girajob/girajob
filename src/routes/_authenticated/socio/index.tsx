import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { PageHeader, Spinner } from "@/components/gj";
import { brl } from "@/lib/format";
import { cn } from "@/lib/utils";

/** Partner panel: business numbers only (no people, no CPF, no Pix). */
export const Route = createFileRoute("/_authenticated/socio/")({
  head: () => ({ meta: [{ title: "Painel do sócio — GiraJob" }] }),
  component: PartnerHome,
});

type Month = { month: string; events: number; companies: number; worked: number; team_pay: number; worker_fees: number; plans: number; seller_paid: number };
type Overview = {
  totals: { companies: number; companies_approved: number; workers: number; workers_approved: number; sellers: number };
  months: Month[];
};

const MONTHS = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
const monthLabel = (ym: string) => { const [y, m] = ym.split("-"); return `${MONTHS[Number(m) - 1]}/${y!.slice(2)}`; };
const short = (v: number) => brl(v).replace(",00", "");

function PartnerHome() {
  const [months, setMonths] = useState(6);
  const q = useQuery({
    queryKey: ["partner-overview", months],
    queryFn: async () => {
      const { data, error } = await supabase.rpc("partner_overview", { _months: months });
      if (error) throw error;
      return data as unknown as Overview;
    },
  });
  const d = q.data;
  const rows = d?.months ?? [];
  const cur = rows.at(-1);
  const revenue = (m: Month) => Number(m.worker_fees) + Number(m.plans);
  const sum = (f: (m: Month) => number) => rows.reduce((s, m) => s + f(m), 0);
  const maxRev = Math.max(1, ...rows.map(revenue));

  return (
    <div className="space-y-6">
      <PageHeader title="Painel do sócio" subtitle="Os números do GiraJob, sem dados pessoais. Só visualização." />
      <div className="flex gap-2" role="group" aria-label="Período">
        {[3, 6, 12].map((n) => (
          <button key={n} type="button" aria-pressed={months === n} onClick={() => setMonths(n)}
            className={cn("rounded-full border px-3 py-1.5 text-sm font-semibold", months === n ? "border-primary bg-primary text-primary-foreground" : "bg-card")}>
            {n} meses
          </button>
        ))}
      </div>
      {q.isLoading || !d ? <Spinner /> : (
        <>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Card label="Receita da GiraJob" value={short(sum(revenue))} hint={`no período · este mês ${short(cur ? revenue(cur) : 0)}`} dark />
            <Card label="Eventos" value={String(sum((m) => m.events))} hint={`este mês ${cur?.events ?? 0}`} />
            <Card label="Pessoas que trabalharam" value={String(sum((m) => m.worked))} hint={`este mês ${cur?.worked ?? 0}`} />
            <Card label="Pago às equipes" value={short(sum((m) => Number(m.team_pay)))} hint="diárias das empresas" />
            <Card label="Empresas" value={String(d.totals.companies_approved)} hint={`aprovadas de ${d.totals.companies} cadastradas`} />
            <Card label="Profissionais" value={String(d.totals.workers_approved)} hint={`aprovados de ${d.totals.workers} cadastrados`} />
            <Card label="Vendedores" value={String(d.totals.sellers)} hint={`comissões pagas ${short(sum((m) => Number(m.seller_paid)))}`} />
            <Card label="Empresas ativas no mês" value={String(cur?.companies ?? 0)} hint="com evento no mês" />
          </div>

          <section className="rounded-2xl border bg-card p-4 shadow-card">
            <h2 className="font-extrabold">Receita por mês</h2>
            <p className="mb-4 text-sm text-muted-foreground">Taxas dos profissionais recebidas + planos pagos pelas empresas.</p>
            <ul className="space-y-2">
              {rows.map((m) => (
                <li key={m.month} className="grid grid-cols-[3.5rem_1fr_6rem] items-center gap-3 text-sm">
                  <span className="font-semibold">{monthLabel(m.month)}</span>
                  <span className="flex h-5 overflow-hidden rounded-md bg-muted" role="img" aria-label={`Taxas ${short(Number(m.worker_fees))}, planos ${short(Number(m.plans))}`}>
                    <span className="bg-primary" style={{ width: `${(Number(m.worker_fees) / maxRev) * 100}%` }} />
                    <span className="ml-0.5 bg-cta" style={{ width: `${(Number(m.plans) / maxRev) * 100}%` }} />
                  </span>
                  <span className="text-right font-bold tabular-nums">{short(revenue(m))}</span>
                </li>
              ))}
            </ul>
            <div className="mt-3 flex gap-4 text-xs text-muted-foreground">
              <span className="flex items-center gap-1"><span className="size-3 rounded-sm bg-primary" /> Taxas dos profissionais</span>
              <span className="flex items-center gap-1"><span className="size-3 rounded-sm bg-cta" /> Planos</span>
            </div>
          </section>

          <section className="overflow-x-auto rounded-2xl border bg-card shadow-card">
            <table className="w-full text-sm">
              <thead className="bg-muted text-left text-xs uppercase text-muted-foreground">
                <tr><th className="p-3">Mês</th><th className="p-3 text-right">Eventos</th><th className="p-3 text-right">Empresas</th><th className="p-3 text-right">Trabalharam</th><th className="p-3 text-right">Pago às equipes</th><th className="p-3 text-right">Taxas</th><th className="p-3 text-right">Planos</th></tr>
              </thead>
              <tbody>
                {[...rows].reverse().map((m) => (
                  <tr key={m.month} className="border-t tabular-nums">
                    <td className="p-3 font-semibold">{monthLabel(m.month)}</td>
                    <td className="p-3 text-right">{m.events}</td>
                    <td className="p-3 text-right">{m.companies}</td>
                    <td className="p-3 text-right">{m.worked}</td>
                    <td className="p-3 text-right">{short(Number(m.team_pay))}</td>
                    <td className="p-3 text-right">{short(Number(m.worker_fees))}</td>
                    <td className="p-3 text-right">{short(Number(m.plans))}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        </>
      )}
    </div>
  );
}

function Card({ label, value, hint, dark }: { label: string; value: string; hint: string; dark?: boolean }) {
  return (
    <div className={cn("rounded-2xl p-4 shadow-card", dark ? "bg-foreground text-background" : "border bg-card")}>
      <div className="text-xs font-semibold opacity-80">{label}</div>
      <div className="font-display text-2xl font-extrabold tabular-nums">{value}</div>
      <div className="text-xs opacity-70">{hint}</div>
    </div>
  );
}
