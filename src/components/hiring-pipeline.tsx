import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Ban, BellRing, ChevronRight, MapPin, UserMinus, UsersRound, History } from "lucide-react";
import { travelBadge } from "@/lib/travel";
import { jobTravelQuery } from "@/lib/contractor-queries";
import { BlockProfessionalDialog } from "@/components/block-professional";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { supabase } from "@/integrations/supabase/client";
import { errMsg } from "@/lib/format";
import { PersonPhoto } from "@/components/hired-team";
import { canDismiss, canRemind, FILTERS, onePerPerson, filterCount, filterRows, funnelCounts, pendency, remindResult, type PipelineRow, type Tone } from "@/lib/pipeline";

const TONE: Record<Tone, string> = {
  ok: "bg-primary-soft text-primary",
  wait: "bg-cta-soft text-cta-ink",
  alert: "bg-destructive/10 text-destructive",
  off: "bg-muted text-muted-foreground",
};

/** Where each person of the job is (applied → hired → confirmed → entered → left → paid) and what is missing. */
export function HiringPipeline({ jobId, companyId, canAct }: { jobId: string; companyId: string; canAct: boolean }) {
  const qc = useQueryClient();
  const [filter, setFilter] = useState("todos");
  const [blocking, setBlocking] = useState<{ pro: string; name: string } | null>(null);
  const [dismissing, setDismissing] = useState<PipelineRow | null>(null);
  const [hiringAll, setHiringAll] = useState(false);
  const travel = useQuery(jobTravelQuery(jobId));
  const travelOf = (app: string) => travelBadge(travel.data?.get(app));
  const q = useQuery({
    queryKey: ["job-pipeline", jobId],
    queryFn: async () => {
      const { data, error } = await supabase.rpc("job_pipeline", { _job: jobId });
      if (error) throw error;
      return (data ?? []) as PipelineRow[];
    },
    refetchInterval: 60_000,
  });
  const exits = useQuery({
    queryKey: ["job-exit-outcomes", jobId, "map"],
    queryFn: async () => {
      const { data, error } = await supabase.rpc("job_exit_outcomes", { _job: jobId });

      if (error) return new Map<string, string>();
      return new Map((data ?? []).map((x) => [x.booking_id, x.exit_outcome]));
    },
  });
  const cancels = useQuery({
    queryKey: ["job-cancel-info", jobId],
    queryFn: async () => {
      const { data, error } = await supabase.rpc("job_cancel_info", { _job: jobId });
      if (error) return new Map<string, { cancelled_at: string | null; late_cancellation: boolean }>();
      return new Map((data ?? []).map((x) => [x.booking_id, { cancelled_at: x.cancelled_at, late_cancellation: x.late_cancellation }]));
    },
  });
  const remind = useMutation({
    mutationFn: async (bookings: string[] | null) => {
      const { data, error } = await supabase.rpc("remind_presence", { _job: jobId, ...(bookings ? { _bookings: bookings } : {}) });
      if (error) throw error;
      return data as { sent: number; recent: number };
    },
    onSuccess: (r) => { toast.success(remindResult(r.sent, r.recent)); void qc.invalidateQueries({ queryKey: ["job-pipeline", jobId] }); },
    onError: (e) => toast.error(errMsg(e)),
  });

  if (q.isLoading || q.isError || !q.data?.length) return null;
  const rows = onePerPerson(q.data.map((r) => {
    const c = r.booking_id ? cancels.data?.get(r.booking_id) : undefined;
    return { ...r, exit_outcome: r.booking_id ? exits.data?.get(r.booking_id) ?? null : null, cancelled_at: c?.cancelled_at ?? null, late_cancellation: c?.late_cancellation ?? null };
  }));
  const funnel = funnelCounts(rows);
  const shown = filterRows(rows, filter);
  const remindable = rows.filter((r) => canRemind(r));
  const waiting = filterCount(rows, "sem_confirmar");
  const candidates = filterCount(rows, "analise");

  return (
    <section aria-labelledby="etapas-titulo" className="rounded-2xl border bg-card p-4 shadow-card">
      <div className="mb-3 flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 id="etapas-titulo" className="text-lg font-extrabold">Etapas da contratação</h2>
          <p className="text-sm text-muted-foreground">Em que fase cada pessoa está e o que ainda falta.</p>
        </div>
        <div className="flex flex-wrap gap-2">
        {canAct && candidates > 0 && (
          <Button variant="outline" size="sm" onClick={() => setHiringAll(true)}><UsersRound /> Contratar todos ({candidates})</Button>
        )}
        {canAct && waiting > 0 && (
          <Button variant="cta" size="sm" disabled={!remindable.length || remind.isPending} onClick={() => remind.mutate(null)}
            title={remindable.length ? undefined : "Todos já receberam um lembrete nas últimas 2 horas"}>
            <BellRing /> Pedir confirmação{remindable.length ? ` (${remindable.length})` : ""}
          </Button>
        )}
        </div>
      </div>

      <ol className="mb-4 grid grid-cols-3 gap-1.5 sm:grid-cols-6" aria-label="Funil">
        {funnel.map((f, i) => (
          <li key={f.id} className="relative rounded-xl bg-muted/60 px-2 py-2 text-center">
            <span className="block text-xl font-extrabold tabular-nums">{f.count}</span>
            <span className="block text-[11px] font-semibold leading-tight text-muted-foreground">{f.label}</span>
            {i < funnel.length - 1 && <ChevronRight aria-hidden className="absolute -right-2.5 top-1/2 z-10 hidden size-4 -translate-y-1/2 text-muted-foreground sm:block" />}
          </li>
        ))}
      </ol>

      <div className="mb-2 flex gap-1.5 overflow-x-auto pb-1" role="tablist" aria-label="Filtrar por etapa">
        {FILTERS.map((f) => {
          const n = filterCount(rows, f.id);
          if (f.id !== "todos" && !n) return null;
          const on = filter === f.id;
          return (
            <button key={f.id} role="tab" aria-selected={on} onClick={() => setFilter(f.id)}
              className={`shrink-0 rounded-full border px-3 py-1 text-xs font-bold ${on ? "border-primary bg-primary text-primary-foreground" : "bg-background text-foreground"}`}>
              {f.label} <span className="opacity-70">{n}</span>
            </button>
          );
        })}
      </div>

      <ul className="divide-y">
        {shown.map((r, i) => {
          const p = pendency(r);
          return (
            <li key={r.application_id} className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 py-2.5">
              <PersonPhoto path={r.avatar_url} name={r.full_name} className="size-10 text-sm" />
              <span className="min-w-0">
                <span className="block truncate font-semibold"><span className="mr-1.5 text-xs font-extrabold text-muted-foreground tabular-nums">{i + 1}.</span>{r.full_name ?? "Profissional"}{r.role_label && <span className="font-normal text-muted-foreground"> · {r.role_label}</span>}</span>
                <span className={`mt-0.5 inline-block rounded-md px-1.5 py-0.5 text-xs font-bold ${TONE[p.tone]}`}>{p.text}</span>
                {r.history.length > 0 && <span className="mt-0.5 flex items-center gap-1 text-xs text-muted-foreground" title="Tentativas anteriores nesta vaga"><History className="size-3 shrink-0" /> Antes: {r.history.join(" · ").toLowerCase()}</span>}
                {travelOf(r.application_id) && p.tone !== "off" && !r.cancelled_at && <span className={`mt-0.5 block text-xs font-semibold ${{ near: "text-success", far: "text-cta-ink", info: "text-muted-foreground" }[travelOf(r.application_id)!.tone]}`}><MapPin className="inline size-3" /> {travelOf(r.application_id)!.text}</span>}
              </span>
              <span className="flex items-center gap-1">
                {canAct && canRemind(r) && r.booking_id && <Button size="sm" variant="ghost" disabled={remind.isPending} onClick={() => remind.mutate([r.booking_id!])}>Lembrar</Button>}
                {canAct && canDismiss(r) && <Button size="sm" variant="ghost" onClick={() => setDismissing(r)}><UserMinus /> Dispensar</Button>}
                {canAct && <Button size="icon" variant="ghost" className="size-8 text-muted-foreground hover:text-destructive" aria-label={`Não trabalhar mais com ${r.full_name ?? "esta pessoa"}`} title="Não trabalhar mais com esta pessoa"
                  onClick={() => setBlocking({ pro: r.professional_id, name: r.full_name ?? "Profissional" })}><Ban className="size-4" /></Button>}
              </span>
            </li>
          );
        })}
        {!shown.length && <li className="py-3 text-sm text-muted-foreground">Ninguém nesta etapa.</li>}
      </ul>
      {hiringAll && <HireAllDialog jobId={jobId} candidates={candidates} onClose={() => setHiringAll(false)} onDone={() => { void qc.invalidateQueries({ queryKey: ["job-pipeline", jobId] }); void qc.invalidateQueries({ queryKey: ["job", jobId] }); }} />}
      {dismissing && <DismissDialog row={dismissing} onClose={() => setDismissing(null)} onDone={() => { void qc.invalidateQueries({ queryKey: ["job-pipeline", jobId] }); void qc.invalidateQueries({ queryKey: ["job", jobId] }); }} />}
      {blocking && <BlockProfessionalDialog companyId={companyId} professionalId={blocking.pro} name={blocking.name} onClose={() => setBlocking(null)} />}
    </section>
  );
}

