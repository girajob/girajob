import { JobExtrasInUse, JobExtrasMore } from "@/components/job-extras";
import { RoleDaysEditor } from "@/components/event-days";
import { JobDaysBoard } from "@/components/job-days-board";
import { CancelEventButton } from "@/components/cancel-event";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { AlertTriangle, CircleDollarSign, ClipboardList, Copy, MapPin, MapPinCheck, Pencil, Star, UserPlus, Users, BarChart3, Share2, KeyRound } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useCan, useMe } from "@/lib/session";
import { Button } from "@/components/ui/button";
import { TeamMessageButton } from "@/components/team-message";
import { JobMessages, JobMessagesTitle } from "@/components/job-messages";
import { SubstituteCallButton, SubstituteCalls } from "@/components/substitute-call";
import { Progress } from "@/components/ui/progress";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { EmptyState, PageHeader, Spinner, StatusPill } from "@/components/gj";
import { inReview, jobPill, rejected } from "@/lib/job-approval";
import { jobShareUrl } from "@/lib/share";
import { applicantsQuery, type RoleApplicant } from "@/lib/contractor-queries";
import { useState } from "react";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { filterCandidates, hireApplicant, roleIsFull, type CandidateFilter } from "@/lib/role-candidates";
import { jobRolesQuery, roleAvailabilityQuery, jobQuery } from "@/lib/pro-queries";
import { StatusHistory } from "@/components/status-history";
import { WaitlistPanel } from "@/components/job-presence";
import { HiredTeam, PersonPhoto } from "@/components/hired-team";
import { RatingBadgeView, useRatingBadges } from "@/components/rating-badge";
import { jobTravelQuery } from "@/lib/contractor-queries";
import { cityLabel, travelBadge } from "@/lib/travel";
import { HiringPipeline } from "@/components/hiring-pipeline";
import { JobTimeConflicts, JobTimeHistory } from "@/components/job-time-changes";
import { PublishPlanNote } from "@/components/company-plan";
import { jobWaitlistQuery } from "@/lib/presence-queries";
import { ExpandRoleDialog } from "@/components/expand-role";
import { canExpand } from "@/lib/expand";
import { reviewWindow } from "@/lib/team";
import { JobSeriesBar } from "@/components/job-series";
import { brl, errMsg, fmtDate, fmtShift, fmtTime } from "@/lib/format";
import { fillRate } from "@/lib/jobs";
import type { Database } from "@/integrations/supabase/types";

