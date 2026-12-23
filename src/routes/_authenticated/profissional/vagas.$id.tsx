import { MascotPose } from "@/components/mascot-pose";
import { payLine, payRange, rolePay } from "@/lib/pay-label";
import { myBookingsQuery } from "@/lib/pro-queries";
import { markHiresSeen, readSeenHires, SEEN_EVENT } from "@/lib/hired";
import { canConfirmNow } from "@/lib/presence";
import { createFileRoute, Link } from "@tanstack/react-router";
import { arrivalText } from "@/lib/arrival";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { AlertTriangle, ArrowLeft, CalendarDays, CheckCircle2, Clock, MapPin, Tag, Wallet , Share2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { trackJob } from "@/lib/track";
import { Button } from "@/components/ui/button";
import { JobTimeHistory } from "@/components/job-time-changes";
import { jobShareText, jobShareUrl, shareLink } from "@/lib/share";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { CompanyLogo, EmptyState, Spinner, StatusPill } from "@/components/gj";
import { jobQuery, myApplicationsQuery, jobRolesQuery, roleAvailabilityQuery, myCategoriesQuery } from "@/lib/pro-queries";
import { useMediaUrl } from "@/lib/media";
import { useMe } from "@/lib/session";
import { kmBetween, kmText, needsTravel, parseOutsideRadius, radiusOf } from "@/lib/travel";
import { useHere } from "@/lib/here";
import { brl, errMsg, fmtDate, fmtTime } from "@/lib/format";
import { rolesForProfile, roleIsFull } from "@/lib/role-candidates";
import { EventDaysCard, useEventDays } from "@/components/event-days";
import { dayLines, daysSummary, hoursText, payPerDayText } from "@/lib/event-days";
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
  const noFee = useQuery({
    queryKey: ["job-fee-waived", id],
    staleTime: 600_000,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("job_fee_waived", { _job: id });
      if (error) return false;
      return !!data;
    },
  });
  const availability = useQuery(roleAvailabilityQuery(id));
  const myBookings = useQuery(myBookingsQuery);
  const [, setSeenTick] = useState(0);
  useEffect(() => {
    const on = () => setSeenTick((n) => n + 1);
    window.addEventListener(SEEN_EVENT, on);
    return () => window.removeEventListener(SEEN_EVENT, on);
  }, []);
  const categories = useQuery(myCategoriesQuery);
  const grouped = rolesForProfile(roles.data ?? [], categories.data ?? []);
  const banner = useMediaUrl(job.data?.banner_url);
  const [open, setOpen] = useState(false);
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const { data: me } = useMe();
  const { here } = useHere();  // hooks stay above the early returns below
  const [travelOk, setTravelOk] = useState(false);
  const [forceTravel, setForceTravel] = useState<{ km: number; radius: number } | null>(null);
  const [roleId, setRoleId] = useState("");
  const selectedRole = roles.data?.find((r) => r.id === roleId);
  const eventDays = useEventDays(id, (roles.data ?? []).map((r) => r.id));
  const [conflict, setConflict] = useState<DayConflict | null>(null);
  const [confirming, setConfirming] = useState(false);

  useEffect(() => { trackJob(id, "view"); }, [id]);

  if (job.isLoading) return <Spinner />;
  const j = job.data;
  if (!j) return <EmptyState icon={Tag} title="Vaga não encontrada" />;
  const app = mine.data?.find((a) => a.job_id === id && a.status !== "withdrawn");
  const accepting = j.status === "published" && new Date(j.starts_at) > new Date()
    && (!j.application_deadline || new Date(j.application_deadline) > new Date());

  // Horários que não se cruzam: an active application less than 1 hour away from this job.
  const known = findDayConflict(mine.data ?? [], j.starts_at, j.ends_at);
  const describe = (c: DayConflict) => conflictSummary(c, fmtTime(c.starts_at));

  // Beyond the worker's radius they must say they will be in the job's city that day (the server checks the same).
  const radius = forceTravel?.radius ?? radiusOf(me?.profile?.max_distance_km);
  const km = forceTravel?.km ?? (j ? kmBetween(me?.profile, j) : null);
  // Already there (the phone is inside the radius of the job): no promise to ask, the city goes along by itself.
  const hereKm = here && j ? kmBetween({ approx_lat: here.lat, approx_lng: here.lng }, j) : null;
  const alreadyThere = hereKm != null && hereKm <= radius;
  const travel = !alreadyThere && (!!forceTravel || needsTravel(km, radius));
  const travelCity = !alreadyThere && travel && travelOk && j ? j.city : null;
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
    const { error } = await supabase.rpc("switch_with_travel", { _old_application: conflict.application_id, _new_job: id, ...(selectedRole ? { _new_job_role: selectedRole.id } : {}), _message: msg, ...(travelCity ? { _city: travelCity } : {}), ...(here ? { _here_lat: here.lat, _here_lng: here.lng } : {}) });
    setBusy(false);
    if (error) {
      const again = parseDayConflict(error);
      const far = parseOutsideRadius(error);
      refresh();
      if (far) { setConflict(null); setForceTravel(far); setOpen(true); toast.error(errMsg(error)); }
      else if (again) showConflict(again); else toast.error(errMsg(error));
      return;
    }
    setConflict(null);
    toast.success("Você trocou de vaga. Candidatura enviada!");
    refresh();
  }

  async function withdraw() {
    if (!app || busy) return;
    setBusy(true);
    const { error } = await supabase.rpc("withdraw_application", { _app: app.id });
    setBusy(false);
    if (error) { toast.error(errMsg(error)); return; }
    toast.success("Candidatura retirada");
    refresh();
  }

  async function apply() {
    if (busy || mine.isLoading || availability.isLoading || availability.isError) return;
    if (roles.data?.length && !selectedRole) { toast.error("Escolha o cargo para se candidatar"); return; }
    if (travel && !travelOk) { toast.error(`Confirme que estará em ${j?.city} no dia`); return; }
    setBusy(true);
    const { error } = await supabase.rpc("apply_with_travel", { _job: id, ... (selectedRole ? { _role: selectedRole.id } : {}), _message: msg, ...(travelCity ? { _city: travelCity } : {}), ...(here ? { _here_lat: here.lat, _here_lng: here.lng } : {}) });
    setBusy(false);
    if (error) {
      const c = parseDayConflict(error);
      const far = parseOutsideRadius(error);
      if (far) { setForceTravel(far); toast.error(errMsg(error)); }
      else if (c) showConflict(c); else toast.error(errMsg(error));
      return;
    }
    setOpen(false);
    toast.success("Candidatura enviada!");
    refresh();
  }

  function renderRole(r: NonNullable<typeof roles.data>[number]) {
    const filled = availability.data?.find((item) => item.job_role_id === r.id)?.filled;
    const full = filled !== undefined && roleIsFull(filled, r.positions);
    const free = filled === undefined ? null : Math.max(r.positions - filled, 0);
    const chosen = app?.job_role_id === r.id;
    const canApply = !app && accepting && !full && !mine.isLoading && !mine.isError && filled !== undefined;
    return <article key={r.id} className={`rounded-2xl border-2 bg-card p-4 shadow-card ${chosen ? "border-primary" : "border-transparent"}`}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="text-lg font-bold leading-tight">{r.label}</h3>
          <p className="mt-0.5 text-sm font-semibold text-foreground/80">{arrivalText(r.entry_time?.slice(0, 5) ?? "", fmtTime(j?.starts_at ?? ""), fmtTime(j?.ends_at ?? ""))}{!eventDays.multi && j ? ` · ${hoursText(j.starts_at, j.ends_at)}` : ""}</p>
        </div>
        <div className="text-right">
          {(() => { const pay = rolePay(r.pay_amount, (r as { commission_pct?: number | null }).commission_pct); return <>
            <div className={`font-display font-extrabold leading-none ${pay.commissionOnly ? "text-xl text-success" : "text-2xl"}`}>{pay.main}</div>
            <div className="text-xs text-muted-foreground">{pay.sub}</div>
            {pay.extra && <div className="text-xs font-bold text-success">{pay.extra}</div>}
          </>; })()}
        </div>
      </div>
      <div className="mt-3 flex items-center gap-3">
        <div className="h-1.5 flex-1 rounded-full bg-muted" aria-hidden="true">
          {filled !== undefined && <div className="h-1.5 rounded-full bg-primary" style={{ width: `${Math.min(100, Math.round((filled / r.positions) * 100))}%` }} />}
        </div>
        <span className="text-xs font-semibold text-muted-foreground">{free === null ? "—" : full ? `Cargo completo · ${r.positions} de ${r.positions}` : `${free} ${free === 1 ? "vaga livre" : "vagas livres"} de ${r.positions}`}</span>
      </div>
      {chosen ? (
        <div className="mt-3 flex items-center gap-2 text-sm font-semibold"><CheckCircle2 className="size-4 text-success" /> Você se candidatou a este cargo <StatusPill status={app.status} /></div>
      ) : canApply ? (
        <Button variant="cta" className="mt-3 w-full" aria-label={`Candidatar a ${r.label}`} onClick={() => { startApply(r.id); trackJob(id, "apply_started"); }}>Quero este cargo</Button>
      ) : null}
    </article>;
  }

  const pays = (roles.data ?? []).map((r) => Number(r.pay_amount));
  const payText = payRange((roles.data ?? []) as { pay_amount: number; commission_pct?: number | null }[], j.pay_amount);
  const chosenRole = selectedRole;

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <Link to="/profissional/explorar" className="inline-flex items-center gap-1 text-sm font-semibold text-primary"><ArrowLeft className="size-4" /> Voltar</Link>
      {/* Only when this job still takes applications and the other job is a different one. */}
      {accepting && known && known.job_id !== id && (
        <div role="status" className="grid grid-cols-[auto_minmax(0,1fr)] items-start gap-3 rounded-2xl border border-cta/40 bg-cta-soft p-4 text-sm">
          <AlertTriangle className="mt-0.5 size-5 shrink-0 text-cta-ink" />
          <div className="min-w-0">
            <div className="font-bold">Você já tem vaga neste horário</div>
            <p className="text-muted-foreground">{describe(known)}. Os horários se cruzam (é preciso pelo menos 1 hora entre o fim de uma e o começo da outra). Para se candidatar a esta, cancele a outra primeiro.</p>
            <Link to="/profissional/vagas/$id" params={{ id: known.job_id }} className="mt-1 inline-block font-semibold text-primary">Ver minha vaga</Link>
          </div>
        </div>
      )}
      {banner && (
        <div className="relative h-44 overflow-hidden rounded-3xl bg-hero">
          <img src={banner} alt="" className="absolute inset-0 size-full object-cover" />
        </div>
      )}
      <div className="space-y-3">
        <div className="flex items-center gap-3">
          {j.companies && <CompanyLogo name={j.companies.name} path={(j.companies as { logo_url?: string | null }).logo_url} />}
          <div className="min-w-0">
            <div className="truncate font-semibold">{j.companies?.name}</div>
            {j.venue_name && j.venue_name !== j.companies?.name && <div className="truncate text-sm text-muted-foreground">{j.venue_name}</div>}
          </div>
          {j.status !== "published" && <div className="ml-auto"><StatusPill status={j.status} /></div>}
        </div>
        <div className="flex items-start justify-between gap-3">
          <h1 className="text-3xl font-extrabold leading-tight">{j.title}</h1>
          {(j.status === "published" || j.status === "filled") && (
            <Button variant="outline" size="sm" className="shrink-0" onClick={async () => {
              const code = await supabase.rpc("my_referral_code").then((r) => (r.error ? null : (r.data as string)));
              void shareLink(jobShareText(j.title, j.city, fmtDate(j.starts_at), payText), jobShareUrl(window.location.origin, j.id, code), j.title);
            }}><Share2 /> Compartilhar</Button>
          )}
        </div>
      </div>
      <div className="grid grid-cols-2 gap-4 rounded-2xl border bg-card p-4 shadow-card">
        <Info icon={CalendarDays} label="Quando" value={daysSummary(eventDays.days) ?? fmtDate(j.starts_at)} />
        <Info icon={Clock} label="Horário do evento" value={eventDays.multi ? "Veja cada dia abaixo" : `${fmtTime(j.starts_at)} às ${fmtTime(j.ends_at)} · ${hoursText(j.starts_at, j.ends_at)}`} />
        <Info icon={MapPin} label="Onde" value={`${j.city}/${j.state}`} />
        <Info icon={Wallet} label={eventDays.multi ? "Diária (por dia)" : roles.data && roles.data.length > 1 ? "Diárias" : "Diária"} value={payText} />
      </div>
      {eventDays.multi && (
        <EventDaysCard days={eventDays.days} roleDays={eventDays.roleDays} roleId={selectedRole?.id ?? (roles.data?.length === 1 ? roles.data[0]!.id : null)}
          roleLabel={selectedRole?.label ?? null}
          pay={selectedRole ? Number(selectedRole.pay_amount) : pays.length && Math.min(...pays) === Math.max(...pays) ? pays[0] : null} />
      )}
      {noFee.data && <p className="rounded-2xl bg-success-soft px-4 py-2.5 text-sm font-bold text-success">Sem taxa da GiraJob neste evento: a diária é toda sua.</p>}
      {app && <JobTimeHistory jobId={j.id} />}
      {!accepting && !app && <p role="status" className="rounded-2xl bg-muted p-4 text-sm font-semibold">Esta vaga não está mais aceitando candidaturas.</p>}
      {(roles.isError || categories.isError || availability.isError || mine.isError) && <p role="alert" className="text-sm text-destructive">Não foi possível carregar os cargos ou suas candidaturas. <Button variant="ghost" onClick={() => { void roles.refetch(); void categories.refetch(); void availability.refetch(); void mine.refetch(); }}>Tentar novamente</Button></p>}
      {!!roles.data?.length && (
        <section className="space-y-3">
          <div>
            <h2 className="text-xl font-bold">Cargos deste evento <span className="text-base font-semibold text-muted-foreground">({roles.data.length})</span></h2>
            <p className="text-sm text-muted-foreground">
              {categories.isLoading ? "Escolha um cargo." : grouped.recommended.length
                ? "Os que combinam com as funções do seu perfil vêm primeiro. Escolha um."
                : "Nenhum combina com as funções do seu perfil, mas você pode se candidatar a qualquer um."}
            </p>
          </div>
          {!!grouped.recommended.length && <>
            <p className="pt-1 text-xs font-bold uppercase tracking-wider text-primary">Combinam com você</p>
            <div className="space-y-3">{grouped.recommended.map(renderRole)}</div>
          </>}
          {!!grouped.others.length && <>
            {!!grouped.recommended.length && <p className="pt-2 text-xs font-bold uppercase tracking-wider text-muted-foreground">Outros cargos</p>}
            <div className="space-y-3">{grouped.others.map(renderRole)}</div>
          </>}
        </section>
      )}
      {[["Descrição", j.description], ["Requisitos", j.requirements], ["Benefícios", j.benefits]].map(([t, v]) => v ? (
        <section key={t}><h2 className="mb-1 text-lg font-bold">{t}</h2><p className="whitespace-pre-line text-sm">{v}</p></section>
      ) : null)}
      {j.application_deadline && <p className="text-sm text-muted-foreground">Candidaturas até {fmtDate(j.application_deadline)} às {fmtTime(j.application_deadline)}</p>}
      <div className="sticky bottom-20 md:bottom-4">
        {app ? (
          app.status === "hired" ? (() => {
            const booking = myBookings.data?.find((b) => b.application_id === app.id);
            const celebrate = !!booking && !booking.checked_in_at && !readSeenHires().has(booking.id);
            return celebrate ? (
              <div className="flex flex-wrap items-center gap-3 rounded-2xl border bg-card p-4 shadow-card">
                <MascotPose pose="pular" className="w-14 shrink-0" />
                <div className="min-w-0 flex-1">
                  <div className="font-bold">Você foi contratado! 🎉</div>
                  <div className="text-sm text-muted-foreground">{app.job_roles?.label ? `${app.job_roles.label} · ` : ""}Confirme sua presença na Agenda.</div>
                </div>
                <Button variant="ghost" size="sm" onClick={() => markHiresSeen([booking.id])}>OK</Button>
                <Button asChild variant="cta" size="sm"><Link to="/profissional/agenda" onClick={() => markHiresSeen([booking.id])}>Agenda</Link></Button>
              </div>
            ) : (
              <div className="flex items-center gap-3 rounded-2xl border bg-card px-4 py-3 shadow-card">
                <CheckCircle2 className="size-5 shrink-0 text-success" />
                <div className="min-w-0 flex-1 text-sm"><span className="font-bold">Contratado{app.job_roles?.label ? ` · ${app.job_roles.label}` : ""}</span><span className="block text-muted-foreground">{booking && canConfirmNow(booking) ? "Falta confirmar sua presença." : "Detalhes na Agenda."}</span></div>
                {booking && canConfirmNow(booking)
                  ? <Button asChild variant="cta" size="sm"><Link to="/profissional/confirmar/$id" params={{ id: booking.id }}>Confirmar presença</Link></Button>
                  : <Button asChild variant="outline" size="sm"><Link to="/profissional/agenda">Agenda</Link></Button>}
              </div>
            );
          })() : (
          <div className="flex flex-wrap items-center gap-3 rounded-2xl border bg-card p-4 shadow-card">
            <CheckCircle2 className="size-5 shrink-0 text-success" />
            <div className="min-w-0 flex-1">
              <div className="font-bold">Candidatura enviada{app.job_roles?.label ? ` · ${app.job_roles.label}` : ""}</div>
              <div className="text-sm text-muted-foreground">A empresa vai ver seu perfil. Você recebe um aviso quando ela decidir.</div>
            </div>
            <StatusPill status={app.status} />
            {(app.status === "applied" || app.status === "in_review") && <Button variant="ghost" size="sm" disabled={busy} onClick={withdraw}>Retirar</Button>}
          </div>)
        ) : !roles.data?.length && accepting ? (
          <Button variant="cta" size="lg" className="w-full" disabled={roles.isLoading || roles.isError || mine.isLoading || mine.isError || availability.isLoading || availability.isError}
            onClick={() => { startApply(""); trackJob(id, "apply_started"); }}>
            Quero esta vaga
          </Button>
        ) : null}
      </div>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader><DialogTitle>Confirmar candidatura</DialogTitle></DialogHeader>
          {!!roles.data?.length && !chosenRole && <label className="space-y-2 text-sm font-semibold">Cargo<select aria-label="Cargo da candidatura" className="h-11 w-full rounded-lg border border-input bg-card px-3" value={roleId} onChange={(e) => setRoleId(e.target.value)}><option value="">Escolha o cargo…</option>{roles.data.map((r) => <option key={r.id} value={r.id}>{r.label} · {payLine(r.pay_amount, (r as { commission_pct?: number | null }).commission_pct)}</option>)}</select></label>}
          <div className="grid grid-cols-2 gap-3 rounded-xl bg-muted p-3 text-sm">
            {chosenRole && <div className="col-span-2"><div className="text-xs font-semibold text-muted-foreground">Cargo</div><div className="font-bold">{chosenRole.label}</div></div>}
            {eventDays.multi ? (
              <div className="col-span-2 min-w-0"><div className="text-xs font-semibold text-muted-foreground">Quando</div><div className="font-bold">{daysSummary(eventDays.days)}</div>
                <ul className="mt-1 space-y-0.5">{dayLines(eventDays.days, eventDays.roleDays, chosenRole?.id).map((l) => <li key={l.day_no}>{l.text}</li>)}</ul>
              </div>
            ) : (<>
              <div className="min-w-0"><div className="text-xs font-semibold text-muted-foreground">Quando</div><div className="font-bold">{fmtDate(j.starts_at)}</div></div>
              <div className="min-w-0"><div className="text-xs font-semibold text-muted-foreground">Chegue até</div><div className="font-bold">{chosenRole?.entry_time?.slice(0, 5) ?? fmtTime(j.starts_at)}</div><div className="text-xs text-muted-foreground">termina às {fmtTime(j.ends_at)} · {hoursText(j.starts_at, j.ends_at)}</div></div>
            </>)}
            <div className="min-w-0"><div className="text-xs font-semibold text-muted-foreground">Onde</div><div className="font-bold break-words">{j.city}/{j.state}</div></div>
            <div className="min-w-0"><div className="text-xs font-semibold text-muted-foreground">Diária</div><div className="font-bold">{chosenRole && !(Number(chosenRole.pay_amount) > 0) ? payLine(0, (chosenRole as { commission_pct?: number | null }).commission_pct) : payPerDayText(Number(chosenRole?.pay_amount ?? j.pay_amount), eventDays.multi ? eventDays.days.length : 1, brl)}</div></div>
          </div>
          {travel && (
            <div className="space-y-2 rounded-xl border-2 border-cta bg-cta-soft p-3 text-sm text-cta-ink">
              <p><strong>Esta vaga fica {km != null ? `a ${kmText(km)}` : "longe"} de você</strong>, fora do seu raio de {radius} km. A empresa vai ver a distância.</p>
              <label className="flex items-start gap-2 font-semibold">
                <input type="checkbox" className="mt-0.5 size-5 accent-[var(--color-primary)]" checked={travelOk} onChange={(e) => setTravelOk(e.target.checked)} />
                Estarei em {j.city}/{j.state} no dia do evento, por minha conta.
              </label>
            </div>
          )}
          <label className="space-y-1.5 text-sm font-semibold">Mensagem para a empresa <span className="font-normal text-muted-foreground">(opcional)</span>
            <Textarea placeholder="Ex.: trabalho como bartender há 3 anos em festas." value={msg} onChange={(e) => setMsg(e.target.value)} maxLength={500} />
          </label>
          <ul className="space-y-1 text-sm text-muted-foreground">
            <li>1. A empresa vê seu perfil e seu histórico de presença.</li>
            <li>2. Se ela escolher você, chega um aviso e o trabalho entra na sua Agenda.</li>
            <li>3. O endereço exato aparece depois da contratação.</li>
          </ul>
          <DialogFooter><Button variant="cta" size="lg" className="h-auto min-h-11 w-full whitespace-normal py-2.5" disabled={busy || mine.isLoading || mine.isError || availability.isLoading || availability.isError || (!!roles.data?.length && (!selectedRole || roleIsFull(availability.data?.find((item) => item.job_role_id === selectedRole.id)?.filled ?? selectedRole.positions, selectedRole.positions)))} onClick={apply}>{busy ? "Enviando…" : travel && !travelOk ? "Marque que estará na cidade" : "Enviar candidatura"}</Button></DialogFooter>
        </DialogContent>
      </Dialog>
      <Dialog open={!!conflict} onOpenChange={(o) => { if (!o && !busy) setConflict(null); }}>
        {conflict && (
          <DialogContent>
            <DialogHeader><DialogTitle>{confirming ? "Trocar de vaga?" : "Você já tem vaga neste horário"}</DialogTitle></DialogHeader>
            {confirming ? (
              <div className="space-y-2 text-sm">
                <p>Sua {conflict.status === "hired" ? "contratação" : "candidatura"} em <strong>{describe(conflict)}</strong> será cancelada e você se candidata a <strong>{selectedRole ? `${selectedRole.label} no ${j.title}` : j.title}</strong>.</p>
                {conflict.status === "hired" && <p>Você já estava contratado nessa vaga: a empresa será avisada e a vaga volta a ficar aberta para outros profissionais.</p>}
                {conflict.status === "hired" && (isLateCancellation(conflict)
                  ? <p role="alert" className="font-semibold text-destructive">Faltam menos de 24 horas para o início: isso será registrado como cancelamento tardio.</p>
                  : <p className="text-muted-foreground">Cancelar com menos de 24 horas de antecedência conta como cancelamento tardio.</p>)}
              </div>
            ) : (
              <p className="text-sm">Você já está em outra vaga que cruza com este horário: <strong>{describe(conflict)}</strong>. Para se candidatar a esta, cancele a outra primeiro.</p>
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
