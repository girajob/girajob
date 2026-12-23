import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, BellRing, MapPin, MessageSquare } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { errMsg, fmtTime } from "@/lib/format";
import { recadoCounts, recadoState, RESPONSE_LABEL, type RecadoResponse, type RecadoState } from "@/lib/recados";
import { cn } from "@/lib/utils";

const TONE: Record<RecadoState["tone"], string> = {
  ok: "bg-success/15 text-success",
  bad: "bg-destructive/10 text-destructive",
  read: "bg-primary-soft text-primary",
  wait: "bg-muted text-muted-foreground",
  alert: "bg-destructive text-destructive-foreground",
};

type Row = {
  id: string; kind: string; team_message_id: string | null; full_name: string | null; role_label: string | null; priority: string; place: string | null;
  body: string; sender_name: string | null; created_at: string; read_at: string | null; response: string | null; response_note: string | null;
  responded_at: string | null; arrived_at: string | null; checked_in_at: string | null; checked_out_at: string | null; silent_minutes: number;
};

/** Recados of an event with read/answer per person (job_messages_board), refreshed every 10 s. */
export function JobMessages({ jobId }: { jobId: string }) {
  const qc = useQueryClient();
  const [now, setNow] = useState(() => new Date());
  const q = useQuery({
    queryKey: ["job-messages", jobId],
    refetchInterval: 10_000,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("job_messages_board", { _job: jobId });
      if (error) throw error;
      setNow(new Date());
      return (data ?? []) as Row[];
    },
  });
  const rows = q.data ?? [];
  const silentAfter = rows[0]?.silent_minutes ?? 5;
  // one card per recado to a person; team messages grouped by their sending
  const groups = useMemo(() => {
    const out: { key: string; team: boolean; rows: Row[] }[] = [];
    const byTeam = new Map<string, Row[]>();
    for (const r of rows) {
      if (r.team_message_id) {
        if (!byTeam.has(r.team_message_id)) { byTeam.set(r.team_message_id, []); out.push({ key: r.team_message_id, team: true, rows: byTeam.get(r.team_message_id)! }); }
        byTeam.get(r.team_message_id)!.push(r);
      } else out.push({ key: r.id, team: false, rows: [r] });
    }
    return out;
  }, [rows]);

  async function remind(team: string | null, message: string | null) {
    const { data, error } = await supabase.rpc("remind_unread_messages", { _job: jobId, ...(team ? { _team_message: team } : {}), ...(message ? { _message: message } : {}) });
    if (error) { toast.error(errMsg(error)); return; }
    toast.success(data ? `Lembrete enviado para ${data} ${data === 1 ? "pessoa" : "pessoas"}` : "Ninguém para lembrar agora (lembrete no máximo a cada 10 minutos)");
    void qc.invalidateQueries({ queryKey: ["job-messages", jobId] });
  }

  if (q.isLoading) return null;
  if (!rows.length) return <p className="rounded-2xl border bg-card p-4 text-sm text-muted-foreground">Nenhuma mensagem enviada neste evento. Use “Mensagem para a equipe” no topo da página para falar com todos, com um setor ou com pessoas escolhidas.</p>;
  const c = recadoCounts(rows);

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-4 gap-2 text-center">
        {([["Enviados", c.sent], ["Lidos", c.read], ["Vão / cientes", c.going], ["Não conseguem", c.cant]] as const).map(([label, n]) => (
          <div key={label} className="rounded-xl bg-muted p-2"><p className="text-xl font-extrabold tabular-nums">{n}</p><p className="text-[11px] leading-tight text-muted-foreground">{label}</p></div>
        ))}
      </div>
      {groups.map((g) => {
        const first = g.rows[0]!;
        const unread = g.rows.filter((r) => !r.read_at).length;
        return (
          <div key={g.key} className={cn("space-y-2 rounded-2xl border bg-card p-3", first.priority === "urgente" && "border-destructive/50")}>
            <div className="flex flex-wrap items-start justify-between gap-2 text-sm">
              <div className="min-w-0">
                <p className="text-xs font-bold uppercase tracking-wide text-muted-foreground">
                  {first.priority === "urgente" ? "Urgente · " : ""}{g.team && (first.kind !== "pessoa" || g.rows.length > 1) ? `${first.kind === "pessoa" ? "Recado" : "Mensagem para a equipe"} · ${g.rows.length} ${g.rows.length === 1 ? "pessoa" : "pessoas"}` : "Recado"}
                  {" · "}{fmtTime(first.created_at)}{first.sender_name ? ` · ${first.sender_name.split(" · ")[0]}` : ""}
                </p>
                {first.place && <p className="flex items-center gap-1 font-semibold"><MapPin className="size-4" /> {first.place}</p>}
                <p className="whitespace-pre-line">{first.body}</p>
              </div>
              {unread > 0 && <Button size="sm" variant="outline" onClick={() => void remind(g.team ? g.key : null, g.team ? null : first.id)}><BellRing /> Lembrar quem não leu ({unread})</Button>}
            </div>
            <ul className="divide-y">
              {g.rows.map((r) => {
                const st = recadoState(r, now, silentAfter);
                return (
                  <li key={r.id} className="flex flex-wrap items-center gap-2 py-2 text-sm">
                    <span className="min-w-0 flex-1"><strong>{r.full_name ?? "Profissional"}</strong>{r.role_label ? <span className="text-muted-foreground"> · {r.role_label}</span> : null}
                      <span className="block text-xs text-muted-foreground">
                        Enviado {fmtTime(r.created_at)}{r.read_at ? ` · lido ${fmtTime(r.read_at)}` : ""}{r.responded_at ? ` · respondeu ${fmtTime(r.responded_at)}` : ""}
                      </span>
                      {r.response && <span className="block text-xs font-semibold">“{RESPONSE_LABEL[r.response as RecadoResponse] ?? "Respondeu"}{r.response_note ? `: ${r.response_note}` : ""}”</span>}
                      {st.tone === "alert" && (
                        <span className="mt-1 flex items-center gap-1 text-xs font-semibold text-destructive"><AlertTriangle className="size-3.5" />
                          Último registro: {r.checked_out_at ? `saiu às ${fmtTime(r.checked_out_at)}` : r.checked_in_at ? `entrou às ${fmtTime(r.checked_in_at)}` : r.arrived_at ? `chegou à porta às ${fmtTime(r.arrived_at)}` : "ainda não chegou"}
                        </span>
                      )}
                    </span>
                    <span className={cn("rounded-md px-2 py-0.5 text-[11px] font-extrabold tracking-wide", TONE[st.tone])}>{st.label}</span>
                  </li>
                );
              })}
            </ul>
          </div>
        );
      })}
    </div>
  );
}

/** Small header for the job page section. */
export function JobMessagesTitle() {
  return <h2 className="flex items-center gap-2 text-lg font-extrabold"><MessageSquare className="size-5 text-primary" /> Recados</h2>;
}
