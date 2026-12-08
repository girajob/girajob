import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { AlertTriangle, ArrowLeft, CalendarDays, CheckCircle2, Clock, MapPin, Tag, Users } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { EmptyState, Spinner, StatusPill } from "@/components/gj";
import { jobQuery, myApplicationsQuery, jobRolesQuery, roleAvailabilityQuery, myCategoriesQuery } from "@/lib/pro-queries";
import { useMediaUrl } from "@/lib/media";
import { brl, errMsg, fmtDate, fmtTime } from "@/lib/format";
import { rolesForProfile, roleIsFull } from "@/lib/role-candidates";
import { conflictSummary, findDayConflict, isLateCancellation, parseDayConflict, type DayConflict } from "@/lib/day-conflict";

export const Route = createFileRoute("/_authenticated/profissional/vagas/$id")({
  head: () => ({ meta: [{ title: "Escolher cargo e candidatar-se — GiraJob" }, { name: "description", content: "Escolha o cargo, confira o valor e horário e envie sua candidatura ao evento." }, { property: "og:title", content: "Escolher cargo e candidatar-se — GiraJob" }, { property: "og:description", content: "Candidaturas para cargos de eventos GiraJob." }, { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" }] }),
  component: JobDetail,
});

function JobDetail() {
  const { id } = Route.useParams();
  const qc = useQueryClient();
  const job = useQuery(jobQuery(id));
  const mine = useQuery(myApplicationsQuery);
  const roles = useQuery(jobRolesQuery(id));
  const availability = useQuery(roleAvailabilityQuery(id));
  const categories = useQuery(myCategoriesQuery);
  const grouped = rolesForProfile(roles.data ?? [], categories.data ?? []);
  const banner = useMediaUrl(job.data?.banner_url);
  const [open, setOpen] = useState(false);
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const [roleId, setRoleId] = useState("");
  const selectedRole = roles.data?.find((r) => r.id === roleId);
  const [conflict, setConflict] = useState<DayConflict | null>(null);
  const [confirming, setConfirming] = useState(false);

  useEffect(() => { supabase.rpc("track_job_event", { _job: id, _type: "view" }); }, [id]);

  if (job.isLoading) return <Spinner />;
  const j = job.data;
  if (!j) return <EmptyState icon={Tag} title="Vaga não encontrada" />;
  const app = mine.data?.find((a) => a.job_id === id && a.status !== "withdrawn");
  const accepting = j.status === "published" && new Date(j.starts_at) > new Date()
    && (!j.application_deadline || new Date(j.application_deadline) > new Date());

  // Uma vaga por dia: the active application he already holds on this event's day.
  const known = findDayConflict(mine.data ?? [], j.starts_at);
  const describe = (c: DayConflict) => conflictSummary(c, fmtTime(c.starts_at));

  function showConflict(c: DayConflict) { setOpen(false); setConfirming(false); setConflict(c); }
  function startApply(role: string) {
    setRoleId(role);
    if (known) showConflict(known); else setOpen(true);
  }
  function refresh() {
    qc.invalidateQueries({ queryKey: ["my-applications"] });
    qc.invalidateQueries({ queryKey: ["my-bookings"] });
    qc.invalidateQueries({ queryKey: ["role-availability", id] });
  }
  async function switchJob() {
    if (busy || !conflict) return;
    setBusy(true);
    const { error } = await supabase.rpc("switch_application", { _old_application: conflict.application_id, _new_job: id, ...(selectedRole ? { _new_job_role: selectedRole.id } : {}), _message: msg });
    setBusy(false);
    if (error) {
      const again = parseDayConflict(error);
      refresh();
      if (again) showConflict(again); else toast.error(errMsg(error));
      return;
    }
    setConflict(null);
    toast.success("Você trocou de vaga. Candidatura enviada!");
    refresh();
  }

  async function apply() {
    if (busy || mine.isLoading || availability.isLoading || availability.isError) return;
    if (roles.data?.length && !selectedRole) { toast.error("Escolha o cargo para se candidatar"); return; }
    setBusy(true);
    const { error } = await supabase.rpc("apply_to_job_role", { _job: id, ... (selectedRole ? { _role: selectedRole.id } : {}), _message: msg });
    setBusy(false);
    if (error) {
      const c = parseDayConflict(error);
      if (c) showConflict(c); else toast.error(errMsg(error));
      return;
    }
    setOpen(false);
    toast.success("Candidatura enviada!");
    refresh();
  }

  function renderRole(r: NonNullable<typeof roles.data>[number]) {
    const filled = availability.data?.find((item) => item.job_role_id === r.id)?.filled;
    const full = filled !== undefined && roleIsFull(filled, r.positions);
    const chosen = app?.job_role_id === r.id;
    return <article key={r.id} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border bg-card p-4">
      <div className="min-w-0">
        <h3 className="font-bold">{r.label}</h3>
        <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-sm text-muted-foreground">
          <span>Entrada {r.entry_time?.slice(0, 5) ?? fmtTime(j?.starts_at ?? "")}</span>
          <span className="font-bold text-cta-ink">{brl(r.pay_amount)}</span>
          <span>{filled === undefined ? "Vagas indisponíveis" : `${filled} de ${r.positions} vagas`}</span>
        </div>
      </div>
      {chosen ? <StatusPill status={app.status} /> : full ? <span className="text-sm font-semibold text-success">Cargo completo</span> : <Button size="sm" variant="cta" aria-label={`Candidatar a ${r.label}`} disabled={!accepting || mine.isLoading || mine.isError || filled === undefined} onClick={() => startApply(r.id)}>Candidatar</Button>}
    </article>;
  }

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <Link to="/profissional/explorar" className="inline-flex items-center gap-1 text-sm font-semibold text-primary"><ArrowLeft className="size-4" /> Voltar</Link>
      {/* Only when this job still takes applications and the other job is a different one. */}
      {accepting && known && known.job_id !== id && (
        <div role="status" className="grid grid-cols-[auto_minmax(0,1fr)] items-start gap-3 rounded-2xl border border-cta/40 bg-cta-soft p-4 text-sm">
          <AlertTriangle className="mt-0.5 size-5 shrink-0 text-cta-ink" />
          <div className="min-w-0">
            <div className="font-bold">Você já tem vaga neste dia</div>
            <p className="text-muted-foreground">{describe(known)}. Para se candidatar a outra vaga neste dia, cancele essa primeiro.</p>
            <Link to="/profissional/vagas/$id" params={{ id: known.job_id }} className="mt-1 inline-block font-semibold text-primary">Ver minha vaga</Link>
          </div>
        </div>
      )}
      <div className="relative h-44 overflow-hidden rounded-3xl bg-hero">
        {banner && <img src={banner} alt="" className="absolute inset-0 size-full object-cover" />}
        <div className="absolute left-4 top-4"><StatusPill status={j.status} /></div>
      </div>
      <div>
        <h1 className="text-3xl font-extrabold">{j.title}</h1>
        <p className="text-muted-foreground">{j.venue_name} · {j.companies?.name}</p>
      </div>
      <div className="grid grid-cols-2 gap-3 rounded-2xl border bg-card p-4 shadow-card sm:grid-cols-3">
        <Info icon={CalendarDays} label="Data" value={fmtDate(j.starts_at)} />
        <Info icon={Clock} label="Horário" value={`${fmtTime(j.starts_at)}–${fmtTime(j.ends_at)}`} />
        <Info icon={MapPin} label="Local" value={`${j.city}/${j.state}`} />
        <Info icon={Tag} label="Categoria" value={j.professional_categories?.name ?? "Geral"} />
        <Info icon={Users} label="Vagas" value={String(j.positions)} />
        <div><div className="text-xs font-semibold text-muted-foreground">Remuneração</div><div className="font-display text-2xl font-extrabold text-cta-ink">{roles.data?.length ? "Por cargo" : brl(j.pay_amount)}</div></div>
      </div>
      {(roles.isError || categories.isError || availability.isError || mine.isError) && <p role="alert" className="text-sm text-destructive">Não foi possível carregar os cargos ou suas candidaturas. <Button variant="ghost" onClick={() => { void roles.refetch(); void categories.refetch(); void availability.refetch(); void mine.refetch(); }}>Tentar novamente</Button></p>}
      {!!roles.data?.length && (
        <section className="space-y-4">
          <div>
            <h2 className="mb-3 text-xl font-bold">Para você</h2>
            {categories.isLoading ? <Spinner /> : !categories.isError && !grouped.recommended.length ? <p className="text-sm text-muted-foreground">Nenhum cargo corresponde às suas categorias neste evento.</p> : null}
            <div className="space-y-2">{grouped.recommended.map(renderRole)}</div>
          </div>
          {!!grouped.others.length && <details className="border-y py-3">
            <summary className="cursor-pointer text-sm font-semibold">Outros cargos neste evento <span className="text-muted-foreground">({grouped.others.length})</span></summary>
            <div className="mt-3 space-y-2">{grouped.others.map(renderRole)}</div>
          </details>}
        </section>
      )}
      {[["Descrição", j.description], ["Requisitos", j.requirements], ["Benefícios", j.benefits]].map(([t, v]) => v ? (
        <section key={t}><h2 className="mb-1 text-lg font-bold">{t}</h2><p className="whitespace-pre-line text-sm">{v}</p></section>
      ) : null)}
      {j.application_deadline && <p className="text-sm text-muted-foreground">Candidaturas até {fmtDate(j.application_deadline)} às {fmtTime(j.application_deadline)}</p>}
      <p className="text-xs text-muted-foreground">O endereço completo é informado após a contratação.</p>
      <div className="sticky bottom-20 md:bottom-4">
        {app ? (
          <div className="flex items-center gap-2 rounded-2xl bg-success-soft p-4 font-semibold text-success">
            <CheckCircle2 className="size-5" /> Você já se candidatou{app.job_roles?.label ? ` a ${app.job_roles.label}` : ""} · <StatusPill status={app.status} />
          </div>
        ) : !roles.data?.length ? (
          <Button variant="cta" size="lg" className="w-full" disabled={!accepting || roles.isLoading || roles.isError || mine.isLoading || mine.isError || availability.isLoading || availability.isError}
            onClick={() => { startApply(""); supabase.rpc("track_job_event", { _job: id, _type: "apply_started" }); }}>
            {accepting ? "Candidatar-se" : "Esta vaga não está aceitando candidaturas"}
          </Button>
        ) : null}
      </div>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader><DialogTitle>Confirmar candidatura</DialogTitle></DialogHeader>
          {!!roles.data?.length && <label className="space-y-2 text-sm font-semibold">Cargo da candidatura<select aria-label="Cargo da candidatura" className="h-10 w-full rounded-lg border border-input bg-card px-3" value={roleId} onChange={(e) => setRoleId(e.target.value)}><option value="">Selecione o cargo…</option>{roles.data.map((r) => <option key={r.id} value={r.id}>{r.label} · {brl(r.pay_amount)} · entrada {r.entry_time?.slice(0,5) ?? fmtTime(j.starts_at)}</option>)}</select></label>}
          <p className="text-sm text-muted-foreground">{j.title} · {fmtDate(j.starts_at)} · entrada {selectedRole?.entry_time?.slice(0,5) ?? fmtTime(j.starts_at)}–{fmtTime(j.ends_at)} · {brl(selectedRole?.pay_amount ?? j.pay_amount)}</p>
          <Textarea placeholder="Mensagem para o contratante (opcional)" value={msg} onChange={(e) => setMsg(e.target.value)} maxLength={1000} />
          <DialogFooter><Button variant="cta" disabled={busy || mine.isLoading || mine.isError || availability.isLoading || availability.isError || (!!roles.data?.length && (!selectedRole || roleIsFull(availability.data?.find((item) => item.job_role_id === selectedRole.id)?.filled ?? selectedRole.positions, selectedRole.positions)))} onClick={apply}>{busy ? "Enviando…" : "Enviar candidatura"}</Button></DialogFooter>
        </DialogContent>
      </Dialog>
      <Dialog open={!!conflict} onOpenChange={(o) => { if (!o && !busy) setConflict(null); }}>
        {conflict && (
          <DialogContent>
            <DialogHeader><DialogTitle>{confirming ? "Trocar de vaga?" : "Você já tem vaga neste dia"}</DialogTitle></DialogHeader>
            {confirming ? (
              <div className="space-y-2 text-sm">
                <p>Sua {conflict.status === "hired" ? "contratação" : "candidatura"} em <strong>{describe(conflict)}</strong> será cancelada e você se candidata a <strong>{selectedRole ? `${selectedRole.label} no ${j.title}` : j.title}</strong>.</p>
                {conflict.status === "hired" && <p>Você já estava contratado nessa vaga: a empresa será avisada e a vaga volta a ficar aberta para outros profissionais.</p>}
                {conflict.status === "hired" && (isLateCancellation(conflict)
                  ? <p role="alert" className="font-semibold text-destructive">Faltam menos de 24 horas para o início: isso será registrado como cancelamento tardio.</p>
                  : <p className="text-muted-foreground">Cancelar com menos de 24 horas de antecedência conta como cancelamento tardio.</p>)}
              </div>
            ) : (
              <p className="text-sm">Você já está em outra vaga neste dia: <strong>{describe(conflict)}</strong>. Para se candidatar a esta, cancele a outra primeiro.</p>
            )}
            <DialogFooter className="gap-2">
              {confirming ? <>
                <Button variant="outline" disabled={busy} onClick={() => setConfirming(false)}>Voltar</Button>
                <Button variant="cta" disabled={busy} onClick={switchJob}>{busy ? "Trocando…" : "Sim, trocar de vaga"}</Button>
              </> : <>
                {conflict.job_id === id
                  ? <Button variant="outline" onClick={() => setConflict(null)}>Ver minha vaga</Button>
                  : <Button asChild variant="outline"><Link to="/profissional/vagas/$id" params={{ id: conflict.job_id }} onClick={() => setConflict(null)}>Ver minha vaga</Link></Button>}
                <Button variant="cta" disabled={!accepting} onClick={() => setConfirming(true)}>Cancelar a outra e me candidatar a esta</Button>
              </>}
            </DialogFooter>
          </DialogContent>
        )}
      </Dialog>
    </div>
  );
}

function Info({ icon: I, label, value }: { icon: typeof Tag; label: string; value: string }) {
  return (
    <div>
      <div className="flex items-center gap-1 text-xs font-semibold text-muted-foreground"><I className="size-3.5" />{label}</div>
      <div className="font-bold">{value}</div>
    </div>
  );
}