export const Route = createFileRoute("/_authenticated/contratante/vagas/$id")({
  head: () => ({ meta: [{ title: "Candidatos por cargo — GiraJob" }, { name: "description", content: "Gerencie candidatos, preenchimento e contratação por cargo do seu evento GiraJob." }, { property: "og:title", content: "Candidatos por cargo — GiraJob" }, { property: "og:description", content: "Seleção da equipe com avaliações e histórico de presença." }, { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" }] }),
  component: ManageJob,
});

type JobStatus = Database["public"]["Enums"]["job_status"];

function ManageJob() {
  const { data: me } = useMe();
  const canVagas = useCan("vagas"), canEdit = useCan("editar_vagas"), canMoney = useCan("financeiro"), canGate = useCan("portaria"), canLists = useCan("listas"), canMsg = useCan("mensagens"), canExit = useCan("saida");
  const { id } = Route.useParams();
  const qc = useQueryClient();
  const job = useQuery(jobQuery(id));
  const apps = useQuery(applicantsQuery(id));
  const [roleFilter, setRoleFilter] = useState("");
  const [view, setView] = useState<"board" | "list">("list");
  const [filter, setFilter] = useState<CandidateFilter>("all");
  const roles = useQuery(jobRolesQuery(id));
  const availability = useQuery(roleAvailabilityQuery(id));
  const waitlist = useQuery(jobWaitlistQuery(id));
  const [busy, setBusy] = useState(false);
  const refresh = () => { qc.invalidateQueries(); };

  async function setStatus(status: JobStatus) {
    const { data, error } = await supabase.from("jobs").update({ status }).eq("id", id).select("status, approval").single();
    if (error) { toast.error(errMsg(error)); return; }
    if (status === "published" && data.approval !== "aprovada") toast.success("Vaga enviada para análise", { description: "A GiraJob confere em até 12 horas." });
    else if (status === "published") {
      const { data: a } = await supabase.rpc("announce_job", { _job: id });
      const n = (a as { notified?: number } | null)?.notified ?? 0;
      toast.success(n ? `Vaga no ar. ${n} ${n === 1 ? "profissional foi avisado" : "profissionais foram avisados"}.` : "Vaga atualizada");
    } else toast.success("Vaga atualizada");
    refresh();
  }
  async function runAction(appId: string, action: Action) {
    if (action === "hire") {
      const applicant = apps.data?.find((item) => item.application_id === appId);
      if (!applicant) throw new Error("Candidatura não encontrada");
      await hireApplicant(appId, applicant.status, async (applicationId) => {
        const { error } = await supabase.rpc("set_application_status", { _app: applicationId, _status: "approved" });
        if (error) throw error;
      }, async (applicationId) => {
        const { error } = await supabase.rpc("confirm_hire", { _app: applicationId });
        if (error) throw error;
      });
    } else {
      const { error } = await supabase.rpc("set_application_status", { _app: appId, _status: action });
      if (error) throw error;
    }
  }
  async function appAction(appId: string, action: Action) {
    if (busy) return;
    setBusy(true);
    try { await runAction(appId, action); toast.success(action === "hire" ? "Contratação confirmada!" : "Candidatura atualizada"); }
    catch (error) { toast.error(errMsg(error)); }
    finally { setBusy(false); refresh(); }
  }
  async function reserveAction(run: () => PromiseLike<{ error: unknown }>, done: string) {
    if (busy) return;
    setBusy(true);
    try { const { error } = await run(); if (error) throw error; toast.success(done); }
    catch (error) { toast.error(errMsg(error)); }
    finally { setBusy(false); refresh(); }
  }
  async function addToTeam(professionalId: string) {
    const companyId = job.data?.company_id;
    if (!companyId) return;
    const { error } = await supabase.from("company_favorites").insert({ company_id: companyId, professional_id: professionalId });
    if (error) { toast.error(errMsg(error)); return; }
    toast.success("Adicionado à Minha equipe"); refresh();
  }
  const addToReserve = (appId: string) => reserveAction(() => supabase.rpc("add_to_waitlist", { _application: appId }), "Colocado na lista de reserva");
  const removeFromReserve = (waitlistId: string) => reserveAction(() => supabase.rpc("remove_from_waitlist", { _waitlist: waitlistId }), "Removido da lista de reserva");
  async function batchAction(ids: string[], action: Action) {
    setBusy(true);
    let ok = 0; const fails: string[] = [];
    try {
      for (const appId of ids) {
        try { await runAction(appId, action); ok++; } catch (error) { fails.push(errMsg(error)); }
      }
      if (ok) toast.success(`${ok} candidatura(s) atualizada(s)`);
      if (fails.length) toast.error(`${fails.length} não puderam ser atualizadas: ${fails[0]}`);
    } finally { setBusy(false); refresh(); }
  }

  if (job.isLoading) return <Spinner />;
  const j = job.data;
  if (!j) return <EmptyState icon={Users} title="Vaga não encontrada" />;
  const hired = apps.data?.filter((a) => a.status === "hired").length ?? 0;
  const selectedId = roleFilter || roles.data?.[0]?.id || "legacy";
  const selectedRole = roles.data?.find((role) => role.id === selectedId);
  const roleApps = (apps.data ?? []).filter((applicant) => selectedId === "legacy" ? !applicant.job_role_id : applicant.job_role_id === selectedId);
  const filled = selectedRole ? availability.data?.find((item) => item.job_role_id === selectedRole.id)?.filled : hired;
  const capacity = selectedRole?.positions ?? j.positions;
  const full = filled !== undefined && roleIsFull(filled, capacity);
  const filtered = filterCandidates(roleApps, filter);
  const roleQueue = (waitlist.data ?? []).filter((w) => (selectedId === "legacy" ? !w.job_role_id : w.job_role_id === selectedId));
  const reserved = new Set(roleQueue.filter((w) => w.status === "aguardando" || w.status === "chamado").map((w) => w.application_id));
  const names = Object.fromEntries((apps.data ?? []).map((a) => [a.application_id, a.full_name ?? "Profissional"]));
  const jobOpen = ["published", "paused", "filled"].includes(j.status) && new Date(j.starts_at) > new Date();
  const canHire = !busy && !availability.isLoading && !availability.isError && filled !== undefined && !full && ["published", "paused"].includes(j.status);

  return (
    <div className="space-y-6">
      <PageHeader title={j.title} subtitle={`${fmtShift(j.starts_at, j.ends_at)} · ${j.city}/${j.state} · ${brl(j.pay_amount)}`}
        action={<StatusPill {...jobPill(j)} />} />
      {inReview(j) && (
        <div role="status" className="rounded-2xl border border-cta/40 bg-cta-soft p-4 text-sm text-cta-ink">
          <p className="font-extrabold">Vaga em análise pela GiraJob</p>
          <p>Conferimos em até 12 horas. Assim que for aprovada, ela entra no ar e os profissionais da região recebem o aviso.</p>
        </div>
      )}
      {j.status === "draft" && !inReview(j) && canEdit && <PublishPlanNote companyId={j.company_id} />}
      {rejected(j) && (
        <div role="alert" className="rounded-2xl border border-destructive/40 bg-destructive/10 p-4 text-sm text-destructive">
          <p className="font-extrabold">Vaga não aprovada</p>
          {j.approval_note && <p>Motivo: {j.approval_note}</p>}
          <p className="mt-1 text-foreground">Ajuste o que for preciso em Editar e envie de novo.</p>
        </div>
      )}
      {j.series_id && <JobSeriesBar seriesId={j.series_id} />}
      <div className="flex flex-wrap gap-2">
        {canEdit && j.status !== "closed" && (
          <Button asChild variant="outline"><Link to="/contratante/vagas/$id/editar" params={{ id }}><Pencil /> Editar</Link></Button>
        )}
        {canEdit && canExpand(j) && !!roles.data?.length && (
          <ExpandRoleDialog roles={roles.data} defaultRoleId={selectedRole?.id} onDone={refresh}
            filled={Object.fromEntries((availability.data ?? []).map((item) => [item.job_role_id, Number(item.filled)]))} />
        )}
        {canEdit && <Button asChild variant="outline"><Link to="/contratante/vagas/nova" search={{ de: id }}><Copy /> Duplicar</Link></Button>}
        {j.status !== "draft" && (canVagas || canGate) && <Button asChild variant="outline"><Link to="/contratante/vagas/$id/checkin" params={{ id }}><MapPinCheck /> Check-in</Link></Button>}
        {j.status !== "draft" && hired > 0 && (canVagas || canGate || canMsg) && new Date(j.ends_at).getTime() > Date.now() - 24 * 3600_000 && <TeamMessageButton jobId={id} endsAt={j.ends_at} />}
        {me?.isOwner && j.status !== "draft" && new Date(j.ends_at).getTime() > Date.now() && <Button asChild variant="outline"><a href={`/contratante/acessos?evento=${id}`}><KeyRound /> Convidar portaria deste evento</a></Button>}
        {j.status !== "draft" && canVagas && <SubstituteCallButton jobId={id} startsAt={j.starts_at} endsAt={j.ends_at} status={j.status} roles={(roles.data ?? []).map((r) => ({ id: r.id, label: r.label, pay_amount: r.pay_amount }))} eventTitle={j.title} eventCity={j.city} payAmount={Number(j.pay_amount)} />}
        {j.status !== "draft" && (canGate || canLists) && <Button asChild variant="outline"><Link to="/contratante/vagas/$id/presenca" params={{ id }}><ClipboardList /> Lista de presença</Link></Button>}
        {canMoney && j.status !== "draft" && new Date(j.starts_at) <= new Date() && hired > 0 && <Button asChild variant="outline"><Link to="/contratante/vagas/$id/vendas" params={{ id }}><BarChart3 /> Vendas dos caixas</Link></Button>}
        {canVagas && new Date(j.starts_at) <= new Date() && hired > 0 && <Button asChild variant={reviewWindow(j.ends_at) === "open" ? "cta" : "outline"}><Link to="/contratante/vagas/$id/avaliar" params={{ id }}><Star /> Avaliar equipe</Link></Button>}
        {(j.status === "published" || j.status === "filled") && j.approval === "aprovada" && (
          <Button variant="outline" onClick={async () => {
            const url = jobShareUrl(window.location.origin, id);
            try { await navigator.clipboard.writeText(url); toast.success("Link da vaga copiado", { description: "Cole no Instagram, WhatsApp ou onde quiser divulgar." }); } catch { toast.info(url); }
          }}><Share2 /> Divulgar vaga</Button>
        )}
        {canMoney && <Button asChild variant="outline"><Link to="/contratante/pagamentos"><CircleDollarSign /> Pagamentos</Link></Button>}
        {canEdit && j.status === "draft" && !inReview(j) && me?.company?.approval === "aprovada" && <Button variant="cta" onClick={() => setStatus("published")}>{me?.company?.publish_trusted ? "Publicar" : "Enviar para análise"}</Button>}
        {j.status === "published" && <Button variant="secondary" onClick={() => setStatus("paused")}>Pausar</Button>}
        {j.status === "paused" && <Button variant="cta" onClick={() => setStatus("published")}>Reabrir</Button>}
        {j.status !== "closed" && j.status !== "draft" && canEdit && new Date(j.starts_at) > new Date() && <CancelEventButton job={j} />}
        {j.status !== "closed" && j.status !== "draft" && new Date(j.starts_at) <= new Date() && (
          <AlertDialog>
            <AlertDialogTrigger asChild><Button variant="destructive">Encerrar</Button></AlertDialogTrigger>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>Deseja realmente encerrar o evento?</AlertDialogTitle>
                <AlertDialogDescription asChild>
                  <div className="space-y-2 text-sm">
                    <p><strong>{j.title}</strong> · {fmtShift(j.starts_at, j.ends_at)}</p>
                    <ul className="list-disc space-y-1 pl-5">
                      <li>Para de receber candidaturas e não dá para chamar substituto.</li>
                      <li><strong>Não dá para reabrir depois.</strong></li>
                      {hired > 0 && <li>{hired} {hired === 1 ? "pessoa contratada continua" : "pessoas contratadas continuam"} na lista para portaria, avaliação e pagamento.</li>}
                      {new Date(j.ends_at) > new Date() && <li>O evento ainda não terminou pelo horário (fim às {fmtTime(j.ends_at)}).</li>}
                    </ul>
                  </div>
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>Não, voltar</AlertDialogCancel>
                <AlertDialogAction className="bg-destructive text-destructive-foreground hover:bg-destructive/90" onClick={() => setStatus("closed")}>Sim, encerrar</AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        )}
      </div>
      {j.cancelled_at && <p role="status" className="rounded-2xl bg-destructive/10 px-4 py-3 text-sm font-semibold text-destructive">Evento cancelado em {fmtDate(j.cancelled_at)}.{j.cancel_note ? ` Motivo: ${j.cancel_note}` : ""} A equipe foi avisada.</p>}
      <div className="rounded-2xl border bg-card p-4 shadow-card">
        <div className="mb-2 flex justify-between text-sm font-semibold"><span>Preenchimento</span><span>{hired}/{j.positions}</span></div>
        <Progress value={fillRate(hired, j.positions)} />
      </div>
      {j.status !== "draft" && canVagas && <JobTimeConflicts jobId={id} />}
      {j.status !== "draft" && <JobTimeHistory jobId={id} />}
      {j.status !== "draft" && (canVagas || canGate) && <SubstituteCalls jobId={id} canClose={canVagas} />}
      {j.status !== "draft" && <HiredTeam jobId={id} canAct={canExit} canLists={canLists} />}
      {j.status !== "draft" && hired > 0 && (canMsg || canVagas || canGate) && (
        <section id="recados" className="space-y-3">
          <JobMessagesTitle />
          <JobMessages jobId={id} />
        </section>
      )}
      <JobDaysBoard jobId={id} />
      {(canVagas || canGate) && <RoleDaysEditor jobId={id} roles={(roles.data ?? []).map((r) => ({ id: r.id, label: r.label }))} canEdit={canVagas && j.status !== "closed"} />}
      <JobExtrasInUse jobId={id} companyId={j.company_id} canVagas={canVagas} canGate={canGate} canMoney={canMoney} closed={j.status === "closed"} />
      {j.status !== "draft" && <HiringPipeline jobId={id} companyId={j.company_id} canAct={canVagas} />}
      <section>
        <h2 className="mb-3 text-xl font-extrabold">Candidatos</h2>
        {roles.isLoading || apps.isLoading ? <Spinner /> : roles.isError || apps.isError ? <p role="alert" className="text-destructive">Não foi possível carregar os candidatos. <Button variant="ghost" onClick={refresh}>Tentar novamente</Button></p> : <>
          <Tabs value={selectedId} onValueChange={(value) => { setRoleFilter(value); setFilter("all"); }}>
            <div className="overflow-x-auto pb-1">
              <TabsList aria-label="Cargos do evento" className="h-auto justify-start gap-1 bg-transparent">
                {roles.data?.map((role) => <TabsTrigger key={role.id} value={role.id}>{role.label} <span className="ml-2 text-xs text-primary">{newLabel(apps.data?.filter((a) => a.job_role_id === role.id && a.status === "applied").length ?? 0)}</span></TabsTrigger>)}
                {(!roles.data?.length || apps.data?.some((a) => !a.job_role_id)) && <TabsTrigger value="legacy">{roles.data?.length ? "Sem cargo (antigas)" : "Candidatos do evento"} <span className="ml-2 text-xs text-primary">{newLabel(apps.data?.filter((a) => !a.job_role_id && a.status === "applied").length ?? 0)}</span></TabsTrigger>}
              </TabsList>
            </div>
          </Tabs>
          <div className="my-4 space-y-2 border-y py-4">
            <div className="flex flex-wrap justify-between gap-2 text-sm font-semibold"><span>{filled === undefined ? "Carregando preenchimento…" : `${filled} de ${capacity} preenchidas`}</span>{full && <span className="text-success">Cargo completo</span>}</div>
            <Progress aria-label="Preenchimento do cargo" value={fillRate(filled ?? 0, capacity)} />
            {availability.isError && <p role="alert" className="text-sm text-destructive">Não foi possível conferir o preenchimento. <Button variant="ghost" onClick={() => void availability.refetch()}>Tentar novamente</Button></p>}
          </div>
          <WaitlistPanel rows={roleQueue} names={names} busy={busy} canCall={jobOpen && !full && !!selectedRole}
            onCall={() => { if (selectedRole) void reserveAction(() => supabase.rpc("call_from_waitlist", { _job_role: selectedRole.id }), "Reserva chamada"); }}
            onRemove={(wid) => void removeFromReserve(wid)} />
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <Tabs value={filter} onValueChange={(value) => { if (value === "all" || value === "new" || value === "reliable") setFilter(value); }}>
              <TabsList aria-label="Filtrar candidatos"><TabsTrigger value="all">Todos</TabsTrigger><TabsTrigger value="new">Novos</TabsTrigger><TabsTrigger value="reliable">Sem faltas</TabsTrigger></TabsList>
            </Tabs>
            <div className="flex gap-1">{(["list", "board"] as const).map((mode) => <Button key={mode} size="sm" variant={view === mode ? "secondary" : "ghost"} aria-pressed={view === mode} onClick={() => setView(mode)}>{mode === "board" ? "Quadro" : "Lista"}</Button>)}</div>
          </div>
          {!filtered.length ? <EmptyState icon={Users} title="Nenhum candidato neste filtro" /> : view === "board" ? <ApplicantBoard key={`${selectedId}-${filter}`} apps={filtered} onBatch={batchAction} canHire={canHire} full={full} onAction={appAction} busy={busy} /> : <div className="space-y-3">{filtered.map((a) => <Applicant key={a.application_id} a={a} onAction={appAction} canHire={canHire} full={full} busy={busy} inReserve={reserved.has(a.application_id)} canReserve={jobOpen} onReserve={(appId) => void addToReserve(appId)} onAddTeam={(pid) => void addToTeam(pid)} />)}</div>}
        </>}

      </section>
      <JobExtrasMore jobId={id} companyId={j.company_id} canVagas={canVagas} canGate={canGate} canMoney={canMoney} closed={j.status === "closed"} />
    </div>
  );
}

const newLabel = (n: number) => `${n} ${n === 1 ? "novo" : "novos"}`;

type Row = RoleApplicant;
type Action = "in_review" | "approved" | "rejected" | "hire";

const COLUMNS: { key: string; title: string; statuses: string[]; actions: { a: Action; label: string }[] }[] = [
  { key: "new", title: "Novos", statuses: ["applied"], actions: [{ a: "in_review", label: "Em análise" }, { a: "approved", label: "Aprovar" }, { a: "rejected", label: "Recusar" }] },
  { key: "review", title: "Em análise", statuses: ["in_review"], actions: [{ a: "approved", label: "Aprovar" }, { a: "rejected", label: "Recusar" }] },
  { key: "approved", title: "Aprovados", statuses: ["approved"], actions: [{ a: "hire", label: "Contratar" }, { a: "rejected", label: "Recusar" }] },
  { key: "hired", title: "Contratados", statuses: ["hired"], actions: [] },
  { key: "out", title: "Recusados / desistentes", statuses: ["rejected", "withdrawn"], actions: [] },
];

function ApplicantBoard({ apps, onBatch, canHire, full, onAction, busy: actionBusy }: { apps: Row[]; onBatch: (ids: string[], a: Action) => Promise<void>; canHire: boolean; full: boolean; onAction: (id: string, action: Action) => void; busy: boolean }) {
  const [sel, setSel] = useState<Record<string, string[]>>({});
  const [busy, setBusy] = useState(false);
  const toggle = (col: string, id: string) => setSel((s) => {
    const cur = s[col] ?? [];
    return { ...s, [col]: cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id] };
  });
  return (
    <div className="flex gap-3 overflow-x-auto pb-2">
      {COLUMNS.map((c) => {
        const items = apps.filter((a) => c.statuses.includes(a.status));
        const chosen = (sel[c.key] ?? []).filter((id) => items.some((i) => i.application_id === id));
        const allOn = items.length > 0 && chosen.length === items.length;
        return (
          <div key={c.key} className="w-80 shrink-0 border-t p-2">
            <div className="mb-2 flex items-center justify-between">
              <span className="text-sm font-bold">{c.title}</span>
              <span className="rounded-full bg-card px-2 text-xs font-semibold">{items.length}</span>
            </div>
            {c.actions.length > 0 && items.length > 0 && (
              <label className="mb-2 flex items-center gap-2 text-xs text-muted-foreground">
                <input type="checkbox" checked={allOn}
                  onChange={() => setSel((s) => ({ ...s, [c.key]: allOn ? [] : items.map((i) => i.application_id) }))} />
                Selecionar todos
              </label>
            )}
            {chosen.length > 0 && (
              <div className="mb-2 flex flex-wrap gap-1 rounded-xl bg-card p-2">
                <span className="w-full text-xs font-semibold">{chosen.length} selecionado(s)</span>
                {c.actions.filter((x) => x.a !== "hire" || (!full && canHire)).map((x) => (
                  <Button key={x.a} size="sm" disabled={busy || actionBusy} variant={x.a === "rejected" ? "ghost" : x.a === "hire" ? "cta" : "secondary"}
                    onClick={async () => { setBusy(true); await onBatch(chosen, x.a); setSel((s) => ({ ...s, [c.key]: [] })); setBusy(false); }}>
                    {x.label}
                  </Button>
                ))}
              </div>
            )}
            <div className="space-y-2">
              {items.map((a) => (
                <div key={a.application_id} className="space-y-1">
                  {c.actions.length > 0 && <label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={chosen.includes(a.application_id)} onChange={() => toggle(c.key, a.application_id)} />Selecionar {a.full_name ?? "profissional"}</label>}
                  <Applicant a={a} onAction={onAction} canHire={canHire} full={full} busy={actionBusy || busy} />
                </div>
              ))}
              {!items.length && <p className="py-4 text-center text-xs text-muted-foreground">Vazio</p>}
            </div>
          </div>
        );
      })}
    </div>
  );
}

function Applicant({ a, onAction, canHire, full, busy, inReserve = false, canReserve = false, onReserve, onAddTeam }: { onAddTeam?: (professionalId: string) => void; a: Row; onAction: (id: string, act: Action) => void; canHire: boolean; full: boolean; busy: boolean; inReserve?: boolean; canReserve?: boolean; onReserve?: (id: string) => void }) {
  const locked = ["hired", "rejected", "withdrawn"].includes(a.status);
  const { id: jobId } = Route.useParams();
  const travel = useQuery(jobTravelQuery(jobId));
  const allApps = useQuery(applicantsQuery(jobId));
  const badges = useRatingBadges((allApps.data ?? []).map((x) => x.professional_id));
  const pending = useQuery({
    queryKey: ["applicant-profile-status", jobId],
    queryFn: async () => {
      const { data, error } = await supabase.rpc("applicant_profile_status", { _job: jobId });
      if (error) throw error;
      return new Set((data ?? []).filter((x) => x.status === "pending_verification").map((x) => x.professional_id));
    },
    staleTime: 60_000,
  });
  const badge = travelBadge(travel.data?.get(a.application_id));
  return (
    <div className="animate-rise rounded-lg border bg-card p-4 shadow-card">
      <div className="flex flex-wrap items-start gap-4">
        <PersonPhoto path={a.avatar_url} name={a.full_name} className="size-14 shrink-0 text-xl" />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-bold">{a.full_name ?? "Profissional"}</span>
            <StatusPill status={a.status} />
            {a.invited && <span className="rounded-md bg-cta-soft px-2 py-1 text-xs font-extrabold tracking-wide text-cta-ink">CONVIDADO</span>}
            {a.in_team && <span className="rounded-md bg-success-soft px-2 py-1 text-xs font-extrabold tracking-wide text-success">NA SUA EQUIPE</span>}
            {pending.data?.has(a.professional_id) && <span className="rounded-md bg-cta-soft px-2 py-1 text-xs font-bold text-cta-ink">Cadastro em análise pela GiraJob</span>}
            {inReserve && <span className="rounded-md bg-primary-soft px-2 py-1 text-xs font-bold text-primary">Na reserva</span>}
            {a.recent_no_show && <span className="rounded-md bg-destructive-soft px-2 py-1 text-xs font-bold text-destructive">Faltou nos últimos 90 dias</span>}
          </div>
          {a.role_label && <div className="mt-1 text-sm font-semibold text-primary">{a.role_label} · {brl(a.role_pay_amount)} · {fmtShift(a.role_starts_at,a.role_starts_at).split("–")[0]}</div>}
          <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-sm text-muted-foreground">
            <span className="flex items-center gap-1"><MapPin className="size-3.5" />{cityLabel(a.city) || "—"}{a.state ? `/${a.state}` : ""}{a.distance_km != null ? ` · ~${a.distance_km} km` : ""}</span>
            <RatingBadgeView b={badges.data?.get(a.professional_id)} />
            <span>{a.completed_jobs === null ? "Trabalhos indisponíveis" : `${a.completed_jobs} trabalhos concluídos`}</span>
          </div>
          {!!a.categories?.length && <div className="mt-2 flex flex-wrap gap-1">{a.categories.map((c) => <span key={c} className="rounded-full bg-muted px-2 py-0.5 text-xs font-semibold">{c}</span>)}</div>}
          {badge && badge.tone !== "info" && <p className={`mt-2 rounded-lg px-2 py-1 text-xs font-bold ${badge.tone === "near" ? "bg-success-soft text-success" : "bg-cta-soft text-cta-ink"}`}>{badge.tone === "near" ? "📍 " : ""}{badge.text}</p>}
          {a.message && <p className="mt-2 text-sm">“{a.message}”</p>}
          <details className="mt-2"><summary className="cursor-pointer text-xs font-semibold text-primary">Histórico</summary><StatusHistory entity="application" id={a.application_id} /></details>
          {!a.in_team && onAddTeam && <Button size="sm" variant="ghost" className="mt-1 px-0 text-primary" onClick={() => onAddTeam(a.professional_id)}><UserPlus /> Minha equipe</Button>}
          {a.has_conflict && a.status !== "hired" && (
            <p className="mt-2 flex items-center gap-1.5 text-xs font-bold text-warning"><AlertTriangle className="size-3.5 shrink-0" /> Horário cruza com outro trabalho{a.conflict_note ? `: ${a.conflict_note}` : ""}. É preciso 1 hora entre um e outro.</p>
          )}
        </div>
      </div>
      {a.status === "rejected" && (
        <div className="mt-3 flex flex-wrap items-center gap-2 border-t pt-3">
          <span className="text-sm text-muted-foreground">Você recusou esta pessoa.</span>
          <Button size="sm" variant="outline" disabled={busy} onClick={() => onAction(a.application_id, "in_review")}>Desfazer recusa</Button>
        </div>
      )}
      {!locked && (
        <div className="mt-3 flex flex-wrap gap-2 border-t pt-3">
          <Button size="sm" variant="ghost" disabled={busy} onClick={() => onAction(a.application_id, "rejected")}>Recusar</Button>
          {full ? <span className="self-center text-sm font-semibold text-success">Cargo completo</span> : <Button size="sm" variant="cta" disabled={!canHire || a.has_conflict} onClick={() => onAction(a.application_id, "hire")}>Contratar</Button>}
          {canReserve && !inReserve && onReserve && <Button size="sm" variant="outline" disabled={busy} onClick={() => onReserve(a.application_id)}>Reserva</Button>}

        </div>
      )}
    </div>
  );
}
