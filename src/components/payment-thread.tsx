import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { FileText, Paperclip, X } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { Spinner } from "@/components/gj";
import { brl, errMsg, fmtDate, fmtTime } from "@/lib/format";
import { paymentFileProblem, uploadPaymentFile, usePaymentFileUrl } from "@/lib/payment-files";
import { cn } from "@/lib/utils";
import { FileViewer } from "@/components/file-viewer";

type Msg = { id: string; side: "profissional" | "empresa" | "girajob"; kind: string; body: string | null; file_path: string | null; created_at: string; author: string | null };
type Thread = {
  party: "profissional" | "empresa" | "girajob"; status: string | null; job: string; starts_at: string; worker: string; company: string;
  amount: number; paid_method: string | null; paid_at: string | null; paid_pix_key: string | null; pix_key_now: string | null; messages: Msg[];
};

export const DISPUTE_LABEL: Record<string, string> = {
  aberta: "Aguardando a empresa", respondida: "Empresa respondeu", com_girajob: "Com a GiraJob", resolvida: "Resolvido",
};
const KIND: Record<string, string> = {
  nao_recebi: "Não recebi", comprovante: "Comprovante", recebi: "Recebi", ainda_nao: "Ainda não recebi", decisao: "Decisão da GiraJob",
};
const METHOD: Record<string, string> = { pix: "Pix", dinheiro: "dinheiro", outro: "outro meio", girajob: "GiraJob" };

