import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { AlertTriangle, CheckCircle2, Clock, ShieldCheck, XCircle } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { EmptyState, PageHeader, Spinner } from "@/components/gj";
import { brl, errMsg, fmtShift } from "@/lib/format";
import { reviewFlags } from "@/lib/job-approval";

export const Route = createFileRoute("/_authenticated/admin/vagas")({
  head: () => ({ meta: [{ title: "Vagas para aprovar — GiraJob" }] }),
  component: JobReview,
});

type Role = { label: string; positions: number; pay: number };

const REASONS = ["Valor da diária abaixo do praticado.", "Descrição incompleta: diga o que a pessoa vai fazer.", "Parece vaga falsa ou fora do perfil da GiraJob."];

function JobReview() {
  const qc = useQueryClient();
  const [rejecting, setRejecting] = useState<string | null>(null);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const q = useQuery({
    queryKey: ["admin-jobs-review"],
    queryFn: async () => {
      const { data, error } = await supabase.rpc("admin_jobs_for_review");
      if (error) throw error;
      return data;
    },
    refetchInterval: 60_000,
  });

  async function decide(jobId: string, approve: boolean) {
    setBusy(jobId);
    const { data, error } = await supabase.rpc("admin_review_job", { _job: jobId, _approve: approve, ...(approve ? {} : { _reason: reason.trim() }) });
    setBusy(null);
    if (error) { toast.error(errMsg(error)); return; }
    const n = (data as { notified?: number } | null)?.notified ?? 0;
    toast.success(approve ? `Vaga aprovada. ${n} ${n === 1 ? "profissional avisado" : "profissionais avisados"}.` : "Vaga recusada. A empresa recebeu o motivo.");
    setRejecting(null); setReason("");
    void qc.invalidateQueries({ queryKey: ["admin-jobs-review"] });
    void qc.invalidateQueries({ queryKey: ["admin-nav-counts"] });
  }

  const rows = q.data ?? [];
  return (
    <div className="space-y-6">
      <PageHeader title="Vagas para aprovar" subtitle="Toda vaga nova passa por aqui antes de entrar no ar, menos as das empresas marcadas para publicar sem análise em Clientes. Prazo: 12 horas." />
      {q.isLoading ? <Spinner /> : q.isError ? <p role="alert" className="text-destructive">Não foi possível carregar a fila.</p> : !rows.length ? (
        <EmptyState icon={ShieldCheck} title="Nenhuma vaga esperando" text="Quando uma empresa publicar, a vaga aparece aqui para você aprovar ou recusar." />
      ) : (
        <ul className="space-y-3">
          {rows.map((j) => {
            const f = reviewFlags(j.starts_at, j.submitted_at);
            const roles = (j.roles as Role[] | null) ?? [];
            return (
              <li key={j.job_id} className="space-y-3 rounded-2xl border bg-card p-4 shadow-card">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-lg font-extrabold">{j.title}</span>
                      {f.urgent && <span className="flex items-center gap-1 rounded-full bg-destructive-soft px-2 py-0.5 text-xs font-bold text-destructive"><AlertTriangle className="size-3.5" /> Urgente: começa em menos de 24 h</span>}
                      <span className={`flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-bold ${f.late ? "bg-warning-soft text-warning" : "bg-muted text-muted-foreground"}`}><Clock className="size-3.5" /> Enviada {f.waited}</span>
                    </div>
                    <p className="mt-1 text-sm text-muted-foreground">
                      <strong className="text-foreground">{j.company_name}</strong> · {Number(j.company_jobs) ? `${j.company_jobs} ${Number(j.company_jobs) === 1 ? "vaga aprovada antes" : "vagas aprovadas antes"}` : "primeira vaga"}
                    </p>
                    <p className="text-sm">{fmtShift(j.starts_at, j.ends_at)} · {j.venue_name ? `${j.venue_name}, ` : ""}{j.city}/{j.state} · {j.payer === "girajob" ? "Paga pela GiraJob" : "Empresa paga direto"}</p>
                  </div>
                  <div className="text-right text-sm"><span className="block text-xl font-extrabold">{j.positions}</span><span className="text-muted-foreground">vagas</span></div>
                </div>
                {!!roles.length && (
                  <div className="flex flex-wrap gap-1.5">
                    {roles.map((r, i) => <span key={i} className="rounded-lg bg-muted px-2 py-1 text-xs font-semibold">{r.positions}× {r.label} · {brl(r.pay)}</span>)}
                  </div>
                )}
                {!roles.length && <p className="text-sm">Diária: <strong>{brl(j.pay_amount)}</strong></p>}
                <p className="whitespace-pre-line text-sm text-muted-foreground">{j.description}</p>
                {j.requirements && <p className="whitespace-pre-line text-sm"><strong>Requisitos:</strong> {j.requirements}</p>}

                {rejecting === j.job_id ? (
                  <div className="space-y-2 rounded-xl bg-muted p-3">
                    <p className="text-sm font-semibold">Motivo da recusa (a empresa vai ler)</p>
                    <div className="flex flex-wrap gap-1.5">
                      {REASONS.map((r) => <button key={r} type="button" onClick={() => setReason(r)} className="rounded-full border bg-background px-2.5 py-1 text-xs">{r}</button>)}
                    </div>
                    <Textarea value={reason} onChange={(e) => setReason(e.target.value)} rows={2} placeholder="Explique o que a empresa precisa ajustar" />
                    <div className="flex gap-2">
                      <Button variant="destructive" size="sm" disabled={busy === j.job_id || !reason.trim()} onClick={() => decide(j.job_id, false)}><XCircle /> Recusar vaga</Button>
                      <Button variant="ghost" size="sm" onClick={() => { setRejecting(null); setReason(""); }}>Cancelar</Button>
                    </div>
                  </div>
                ) : (
                  <div className="flex flex-wrap gap-2">
                    <Button variant="cta" size="sm" disabled={busy === j.job_id} onClick={() => decide(j.job_id, true)}><CheckCircle2 /> Aprovar e publicar</Button>
                    <Button variant="outline" size="sm" disabled={busy === j.job_id} onClick={() => { setRejecting(j.job_id); setReason(""); }}><XCircle /> Recusar</Button>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
