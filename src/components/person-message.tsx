import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { MapPin, MessageSquare, Send, ShieldCheck } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { errMsg, fmtTime } from "@/lib/format";
import { PLACES } from "@/lib/recados";
import { cn } from "@/lib/utils";

export type RecadoTarget = { bookingId: string; name: string | null; role: string | null; startsAt?: string | null; avatar?: string | null };

/** "Enviar recado" to one hired person (send_person_message; needs the 'mensagens' permission, area managers only their area). */
export function PersonMessageButton({ target, className, size = "sm" }: { target: RecadoTarget; className?: string; size?: "sm" | "default" }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button variant="outline" size={size} className={className} onClick={() => setOpen(true)}><MessageSquare /> Enviar recado</Button>
      {open && <PersonMessageDialog target={target} onClose={() => setOpen(false)} />}
    </>
  );
}

export function PersonMessageDialog({ target, onClose }: { target: RecadoTarget; onClose: () => void }) {
  const qc = useQueryClient();
  const [urgent, setUrgent] = useState(false);
  const [place, setPlace] = useState<string | null>(null);
  const [other, setOther] = useState("");
  const [body, setBody] = useState("");
  const [busy, setBusy] = useState(false);
  const typed = place === "__outro" ? other.trim() : place;
  const first = (target.name ?? "Profissional").split(" ")[0] ?? "Profissional";

  async function send() {
    setBusy(true);
    const { error } = await supabase.rpc("send_person_message", { _booking: target.bookingId, _body: body.trim(), _priority: urgent ? "urgente" : "normal", _place: typed ?? "" });
    setBusy(false);
    if (error) { toast.error(errMsg(error)); return; }
    toast.success(urgent ? `Recado urgente enviado para ${first}` : `Recado enviado para ${first}`);
    void qc.invalidateQueries({ queryKey: ["job-messages"] });
    onClose();
  }

  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Enviar recado</DialogTitle>
          <DialogDescription className="sr-only">Recado para {target.name}</DialogDescription>
        </DialogHeader>
        <div className="flex items-center gap-3 rounded-2xl border bg-muted/40 p-3">
          <span className="grid size-12 shrink-0 place-items-center rounded-full bg-primary-soft text-lg font-extrabold text-primary">{first.charAt(0).toUpperCase()}</span>
          <div className="min-w-0 text-sm">
            <p className="truncate font-bold">{target.name ?? "Profissional"}</p>
            <p className="text-muted-foreground">{target.role ?? "Profissional"}{target.startsAt ? ` · chegada ${fmtTime(target.startsAt)}` : ""}</p>
          </div>
        </div>
        <p className="flex items-center gap-1.5 text-xs text-muted-foreground"><ShieldCheck className="size-4 text-success" /> O telefone fica protegido. O GiraJob entrega o recado.</p>

        <div className="space-y-1.5">
          <p className="text-sm font-semibold">Prioridade</p>
          <div className="grid grid-cols-2 gap-2">
            {[false, true].map((u) => (
              <button key={String(u)} type="button" onClick={() => setUrgent(u)}
                className={cn("rounded-xl border-2 px-3 py-2 text-sm font-bold", urgent === u ? (u ? "border-destructive bg-destructive/10 text-destructive" : "border-primary bg-primary-soft/50") : "border-border")}>
                {u ? "Urgente" : "Normal"}
              </button>
            ))}
          </div>
        </div>

        <div className="space-y-1.5">
          <p className="flex items-center gap-1 text-sm font-semibold"><MapPin className="size-4" /> Onde a pessoa deve ir</p>
          <div className="flex flex-wrap gap-2">
            {[null, ...PLACES, "__outro"].map((p) => (
              <button key={p ?? "nenhum"} type="button" onClick={() => setPlace(p)}
                className={cn("rounded-full border px-3 py-1.5 text-sm font-semibold", place === p ? "border-primary bg-primary text-primary-foreground" : "bg-card")}>
                {p === null ? "Nenhum" : p === "__outro" ? "Outro…" : p}
              </button>
            ))}
          </div>
          {place === "__outro" && <Input autoFocus maxLength={60} value={other} onChange={(e) => setOther(e.target.value)} placeholder="Ex.: Portão B, atrás do palco" />}
        </div>

        <label className="block space-y-1 text-sm font-semibold">Recado
          <Textarea rows={3} maxLength={500} value={body} onChange={(e) => setBody(e.target.value)} placeholder={urgent ? "Ex.: Precisamos de você agora para cobrir o caixa 2." : "Ex.: Amanhã a entrada da equipe é pelo portão lateral."} />
        </label>
        <p className="text-xs text-muted-foreground">O recado chega com o seu nome e o nome da empresa.</p>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose} disabled={busy}>Cancelar</Button>
          <Button variant={urgent ? "destructive" : "cta"} disabled={busy || body.trim().length < 2 || (place === "__outro" && !other.trim())} onClick={() => void send()}>
            <Send /> {urgent ? "Enviar recado urgente" : "Enviar recado"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
