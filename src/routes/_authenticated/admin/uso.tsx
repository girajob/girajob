import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { PageHeader, Spinner } from "@/components/gj";
import { fmtDate } from "@/lib/format";
import { cn } from "@/lib/utils";
import { FEATURE_GROUPS, FEATURES, groupRows, hoursText, pct, usageLevel, type EventProcess, type UsageRow } from "@/lib/usage";

/** Admin: which features companies use, and how events are running. To decide what to keep, simplify or highlight. */
export const Route = createFileRoute("/_authenticated/admin/uso")({
  head: () => ({ meta: [{ title: "Uso das funções — GiraJob" }] }),
  component: Usage,
});

const PERIODS = [30, 60, 90] as const;
const LEVEL = {
  sem_uso: { label: "Sem uso", cls: "bg-destructive-soft text-destructive" },
  pouco: { label: "Pouco uso", cls: "bg-cta-soft text-cta-ink" },
  bom: { label: "Em uso", cls: "bg-success-soft text-success" },
} as const;

function Usage() {
  const [days, setDays] = useState<number>(30);
  const usage = useQuery({
    queryKey: ["admin-feature-usage", days],
    queryFn: async () => {
      const { data, error } = await supabase.rpc("admin_feature_usage", { _days: days });
      if (error) throw error;
      return (data ?? []) as UsageRow[];
    },
  });
  const proc = useQuery({
    queryKey: ["admin-event-process", days],
    queryFn: async () => {
      const { data, error } = await supabase.rpc("admin_event_process", { _days: days });
      if (error) throw error;
      return data as unknown as EventProcess;
    },
  });
  const base = usage.data?.find((r) => r.feature === "vagas_publicadas")?.companies ?? 0;
  const p = proc.data;

  return (
    <div className="space-y-6">
      <PageHeader title="Uso das funções" subtitle="Quantas empresas usaram cada função e como os eventos estão rodando. O que ficar sem uso por 60 dias é candidato a sair ou ir para opções avançadas." />
      <div className="flex gap-2" role="group" aria-label="Período">
        {PERIODS.map((d) => (
          <button key={d} type="button" onClick={() => setDays(d)} aria-pressed={days === d}
            className={cn("rounded-full border px-3 py-1.5 text-sm font-semibold", days === d ? "border-primary bg-primary text-primary-foreground" : "bg-card")}>
            Últimos {d} dias
          </button>
        ))}
      </div>

      <section className="rounded-2xl border bg-card p-4 shadow-card">
        <h2 className="font-extrabold">Como os eventos rodaram</h2>
        <p className="mb-3 text-sm text-muted-foreground">Eventos que terminaram no período (cancelados fora).</p>
        {proc.isLoading || !p ? <Spinner /> : p.events === 0 ? <p className="text-sm text-muted-foreground">Nenhum evento terminou no período.</p> : (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Stat label="Eventos" value={String(p.events)} hint={`${p.companies} empresas`} />
            <Stat label="Contratações" value={String(p.hired)} hint={`${pct(p.confirmed, p.hired)} confirmaram presença`} />
            <Stat label="Entraram" value={pct(p.entered, p.hired)} hint={`${p.entered} de ${p.hired}`} />
            <Stat label="Faltaram" value={pct(p.no_show, p.hired)} hint={`${p.no_show} pessoas`} tone={p.no_show / Math.max(1, p.hired) > 0.1 ? "bad" : undefined} />
            <Stat label="Chegaram atrasados" value={pct(p.late, p.hired)} hint="mais de 15 min" tone={p.late / Math.max(1, p.hired) > 0.15 ? "bad" : undefined} />
            <Stat label="Usaram o Cheguei" value={pct(p.arrived_by_phone, p.entered || p.hired)} hint="chegada marcada no celular" />
            <Stat label="Saíram antes" value={String(p.left_early)} hint="liberados ou dispensados" />
            <Stat label="Pagos" value={pct(p.paid, p.to_pay)} hint={`metade em até ${hoursText(p.pay_hours_median)}`} tone={p.to_pay && p.paid / p.to_pay < 0.8 ? "bad" : undefined} />
            <Stat label="Nota dos profissionais" value={p.rating != null ? String(p.rating).replace(".", ",") : "—"} hint="dada pelas empresas" />
            <Stat label="Nota das empresas" value={p.company_rating != null ? String(p.company_rating).replace(".", ",") : "—"} hint="dada pelos profissionais" />
          </div>
        )}
      </section>

      {usage.isLoading ? <Spinner /> : FEATURE_GROUPS.map((g) => {
        const rows = groupRows(usage.data ?? [], g);
        if (!rows.length) return null;
        return (
          <section key={g} className="rounded-2xl border bg-card shadow-card">
            <h2 className="border-b p-4 font-extrabold">{g}</h2>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-muted text-left text-xs uppercase text-muted-foreground">
                  <tr><th className="p-3">Função</th><th className="p-3 text-right">Empresas</th><th className="p-3 text-right">Vezes</th><th className="p-3">Última vez</th><th className="p-3">Situação</th></tr>
                </thead>
                <tbody>
                  {rows.map((r) => {
                    const f = FEATURES[r.feature]!;
                    const lv = r.feature === "vagas_publicadas" ? null : LEVEL[usageLevel(r, base)];
                    return (
                      <tr key={r.feature} className="border-t">
                        <td className="p-3"><span className="font-semibold">{f.label}</span><span className="block text-xs text-muted-foreground">{f.what}</span></td>
                        <td className="p-3 text-right tabular-nums">{r.companies}{base && r.feature !== "vagas_publicadas" ? <span className="text-muted-foreground"> de {base}</span> : null}</td>
                        <td className="p-3 text-right tabular-nums">{r.uses}</td>
                        <td className="p-3 text-muted-foreground">{r.last_at ? fmtDate(r.last_at) : "—"}</td>
                        <td className="p-3">{lv && <span className={cn("rounded-md px-2 py-0.5 text-xs font-bold", lv.cls)}>{lv.label}</span>}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>
        );
      })}
    </div>
  );
}

function Stat({ label, value, hint, tone }: { label: string; value: string; hint: string; tone?: "bad" | undefined }) {
  return (
    <div className={cn("rounded-xl p-3", tone === "bad" ? "bg-destructive-soft text-destructive" : "bg-muted/60")}>
      <div className="text-xs font-semibold opacity-80">{label}</div>
      <div className="font-display text-2xl font-extrabold tabular-nums">{value}</div>
      <div className="text-xs opacity-80">{hint}</div>
    </div>
  );
}
