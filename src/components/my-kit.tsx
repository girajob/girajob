import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Package } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { errMsg } from "@/lib/format";

const money = (n: number | null) =>
  `R$ ${Number(n ?? 0)
    .toFixed(2)
    .replace(".", ",")}`;

export function useMyKitPending() {
  return useQuery({
    queryKey: ["my-kit-pending"],
    refetchInterval: 60_000,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("my_kit_pending");
      if (error) return new Map<string, number>();
      return new Map((data ?? []).map((r) => [r.booking_id, r.items]));
    },
  });
}

/** Worker: "Confirme o kit que você recebeu" on the agenda card. */
export function MyKitButton({ bookingId, pending }: { bookingId: string; pending: number }) {
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const items = useQuery({
    queryKey: ["my-kit", bookingId],
    enabled: open,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("my_kit", { _booking: bookingId });
      if (error) throw error;
      return data ?? [];
    },
  });
  async function confirm() {
    setBusy(true);
    const { error } = await supabase.rpc("confirm_kit", { _booking: bookingId });
    setBusy(false);
    if (error) {
      toast.error(errMsg(error));
      return;
    }
    toast.success("Recebimento confirmado");
    void qc.invalidateQueries({ queryKey: ["my-kit-pending"] });
    setOpen(false);
  }
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="mt-2 inline-flex items-center gap-1.5 rounded-lg bg-cta-soft px-2 py-1 text-sm font-bold text-cta-ink"
      >
        <Package className="size-4" /> Kit: confirme o que recebeu ({pending})
      </button>
      <Dialog
        open={open}
        onOpenChange={(o) => {
          if (!busy) setOpen(o);
        }}
      >
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>Você recebeu</DialogTitle>
            <DialogDescription>
              Confira com o que está na sua mão. Se algo estiver diferente, fale com a portaria
              antes de confirmar.
            </DialogDescription>
          </DialogHeader>
          <ul className="divide-y rounded-xl border">
            {(items.data ?? [])
              .filter((i) => !i.returned_at)
              .map((i) => (
                <li key={i.item_id} className="flex justify-between gap-2 p-3 text-sm">
                  <span className="font-semibold">
                    {i.label}
                    {i.note ? ` · nº ${i.note}` : ""}
                  </span>
                  <span className="tabular-nums">
                    {i.kind === "valor" ? money(i.amount) : i.received_at ? "confirmado ✓" : ""}
                  </span>
                </li>
              ))}
          </ul>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setOpen(false)} disabled={busy}>
              Depois
            </Button>
            <Button variant="cta" onClick={() => void confirm()} disabled={busy || items.isLoading}>
              {busy ? "Confirmando…" : "Recebi"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