const DISMISS_REASONS = ["O evento diminuiu", "O evento foi cancelado", "Mudamos a equipe", "Contratei por engano"];

/** The company cancels someone it hired, before the person enters. The reserve list is called automatically. */
function DismissDialog({ row, onClose, onDone }: { row: PipelineRow; onClose: () => void; onDone: () => void }) {
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const soon = new Date(row.starts_at).getTime() - Date.now() < 24 * 3600_000;
  async function confirm() {
    setBusy(true);
    const { error } = await supabase.rpc("dismiss_booking", { _booking: row.booking_id!, _reason: reason });
    setBusy(false);
    if (error) { toast.error(errMsg(error)); return; }
    toast.success(`${(row.full_name ?? "A pessoa").split(" ")[0]} foi avisado(a). A vaga voltou a ficar aberta.`);
    onDone();
    onClose();
  }
  return (
    <Dialog open onOpenChange={(o) => { if (!o && !busy) onClose(); }}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Dispensar {row.full_name ?? "esta pessoa"}?</DialogTitle>
          <DialogDescription>A contratação é cancelada, a pessoa recebe o motivo e a vaga volta a ficar aberta (a lista de reserva é chamada). Não conta como falta para ela.</DialogDescription>
        </DialogHeader>
        {soon && <p className="rounded-xl bg-cta-soft p-3 text-sm font-semibold text-cta-ink">Faltam menos de 24 horas para o evento. Avise a pessoa também por telefone, se puder.</p>}
        <div className="flex flex-wrap gap-1.5">{DISMISS_REASONS.map((r) => <button key={r} type="button" onClick={() => setReason(r)} className="rounded-full border bg-background px-2.5 py-1 text-xs">{r}</button>)}</div>
        <Textarea value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} rows={2} placeholder="Motivo (a pessoa vai ler)" />
        <DialogFooter>
          <Button variant="ghost" disabled={busy} onClick={onClose}>Voltar</Button>
          <Button variant="destructive" disabled={busy || reason.trim().length < 3} onClick={() => void confirm()}>Dispensar</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Hires every candidate in order of application until the spots run out; the database applies every rule to each one. */
function HireAllDialog({ jobId, candidates, onClose, onDone }: { jobId: string; candidates: number; onClose: () => void; onDone: () => void }) {
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ hired: number; skipped: { name: string; reason: string }[] } | null>(null);
  async function go() {
    setBusy(true);
    const { data, error } = await supabase.rpc("hire_all_candidates", { _job: jobId });
    setBusy(false);
    if (error) { toast.error(errMsg(error)); return; }
    const r = data as unknown as { hired: number; skipped: { name: string; reason: string }[] };
    setResult(r);
    onDone();
    if (r.hired) toast.success(`${r.hired} ${r.hired === 1 ? "pessoa contratada" : "pessoas contratadas"}`);
  }
  return (
    <Dialog open onOpenChange={(o) => { if (!o && !busy) onClose(); }}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{result ? "Pronto" : `Contratar os ${candidates} candidatos?`}</DialogTitle>
          <DialogDescription>
            {result ? `${result.hired} ${result.hired === 1 ? "pessoa foi contratada e avisada" : "pessoas foram contratadas e avisadas"}.`
              : "Contratamos pela ordem de candidatura até acabarem as vagas de cada função. Quem já tem outro trabalho no mesmo horário fica de fora. Todos são avisados na hora."}
          </DialogDescription>
        </DialogHeader>
        {result && result.skipped.length > 0 && (
          <div className="max-h-56 space-y-1 overflow-y-auto rounded-xl bg-muted p-3 text-sm">
            <p className="font-semibold">Ficaram de fora ({result.skipped.length}):</p>
            {result.skipped.map((s, i) => <p key={i}><strong>{s.name}</strong> · {s.reason}</p>)}
          </div>
        )}
        <DialogFooter>
          {result ? <Button onClick={onClose}>Fechar</Button> : <>
            <Button variant="ghost" disabled={busy} onClick={onClose}>Voltar</Button>
            <Button variant="cta" disabled={busy} onClick={() => void go()}>{busy ? "Contratando…" : "Contratar todos"}</Button>
          </>}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