/** The conversation about one payment, for the worker, the company and GiraJob — each sees the actions that are theirs. */
export function PaymentThreadDialog({ paymentId, onClose }: { paymentId: string; onClose: () => void }) {
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ["payment-thread", paymentId],
    queryFn: async () => {
      const { data, error } = await supabase.rpc("payment_thread", { _payment: paymentId });
      if (error) throw error;
      return data as unknown as Thread;
    },
  });
  const [text, setText] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const t = q.data;

  async function send(action: "reply" | "received" | "still" | "paid" | "unpaid") {
    setBusy(true);
    try {
      const path = file ? await uploadPaymentFile(paymentId, file) : null;
      const body = text.trim();
      const common = { _payment: paymentId, ...(path ? { _file: path } : {}) };
      const { error } =
        action === "reply" ? await supabase.rpc("reply_payment_dispute", { ...common, _text: body })
        : action === "received" || action === "still" ? await supabase.rpc("answer_payment_dispute", { ...common, _received: action === "received", ...(body ? { _text: body } : {}) })
        : await supabase.rpc("admin_resolve_payment_dispute", { _payment: paymentId, _paid: action === "paid", _text: body });
      if (error) throw error;
      toast.success({ reply: "Resposta enviada. O profissional foi avisado.", received: "Obrigado! Conversa encerrada.", still: "A equipe GiraJob vai analisar.", paid: "Decisão registrada: pagamento confirmado.", unpaid: "Decisão registrada: o pagamento voltou para pendente." }[action]);
      setText(""); setFile(null);
      await Promise.all([
        qc.invalidateQueries({ queryKey: ["payment-thread", paymentId] }),
        qc.invalidateQueries({ queryKey: ["my-booking-payments"] }),
        qc.invalidateQueries({ queryKey: ["payment-disputes"] }),
        qc.invalidateQueries({ queryKey: ["admin-payment-disputes"] }),
        qc.invalidateQueries({ queryKey: ["payment-board"] }),
      ]);
    } catch (e) {
      toast.error(errMsg(e));
    } finally { setBusy(false); }
  }

  const open = t && t.status && t.status !== "resolvida";
  const keyChanged = t?.pix_key_now && t.paid_pix_key && t.pix_key_now !== t.paid_pix_key;

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[92dvh] max-w-lg overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Pagamento de {t ? t.job : "…"}</DialogTitle>
          {t && <DialogDescription>{t.worker} · {t.company} · {fmtDate(t.starts_at)}</DialogDescription>}
        </DialogHeader>
        {q.isLoading || !t ? <Spinner /> : (
          <div className="space-y-4">
            <div className="rounded-xl bg-muted p-3 text-sm">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <strong className="text-base">{brl(t.amount)}</strong>
                {t.status && <span className={cn("rounded-md px-2 py-0.5 text-xs font-bold", t.status === "resolvida" ? "bg-success-soft text-success" : t.status === "com_girajob" ? "bg-destructive-soft text-destructive" : "bg-warning-soft text-cta-ink")}>{DISPUTE_LABEL[t.status]}</span>}
              </div>
              {t.paid_at && <p className="mt-1">Marcado como pago por {METHOD[t.paid_method ?? ""] ?? "—"} em {fmtDate(t.paid_at)} às {fmtTime(t.paid_at)}</p>}
              {t.paid_pix_key && <p className="mt-1">Chave Pix cadastrada no dia do pagamento: <strong className="break-all">{t.paid_pix_key}</strong></p>}
              {keyChanged && <p className="mt-1 font-semibold text-destructive">Atenção: a chave Pix cadastrada hoje é outra ({t.pix_key_now}).</p>}
            </div>

            <ol className="space-y-3">
              {t.messages.map((m) => <Bubble key={m.id} m={m} mine={m.side === t.party} />)}
            </ol>

            {open && (
              <div className="space-y-2 border-t pt-3">
                {t.party === "empresa" && t.status !== "com_girajob" && <p className="text-sm font-semibold">Responda com o comprovante do pagamento</p>}
                {t.party === "profissional" && t.status === "aberta" && <p className="text-sm text-muted-foreground">Aguardando a empresa responder. Se o dinheiro caiu, avise aqui.</p>}
                {t.party === "profissional" && t.status === "respondida" && <p className="text-sm font-semibold">Confira o comprovante: o dinheiro caiu na sua conta?</p>}
                {t.party === "girajob" && <p className="text-sm font-semibold">Analise as mensagens e anexos e decida</p>}
                {(t.party !== "profissional" || t.status === "respondida" || t.status === "aberta") && !(t.party === "empresa" && t.status === "com_girajob") && (
                  <>
                    <Textarea rows={2} maxLength={600} value={text} onChange={(e) => setText(e.target.value)} aria-label="Mensagem"
                      placeholder={t.party === "empresa" ? "Ex.: Pago na chave que você cadastrou, às 23h40." : t.party === "girajob" ? "Explique a decisão para os dois lados" : "Quer explicar? (opcional)"} />
                    {t.party !== "girajob" && <FilePick file={file} onFile={setFile} />}
                  </>
                )}
                <div className="flex flex-wrap gap-2">
                  {t.party === "empresa" && t.status !== "com_girajob" && <Button variant="cta" disabled={busy} onClick={() => void send("reply")}>Enviar resposta</Button>}
                  {t.party === "empresa" && t.status === "com_girajob" && <p className="text-sm text-muted-foreground">O profissional disse que ainda não recebeu. A equipe GiraJob está analisando e avisa vocês dois.</p>}
                  {t.party === "profissional" && (t.status === "aberta" || t.status === "respondida") && <Button disabled={busy} onClick={() => void send("received")} className="bg-success text-white dark:text-background hover:bg-success/90">Recebi</Button>}
                  {t.party === "profissional" && t.status === "respondida" && <Button variant="outline" disabled={busy} onClick={() => void send("still")}>Ainda não recebi</Button>}
                  {t.party === "profissional" && t.status === "com_girajob" && <p className="text-sm text-muted-foreground">A equipe GiraJob está analisando e avisa você.</p>}
                  {t.party === "girajob" && (
                    <>
                      <Button disabled={busy || text.trim().length < 5} onClick={() => void send("paid")} className="bg-success text-white dark:text-background hover:bg-success/90">Foi pago</Button>
                      <Button variant="destructive" disabled={busy || text.trim().length < 5} onClick={() => void send("unpaid")}>Não foi pago</Button>
                    </>
                  )}
                </div>
              </div>
            )}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

function Bubble({ m, mine }: { m: Msg; mine: boolean }) {
  const url = usePaymentFileUrl(m.file_path);
  const pdf = m.file_path?.toLowerCase().endsWith(".pdf");
  const who = m.side === "girajob" ? "Equipe GiraJob" : m.side === "empresa" ? (m.author ?? "Empresa") : (m.author ?? "Profissional");
  return (
    <li className={cn("max-w-[88%] rounded-2xl p-3 text-sm", mine ? "ml-auto bg-primary-soft" : m.side === "girajob" ? "bg-sidebar text-sidebar-foreground" : "bg-card border")}>
      <div className="mb-1 flex flex-wrap items-center gap-x-2 text-xs opacity-75"><strong>{who}</strong><span>{KIND[m.kind]}</span><span>{fmtDate(m.created_at)} {fmtTime(m.created_at)}</span></div>
      {m.body && <p className="whitespace-pre-line">{m.body}</p>}
      {m.file_path && (url ? (
        pdf ? <FileViewer url={url} pdf title="PDF anexado" className="mt-2 inline-flex items-center gap-1.5 font-semibold underline"><FileText className="size-4" /> Abrir PDF anexado</FileViewer>
          : <FileViewer url={url} title="Anexo" className="mt-2 block"><img src={url} alt="Anexo" className="max-h-56 rounded-lg border object-contain" /></FileViewer>
      ) : <p className="mt-2 text-xs opacity-75">Carregando anexo…</p>)}
    </li>
  );
}

export function FilePick({ file, onFile }: { file: File | null; onFile: (f: File | null) => void }) {
  return file ? (
    <div className="flex items-center gap-2 rounded-xl border bg-muted/50 px-3 py-2 text-sm">
      <Paperclip className="size-4" /><span className="min-w-0 flex-1 truncate">{file.name}</span>
      <button type="button" aria-label="Tirar anexo" onClick={() => onFile(null)} className="grid size-8 place-items-center rounded-lg hover:bg-muted"><X className="size-4" /></button>
    </div>
  ) : (
    <label className="flex min-h-11 cursor-pointer items-center gap-2 rounded-xl border border-dashed px-3 text-sm font-semibold text-primary">
      <Paperclip className="size-4" /> Anexar print ou comprovante (foto ou PDF, até 5 MB)
      <input type="file" accept="image/jpeg,image/png,image/webp,image/heic,application/pdf" className="sr-only"
        onChange={(e) => { const f = e.target.files?.[0] ?? null; e.target.value = ""; if (f) { const p = paymentFileProblem(f); if (p) { toast.error(p); return; } } onFile(f); }} />
    </label>
  );
}
