import { ownDomainFileUrl } from "@/lib/file-link";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { ArrowLeft, CheckCircle2, ExternalLink, FileText, GraduationCap, Link2, MessageCircleQuestion, PlayCircle } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { EmptyState, Spinner } from "@/components/gj";
import { errMsg, fmtDate } from "@/lib/format";
import { cn } from "@/lib/utils";

/** The worker's training for one hired job: open each material, then "Li e estou ciente" or ask a question. */
export const Route = createFileRoute("/_authenticated/profissional/treinamento/$id")({
  head: () => ({ meta: [{ title: "Treinamento — GiraJob" }, { name: "robots", content: "noindex" }] }),
  component: Training,
});

type Q = { id: string; question: string; asked_at: string; answer: string | null; answered_at: string | null };
type M = { material_id: string; title: string; description: string | null; kind: string; file_path: string | null; url: string | null; opened_at: string | null; acknowledged_at: string | null; questions: Q[] };
const ICON = { pdf: FileText, video: PlayCircle, link: Link2 } as const;

function Training() {
  const { id } = Route.useParams();
  const q = useQuery({
    queryKey: ["my-training", id],
    queryFn: async () => {
      const { data, error } = await supabase.rpc("my_training", { _booking: id });
      if (error) throw error;
      return (data ?? []) as unknown as M[];
    },
  });
  if (q.isLoading) return <Spinner />;
  const list = q.data ?? [];
  const done = list.filter((m) => m.acknowledged_at).length;
  return (
    <div className="mx-auto max-w-xl space-y-5">
      <Link to="/profissional/agenda" className="inline-flex items-center gap-1 text-sm font-semibold text-primary"><ArrowLeft className="size-4" /> Agenda</Link>
      <div>
        <h1 className="flex items-center gap-2 text-2xl font-extrabold"><GraduationCap className="size-7 text-primary" /> Treinamento</h1>
        <p className="mt-1 text-sm text-muted-foreground">A empresa preparou este material para você chegar sabendo o que fazer. Depois de ler ou assistir, marque “Li e estou ciente”. Ficou com dúvida? Pergunte aqui.</p>
        {list.length > 0 && <p className="mt-2 text-sm font-semibold">{done} de {list.length} {list.length === 1 ? "material" : "materiais"} com ciente</p>}
      </div>
      {!list.length ? <EmptyState icon={GraduationCap} title="Nenhum material para este trabalho" /> : list.map((m) => <MaterialCard key={m.material_id} booking={id} m={m} />)}
    </div>
  );
}

/** Training file links last 5 minutes, so an archived material stops opening soon after. */
const FILE_LINK_SECONDS = 300;

function MaterialCard({ booking, m }: { booking: string; m: M }) {
  const qc = useQueryClient();
  const [asking, setAsking] = useState(false);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [videoUrl, setVideoUrl] = useState<string | null>(null);
  const signedAt = useRef(0);
  const Icon = ICON[m.kind as keyof typeof ICON] ?? FileText;
  const refresh = () => { void qc.invalidateQueries({ queryKey: ["my-training", booking] }); void qc.invalidateQueries({ queryKey: ["my-training-pending"] }); };

  async function open() {
    void supabase.rpc("training_mark", { _booking: booking, _material: m.material_id, _ack: false }).then(refresh);
    if (m.kind === "link" && m.url) { window.open(m.url, "_blank", "noopener"); return; }
    if (!m.file_path) return;
    const { data, error } = await supabase.storage.from("documents").createSignedUrl(m.file_path, FILE_LINK_SECONDS);
    signedAt.current = Date.now();
    if (error || !data) { setVideoUrl(null); toast.error("Não deu para abrir o arquivo. Tente de novo."); return; }
    const url = ownDomainFileUrl(data.signedUrl);
    if (m.kind === "video") setVideoUrl(url); else window.open(url, "_blank", "noopener");
  }
  async function ack() {
    setBusy(true);
    const { error } = await supabase.rpc("training_mark", { _booking: booking, _material: m.material_id, _ack: true });
    setBusy(false);
    if (error) { toast.error(errMsg(error)); return; }
    toast.success("Marcado: você está ciente");
    refresh();
  }
  async function ask() {
    setBusy(true);
    const { error } = await supabase.rpc("training_ask", { _booking: booking, _material: m.material_id, _question: text.trim() });
    setBusy(false);
    if (error) { toast.error(errMsg(error)); return; }
    toast.success("Dúvida enviada. A resposta chega no seu celular.");
    setText(""); setAsking(false); refresh();
  }

  return (
    <section className={cn("space-y-3 rounded-2xl border bg-card p-4 shadow-card", m.acknowledged_at && "border-success/50")}>
      <div className="flex items-start gap-3">
        <Icon className="mt-0.5 size-6 shrink-0 text-primary" />
        <div className="min-w-0 flex-1">
          <p className="font-bold">{m.title}</p>
          {m.description && <p className="text-sm text-muted-foreground">{m.description}</p>}
          {m.acknowledged_at && <p className="mt-1 flex items-center gap-1 text-xs font-bold text-success"><CheckCircle2 className="size-4" /> Ciente em {fmtDate(m.acknowledged_at)}</p>}
        </div>
      </div>
      {videoUrl && (
        <video
          src={videoUrl}
          controls
          playsInline
          className="w-full rounded-xl bg-black"
          // The link is short-lived: when it expires mid-video, ask for a new one (refused if the material was archived).
          onError={() => { if (Date.now() - signedAt.current > (FILE_LINK_SECONDS - 60) * 1000) void open(); }}
        />
      )}
      <div className="flex flex-wrap gap-2">
        <Button variant="outline" onClick={() => void open()}><ExternalLink /> {m.kind === "video" ? "Assistir" : m.kind === "pdf" ? "Abrir o PDF" : "Abrir o link"}</Button>
        {!m.acknowledged_at && <Button variant="cta" disabled={busy || !m.opened_at} onClick={() => void ack()}><CheckCircle2 /> Li e estou ciente</Button>}
        <Button variant="ghost" onClick={() => setAsking((a) => !a)}><MessageCircleQuestion /> Tenho uma dúvida</Button>
      </div>
      {!m.opened_at && !m.acknowledged_at && <p className="text-xs text-muted-foreground">Abra o material primeiro para liberar o “Li e estou ciente”.</p>}
      {asking && (
        <div className="space-y-2">
          <Textarea rows={2} maxLength={500} value={text} onChange={(e) => setText(e.target.value)} placeholder="Ex.: como cancelar uma venda?" />
          <Button size="sm" variant="cta" disabled={busy || text.trim().length < 3} onClick={() => void ask()}>{busy ? "Enviando…" : "Enviar dúvida"}</Button>
        </div>
      )}
      {m.questions.length > 0 && (
        <ul className="space-y-2 text-sm">
          {m.questions.map((x) => (
            <li key={x.id} className="rounded-xl bg-muted p-2">
              <p>“{x.question}”</p>
              <p className={cn("mt-1 text-xs font-semibold", x.answer ? "text-success" : "text-muted-foreground")}>{x.answer ? `Resposta: ${x.answer}` : "Aguardando resposta da empresa"}</p>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
