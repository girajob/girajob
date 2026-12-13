import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { GraduationCap, Paperclip } from "lucide-react";
import { MaterialDialog } from "@/components/training-material-dialog";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { errMsg, fmtDate } from "@/lib/format";
import { trainingStatus } from "@/lib/training";
import { cn } from "@/lib/utils";

const TONE = { ok: "bg-success-soft text-success", wait: "bg-cta-soft text-cta-ink", alert: "bg-destructive/10 text-destructive", off: "bg-muted text-muted-foreground" } as const;

export function useJobTraining(jobId: string) {
  return useQuery({
    queryKey: ["job-training-status", jobId],
    queryFn: async () => {
      const { data, error } = await supabase.rpc("job_training_status", { _job: jobId });
      if (error) throw error;
      return data ?? [];
    },
    refetchInterval: 60_000,
  });
}

/** Company job page: who opened the training, who is aware, who has doubts (first time with the company marked),
 *  and the questions to answer. Shows nothing when the job has no training material. */
export function TeamTraining({ jobId, companyId, canEdit }: { jobId: string; companyId: string; canEdit: boolean }) {
  const status = useJobTraining(jobId);
  const [attaching, setAttaching] = useState(false);
  const materials = useQuery({
    queryKey: ["job-training-materials", jobId],
    queryFn: async () => {
      const { data, error } = await supabase.rpc("job_training_materials", { _job: jobId });
      if (error) throw error;
      return data ?? [];
    },
  });
  const questions = useQuery({
    queryKey: ["job-training-questions", jobId],
    queryFn: async () => {
      const { data, error } = await supabase.rpc("job_training_questions", { _job: jobId });
      if (error) throw error;
      return data ?? [];
    },
    refetchInterval: 60_000,
  });
  const people = status.data ?? [];
  const mats = materials.data ?? [];
  if (!people.length && !mats.length && !canEdit) return null;
  const aware = people.filter((p) => p.acknowledged >= p.total).length;
  const open = (questions.data ?? []).filter((q) => !q.answer);
  return (
    <section aria-labelledby="treino-titulo" className="space-y-3 rounded-2xl border bg-card p-4 shadow-card">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="treino-titulo" className="flex items-center gap-2 text-lg font-extrabold"><GraduationCap className="size-5 text-primary" /> Treinamento da equipe</h2>
        {canEdit && <Button size="sm" variant="outline" onClick={() => setAttaching(true)}><Paperclip /> Anexar arquivo</Button>}
      </div>
      {!mats.length ? (
        <p className="text-sm text-muted-foreground">Nenhum material para esta vaga. Anexe um PDF, vídeo ou link (ex.: como usar o sistema do caixa, postos da segurança): quem estiver contratado recebe o aviso. Sem arquivo, ninguém recebe nada.</p>
      ) : (
        <ul className="flex flex-wrap gap-1.5">
          {mats.map((m) => <li key={m.id} className="rounded-full bg-muted px-3 py-1 text-xs font-semibold">{m.title}{m.for_job ? " · só nesta vaga" : m.category_names.length ? ` · ${m.category_names.join(", ")}` : ""}</li>)}
        </ul>
      )}
      {people.length > 0 && <p className="text-sm text-muted-foreground">{aware} de {people.length} {people.length === 1 ? "pessoa marcou" : "pessoas marcaram"} ciente.{open.length ? ` ${open.length} ${open.length === 1 ? "dúvida esperando" : "dúvidas esperando"} resposta.` : ""}</p>}
      <ul className="divide-y">
        {people.map((p) => {
          const s = trainingStatus(p);
          return (
            <li key={p.booking_id} className="flex flex-wrap items-center gap-2 py-2 text-sm">
              <span className="min-w-0 flex-1 font-semibold">{p.full_name}{p.role_label ? <span className="font-normal text-muted-foreground"> · {p.role_label}</span> : null}</span>
              {p.first_time && <span className="rounded-md bg-primary-soft px-1.5 py-0.5 text-[11px] font-bold text-primary">1ª vez com vocês</span>}
              <span className={cn("rounded-md px-1.5 py-0.5 text-xs font-bold", TONE[s.tone])}>{s.text}</span>
            </li>
          );
        })}
      </ul>
      {(questions.data ?? []).length > 0 && (
        <div className="space-y-2">
          <h3 className="font-bold">Dúvidas</h3>
          {(questions.data ?? []).map((q) => <QuestionItem key={q.id} q={q} jobId={jobId} />)}
        </div>
      )}
      {attaching && <MaterialDialog company={companyId} material={null} jobId={jobId} onClose={() => setAttaching(false)} />}
    </section>
  );
}

function QuestionItem({ q, jobId }: { q: { id: string; full_name: string; material: string; question: string; asked_at: string; answer: string | null }; jobId: string }) {
  const qc = useQueryClient();
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  async function send() {
    setBusy(true);
    const { error } = await supabase.rpc("answer_training_question", { _question: q.id, _answer: text.trim() });
    setBusy(false);
    if (error) { toast.error(errMsg(error)); return; }
    toast.success("Resposta enviada para o celular da pessoa");
    setText("");
    void qc.invalidateQueries({ queryKey: ["job-training-questions", jobId] });
    void qc.invalidateQueries({ queryKey: ["job-training-status", jobId] });
  }
  return (
    <div className={cn("rounded-xl border p-3 text-sm", !q.answer && "border-destructive/40")}>
      <p><strong>{q.full_name}</strong> · {q.material} · <span className="text-muted-foreground">{fmtDate(q.asked_at)}</span></p>
      <p className="mt-1">“{q.question}”</p>
      {q.answer ? <p className="mt-1 rounded-lg bg-success-soft px-2 py-1 text-success">Respondido: {q.answer}</p> : (
        <div className="mt-2 space-y-2">
          <Textarea rows={2} maxLength={1000} value={text} onChange={(e) => setText(e.target.value)} placeholder="Responda aqui (qualquer pessoa da equipe com acesso pode responder)" />
          <Button size="sm" variant="cta" disabled={busy || text.trim().length < 2} onClick={() => void send()}>{busy ? "Enviando…" : "Responder"}</Button>
        </div>
      )}
    </div>
  );
}
