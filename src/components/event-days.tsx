import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { CalendarRange, Clock } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { brl, errMsg } from "@/lib/format";
import { dayLines, daysSummary, payPerDayText, timeOf, type EventDay, type RoleDay } from "@/lib/event-days";

// job_role_days is new (0185): until types.ts is regenerated, read it without the generated types.
const db = supabase as unknown as { from: (t: string) => { select: (c: string) => { in: (k: string, v: string[]) => PromiseLike<{ data: RoleDay[] | null; error: Error | null }> } } };
const rpc = supabase.rpc.bind(supabase) as unknown as (fn: string, args: Record<string, unknown>) => PromiseLike<{ data: unknown; error: { message: string } | null }>;

/** Days of the event and each role's own hours (signed-in pages). */
export function useEventDays(jobId: string, roleIds: string[]) {
  const days = useQuery({
    queryKey: ["job-days", jobId],
    queryFn: async () => ((await supabase.from("job_days").select("day_no, starts_at, ends_at").eq("job_id", jobId).order("day_no")).data ?? []) as EventDay[],
  });
  const multi = (days.data?.length ?? 0) > 1;
  const roleDays = useQuery({
    queryKey: ["job-role-days", jobId, roleIds.join(",")],
    enabled: multi && roleIds.length > 0,
    queryFn: async () => {
      const { data, error } = await db.from("job_role_days").select("job_role_id, day_no, starts_at, ends_at").in("job_role_id", roleIds);
      if (error) throw error;
      return data ?? [];
    },
  });
  return { days: days.data ?? [], roleDays: roleDays.data ?? [], multi };
}

/** "2 dias · sex 18/12 a sáb 19/12", each day's hours and the pay per day with the total. */
export function EventDaysCard({ days, roleDays = [], roleId, pay, roleLabel }: { days: EventDay[]; roleDays?: RoleDay[]; roleId?: string | null; pay?: number | null | undefined; roleLabel?: string | null }) {
  const summary = daysSummary(days);
  if (!summary) return null;
  return (
    <section aria-label="Dias do evento" className="space-y-2 rounded-2xl border bg-card p-4 shadow-card text-sm">
      <p className="flex items-center gap-2 font-bold"><CalendarRange className="size-5 text-primary" />{summary}</p>
      <ul className="space-y-1">
        {dayLines(days, roleDays, roleId).map((l) => (
          <li key={l.day_no} className="flex items-center gap-2"><Clock className="size-4 text-muted-foreground" />{l.text}{l.own && roleLabel ? <span className="text-xs text-muted-foreground">({roleLabel})</span> : null}</li>
        ))}
      </ul>
      {!!pay && <p className="font-semibold">{payPerDayText(Number(pay), days.length, brl)}</p>}
      <p className="text-xs text-muted-foreground">Você é contratado uma vez para todos os dias e registra entrada e saída em cada dia. Recebe a diária de cada dia em que trabalhou.</p>
    </section>
  );
}

type RoleRow = { id: string; label: string };

