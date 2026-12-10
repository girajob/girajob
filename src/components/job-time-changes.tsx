import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, History } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { fmtDate, fmtTime } from "@/lib/format";

const at = (iso: string) => `${fmtDate(iso)} às ${fmtTime(iso)}`;

/** "Horário alterado": every change of the event (or of a role's entry time), newest first. Renders nothing without changes. */
export function JobTimeHistory({ jobId, enabled = true }: { jobId: string; enabled?: boolean }) {
  const q = useQuery({
    queryKey: ["job-time-history", jobId],
    enabled,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("job_time_history", { _job: jobId });
      if (error) throw error;
      return data ?? [];
    },
  });
  const rows = q.data ?? [];
  if (!rows.length) return null;
  return (
    <section className="rounded-2xl border border-cta/40 bg-cta-soft p-4 text-sm text-cta-ink" aria-label="Mudanças de horário">
      <p className="flex items-center gap-2 font-extrabold"><History className="size-4" /> Horário alterado</p>
      <ul className="mt-2 space-y-1">
        {rows.map((r, i) => (
          <li key={`${r.created_at}-${i}`}>
            {r.role_label ? <><strong>{r.role_label}</strong>: entrada </> : "Evento: "}
            <strong>{at(r.new_starts)}</strong>{r.new_ends ? <> até {fmtTime(r.new_ends)}</> : null}
            <span className="opacity-80"> (antes {at(r.old_starts)}{r.old_ends ? ` até ${fmtTime(r.old_ends)}` : ""}) · mudou em {fmtDate(r.created_at)}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Company: hired people whose hours now clash with another job of theirs. */
export function JobTimeConflicts({ jobId }: { jobId: string }) {
  const q = useQuery({
    queryKey: ["job-time-conflicts", jobId],
    queryFn: async () => {
      const { data, error } = await supabase.rpc("job_time_conflicts", { _job: jobId });
      if (error) throw error;
      return data ?? [];
    },
  });
  const rows = q.data ?? [];
  if (!rows.length) return null;
  return (
    <section role="alert" className="rounded-2xl border border-destructive/40 bg-destructive/5 p-4 text-sm">
      <p className="flex items-center gap-2 font-extrabold text-destructive"><AlertTriangle className="size-4" /> Horário bate com outro trabalho</p>
      <p className="mt-1 text-muted-foreground">Com o horário atual, estas pessoas têm outro trabalho a menos de 1 hora de distância. Fale com elas e, se não der, use Dispensar nas etapas da contratação.</p>
      <ul className="mt-2 space-y-1">
        {rows.map((r) => <li key={r.booking_id}><strong>{r.full_name}</strong> · outro trabalho {r.note}</li>)}
      </ul>
    </section>
  );
}
