import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { AlarmClock, DoorOpen, Radio, ShieldAlert, Users, UserRoundPlus } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { EmptyState, PageHeader, Spinner, StatCard } from "@/components/gj";
import { dayTime, fmtTime } from "@/lib/format";
import { liveSeal } from "@/lib/incidents";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/admin/ao-vivo")({
  head: () => ({ meta: [{ title: "Eventos ao vivo — GiraJob" }] }),
  component: LivePanel,
});

const SEAL_TONE = { ok: "bg-success-soft text-success", warn: "bg-warning-soft text-cta-ink", bad: "bg-destructive-soft text-destructive", soon: "bg-muted text-foreground" } as const;
const ALERT_ICON = { portaria: DoorOpen, reserva: UserRoundPlus, ocorrencia: ShieldAlert, atraso: AlarmClock } as const;

function LivePanel() {
  // Every 30 s, and only while the tab is visible (React Query pauses hidden tabs).
  const events = useQuery({
    queryKey: ["admin-live-events"],
    refetchInterval: 30_000,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("admin_live_events");
      if (error) throw error;
      return data;
    },
  });
  const alerts = useQuery({
    queryKey: ["admin-live-alerts"],
    refetchInterval: 30_000,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("admin_live_alerts");
      if (error) throw error;
      return data;
    },
  });
  const now = new Date();
  const rows = events.data ?? [];
  const running = rows.filter((e) => new Date(e.starts_at) <= now);
  const working = running.reduce((s, e) => s + e.checked_in - e.checked_out, 0);
  const late = running.reduce((s, e) => s + e.late, 0);
  const incidents = rows.reduce((s, e) => s + e.open_incidents, 0);

  return (
    <div className="space-y-5">
      <PageHeader title="Eventos ao vivo" subtitle={`Acontecendo agora e começando nas próximas 3 horas · atualiza a cada 30 segundos${events.dataUpdatedAt ? ` · ${fmtTime(new Date(events.dataUpdatedAt).toISOString())}` : ""}`} />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="Eventos agora" value={running.length} icon={Radio} {...(rows.length > running.length ? { hint: `+${rows.length - running.length} começando` } : {})} />
        <StatCard label="Pessoas trabalhando" value={working} icon={Users} />
        <StatCard label="Atrasados sem check-in" value={late} icon={AlarmClock} hint="15 min depois do início" />
        <StatCard label="Ocorrências abertas" value={incidents} icon={ShieldAlert} />
      </div>
      <div className="grid gap-4 xl:grid-cols-[1fr_340px]">
        <section className="min-w-0">
          {events.isLoading ? <Spinner /> : events.isError ? <p role="alert" className="text-sm text-destructive">Não foi possível carregar os eventos.</p> : !rows.length ? (
            <EmptyState icon={Radio} title="Nenhum evento agora" text="Os eventos aparecem aqui 3 horas antes de começar." />
          ) : (
            <div className="overflow-x-auto rounded-2xl border bg-card shadow-card">
              <table className="w-full min-w-[680px] text-sm">
                <thead className="bg-muted text-left text-xs uppercase text-muted-foreground">
                  <tr><th className="p-3">Evento</th><th className="p-3">Horário</th><th className="p-3">Entradas</th><th className="p-3">Portaria</th><th className="p-3">Situação</th></tr>
                </thead>
                <tbody>
                  {rows.map((e) => {
                    const seal = liveSeal(e, now);
                    const pct = e.hired ? Math.round((e.checked_in / e.hired) * 100) : 0;
                    return (
                      <tr key={e.job_id} className="border-t">
                        <td className="p-3"><Link to="/admin/eventos/$id" params={{ id: e.job_id }} className="block font-bold text-primary underline-offset-2 hover:underline">{e.title}</Link><span className="text-xs text-muted-foreground">{e.company_name}{e.city ? ` · ${e.city}` : ""}</span></td>
                        <td className="p-3 whitespace-nowrap">{dayTime(e.starts_at)} às {dayTime(e.ends_at)}</td>
                        <td className="p-3">
                          <div className="flex items-center gap-2">
                            <span className="h-2 w-24 rounded-full bg-muted" aria-hidden="true"><span className="block h-2 rounded-full bg-primary" style={{ width: `${pct}%` }} /></span>
                            <span className="whitespace-nowrap font-semibold">{e.checked_in} de {e.hired}</span>
                          </div>
                        </td>
                        <td className="p-3">{e.gate_entries || "—"}</td>
                        <td className="p-3"><span className={cn("rounded-full px-2.5 py-1 text-xs font-bold", SEAL_TONE[seal.tone])}>{seal.label}</span></td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
        <aside className="space-y-3 rounded-2xl border bg-card p-4 shadow-card" aria-label="Alertas agora">
          <div className="flex items-center justify-between">
            <h2 className="font-bold">Alertas agora</h2>
            <Link to="/admin/ocorrencias" className="text-sm font-semibold text-primary">Ocorrências</Link>
          </div>
          {alerts.isLoading ? <Spinner /> : !(alerts.data ?? []).length ? (
            <p className="text-sm text-muted-foreground">Nada fora do normal.</p>
          ) : (
            <ul className="space-y-2.5">
              {(alerts.data ?? []).map((a, i) => {
                const Icon = ALERT_ICON[a.kind as keyof typeof ALERT_ICON] ?? ShieldAlert;
                return (
                  <li key={`${a.kind}-${a.job_id}-${a.at}-${i}`} className="flex gap-2.5 text-sm">
                    <Icon className={cn("mt-0.5 size-4 shrink-0", a.kind === "ocorrencia" || a.kind === "atraso" ? "text-destructive" : "text-primary")} />
                    <div className="min-w-0">
                      <div><strong>{a.person}</strong> · {a.detail}</div>
                      <div className="text-xs text-muted-foreground">{a.job_title} · {fmtTime(a.at)}</div>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </aside>
      </div>
    </div>
  );
}
