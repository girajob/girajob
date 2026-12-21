import { Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { ChevronDown, MessageCircle, Paperclip, Send } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field, StatusPill } from "@/components/gj";
import { usePaymentFileUrl } from "@/lib/payment-files";
import { errMsg, fmtDate, fmtTime } from "@/lib/format";
import { FAQ, STATUS_LABEL, TOPICS, TOPIC_LABEL, supportWhatsapp, uploadSupportFile, type Audience, type Topic } from "@/lib/support";
import { FileViewer } from "@/components/file-viewer";

const sel = "h-10 w-full rounded-md border bg-background px-3 text-sm";

export function useSupportWhatsapp() {
  return useQuery({
    queryKey: ["support-whatsapp"], staleTime: 10 * 60_000,
    queryFn: async () => {
      const { data } = await supabase.from("platform_settings").select("value").eq("key", "support_whatsapp").maybeSingle();
      return typeof data?.value === "string" ? data.value : data?.value ? String(data.value) : null;
    },
  }).data ?? null;
}

/** Help page for workers and companies: quick answers, WhatsApp and messages kept in the app. */
export function SupportCenter({ audience, companyId, name }: { audience: Audience; companyId?: string | undefined; name?: string | null | undefined }) {
  const qc = useQueryClient();
  const number = useSupportWhatsapp();
  const [topic, setTopic] = useState<Topic>(TOPICS[audience][0]!.id);
  const [text, setText] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const label = TOPICS[audience].find((t) => t.id === topic)?.label ?? "Outro";
  const wa = supportWhatsapp(number, label, name);
  const list = useQuery({
    queryKey: ["my-support"],
    queryFn: async () => { const { data, error } = await supabase.rpc("my_support_requests"); if (error) throw error; return data ?? []; },
  });
  const send = useMutation({
    mutationFn: async () => {
      const { data, error } = await supabase.rpc("open_support_request", { _topic: topic, _message: text.trim(), ...(companyId ? { _company: companyId } : {}) });
      if (error) throw error;
      const id = data as string;
      if (file) {
        const path = await uploadSupportFile(id, file);
        const { error: e2 } = await supabase.rpc("reply_support", { _request: id, _file: path });
        if (e2) throw e2;
      }
      return id;
    },
    onSuccess: () => { toast.success("Mensagem enviada. A GiraJob responde por aqui e você recebe um aviso."); setText(""); setFile(null); void qc.invalidateQueries({ queryKey: ["my-support"] }); },
    onError: (e) => toast.error(errMsg(e)),
  });

  return (
    <div className="space-y-6">
      <section className="space-y-2">
        <h2 className="text-lg font-extrabold">Perguntas rápidas</h2>
        {FAQ[audience].map((f) => (
          <details key={f.q} className="group rounded-2xl border bg-card p-4 shadow-card">
            <summary className="flex cursor-pointer list-none items-center justify-between gap-2 font-semibold">{f.q}<ChevronDown className="size-4 transition group-open:rotate-180" /></summary>
            <p className="mt-2 text-sm text-muted-foreground">{f.a}</p>
          </details>
        ))}
      </section>

      <section className="space-y-3 rounded-2xl border bg-card p-5 shadow-card">
        <h2 className="text-lg font-extrabold">Escrever para a GiraJob</h2>
        <Field label="Assunto">
          <select className={sel} value={topic} onChange={(e) => setTopic(e.target.value as Topic)}>{TOPICS[audience].map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}</select>
        </Field>
        <Field label="Mensagem"><Textarea value={text} onChange={(e) => setText(e.target.value)} rows={4} maxLength={2000} placeholder="Conte o que você precisa" /></Field>
        <div className="flex flex-wrap items-center gap-2">
          <input ref={fileRef} type="file" accept="image/*,application/pdf" className="hidden" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
          <Button type="button" variant="outline" size="sm" onClick={() => fileRef.current?.click()}><Paperclip /> {file ? file.name.slice(0, 28) : "Anexar comprovante ou foto"}</Button>
          {file && <Button type="button" variant="ghost" size="sm" onClick={() => setFile(null)}>Tirar anexo</Button>}
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="cta" disabled={send.isPending || text.trim().length < 3} onClick={() => send.mutate()}><Send /> {send.isPending ? "Enviando…" : "Enviar pelo app"}</Button>
          {wa && <Button asChild variant="outline"><a href={wa} target="_blank" rel="noopener noreferrer"><MessageCircle /> Conversar no WhatsApp</a></Button>}
        </div>
        <p className="text-xs text-muted-foreground">Pelo app a conversa fica registrada, com anexos. Pelo WhatsApp é mais rápido para tirar uma dúvida.</p>
      </section>

      {!!list.data?.length && (
        <section className="space-y-2">
          <h2 className="text-lg font-extrabold">Minhas mensagens</h2>
          <ul className="divide-y rounded-2xl border bg-card shadow-card">
            {list.data.map((r) => {
              const st = STATUS_LABEL[r.status] ?? { label: r.status, tone: "draft" };
              return (
                <li key={r.id}>
                  <button type="button" onClick={() => setOpen(r.id)} className="flex w-full items-center gap-3 p-3.5 text-left hover:bg-muted/40">
                    <span className="min-w-0 flex-1">
                      <span className="block font-semibold">{TOPIC_LABEL[r.topic as Topic] ?? r.topic}</span>
                      <span className="block truncate text-sm text-muted-foreground">{r.last_from_girajob ? "GiraJob: " : ""}{r.last_body ?? "Anexo"}</span>
                    </span>
                    <StatusPill status={st.tone} label={st.label} />
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      )}
      {open && <SupportThreadDialog requestId={open} onClose={() => setOpen(null)} canClose />}
      <p className="text-center text-xs"><Link to="/excluir-conta" className="text-muted-foreground underline">Excluir minha conta</Link></p>
    </div>
  );
}

function Attachment({ path }: { path: string }) {
  const url = usePaymentFileUrl(path);
  if (!url) return <span className="text-xs text-muted-foreground">Carregando anexo…</span>;
  return /\.pdf$/i.test(path)
    ? <FileViewer url={url} pdf title="PDF anexado" className="text-sm font-semibold underline">Abrir PDF</FileViewer>
    : <FileViewer url={url} title="Anexo"><img src={url} alt="Anexo" className="max-h-48 rounded-lg" /></FileViewer>;
}

/** One conversation: messages, reply with attachment, and "resolvido". Used by the person and by admin. */
export function SupportThreadDialog({ requestId, onClose, canClose, staff }: { requestId: string; onClose: () => void; canClose?: boolean; staff?: boolean }) {
  const qc = useQueryClient();
  const [text, setText] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const q = useQuery({
    queryKey: ["support-thread", requestId],
    queryFn: async () => { const { data, error } = await supabase.rpc("support_thread", { _request: requestId }); if (error) throw error; return data ?? []; },
    refetchInterval: 30_000,
  });
  const refresh = () => { void qc.invalidateQueries({ queryKey: ["support-thread", requestId] }); void qc.invalidateQueries({ queryKey: ["my-support"] }); void qc.invalidateQueries({ queryKey: ["admin-support"] }); };
  const reply = useMutation({
    mutationFn: async () => {
      const path = file ? await uploadSupportFile(requestId, file) : null;
      const { error } = await supabase.rpc("reply_support", { _request: requestId, ...(text.trim() ? { _body: text.trim() } : {}), ...(path ? { _file: path } : {}) });
      if (error) throw error;
    },
    onSuccess: () => { setText(""); setFile(null); refresh(); },
    onError: (e) => toast.error(errMsg(e)),
  });
  async function close() {
    const { error } = await supabase.rpc("close_support", { _request: requestId });
    if (error) { toast.error(errMsg(error)); return; }
    toast.success("Marcado como resolvido");
    refresh(); onClose();
  }
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto">
        <DialogHeader><DialogTitle>Conversa com a GiraJob</DialogTitle></DialogHeader>
        <ul className="space-y-2">
          {(q.data ?? []).map((m) => {
            const mine = staff ? m.from_girajob : !m.from_girajob;
            return (
              <li key={m.id} className={`max-w-[85%] rounded-2xl p-3 text-sm ${mine ? "ml-auto bg-primary text-primary-foreground" : "bg-muted"}`}>
                <p className="text-xs font-bold opacity-80">{m.from_girajob ? "GiraJob" : m.author_name ?? "Você"} · {fmtDate(m.created_at)} {fmtTime(m.created_at)}</p>
                {m.body && <p className="mt-0.5 whitespace-pre-line">{m.body}</p>}
                {m.file_path && <div className="mt-1"><Attachment path={m.file_path} /></div>}
              </li>
            );
          })}
        </ul>
        <div className="space-y-2 border-t pt-3">
          <Textarea value={text} onChange={(e) => setText(e.target.value)} rows={3} maxLength={2000} placeholder="Escreva a resposta" />
          <input ref={fileRef} type="file" accept="image/*,application/pdf" className="hidden" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="cta" disabled={reply.isPending || (!text.trim() && !file)} onClick={() => reply.mutate()}><Send /> Enviar</Button>
            <Button size="sm" variant="outline" onClick={() => fileRef.current?.click()}><Paperclip /> {file ? file.name.slice(0, 20) : "Anexar"}</Button>
            {canClose && <Button size="sm" variant="ghost" onClick={() => void close()}>Marcar como resolvido</Button>}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
