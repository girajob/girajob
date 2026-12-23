import { useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Check, MapPin, MessageSquare, Navigation } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Spinner } from "@/components/gj";
import { errMsg, fmtDate, fmtTime } from "@/lib/format";
import { QUICK_REASONS, RESPONSE_LABEL, type RecadoResponse } from "@/lib/recados";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/profissional/recado/$id")({
  head: () => ({ meta: [{ title: "Recado — GiraJob" }] }),
  component: RecadoPage,
});

type Recado = {
  id: string; kind: string; priority: string; place: string | null; body: string; sender_name: string | null; created_at: string;
  read_at: string | null; response: RecadoResponse | null; response_note: string | null; responded_at: string | null;
  job_id: string; job_title: string; starts_at: string; ends_at: string; company_name: string; role_label: string | null; hired: boolean;
};

const DONE_TEXT: Record<RecadoResponse, string> = {
  indo: "Resposta enviada: você está a caminho. A empresa já foi avisada.",
  nao_consigo: "Resposta enviada. A empresa já foi avisada.",
  ok: "Resposta enviada. A empresa sabe que você leu.",
  texto: "Resposta enviada. A empresa já foi avisada.",
};

function RecadoPage() {
  const { id } = Route.useParams();
  const qc = useQueryClient();
  const [step, setStep] = useState<"main" | "reasons" | "text">("main");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  // opening marks it as read (open_my_message writes, so it runs once per visit)
  const q = useQuery({
    queryKey: ["my-recado", id],
    staleTime: Infinity,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("open_my_message", { _id: id });
      if (error) throw error;
      void qc.invalidateQueries({ queryKey: ["my-recados"] });
      return data as unknown as Recado;
    },
  });

  async function answer(response: RecadoResponse, text?: string) {
    setBusy(true);
    const { error } = await supabase.rpc("answer_my_message", { _id: id, _response: response, _note: text ?? "" });
    setBusy(false);
    if (error) { toast.error(errMsg(error)); return; }
    qc.setQueryData(["my-recado", id], (old: Recado | undefined) => old && { ...old, response, response_note: text ?? null, responded_at: new Date().toISOString() });
    void qc.invalidateQueries({ queryKey: ["my-recados"] });
    setStep("main");
  }

  if (q.isLoading) return <Spinner />;
  if (q.error || !q.data) return <p className="rounded-2xl border bg-card p-4 text-sm">{q.error ? errMsg(q.error) : "Recado não encontrado."}</p>;
  const r = q.data;
  const urgent = r.priority === "urgente";
  const who = r.sender_name ?? r.company_name;

  return (
    <div className="mx-auto max-w-lg space-y-4">
      <Link to="/profissional/recados" className="inline-flex items-center gap-1 text-sm font-semibold text-muted-foreground"><ArrowLeft className="size-4" /> Recados</Link>

      <article className={cn("overflow-hidden rounded-3xl border bg-card shadow-card", urgent && "border-destructive")}>
        {urgent && <p className="bg-destructive px-4 py-2 text-xs font-extrabold tracking-widest text-destructive-foreground">RECADO URGENTE</p>}
        <div className="space-y-3 p-5">
          <p className="text-xs text-muted-foreground">{who} · {fmtDate(r.created_at)} às {fmtTime(r.created_at)}</p>
          {r.place
            ? <h1 className="flex items-start gap-2 font-display text-2xl font-extrabold leading-tight"><Navigation className="mt-1 size-6 shrink-0 text-cta-ink" /> Vá até: {r.place}</h1>
            : <h1 className="font-display text-xl font-extrabold">{r.kind === "equipe" ? "Recado para a equipe" : "Recado para você"}</h1>}
          <p className="whitespace-pre-line text-base">{r.body}</p>
          <p className="flex items-center gap-1.5 rounded-xl bg-muted p-2 text-sm"><MapPin className="size-4 shrink-0" /> {r.job_title}{r.role_label ? ` · ${r.role_label}` : ""} · {fmtDate(r.starts_at)} às {fmtTime(r.starts_at)}</p>
        </div>
      </article>

      {r.response ? (
        <div className="space-y-2 rounded-2xl border border-success/40 bg-success/10 p-4 text-sm">
          <p className="flex items-center gap-2 font-bold text-success"><Check className="size-5" /> {DONE_TEXT[r.response]}</p>
          <p>Sua resposta: “{RESPONSE_LABEL[r.response]}{r.response_note ? `: ${r.response_note}` : ""}”{r.responded_at ? ` · ${fmtTime(r.responded_at)}` : ""}</p>
          <Button variant="ghost" size="sm" onClick={() => setStep("text")}>Mandar outra resposta</Button>
        </div>
      ) : null}

      {(!r.response || step === "text") && step !== "reasons" && step !== "text" && (
        urgent || r.place ? (
          <div className="grid gap-2">
            <Button variant="cta" size="lg" disabled={busy} onClick={() => void answer("indo")}><Navigation /> Estou indo</Button>
            <Button variant="outline" size="lg" disabled={busy} onClick={() => setStep("reasons")}>Não consigo agora</Button>
          </div>
        ) : (
          <div className="grid gap-2">
            <Button variant="cta" size="lg" disabled={busy} onClick={() => void answer("ok")}><Check /> Ok, entendi</Button>
            <Button variant="outline" size="lg" disabled={busy} onClick={() => setStep("text")}><MessageSquare /> Responder</Button>
          </div>
        )
      )}

      {step === "reasons" && (
        <div className="space-y-2 rounded-2xl border bg-card p-4">
          <p className="text-sm font-semibold">Qual o motivo?</p>
          <div className="grid gap-2">
            {QUICK_REASONS.map((t) => <Button key={t} variant="outline" disabled={busy} onClick={() => void answer("nao_consigo", t)}>{t}</Button>)}
            <Button variant="ghost" onClick={() => setStep("text")}>Escrever</Button>
          </div>
        </div>
      )}

      {step === "text" && (
        <div className="space-y-2 rounded-2xl border bg-card p-4">
          <label className="block space-y-1 text-sm font-semibold">Sua resposta
            <Textarea autoFocus rows={3} maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} />
          </label>
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setStep("main")}>Voltar</Button>
            <Button variant="cta" disabled={busy || !note.trim()} onClick={() => void answer("texto", note.trim())}>Enviar resposta</Button>
          </div>
        </div>
      )}
      <p className="text-center text-xs text-muted-foreground">Seu telefone não é mostrado para a empresa. As respostas chegam pelo GiraJob.</p>
    </div>
  );
}
