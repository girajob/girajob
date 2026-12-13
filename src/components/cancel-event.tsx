import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { CalendarX2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { errMsg, fmtShift } from "@/lib/format";
import { cn } from "@/lib/utils";

const REASONS = ["O evento foi adiado", "O evento foi cancelado pelo organizador", "Chuva ou problema no local", "Mudança de equipe"];

/** Before the start: cancel the event with a reason; hired people, applicants and the reserve are told. */
export function CancelEventButton({ job }: { job: { id: string; title: string; starts_at: string; ends_at: string }; }) {
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  async function confirm() {
    setBusy(true);
    const { data, error } = await supabase.rpc("cancel_job", { _job: job.id, _reason: reason.trim() });
    setBusy(false);
    if (error) { toast.error(errMsg(error)); return; }
    const r = data as unknown as { hired: number; applicants: number };
    toast.success("Evento cancelado", { description: `${r.hired} ${r.hired === 1 ? "contratado avisado" : "contratados avisados"} e ${r.applicants} ${r.applicants === 1 ? "candidato" : "candidatos"}.` });
    for (const k of [["job", job.id], ["job-pipeline", job.id], ["company-jobs"]]) void qc.invalidateQueries({ queryKey: k });
    setOpen(false);
  }
  return (
    <>
      <Button variant="destructive" onClick={() => setOpen(true)}><CalendarX2 /> Cancelar evento</Button>
      <Dialog open={open} onOpenChange={(o) => { if (!busy) setOpen(o); }}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Cancelar o evento?</DialogTitle>
            <DialogDescription asChild>
              <div className="space-y-2 text-sm">
                <p><strong>{job.title}</strong> · {fmtShift(job.starts_at, job.ends_at)}</p>
                <ul className="list-disc space-y-1 pl-5">
                  <li>Todos os contratados recebem o aviso <strong>com o motivo</strong>, e isso não conta contra eles.</li>
                  <li>Os candidatos e a reserva também são avisados.</li>
                  <li><strong>Não dá para desfazer.</strong> Se o evento for remarcado, use Duplicar.</li>
                </ul>
              </div>
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            <p className="text-sm font-semibold">Motivo <span className="font-normal text-muted-foreground">(a equipe vai ler)</span></p>
            <div className="flex flex-wrap gap-1.5">
              {REASONS.map((r) => (
                <button key={r} type="button" onClick={() => setReason(r)}
                  className={cn("rounded-full border px-2.5 py-1 text-xs font-semibold", reason.trim() === r ? "border-primary bg-primary text-primary-foreground" : "bg-background")}>{r}</button>
              ))}
            </div>
            <Textarea rows={2} maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} aria-label="Motivo do cancelamento" placeholder="Toque num motivo acima ou escreva" />
          </div>
          <DialogFooter>
            <Button variant="ghost" disabled={busy} onClick={() => setOpen(false)}>Voltar</Button>
            <Button variant="destructive" disabled={busy || reason.trim().length < 3} onClick={() => void confirm()}>{busy ? "Cancelando…" : "Sim, cancelar evento"}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
