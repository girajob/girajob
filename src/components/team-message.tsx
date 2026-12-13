import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Megaphone, Send } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { errMsg, fmtDate, fmtTime } from "@/lib/format";

type Target = "todos" | "nao_entraram" | "no_evento" | "trabalhou";
const TARGETS: { value: Target; label: string; during: boolean; after: boolean }[] = [
  { value: "todos", label: "Todos os contratados", during: true, after: true },
  { value: "nao_entraram", label: "Quem ainda não chegou", during: true, after: false },
  { value: "no_evento", label: "Quem está no evento", during: true, after: false },
  { value: "trabalhou", label: "Quem trabalhou", during: true, after: true },
];
const TEMPLATES = [
  "O evento vai começar mais cedo. Por favor, estejam na portaria às ",
  "Lembrete: tragam documento com foto e cheguem com 30 minutos de antecedência.",
  "Mudança de local de entrada: usem o portão ",
  "Obrigado pelo trabalho de hoje! O pagamento sai até ",
];

/** Company: one message to the people hired for this event (push in the app). */
/** After the end only "Todos" and "Quem trabalhou" make sense (the button stays up to 24 h after the end). */
export function TeamMessageButton({ jobId, endsAt, className }: { jobId: string; endsAt?: string | undefined; className?: string }) {
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const ended = !!endsAt && new Date(endsAt).getTime() <= Date.now();
  const [target, setTarget] = useState<Target>(ended ? "trabalhou" : "todos");
  const shown = TARGETS.filter((t) => (ended ? t.after : t.during));
  const [busy, setBusy] = useState(false);
  const history = useQuery({
    queryKey: ["job-team-messages", jobId],
    enabled: open,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("job_team_messages_list", { _job: jobId });
      if (error) throw error;
      return data ?? [];
    },
  });
  async function send() {
    setBusy(true);
    const { data, error } = await supabase.rpc("send_job_team_message", { _job: jobId, _body: text.trim(), _target: target });
    setBusy(false);
    if (error) { toast.error(errMsg(error)); return; }
    toast.success(`Mensagem enviada para ${data} ${data === 1 ? "pessoa" : "pessoas"}`);
    setText("");
    void qc.invalidateQueries({ queryKey: ["job-team-messages", jobId] });
  }
  return (
    <>
      <Button variant="outline" className={className} onClick={() => setOpen(true)}><Megaphone /> Mensagem para a equipe</Button>
      <Dialog open={open} onOpenChange={(o) => { if (!busy) setOpen(o); }}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Mensagem para a equipe</DialogTitle>
            <DialogDescription>Chega como aviso no celular de quem foi contratado para este evento.</DialogDescription>
          </DialogHeader>
          <div className="flex flex-wrap gap-1.5">
            {shown.map((t) => (
              <button key={t.value} type="button" onClick={() => setTarget(t.value)} aria-pressed={target === t.value}
                className={`rounded-full border px-3 py-1 text-sm font-semibold ${target === t.value ? "border-primary bg-primary text-primary-foreground" : "bg-background"}`}>{t.label}</button>
            ))}
          </div>
          <div className="flex flex-wrap gap-1.5">
            {TEMPLATES.map((t) => <button key={t} type="button" onClick={() => setText(t)} className="rounded-full bg-muted px-2.5 py-1 text-left text-xs">{t.length > 48 ? `${t.slice(0, 46)}…` : t}</button>)}
          </div>
          <Textarea value={text} onChange={(e) => setText(e.target.value)} maxLength={500} rows={4} placeholder="Ex.: O evento vai começar mais cedo. Estejam na portaria às 17h." />
          <p className="text-right text-xs text-muted-foreground">{text.length}/500</p>
          <DialogFooter>
            <Button variant="ghost" disabled={busy} onClick={() => setOpen(false)}>Fechar</Button>
            <Button variant="cta" disabled={busy || text.trim().length < 3} onClick={() => void send()}><Send /> Enviar</Button>
          </DialogFooter>
          {!!history.data?.length && (
            <div className="space-y-2 border-t pt-3">
              <p className="text-sm font-bold">Enviadas</p>
              <ul className="space-y-2 text-sm">
                {history.data.map((m) => (
                  <li key={m.id} className="rounded-xl bg-muted p-2">
                    <p>{m.body}</p>
                    <p className="text-xs text-muted-foreground">{fmtDate(m.created_at)} {fmtTime(m.created_at)} · {TARGETS.find((t) => t.value === m.target)?.label} · {m.recipients} {m.recipients === 1 ? "pessoa" : "pessoas"} · por {m.sender}</p>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
