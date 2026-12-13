import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Heart, ShieldAlert, Clock } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { EmptyState, Spinner } from "@/components/gj";
import { errMsg, fmtDate } from "@/lib/format";
import { cn } from "@/lib/utils";
import { DECISION_LABEL, incidentNext, INCIDENT_STATUS_LABEL, replyLeft } from "@/lib/incidents";

export const myIncidentsQuery = {
  queryKey: ["my-incidents"],
  queryFn: async () => {
    const { data, error } = await supabase.rpc("my_incidents");
    if (error) throw error;
    return data;
  },
};

/** Company → about a professional (check-in screen); professional → about the company (agenda). */
export function IncidentDialog({ bookingId, about, onClose }: { bookingId: string; about: string; onClose: () => void }) {
  const qc = useQueryClient();
  const [kind, setKind] = useState<"ocorrencia" | "elogio">("ocorrencia");
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  async function send() {
    setBusy(true);
    const { error } = await supabase.rpc("open_incident", { _booking: bookingId, _kind: kind, _report: text });
    setBusy(false);
    if (error) { toast.error(errMsg(error)); return; }
    toast.success(kind === "elogio" ? "Elogio enviado" : "Ocorrência registrada. O outro lado tem 48 h para responder.");
    qc.invalidateQueries({ queryKey: ["my-incidents"] });
    onClose();
  }
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Registrar sobre {about}</DialogTitle>
          <DialogDescription>A equipe GiraJob lê tudo. Numa ocorrência, o outro lado é avisado e pode contar a versão dele.</DialogDescription>
        </DialogHeader>
        <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Tipo">
          {([["ocorrencia", "Ocorrência", ShieldAlert], ["elogio", "Elogio", Heart]] as const).map(([k, label, Icon]) => (
            <button key={k} type="button" role="radio" aria-checked={kind === k} onClick={() => setKind(k)}
              className={cn("flex min-h-12 items-center justify-center gap-2 rounded-xl border-2 font-semibold", kind === k ? (k === "elogio" ? "border-success bg-success-soft text-success" : "border-destructive bg-destructive-soft text-destructive") : "border-border")}>
              <Icon className="size-4" />{label}
            </button>
          ))}
        </div>
        <Textarea value={text} onChange={(e) => setText(e.target.value)} maxLength={2000} rows={5} aria-label="O que aconteceu"
          placeholder={kind === "elogio" ? "O que a pessoa fez de bom?" : "Conte o que aconteceu, com horário se souber. Ex.: saiu às 22h sem avisar."} />
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>Cancelar</Button>
          <Button variant={kind === "elogio" ? "default" : "destructive"} disabled={busy || text.trim().length < 5} onClick={send}>{busy ? "Enviando…" : kind === "elogio" ? "Enviar elogio" : "Registrar ocorrência"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** The list each side sees, with the answer box for reports about them. */
export function IncidentList() {
  const qc = useQueryClient();
  const q = useQuery(myIncidentsQuery);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);
  if (q.isLoading) return <Spinner />;
  if (q.isError) return <p role="alert" className="text-sm text-destructive">Não foi possível carregar agora.</p>;
  const rows = q.data ?? [];
  if (!rows.length) return <EmptyState icon={ShieldAlert} title="Nada registrado" text="Ocorrências e elogios dos seus eventos aparecem aqui." />;

  async function reply(id: string) {
    setBusy(id);
    const { error } = await supabase.rpc("reply_incident", { _incident: id, _reply: drafts[id] ?? "" });
    setBusy(null);
    if (error) { toast.error(errMsg(error)); return; }
    toast.success("Resposta enviada para a equipe GiraJob");
    qc.invalidateQueries({ queryKey: ["my-incidents"] });
  }

  return (
    <ul className="space-y-3">
      {rows.map((r) => {
        const praise = r.kind === "elogio";
        const left = r.can_reply ? replyLeft(r.reply_deadline) : null;
        return (
          <li key={r.id} className={cn("rounded-2xl border bg-card p-4 shadow-card", r.can_reply && "border-warning")}>
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <div className="font-bold">{r.job_title} · {fmtDate(r.starts_at)}</div>
                <div className="text-sm text-muted-foreground">{r.mine ? `Você registrou sobre ${r.other_name}` : `${r.other_name} registrou sobre você`}</div>
              </div>
              <span className={cn("rounded-md px-2 py-0.5 text-xs font-extrabold uppercase tracking-wide",
                praise ? "bg-success-soft text-success" : r.status === "resolvida" ? "bg-muted text-foreground" : "bg-warning-soft text-cta-ink")}>
                {praise ? "Elogio" : r.status === "resolvida" ? DECISION_LABEL[r.decision ?? ""] ?? "Decidida" : INCIDENT_STATUS_LABEL[r.status] ?? r.status}
              </span>
            </div>
            <p className="mt-2 whitespace-pre-line text-sm">{r.report}</p>
            {r.reply && <p className="mt-2 rounded-xl bg-muted p-3 text-sm"><strong>{r.mine ? `Resposta de ${r.other_name}:` : "Sua resposta:"}</strong> {r.reply}</p>}
            {incidentNext(r) && <p className="mt-2 flex items-start gap-1.5 text-sm font-semibold text-muted-foreground"><Clock className="mt-0.5 size-4 shrink-0" aria-hidden /> {incidentNext(r)}</p>}
            {r.status === "resolvida" && !praise && (
              <p className="mt-2 text-sm text-muted-foreground">Decisão da GiraJob: {DECISION_LABEL[r.decision ?? ""] ?? "—"}{r.suspend_days ? ` (${r.suspend_days} dias)` : ""}{r.decision_note ? `. ${r.decision_note}` : ""}</p>
            )}
            {r.can_reply && (
              <div className="mt-3 space-y-2">
                <label className="text-sm font-semibold" htmlFor={`reply-${r.id}`}>Conte o seu lado {left ? <span className="font-normal text-muted-foreground">· {left}</span> : null}</label>
                <Textarea id={`reply-${r.id}`} rows={3} maxLength={2000} value={drafts[r.id] ?? ""} onChange={(e) => setDrafts({ ...drafts, [r.id]: e.target.value })} />
                <Button disabled={busy === r.id || (drafts[r.id] ?? "").trim().length < 5} onClick={() => void reply(r.id)}>Enviar resposta</Button>
              </div>
            )}
          </li>
        );
      })}
    </ul>
  );
}
