import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { errMsg } from "@/lib/format";
import { EXIT_CHOICES, exitReady, type ExitChoice } from "@/lib/early-exit";
import { cn } from "@/lib/utils";

/** Exit of someone already inside: normal end of shift, or one of the three early exits (with or without pay). */
/** Only for the isolated cases: the normal exit stays one tap ("Saída"). */
export function ExitDialog({ bookingId, name, jobId, alreadyOut = false, onClose }: { bookingId: string; name: string; jobId: string; alreadyOut?: boolean; onClose: () => void }) {
  const qc = useQueryClient();
  const [choice, setChoice] = useState<ExitChoice | null>(null);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  // Already out: the normal exit is offered too, to undo a mistake.
  const options = alreadyOut ? EXIT_CHOICES.map((c) => (c.id === "turno" ? { ...c, title: "Saída normal (corrigir)", text: "Volta a ser uma saída normal. Recebe a diária." } : c)) : EXIT_CHOICES.filter((c) => c.id !== "turno");
  const first = name.split(" ")[0] ?? name;

  async function save() {
    if (!choice || !exitReady(choice, note)) return;
    setBusy(true);
    const { error } = await supabase.rpc("end_work_early", { _booking: bookingId, _outcome: choice, ...(note.trim() && choice !== "turno" ? { _note: note.trim() } : {}) });
    setBusy(false);
    if (error) { toast.error(errMsg(error)); return; }
    const c = EXIT_CHOICES.find((x) => x.id === choice)!;
    toast.success(`${first}: ${c.id === "turno" ? "saída normal" : c.title.toLowerCase()}${c.pays ? "" : ". Não entra na lista de pagamento"}`);
    for (const k of [["job-checkin-board", jobId], ["portaria-board", jobId], ["job-pipeline", jobId], ["job-exit-outcomes", jobId], ["job-leave-requests", jobId]]) void qc.invalidateQueries({ queryKey: k });
    onClose();
  }

  return (
    <Dialog open onOpenChange={(o) => { if (!o && !busy) onClose(); }}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>{alreadyOut ? `Saída de ${first}` : `Saída antes do fim: ${first}`}</DialogTitle>
          <DialogDescription>{alreadyOut ? "Diga como foi ou corrija: dá para mudar enquanto o pagamento não foi feito. " : "Só para casos isolados. "}A pessoa é avisada.</DialogDescription>
        </DialogHeader>
        <div role="radiogroup" aria-label="Como foi a saída" className="space-y-2">
          {options.map((c) => (
            <button key={c.id} type="button" role="radio" aria-checked={choice === c.id} onClick={() => setChoice(c.id)}
              className={cn("w-full rounded-xl border-2 p-3 text-left", choice === c.id ? "border-primary bg-primary-soft/40" : "border-border")}>
              <span className="flex items-center justify-between gap-2">
                <span className="font-bold">{c.title}</span>
                <span className={cn("shrink-0 whitespace-nowrap rounded-md px-1.5 py-0.5 text-[11px] font-bold", c.pays ? "bg-success-soft text-success" : "bg-destructive/10 text-destructive")}>{c.pays ? "Paga a diária" : "Sem pagamento"}</span>
              </span>
              <span className="mt-0.5 block text-sm text-muted-foreground">{c.text}</span>
            </button>
          ))}
        </div>
        {choice && choice !== "turno" && (
          <label className="space-y-1 text-sm font-semibold">Motivo {choice === "dispensado_sem_pagamento" ? "" : <span className="font-normal text-muted-foreground">(opcional)</span>}
            <Textarea rows={2} maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Ex.: passou mal e foi embora às 21h" />
          </label>
        )}
        <DialogFooter>
          <Button variant="ghost" disabled={busy} onClick={onClose}>Voltar</Button>
          <Button variant="cta" disabled={busy || !exitReady(choice, note)} onClick={() => void save()}>{busy ? "Registrando…" : "Confirmar"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
