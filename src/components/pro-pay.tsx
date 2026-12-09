import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Field } from "@/components/gj";
import { errMsg } from "@/lib/format";
import { proPayLabel } from "@/lib/payments";
import { uploadPaymentFile } from "@/lib/payment-files";
import { DISPUTE_LABEL, FilePick, PaymentThreadDialog } from "@/components/payment-thread";
import { cn } from "@/lib/utils";

export type MyPay = {
  booking_id: string; payment_id: string | null; status: string; paid_method: string | null;
  paid_at: string | null; payer: string; not_received_at: string | null; dispute_status?: string | null;
};

/** The pay line of one job in the professional's agenda, with "Não recebi" when the company marked it as paid. */
export function ProPay({ pay, jobTitle }: { pay: MyPay; jobTitle: string }) {
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [thread, setThread] = useState(false);
  const paid = pay.status === "paid";
  const byCompany = paid && pay.paid_method !== "girajob";

  async function report() {
    if (!pay.payment_id) return;
    setBusy(true);
    const trimmed = note.trim();
    let path: string | null = null;
    try { path = file ? await uploadPaymentFile(pay.payment_id, file) : null; } catch (e) { setBusy(false); toast.error(errMsg(e)); return; }
    const { error } = await supabase.rpc("report_payment_not_received", { _payment: pay.payment_id, ...(trimmed ? { _note: trimmed } : {}), ...(path ? { _file: path } : {}) });
    setBusy(false);
    if (error) { toast.error(errMsg(error)); return; }
    setFile(null);
    toast.success("Avisamos a empresa e a GiraJob");
    setOpen(false);
    qc.invalidateQueries({ queryKey: ["my-booking-payments"] });
  }

  return (
    <div className="mt-3 flex flex-wrap items-center gap-2 border-t pt-3 text-sm">
      <span className={cn("rounded-md px-2 py-0.5 font-bold", paid ? "bg-success-soft text-success" : "bg-cta-soft text-cta-ink")}>
        {proPayLabel(pay)}
      </span>
      {pay.dispute_status && pay.payment_id && (
        <Button size="sm" variant={pay.dispute_status === "respondida" ? "cta" : "outline"} onClick={() => setThread(true)}>
          {pay.dispute_status === "respondida" ? "A empresa respondeu: ver comprovante" : `Conversa: ${DISPUTE_LABEL[pay.dispute_status] ?? ""}`}
        </Button>
      )}
      {!pay.dispute_status && byCompany && pay.not_received_at && <span className="font-semibold text-destructive">Você avisou que não recebeu</span>}
      {byCompany && !pay.not_received_at && (!pay.dispute_status || pay.dispute_status === "resolvida") && pay.payment_id && (
        <Button size="sm" variant="outline" onClick={() => { setNote(""); setOpen(true); }}>Não recebi</Button>
      )}
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Não recebeu este pagamento?</DialogTitle>
            <DialogDescription>A empresa marcou a diária do {jobTitle} como paga. Vamos avisar a empresa e a equipe GiraJob.</DialogDescription>
          </DialogHeader>
          <Field label="Quer contar o que aconteceu? (opcional)">
            <Input value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} placeholder="Ex.: o Pix não caiu na minha conta" />
          </Field>
          <FilePick file={file} onFile={setFile} />
          <p className="text-xs text-muted-foreground">Um print do extrato ajuda a resolver mais rápido. Só a empresa e a GiraJob veem o anexo.</p>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)} disabled={busy}>Cancelar</Button>
            <Button variant="cta" onClick={report} disabled={busy}>{busy ? "Enviando…" : "Avisar que não recebi"}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      {thread && pay.payment_id && <PaymentThreadDialog paymentId={pay.payment_id} onClose={() => setThread(false)} />}
    </div>
  );
}
