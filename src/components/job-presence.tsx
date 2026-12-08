import { useQuery } from "@tanstack/react-query";
import { CheckCircle2, Clock, ListOrdered, XCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { jobConfirmationsQuery } from "@/lib/presence-queries";
import { queueOrder, WAITLIST_STATUS_LABEL, type QueueRow } from "@/lib/presence";
import { fmtTime } from "@/lib/format";

/** Company board: who confirmed, who still has to answer and who declined, per role. */
export function ConfirmationsBoard({ jobId }: { jobId: string }) {
  const q = useQuery(jobConfirmationsQuery(jobId));
  if (q.isLoading || q.isError || !q.data?.length) return null;
  return (
    <section aria-labelledby="confirmacoes-titulo" className="rounded-2xl border bg-card p-4 shadow-card">
      <h2 id="confirmacoes-titulo" className="mb-1 text-lg font-extrabold">Confirmações</h2>
      <p className="mb-3 text-sm text-muted-foreground">24 horas antes do início, cada contratado é chamado a confirmar a presença.</p>
      <div className="divide-y">
        {q.data.map((r) => (
          <div key={r.job_role_id ?? "sem-cargo"} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 py-2.5">
            <span className="truncate font-semibold">{r.role_label ?? "Equipe do evento"}</span>
            <div className="flex flex-wrap justify-end gap-1.5 text-xs font-bold">
              <span className="flex items-center gap-1 rounded-full bg-primary-soft px-2 py-1 text-primary"><CheckCircle2 className="size-3.5" />{r.confirmed} {Number(r.confirmed) === 1 ? "confirmado" : "confirmados"}</span>
              <span className="flex items-center gap-1 rounded-full bg-cta-soft px-2 py-1 text-cta-ink"><Clock className="size-3.5" />{Number(r.awaiting) + Number(r.not_asked)} aguardando</span>
              <span className="flex items-center gap-1 rounded-full bg-muted px-2 py-1 text-muted-foreground"><XCircle className="size-3.5" />{r.declined} {Number(r.declined) === 1 ? "recusou" : "recusaram"}</span>
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}

/** Reserve queue of one role: place of each person and who was called. */
export function WaitlistPanel({ rows, names, canCall, busy, onCall, onRemove }: {
  rows: QueueRow[]; names: Record<string, string>; canCall: boolean; busy: boolean; onCall: () => void; onRemove: (id: string) => void;
}) {
  const queue = queueOrder(rows);
  const past = rows.filter((r) => r.status === "aceitou" || r.status === "expirou");
  if (!queue.length && !past.length) return null;
  return (
    <section aria-labelledby="reserva-titulo" className="mb-4 rounded-2xl border bg-card p-4 shadow-card">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <h3 id="reserva-titulo" className="flex items-center gap-2 font-extrabold"><ListOrdered className="size-4 text-primary" /> Lista de reserva</h3>
        {canCall && queue.some((r) => r.status === "aguardando") && <Button size="sm" variant="outline" disabled={busy} onClick={onCall}>Chamar o próximo</Button>}
      </div>
      {!queue.length ? <p className="text-sm text-muted-foreground">Ninguém na fila agora.</p> : (
        <ol className="divide-y">
          {queue.map((r) => (
            <li key={r.id} className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 py-2">
              <span className="flex size-7 items-center justify-center rounded-full bg-primary-soft text-sm font-extrabold text-primary">{r.place}</span>
              <span className="min-w-0">
                <span className="block truncate font-semibold">{names[r.application_id] ?? "Profissional"}</span>
                <span className={`text-xs font-bold ${r.status === "chamado" ? "text-cta-ink" : "text-muted-foreground"}`}>
                  {r.status === "chamado" ? `Chamado${r.expires_at ? ` · responde até ${fmtTime(r.expires_at)}` : ""}` : "Aguardando"}
                </span>
              </span>
              <Button size="sm" variant="ghost" disabled={busy} onClick={() => onRemove(r.id)}>Tirar da fila</Button>
            </li>
          ))}
        </ol>
      )}
      {!!past.length && (
        <p className="mt-2 text-xs text-muted-foreground">
          {past.map((r) => `${names[r.application_id] ?? "Profissional"}: ${WAITLIST_STATUS_LABEL[r.status]?.toLowerCase()}`).join(" · ")}
        </p>
      )}
    </section>
  );
}
