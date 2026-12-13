import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { errMsg, fmtShift } from "@/lib/format";

/** "Não vou poder ir" for a hired worker until the start (decline_presence): the reserve is called right away. */
export function CannotGoButton({ booking }: { booking: { id: string; starts_at: string; ends_at: string; title: string } }) {
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const hours = (new Date(booking.starts_at).getTime() - Date.now()) / 3600_000;
  if (hours <= 0) return null;
  async function go() {
    setBusy(true);
    const { error } = await supabase.rpc("decline_presence", { _booking: booking.id });
    setBusy(false);
    if (error) { toast.error(errMsg(error)); return; }
    setOpen(false);
    toast.success("Tudo bem, avisamos a empresa e chamamos outra pessoa.");
    await qc.invalidateQueries({ queryKey: ["my-bookings"] });
  }
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className="mt-2 text-sm font-semibold text-destructive underline-offset-2 hover:underline">Não vou poder ir</button>
      <AlertDialog open={open} onOpenChange={(o) => !busy && setOpen(o)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Não vai poder ir?</AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div className="space-y-2 text-sm">
                <p><strong>{booking.title}</strong> · {fmtShift(booking.starts_at, booking.ends_at)}</p>
                <p>A vaga volta para a empresa e a próxima pessoa da reserva é chamada na hora.</p>
                {hours < 24 && <p className="font-semibold text-destructive">Faltam menos de 24 horas: isso fica no seu histórico como desistência em cima da hora.</p>}
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={busy}>Voltar, eu vou</AlertDialogCancel>
            <Button variant="destructive" disabled={busy} onClick={() => void go()}>{busy ? "Avisando…" : "Não vou poder ir"}</Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
