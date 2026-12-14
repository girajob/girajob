import { useEffect, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { CheckCircle2, Copy, ExternalLink, Loader2, QrCode } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { checkPix, type PixCharge } from "@/lib/mercadopago.functions";
import { brl } from "@/lib/format";

/**
 * Pix paid to GiraJob through Mercado Pago: shows the QR and the copia e cola, and checks every few seconds until
 * Mercado Pago confirms. `start` creates (or shows again) the Pix; `onPaid` refreshes the screen behind.
 */
export function PixPayDialog({ title, start, onPaid, onClose }: { title: string; start: () => Promise<PixCharge>; onPaid: () => void; onClose: () => void }) {
  const check = useServerFn(checkPix);
  const [charge, setCharge] = useState<PixCharge | null>(null);
  const [paid, setPaid] = useState(false);
  const [expired, setExpired] = useState(false);
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    start().then(setCharge, () => setCharge({ ok: false, reason: "erro", message: "Não foi possível gerar o Pix agora. Tente de novo em instantes." }));
  }, [start]);

  useEffect(() => {
    if (!charge?.ok || paid || expired) return;
    let stop = false;
    let timer: ReturnType<typeof setTimeout>;
    const tick = async () => {
      try {
        const r = await check({ data: { id: charge.id } });
        if (stop) return;
        if (r.status === "pago") { setPaid(true); onPaid(); return; }
        if (r.status === "expirado" || r.status === "falhou") { setExpired(true); return; }
      } catch { /* try again */ }
      timer = setTimeout(() => void tick(), 5000);
    };
    timer = setTimeout(() => void tick(), 4000);
    return () => { stop = true; clearTimeout(timer); };
  }, [charge, paid, expired, check, onPaid]);

  const copy = async (text: string) => {
    try { await navigator.clipboard.writeText(text); toast.success("Pix copia e cola copiado. Cole no app do seu banco."); }
    catch { toast.info(text); }
  };

  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="max-w-sm text-center">
        <DialogHeader>
          <DialogTitle>{paid ? "Pagamento confirmado ✓" : title}</DialogTitle>
          <DialogDescription>
            {paid ? "O Mercado Pago confirmou o seu Pix. Pode fechar esta janela."
              : charge?.ok ? "Escaneie o QR Code ou copie o código e pague no app do seu banco."
              : "Gerando o Pix…"}
          </DialogDescription>
        </DialogHeader>
        {paid ? (
          <CheckCircle2 className="mx-auto size-16 text-success" aria-hidden />
        ) : !charge ? (
          <Loader2 className="mx-auto size-10 animate-spin text-muted-foreground" aria-label="Gerando o Pix" />
        ) : !charge.ok ? (
          <p role="alert" className="rounded-xl bg-muted p-3 text-sm">{charge.message}</p>
        ) : expired ? (
          <p role="alert" className="rounded-xl bg-muted p-3 text-sm">Este Pix venceu. Feche e gere outro.</p>
        ) : (
          <div className="space-y-3">
            {charge.test && <p className="rounded-lg bg-cta-soft px-2 py-1 text-xs font-bold text-cta-ink">Modo de teste: não pague, o Mercado Pago aprova sozinho em instantes.</p>}
            {charge.qrBase64 ? (
              <img src={`data:image/png;base64,${charge.qrBase64}`} alt="QR Code do Pix" className="mx-auto size-52 rounded-xl border bg-white p-2" />
            ) : <QrCode className="mx-auto size-16 text-muted-foreground" aria-hidden />}
            <p className="text-3xl font-extrabold">{brl(charge.amount)}</p>
            {charge.qrCode && <Button variant="cta" className="w-full" onClick={() => void copy(charge.qrCode!)}><Copy /> Copiar Pix copia e cola</Button>}
            {charge.ticketUrl && (
              <a href={charge.ticketUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-sm font-semibold text-primary underline">
                Abrir no Mercado Pago <ExternalLink className="size-3.5" />
              </a>
            )}
            <p className="text-sm text-muted-foreground" role="status">
              <Loader2 className="mr-1.5 inline size-4 animate-spin align-[-3px]" aria-hidden />Esperando o pagamento… a confirmação é automática.
            </p>
          </div>
        )}
        <DialogFooter>
          <Button variant={paid ? "cta" : "ghost"} className="w-full" onClick={onClose}>{paid ? "Pronto" : "Fechar"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
