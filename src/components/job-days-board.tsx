import { useQuery } from "@tanstack/react-query";
import { CalendarRange, Printer } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { brl, fmtTime } from "@/lib/format";
import { byPerson, DAY_STATE, eventSummary, type DayRow } from "@/lib/days-board";
import { cn } from "@/lib/utils";

const TONE: Record<string, string> = {
  no_horario: "bg-success-soft text-success",
  hoje_entrou: "bg-success-soft text-success",
  atrasou: "bg-cta-soft text-cta-ink",
  falta: "bg-destructive/10 text-destructive",
  hoje_aguardando: "bg-muted text-muted-foreground",
  hoje: "bg-muted text-muted-foreground",
  futuro: "text-muted-foreground",
};

/** Company job page: presence of a several-day event, person by day, with what each person has to receive. */
export function JobDaysBoard({ jobId }: { jobId: string }) {
  const days = useQuery({
    queryKey: ["job-days", jobId],
    queryFn: async () =>
      (
        await supabase
          .from("job_days")
          .select("day_no, starts_at, ends_at")
          .eq("job_id", jobId)
          .order("day_no")
      ).data ?? [],
  });
  const board = useQuery({
    queryKey: ["job-days-board", jobId],
    enabled: (days.data?.length ?? 0) > 1,
    refetchInterval: 60_000,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("job_days_board", { _job: jobId });
      if (error) throw error;
      return (data ?? []) as DayRow[];
    },
  });
  if ((days.data?.length ?? 0) < 2) return null;
  const people = byPerson(board.data ?? []);
  const sum = eventSummary(people);
  const dayLabel = (iso: string) =>
    new Date(iso).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" });
  return (
    <section className="rounded-2xl border bg-card p-4 shadow-card print:shadow-none">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="flex items-center gap-2 font-extrabold">
            <CalendarRange className="size-5 text-primary" /> Presença por dia
          </h2>
          <p className="text-sm text-muted-foreground">
            {days.data!.length} dias · {sum.worked}{" "}
            {sum.worked === 1 ? "dia trabalhado" : "dias trabalhados"}
            {sum.onTimePct !== null ? ` · ${sum.onTimePct}% no horário` : ""} · {sum.absent}{" "}
            {sum.absent === 1 ? "falta" : "faltas"} · a pagar até agora {brl(sum.toPay)}
          </p>
        </div>
        <Button size="sm" variant="outline" onClick={() => window.print()} className="print:hidden">
          <Printer /> Imprimir
        </Button>
      </div>
      {!people.length ? (
        <p className="mt-3 text-sm text-muted-foreground">Ninguém contratado ainda.</p>
      ) : (
        <div className="mt-3 overflow-x-auto">
          <table className="w-full min-w-max text-sm">
            <thead>
              <tr className="text-left text-xs text-muted-foreground">
                <th className="sticky left-0 bg-card py-2 pr-3">Pessoa</th>
                {days.data!.map((d) => (
                  <th key={d.day_no} className="px-1 py-2 text-center">
                    D{d.day_no}
                    <span className="block font-normal">{dayLabel(d.starts_at)}</span>
                  </th>
                ))}
                <th className="px-2 py-2 text-center">Dias</th>
                <th className="px-2 py-2 text-center">Atrasos</th>
                <th className="px-2 py-2 text-center">Faltas</th>
                <th className="py-2 pl-2 text-right">A pagar</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {people.map((p) => (
                <tr key={p.booking_id}>
                  <td className="sticky left-0 bg-card py-2 pr-3">
                    <span className="block font-semibold">{p.name}</span>
                    <span className="text-xs text-muted-foreground">{p.role ?? "Equipe"}</span>
                  </td>
                  {p.days.map((d) => {
                    const st = DAY_STATE[d.state] ?? DAY_STATE["futuro"]!;
                    const title = `Dia ${d.day_no}: ${st.label}${d.checked_in_at ? ` · entrou ${fmtTime(d.checked_in_at)}` : ""}${d.late_minutes ? ` · ${d.late_minutes} min depois do horário` : ""}`;
                    return (
                      <td key={d.day_no} className="px-1 py-2 text-center">
                        <span
                          title={title}
                          aria-label={title}
                          className={cn(
                            "inline-flex min-w-11 flex-col rounded-md px-1 py-0.5 text-xs font-bold",
                            TONE[d.state],
                          )}
                        >
                          {st.short}
                          {d.checked_in_at && (
                            <span className="font-normal">{fmtTime(d.checked_in_at)}</span>
                          )}
                        </span>
                      </td>
                    );
                  })}
                  <td className="px-2 py-2 text-center font-semibold">
                    {p.worked}/{days.data!.length}
                  </td>
                  <td className="px-2 py-2 text-center">{p.late}</td>
                  <td className="px-2 py-2 text-center">{p.absent}</td>
                  <td className="py-2 pl-2 text-right font-semibold tabular-nums">
                    {brl(p.toPay)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="mt-3 text-xs text-muted-foreground">
        ✓ no horário · ⚠ atrasou (mais de 15 min) · ✗ faltou. O pagamento soma a diária de cada dia
        trabalhado e fica pronto quando o último dia fechar.
      </p>
    </section>
  );
}