/** Company job page: hours of each role on each day (inside the day's hours). */
export function RoleDaysEditor({ jobId, roles, canEdit }: { jobId: string; roles: RoleRow[]; canEdit: boolean }) {
  const { days, roleDays, multi } = useEventDays(jobId, roles.map((r) => r.id));
  const [editing, setEditing] = useState<RoleRow | null>(null);
  if (!multi || !roles.length) return null;
  return (
    <section className="space-y-3 rounded-2xl border bg-card p-4 shadow-card">
      <div>
        <h2 className="text-lg font-extrabold">Horários por cargo</h2>
        <p className="text-sm text-muted-foreground">Cada cargo pode ter o seu horário em cada dia, dentro do horário do evento. Quem já foi contratado recebe o aviso.</p>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead><tr className="text-left text-xs text-muted-foreground"><th className="py-1 pr-3">Cargo</th>{days.map((d) => <th key={d.day_no} className="py-1 pr-3">Dia {d.day_no}</th>)}<th /></tr></thead>
          <tbody className="divide-y">
            {roles.map((r) => (
              <tr key={r.id}>
                <td className="py-2 pr-3 font-semibold">{r.label}</td>
                {days.map((d) => {
                  const o = roleDays.find((x) => x.job_role_id === r.id && x.day_no === d.day_no);
                  return <td key={d.day_no} className={o ? "py-2 pr-3 font-semibold" : "py-2 pr-3 text-muted-foreground"}>{timeOf(o?.starts_at ?? d.starts_at)}–{timeOf(o?.ends_at ?? d.ends_at)}</td>;
                })}
                <td className="py-2 text-right">{canEdit && <Button size="sm" variant="outline" onClick={() => setEditing(r)}>Ajustar</Button>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {editing && <RoleDaysDialog jobId={jobId} role={editing} days={days} roleDays={roleDays.filter((x) => x.job_role_id === editing.id)} onClose={() => setEditing(null)} />}
    </section>
  );
}

/** Builds the ISO time of "HH:MM" inside the day window (after midnight = next calendar day of the start). */
export function timeInDay(day: EventDay, hhmm: string): string {
  const start = new Date(day.starts_at);
  const [h, m] = hhmm.split(":").map(Number);
  const startHm = timeOf(day.starts_at).split(":").map(Number);
  const diffMin = (h! * 60 + m!) - (startHm[0]! * 60 + startHm[1]!);
  return new Date(start.getTime() + (diffMin < 0 ? diffMin + 1440 : diffMin) * 60_000).toISOString();
}

function RoleDaysDialog({ jobId, role, days, roleDays, onClose }: { jobId: string; role: RoleRow; days: EventDay[]; roleDays: RoleDay[]; onClose: () => void }) {
  const qc = useQueryClient();
  const [rows, setRows] = useState(() => days.map((d) => {
    const o = roleDays.find((x) => x.day_no === d.day_no);
    return { day: d, start: timeOf(o?.starts_at ?? d.starts_at), end: timeOf(o?.ends_at ?? d.ends_at) };
  }));
  const [busy, setBusy] = useState(false);
  const started = (d: EventDay) => new Date(d.starts_at) <= new Date();

  async function save() {
    const out = [];
    for (const r of rows) {
      if (r.start === timeOf(r.day.starts_at) && r.end === timeOf(r.day.ends_at)) {
        const had = roleDays.find((x) => x.day_no === r.day.day_no);
        if (had && started(r.day)) out.push({ day_no: had.day_no, starts_at: had.starts_at, ends_at: had.ends_at });
        continue;
      }
      const s = timeInDay(r.day, r.start), e = timeInDay(r.day, r.end);
      if (new Date(e) <= new Date(s)) { toast.error(`Dia ${r.day.day_no}: o fim precisa ser depois do início, dentro do horário do evento`); return; }
      out.push({ day_no: r.day.day_no, starts_at: s, ends_at: e });
    }
    setBusy(true);
    const { error } = await rpc("set_job_role_days", { _role: role.id, _days: out });
    setBusy(false);
    if (error) { toast.error(errMsg(error)); return; }
    toast.success("Horários salvos");
    void qc.invalidateQueries({ queryKey: ["job-role-days", jobId] });
    onClose();
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{role.label}: horário de cada dia</DialogTitle>
          <DialogDescription>Deixe igual ao evento para seguir o horário dele. O horário precisa ficar dentro do horário do dia.</DialogDescription>
        </DialogHeader>
        <ul className="space-y-2">
          {rows.map((r, i) => (
            <li key={r.day.day_no} className="flex flex-wrap items-center gap-2 text-sm">
              <span className="w-40"><strong>Dia {r.day.day_no}</strong><span className="block text-xs text-muted-foreground">evento {timeOf(r.day.starts_at)}–{timeOf(r.day.ends_at)}</span></span>
              <Input type="time" aria-label={`Início do dia ${r.day.day_no}`} className="w-28" disabled={started(r.day)} value={r.start} onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, start: e.target.value } : x)))} />
              <span>às</span>
              <Input type="time" aria-label={`Fim do dia ${r.day.day_no}`} className="w-28" disabled={started(r.day)} value={r.end} onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, end: e.target.value } : x)))} />
              {started(r.day) && <span className="text-xs text-muted-foreground">já começou</span>}
            </li>
          ))}
        </ul>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>Cancelar</Button>
          <Button onClick={save} disabled={busy}>Salvar</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
