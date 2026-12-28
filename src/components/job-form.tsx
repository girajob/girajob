import { useEffect, useRef, useState } from "react";
import { moneyNumber, moneyText } from "@/lib/masks";
import { MoneyInput } from "@/components/money-input";
import { LATE_TOLERANCE_MIN, retimeRoles, teamArrival } from "@/lib/arrival";
import { useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { GIRAJOB_PAYS_ENABLED } from "@/lib/payments";
import { toast } from "sonner";
import { CalendarRange, ImagePlus, MapPin, Moon, Plus, Repeat, Tags, Trash2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { RoleIcon } from "@/components/role-icon";
import { PublishPlanNote } from "@/components/company-plan";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field, JobCard } from "@/components/gj";
import { FunctionPicker, normalizeText } from "@/components/function-picker";
import { marketPayQuery, PayHint } from "@/components/pay-hint";
import { categoriesQuery } from "@/lib/pro-queries";
import { buildShift, multiDayShifts, validateJob, type JobFormInput } from "@/lib/jobs";
import { timeOf } from "@/lib/event-days";
import { brl, errMsg, toDateInput, toTimeInput } from "@/lib/format";
import { priceCatalogQuery } from "@/lib/price-catalog";
import { roleFromCatalog, staffingTotals, type StaffRole } from "@/lib/staffing";
import { uploadMedia } from "@/lib/media";
import { useMe } from "@/lib/session";
import { LocationPicker } from "@/components/map/location-picker";
import { DEFAULT_CHECKIN_RADIUS } from "@/lib/checkin";
import { geocodeAddress } from "@/lib/geocode.functions";
import type { PlaceHit } from "@/lib/geocode.server";
import { OTHER_CITY_KM } from "@/lib/geo";
import { haversineKm } from "@/lib/jobs";
import { PlaceSearch } from "@/components/place-search";
import { checkinPointQuery } from "@/lib/map-queries";
import { GEOCODE_FAILED_MESSAGE, type Pos } from "@/lib/geo";
import { fetchCep } from "@/lib/br-lookup";
import { duplicateForm, duplicateRoles, seriesDates, seriesProblem, WEEKDAYS } from "@/lib/series";
import { teamsQuery } from "@/lib/team-queries";
import { jobSeriesQuery } from "@/components/job-series";
import type { Database } from "@/integrations/supabase/types";

type Job = Omit<Database["public"]["Tables"]["jobs"]["Row"], Database["public"]["Tables"]["jobs"]["ComputedFields"]>;
type RoleInput = StaffRole & { id?: string; commission_pct?: number };
const sel = "h-10 w-full rounded-xl border border-input bg-card px-3 text-sm";

function fromJob(j?: Job | null): JobFormInput {
  return {
    title: j?.title ?? "", category_id: j?.category_id ?? "", description: j?.description ?? "",
    venue_name: j?.venue_name ?? "", positions: j?.positions ?? 1, address: j?.address ?? "",
    city: j?.city ?? "", state: j?.state ?? "",
    date: j ? toDateInput(j.starts_at) : "", start_time: j ? toTimeInput(j.starts_at) : "18:00",
    end_time: j ? toTimeInput(j.ends_at) : "23:00", pay_amount: j ? Number(j.pay_amount) : 0,
    requirements: j?.requirements ?? "", benefits: j?.benefits ?? "",
    deadline_date: j?.application_deadline ? toDateInput(j.application_deadline) : "",
    deadline_time: j?.application_deadline ? toTimeInput(j.application_deadline) : "",
  };
}

/** `copyFrom` opens a new job filled from another one ("Duplicar"): no date, no photo, no hires. */
export function JobForm({ job, copyFrom }: { job?: Job | null; copyFrom?: Job | null }) {
  const source = job ?? copyFrom;
  const { data: me } = useMe();
  const cats = useQuery(categoriesQuery);
  const catalog = useQuery(priceCatalogQuery(me?.company?.id));
  const [catalogOpen, setCatalogOpen] = useState(false);
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [f, setF] = useState<JobFormInput>(job ? fromJob(job) : copyFrom ? duplicateForm(fromJob(copyFrom)) : fromJob(null));
  const market = useQuery(marketPayQuery(f.city, f.state));
  const [payer, setPayer] = useState<"company" | "girajob">(source?.payer === "girajob" && (GIRAJOB_PAYS_ENABLED || job?.payer === "girajob") ? "girajob" : "company");
  const [banner, setBanner] = useState<string | null>(job?.banner_url ?? null);
  const [roles, setRoles] = useState<RoleInput[]>([]);
  const [arriveSet, setArriveSet] = useState("");
  // Who pays is locked once someone is hired (the database refuses the change too).
  const hires = useQuery({
    queryKey: ["job-active-hires", job?.id],
    enabled: !!job?.id,
    queryFn: async () => {
      const { count, error } = await supabase.from("bookings").select("id", { count: "exact", head: true }).eq("job_id", job!.id).neq("status", "cancelled");
      if (error) throw error;
      return count ?? 0;
    },
  });
  const payerLocked = !!job?.id && (hires.data ?? 0) > 0;
  // "A GiraJob paga por mim" is still being built (Mercado Pago): only jobs that already use it keep it.
  const girajobPaysOff = !GIRAJOB_PAYS_ENABLED && job?.payer !== "girajob";
  const existingRoles = useQuery({
    queryKey: ["job-roles", source?.id],
    enabled: !!source?.id,
    queryFn: async () => {
      if (!source) return [];
      const { data, error } = await supabase.from("job_roles").select("*").eq("job_id", source.id).order("created_at");
      if (error) throw error;
      return data;
    },
  });
  useEffect(() => {
    if (existingRoles.data?.length && roles.length === 0) {
      setRoles(job ? existingRoles.data.map((r) => ({
        id: r.id, category_id: r.category_id ?? "", label: r.label, positions: r.positions,
        pay_amount: Number(r.pay_amount), entry_time: r.entry_time ?? "",
        commission_pct: (r as { commission_pct?: number | null }).commission_pct ? Number((r as { commission_pct?: number | null }).commission_pct) : 0,
      })) : duplicateRoles(existingRoles.data));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [existingRoles.data]);
  // Check-in point: found from the address, then confirmed or dragged by the company.
  const findOnMap = useServerFn(geocodeAddress);
  const savedPoint = useQuery(checkinPointQuery(source?.id));
  const [cep, setCep] = useState("");
  const [pin, setPin] = useState<Pos | null>(null);
  const [radius, setRadius] = useState<number>(source?.checkin_radius_m ?? DEFAULT_CHECKIN_RADIUS);
  const [geo, setGeo] = useState<"idle" | "loading" | "failed" | "other_city">("idle");
  const lastLookup = useRef(source ? ["", source.address ?? "", source.city, source.state].join("|") : "");
  useEffect(() => {
    if (savedPoint.data && !pin) setPin({ lat: Number(savedPoint.data.checkin_lat), lng: Number(savedPoint.data.checkin_lng) });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [savedPoint.data]);
  // Center of the city typed in the form: a pin far from it is in the wrong place (old point after the city changed,
  // a wrong address match). Saving is refused until the company fixes the city or moves the pin.
  const [cityCenter, setCityCenter] = useState<Pos | null>(null);
  useEffect(() => {
    const city = f.city.trim(), state = f.state.trim().toUpperCase();
    if (!city || !/^[A-Z]{2}$/.test(state)) { setCityCenter(null); return; }
    let live = true;
    const t = setTimeout(async () => {
      try {
        const r = await findOnMap({ data: { city, state } });
        if (live) setCityCenter(r.ok ? { lat: r.lat, lng: r.lng } : null);
      } catch { if (live) setCityCenter(null); }
    }, 600);
    return () => { live = false; clearTimeout(t); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [f.city, f.state]);
  const pinFarKm = pin && cityCenter ? haversineKm(pin.lat, pin.lng, cityCenter.lat, cityCenter.lng) : null;
  const pinFar = pinFarKm != null && pinFarKm > OTHER_CITY_KM;
  async function locate(force = false): Promise<Pos | null> {
    const address = f.address.trim(), city = f.city.trim(), state = f.state.trim().toUpperCase();
    if (!address || !city || !/^[A-Z]{2}$/.test(state)) return pin;
    const digits = cep.replace(/\D/g, "");
    const key = [digits, address, city, state].join("|");
    if (!force && key === lastLookup.current) return pin;
    lastLookup.current = key;
    setGeo("loading");
    try {
      const r = await findOnMap({ data: { address, city, state, ...(digits.length === 8 ? { cep: digits } : {}) } });
      if (r.ok) { const found = { lat: r.lat, lng: r.lng }; setPin(found); setGeo("idle"); return found; }
      if (r.reason === "other_city") { setPin(null); setGeo("other_city"); return null; }
    } catch { /* the job is saved without a position */ }
    setGeo("failed");
    return null;
  }
  function onPlace(p: PlaceHit) {
    setF((prev) => ({ ...prev, address: p.address || prev.address, city: p.city, state: p.state, venue_name: prev.venue_name.trim() || p.name }));
    setPin({ lat: p.lat, lng: p.lng });
    setGeo("idle");
    lastLookup.current = ["", p.address, p.city, p.state].join("|");
    toast.success(p.name ? `${p.name} marcado no mapa. Confira o ponto de entrada.` : "Endereço marcado no mapa. Confira o número e o ponto de entrada.");
  }
  async function onCep(value: string) {
    setCep(value);
    const info = await fetchCep(value);
    if (!info) return;
    setF((prev) => ({ ...prev, address: [info.logradouro, info.bairro].filter(Boolean).join(", "), city: info.localidade, state: info.uf }));
    toast.success("Endereço preenchido. Informe o número.");
  }
  // "Repetir toda semana": the job being saved is the model and the first date of the repetition.
  const savedSeries = useQuery(jobSeriesQuery(job?.series_id));
  const teams = useQuery({ ...teamsQuery(me?.company?.id ?? ""), enabled: !!me?.company?.id });
  const [repeat, setRepeat] = useState(false);
  // Several-day event (fair, festival): one job, one hire, a shift per day (0164).
  const savedDays = useQuery({
    queryKey: ["job-days", job?.id],
    enabled: !!job?.id,
    queryFn: async () => {
      const { data } = await supabase.from("job_days").select("day_no, starts_at, ends_at").eq("job_id", job!.id).order("day_no");
      return data ?? [];
    },
  });
  const [multiDay, setMultiDay] = useState(false);
  const [lastDay, setLastDay] = useState("");
  // Hours of each day when they differ from the main hours (index = day - 1).
  const [dayTimes, setDayTimes] = useState<({ start: string; end: string } | undefined)[]>([]);
  useEffect(() => {
    const d = savedDays.data;
    if (d && d.length > 1) {
      setMultiDay(true);
      const last = new Date(d[d.length - 1]!.starts_at);
      setLastDay(`${last.getFullYear()}-${String(last.getMonth() + 1).padStart(2, "0")}-${String(last.getDate()).padStart(2, "0")}`);
      setDayTimes(d.map((x) => ({ start: timeOf(x.starts_at), end: timeOf(x.ends_at) })));
    }
  }, [savedDays.data]);
  const [weekdays, setWeekdays] = useState<number[]>([]);
  const [endMode, setEndMode] = useState<"weeks" | "until">("weeks");
  const [until, setUntil] = useState("");
  const [weeks, setWeeks] = useState(4);
  const [autoPublish, setAutoPublish] = useState(false);
  const [teamId, setTeamId] = useState("");
  useEffect(() => {
    const s = savedSeries.data;
    if (!s) return;
    setRepeat(s.active); setWeekdays(s.weekdays); setAutoPublish(s.auto_publish); setTeamId(s.invite_team_id ?? "");
    setEndMode(s.weeks ? "weeks" : "until"); setUntil(s.until ?? ""); if (s.weeks) setWeeks(s.weeks);
  }, [savedSeries.data]);
  // A job created by a repetition follows its model: the repetition is changed in the model job.
  const seriesMember = !!job?.series_id && !!savedSeries.data && savedSeries.data.template_job_id !== job.id;
  const seriesOwner = !!job?.series_id && !!savedSeries.data && savedSeries.data.template_job_id === job.id;
  const seriesRule = { weekdays, until: endMode === "until" ? until || null : null, weeks: endMode === "weeks" ? weeks : null };
  const upcoming = repeat && f.date && !seriesProblem(f.date, seriesRule) ? seriesDates(f.date, seriesRule) : [];
  const updRole = (i: number, patch: Partial<RoleInput>) => setRoles(roles.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  const [errors, setErrors] = useState<ReturnType<typeof validateJob>>({});
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState(false);
  const set = (k: keyof JobFormInput) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) =>
    setF({ ...f, [k]: k === "positions" || k === "pay_amount" ? Number(e.target.value) : e.target.value });
  const shift = f.date && f.start_time && f.end_time ? buildShift(f.date, f.start_time, f.end_time) : null;
  const editingLive = job && job.status !== "draft";
  const totals = staffingTotals(roles);
  // With roles, the job's own count and pay come from them: the card shows the lowest daily rate.
  const rolePays = roles.map((r) => r.pay_amount || 0).filter((v) => v > 0);
  // The event name is the venue, and the job's category comes from its roles when it has them.
  const roleCategory = roles.find((r) => r.category_id)?.category_id ?? "";
  const base = { ...f, venue_name: f.venue_name.trim() || me?.company?.name || f.title, category_id: roles.length ? roleCategory : f.category_id };
  const eventForm = roles.length ? { ...base, positions: totals.positions, pay_amount: rolePays.length ? Math.min(...rolePays) : 0 } : base;
  const activeItems = catalog.data?.filter((item) => item.active) ?? [];

  // "Meus preços": typing a quantity adds, updates or removes the matching role (matched by name).
  const catalogQty = (name: string) => roles.find((r) => r.label === name)?.positions ?? 0;
  function setCatalogQty(item: (typeof activeItems)[number], qty: number) {
    const n = Math.max(0, Math.min(500, Math.floor(qty || 0)));
    const at = roles.findIndex((r) => r.label === item.name);
    if (at >= 0) {
      if (n === 0) setRoles(roles.filter((_, j) => j !== at));
      else updRole(at, { positions: n });
    } else if (n > 0) {
      setRoles([...roles, roleFromCatalog(item, n, arrive, cats.data?.filter((c) => c.active) ?? [])]);
    }
  }

  async function onBanner(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file || !me) return;
    try { setBanner(await uploadMedia(me.user.id, file, "banner")); toast.success("Banner enviado"); }
    catch (err) { toast.error(errMsg(err)); }
  }

  async function save(publish: boolean) {
    if (!me?.company) { toast.error("Cadastre sua empresa primeiro"); return; }
    if (roles.some((r) => !r.label.trim() || !Number.isInteger(r.positions) || r.positions < 1 || r.positions > 500 || !Number.isFinite(r.pay_amount) || r.pay_amount < 0)) {
      toast.error("Revise o nome, quantidade e valor dos cargos"); return;
    }
    if ((publish || editingLive) && !roles.length) {
      setErrors({ positions: "Adicione pelo menos um cargo" }); toast.error("Adicione pelo menos um cargo à equipe"); return;
    }
    const errs = validateJob(eventForm, { publishing: publish || !!editingLive });
    setErrors(errs);
    if (Object.keys(errs).length) { toast.error("Revise os campos destacados"); return; }
    if (pinFar) { toast.error(`O ponto no mapa fica a ${Math.round(pinFarKm ?? 0)} km de ${f.city.trim()}. Busque o local de novo ou arraste o marcador antes de salvar.`, { duration: 10_000 }); return; }
    if (repeat && !seriesMember) {
      const problem = seriesProblem(f.date, seriesRule);
      if (problem) { toast.error(problem); return; }
    }
    const s = buildShift(f.date, f.start_time, f.end_time);
    const plan = multiDay ? multiDayShifts(f.date, f.start_time, f.end_time, lastDay, dayTimes) : null;
    if (plan?.problem) { toast.error(plan.problem); return; }
    const row = {
      title: f.title.trim(), category_id: eventForm.category_id || null, description: f.description.trim(),
      venue_name: eventForm.venue_name.trim(), positions: eventForm.positions, address: f.address.trim() || null,
      city: f.city.trim(), state: f.state.trim().toUpperCase(), starts_at: s.starts_at.toISOString(),
      // A several-day event already saved keeps its whole span (first start → last end): sending only day 1 would look
      // like a time change to the people already hired.
      ends_at: plan && (savedDays.data?.length ?? 0) > 1 && plan.days.length ? plan.days[plan.days.length - 1]!.ends_at : s.ends_at.toISOString(),
      pay_amount: eventForm.pay_amount, requirements: f.requirements.trim() || null,
      benefits: f.benefits.trim() || null, banner_url: banner, payer, checkin_radius_m: radius,
      application_deadline: f.deadline_date ? new Date(`${f.deadline_date}T${f.deadline_time || "23:59"}:00`).toISOString() : null,
      ...(publish ? { status: "published" as const } : {}),
    };
    setBusy(true);
    const res = job
      ? await supabase.from("jobs").update(row).eq("id", job.id).select("id").single()
      : await supabase.from("jobs").insert({ ...row, company_id: me.company.id }).select("id").single();
    if (res.error) { setBusy(false); toast.error(errMsg(res.error)); return; }
    const jobId = res.data.id;
    const roleRows = roles.filter((r) => r.label.trim()).map((r) => ({
      ...(r.id ? { id: r.id } : {}),
      job_id: jobId, category_id: r.category_id || null, label: r.label.trim(),
      positions: r.positions || 1, pay_amount: r.pay_amount || 0, entry_time: r.entry_time || null,
      commission_pct: r.commission_pct && r.commission_pct > 0 ? Math.min(50, r.commission_pct) : null,
    }));
    const { error: rErr } = await supabase.rpc("sync_job_roles", { _job: jobId, _roles: roleRows });
    if (rErr) { setBusy(false); toast.error(errMsg(rErr)); return; }
    // Only when the days changed: a saved event that already started can't change its days, but can still be edited.
    const sameDays = !!plan && (savedDays.data?.length ?? 0) === plan.days.length
      && plan.days.every((d, i) => new Date(d.starts_at).getTime() === new Date(savedDays.data![i]!.starts_at).getTime()
        && new Date(d.ends_at).getTime() === new Date(savedDays.data![i]!.ends_at).getTime());
    if ((multiDay || (savedDays.data?.length ?? 0) > 1) && !sameDays) {
      const { error: dErr } = await supabase.rpc("set_job_days", { _job: jobId, _days: plan?.days ?? [] });
      if (dErr) { setBusy(false); toast.error(`A vaga foi salva, mas os dias não: ${errMsg(dErr)}`); return; }
    }
    // The position never blocks saving: without it the job is saved and stays off the map.
    const point = pin ?? (f.address.trim() ? await locate(true) : null);
    let located = !f.address.trim() || !!point;
    if (point) {
      const { error: locErr } = await supabase.rpc("set_job_location", { _job: jobId, _lat: point.lat, _lng: point.lng });
      if (locErr) located = false;
    }
    // No exact place: still put the job on the map at its city (about 1 km), so workers nearby find it.
    // Check-in by location stays off until the company marks the place.
    if (!point && f.city.trim() && /^[A-Z]{2}$/.test(f.state.trim().toUpperCase())) {
      try {
        const r = await findOnMap({ data: { city: f.city.trim(), state: f.state.trim().toUpperCase() } });
        if (r.ok) await supabase.rpc("set_job_area", { _job: jobId, _lat: r.lat, _lng: r.lng });
      } catch { /* the database fills it from other jobs or workers of the city */ }
    }
    if (seriesOwner && job?.series_id) {
      const { error } = await supabase.from("job_series").update({
        active: repeat, auto_publish: autoPublish, invite_team_id: teamId || null,
        ...(repeat ? { weekdays: [...weekdays].sort((a, b) => a - b), until: seriesRule.until, weeks: seriesRule.weeks, start_time: f.start_time, end_time: f.end_time } : {}),
      }).eq("id", job.series_id);
      if (error) toast.error(errMsg(error));
    } else if (repeat && !seriesMember) {
      const { error } = await supabase.rpc("create_job_series", {
        _job: jobId, _weekdays: weekdays, _auto_publish: autoPublish,
        ...(seriesRule.until ? { _until: seriesRule.until } : {}), ...(seriesRule.weeks ? { _weeks: seriesRule.weeks } : {}), ...(teamId ? { _invite_team: teamId } : {}),
      });
      if (error) toast.error(`A vaga foi salva, mas a repetição não: ${errMsg(error)}`);
      else toast.success("Repetição criada. As vagas dos próximos 14 dias já estão na sua lista.");
    }
    // A company that GiraJob has not marked as trusted waits for review: the job stays out of the showcase until approved.
    let held = false;
    if (publish) {
      const { data, error } = await supabase.rpc("announce_job", { _job: jobId });
      held = !error && (data as { approval?: string } | null)?.approval !== "aprovada";
    }
    if (publish && teamId && held) toast.info("Convide a equipe depois que a vaga for aprovada.");
    if (publish && teamId && !held) {
      const { data, error } = await supabase.rpc("invite_team", { _job: jobId, _team: teamId });
      if (error) toast.error(`A equipe não foi convidada: ${errMsg(error)}`);
      else {
        const invited = (data as { invited?: number } | null)?.invited ?? 0;
        toast.success(invited === 1 ? "1 pessoa da equipe foi convidada" : `${invited} pessoas da equipe foram convidadas`);
      }
    }
    setBusy(false);
    if (held) toast.success("Vaga enviada para análise", { description: "A GiraJob confere em até 12 horas. Quando for aprovada, ela entra no ar e os profissionais recebem o aviso." });
    else toast.success(publish ? "Vaga publicada!" : "Alterações salvas");
    if (!located) toast.warning(GEOCODE_FAILED_MESSAGE, { duration: 10_000 });
    qc.invalidateQueries();
    navigate({ to: "/contratante/vagas/$id", params: { id: res.data.id } });
  }

  const cat = cats.data?.find((c) => c.id === eventForm.category_id);
  const arrive = arriveSet || teamArrival(roles, f.start_time);
  function changeArrive(v: string) {
    if (!v) return;
    setRoles((rs) => retimeRoles(rs, arrive, v));
    setArriveSet(v);
  }
  function changeStart(v: string) {
    const old = f.start_time;
    setF((p) => ({ ...p, start_time: v }));
    // The team that arrived at the start keeps arriving at the (new) start.
    if (v && !arriveSet && teamArrival(roles, old) === old) setRoles((rs) => retimeRoles(rs, old, v));
  }
  const addRole = () => { setRoles([...roles, { category_id: "", label: "", positions: 1, pay_amount: 0, entry_time: arrive }]); setCatalogOpen(false); };
  return (
    <div className="space-y-5 pb-24">
      <Section n={1} title="Sobre o evento" hint="O nome e a descrição aparecem na vitrine.">
        <Field label="Nome do evento *" error={errors.title}><Input value={f.title} onChange={set("title")} maxLength={120} placeholder="Ex.: Cê Tá Doido" /></Field>
        <Field label="Descrição *" error={errors.description} hint="Tipo de evento, público, o que a equipe vai fazer, roupa.">
          <Textarea value={f.description} onChange={set("description")} maxLength={3000} rows={4} />
        </Field>
        <label className="inline-flex cursor-pointer items-center gap-2 text-sm font-semibold text-primary">
          <ImagePlus className="size-5" /> {banner ? "Trocar foto do evento" : "Adicionar foto do evento (opcional)"}
          <input type="file" accept="image/*" className="hidden" onChange={onBanner} />
        </label>
      </Section>

      <Section n={2} title="Quando">
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="Data *" error={errors.date}><Input type="date" value={f.date} onChange={set("date")} /></Field>
          <Field label="Início *" error={errors.start_time}><Input type="time" value={f.start_time} onChange={(e) => changeStart(e.target.value)} /></Field>
          <Field label="Término *" error={errors.end_time}><Input type="time" value={f.end_time} onChange={set("end_time")} /></Field>
        </div>
        <div className="grid items-end gap-4 sm:grid-cols-3">
          <Field label="Equipe chega até *" hint={`Depois disso, com ${LATE_TOLERANCE_MIN} min de tolerância, conta como atraso.`}>
            <Input type="time" aria-label="Equipe chega até" value={arrive} onChange={(e) => changeArrive(e.target.value)} />
          </Field>
          <p className="text-sm text-muted-foreground sm:col-span-2">Ex.: evento às 18:00, equipe chega até 17:00 para montar. Cada função pode ter um horário próprio lá embaixo, em "Chega até".</p>
        </div>
        {editingLive && (
          <p className="rounded-xl bg-muted px-3 py-2 text-sm">Mudou o dia ou o horário? Quem já foi contratado passa a ter o novo horário e recebe um aviso; os candidatos também são avisados. Se o dia mudar, os contratados confirmam a presença de novo.</p>
        )}
        {shift?.crossesMidnight && (
          <p className="flex items-center gap-2 rounded-xl bg-primary-soft px-3 py-2 text-sm font-semibold text-primary">
            <Moon className="size-4" /> O serviço termina no dia seguinte.
          </p>
        )}
        {!seriesMember && !repeat && (
          <div className="space-y-3 rounded-xl border p-3">
            <label className="flex items-center gap-2 font-semibold">
              <input type="checkbox" className="size-4" checked={multiDay} onChange={(e) => setMultiDay(e.target.checked)} />
              <CalendarRange className="size-4 text-primary" /> Evento de vários dias
            </label>
            {multiDay && (
              <>
                <Field label="Último dia *" hint="A pessoa é contratada uma vez para o período e registra entrada e saída em cada dia. Cada dia pode ter o seu horário.">
                  <Input type="date" value={lastDay} min={f.date || undefined} onChange={(e) => setLastDay(e.target.value)} className="sm:w-56" />
                </Field>
                {(() => {
                  const r = multiDayShifts(f.date, f.start_time, f.end_time, lastDay, dayTimes);
                  if (r.problem) return <p className="text-sm text-muted-foreground" aria-live="polite">{r.problem}</p>;
                  const setDay = (i: number, k: "start" | "end", v: string) => {
                    const next = [...dayTimes];
                    next[i] = { start: next[i]?.start ?? f.start_time, end: next[i]?.end ?? f.end_time, [k]: v };
                    setDayTimes(next);
                  };
                  return (
                    <div className="space-y-2">
                      <p className="text-sm font-semibold">Horário de cada dia</p>
                      <ul className="space-y-1.5">
                        {r.days.map((d, i) => (
                          <li key={i} className="flex flex-wrap items-center gap-2 text-sm">
                            <span className="w-28 font-semibold">Dia {i + 1} · {new Date(d.starts_at).toLocaleDateString("pt-BR", { weekday: "short", day: "2-digit", month: "2-digit" }).replace(".", "")}</span>
                            <Input type="time" aria-label={`Início do dia ${i + 1}`} className="w-28" value={dayTimes[i]?.start ?? f.start_time} onChange={(e) => setDay(i, "start", e.target.value)} />
                            <span>às</span>
                            <Input type="time" aria-label={`Fim do dia ${i + 1}`} className="w-28" value={dayTimes[i]?.end ?? f.end_time} onChange={(e) => setDay(i, "end", e.target.value)} />
                          </li>
                        ))}
                      </ul>
                      <p className="text-xs text-muted-foreground" aria-live="polite">
                        {r.days.length} dias de trabalho. Fim menor que o início = termina no dia seguinte. O pagamento soma a diária de cada dia em que a pessoa entrou. Depois de salvar, dá para ajustar o horário de cada cargo em cada dia, na página da vaga. Hospedagem, alimentação e transporte: escreva em Detalhes › Benefícios.
                      </p>
                    </div>
                  );
                })()}
              </>
            )}
          </div>
        )}
        {multiDay ? null : seriesMember ? (
          <p className="flex items-center gap-2 rounded-xl bg-muted px-3 py-2 text-sm font-semibold text-muted-foreground"><Repeat className="size-4" /> Esta vaga foi criada por uma repetição. Para mudar a repetição, abra a primeira vaga.</p>
        ) : (
          <div className="space-y-3 rounded-xl border p-3">
            <label className="flex items-center gap-2 font-semibold">
              <input type="checkbox" className="size-4" checked={repeat} onChange={(e) => setRepeat(e.target.checked)} />
              <Repeat className="size-4 text-primary" /> Repetir toda semana
            </label>
            {repeat && (
              <>
                <div role="group" aria-label="Dias da semana" className="flex flex-wrap gap-2">
                  {WEEKDAYS.map((name, d) => {
                    const on = weekdays.includes(d);
                    return (
                      <button key={name} type="button" aria-pressed={on} onClick={() => setWeekdays(on ? weekdays.filter((x) => x !== d) : [...weekdays, d])}
                        className={`rounded-full border px-3 py-1.5 text-sm font-semibold ${on ? "border-primary bg-primary text-primary-foreground" : "bg-card"}`}>{name}</button>
                    );
                  })}
                </div>
                <div className="grid gap-3 sm:grid-cols-2">
                  <label className="flex flex-wrap items-center gap-2 text-sm">
                    <input type="radio" name="series-end" checked={endMode === "weeks"} onChange={() => setEndMode("weeks")} />
                    por <Input aria-label="Número de semanas" type="number" min={1} max={52} value={weeks} onFocus={() => setEndMode("weeks")} onChange={(e) => setWeeks(Number(e.target.value))} className="h-9 w-20" /> semanas
                  </label>
                  <label className="flex flex-wrap items-center gap-2 text-sm">
                    <input type="radio" name="series-end" checked={endMode === "until"} onChange={() => setEndMode("until")} />
                    até <Input aria-label="Repetir até a data" type="date" value={until} onFocus={() => setEndMode("until")} onChange={(e) => setUntil(e.target.value)} className="h-9 w-44" />
                  </label>
                </div>
                <label className="flex items-start gap-2 text-sm">
                  <input type="checkbox" className="mt-0.5 size-4" checked={autoPublish} onChange={(e) => setAutoPublish(e.target.checked)} />
                  <span><strong>Publicar sozinho</strong><span className="block text-muted-foreground">Sem isso, as novas vagas entram como rascunho para você conferir e publicar.</span></span>
                </label>
                <p className="text-sm text-muted-foreground" aria-live="polite">
                  {!f.date ? "Informe a data da primeira vaga."
                    : seriesProblem(f.date, seriesRule) ?? `Esta vaga e mais ${upcoming.length} ${upcoming.length === 1 ? "data" : "datas"}. Todo dia criamos as vagas dos 14 dias seguintes.`}
                </p>
              </>
            )}
          </div>
        )}
        <div className="sm:max-w-xs">
          <Field label="Receber candidaturas até" error={errors.deadline_date} hint="Opcional. Sem data, aceita até o início."><Input type="date" value={f.deadline_date} onChange={set("deadline_date")} /></Field>
        </div>
      </Section>

      <Section n={3} title="Onde" hint="O endereço exato só aparece para quem for contratado.">
        <Field label="Buscar o local" hint="Digite o nome do lugar ou o endereço e escolha na lista. Ou preencha o CEP abaixo."><PlaceSearch onPick={onPlace} /></Field>
        <div className="grid gap-4 sm:grid-cols-[160px_1fr]">
          <Field label="CEP" hint="Preenche o endereço."><Input value={cep} onChange={(e) => void onCep(e.target.value)} onBlur={() => void locate()} inputMode="numeric" maxLength={9} placeholder="00000-000" /></Field>
          <Field label="Endereço com número"><Input value={f.address} onChange={set("address")} onBlur={() => void locate()} maxLength={200} placeholder="Rua, número, bairro" /></Field>
        </div>
        <div className="grid gap-4 sm:grid-cols-[1fr_120px]">
          <Field label="Cidade *" error={errors.city}><Input value={f.city} onChange={set("city")} onBlur={() => void locate()} maxLength={80} /></Field>
          <Field label="UF *" error={errors.state}><Input value={f.state} onChange={set("state")} onBlur={() => void locate()} maxLength={2} /></Field>
        </div>
        <div className="space-y-3 rounded-xl bg-muted/60 p-3">
          {pin
            ? <LocationPicker value={pin} onChange={setPin} radius={radius} onRadius={setRadius} />
            : <p className="flex items-center gap-1.5 text-sm text-muted-foreground"><MapPin className="size-4 text-primary" /> Informe o endereço com número para a vaga aparecer no mapa e para marcar o ponto do check-in.</p>}
          {geo === "failed" && <p role="alert" className="text-sm font-semibold text-destructive">{GEOCODE_FAILED_MESSAGE}</p>}
          {pinFar && <p role="alert" className="text-sm font-semibold text-destructive">O ponto marcado fica a {Math.round(pinFarKm ?? 0)} km de {f.city.trim()}/{f.state.trim().toUpperCase()}: o check-in pela localização não funcionaria. Busque o local acima ou arraste o marcador até o lugar certo.</p>}
          {geo === "other_city" && <p role="alert" className="text-sm font-semibold text-destructive">O endereço encontrado fica em outra cidade, não em {f.city.trim()}/{f.state.trim().toUpperCase()}. Confira a cidade, o CEP e o número. Enquanto isso, a vaga aparece no mapa pelo centro da cidade e o check-in pela localização fica desligado.</p>}
          <Button type="button" variant="outline" size="sm" disabled={geo === "loading" || !f.address.trim() || !f.city.trim()} onClick={() => void locate(true)}>
            <MapPin /> {geo === "loading" ? "Procurando…" : pin ? "Procurar o endereço de novo" : "Localizar no mapa"}
          </Button>
        </div>
      </Section>

      <Section n={4} title="Equipe e diárias" hint="Os cargos do evento. Cada cargo aparece só para quem trabalha com ele."
        action={roles.length > 0 ? <div className="flex flex-wrap gap-2">
          <Button type="button" variant={catalogOpen ? "secondary" : "outline"} size="sm" onClick={() => setCatalogOpen(!catalogOpen)}><Tags /> Meus preços</Button>
          <Button type="button" size="sm" onClick={addRole}><Plus /> Adicionar cargo</Button>
        </div> : undefined}>
        {roles.length === 0 && !catalogOpen && (
          <div className="flex flex-col items-center gap-4 rounded-2xl border-2 border-dashed border-primary/30 bg-primary-soft/40 px-4 py-8 text-center">
            <div className="flex -space-x-2" aria-hidden="true">
              {["G", "S", "C"].map((l, i) => <span key={l} className="grid size-10 place-items-center rounded-full border-2 border-card text-sm font-extrabold text-white" style={{ background: roleColor(i).main }}>{l}</span>)}
            </div>
            <div>
              <p className="font-bold">Monte a equipe do evento</p>
              <p className="text-sm text-muted-foreground">Garçom, segurança, caixa… um cargo para cada função.</p>
            </div>
            <div className="flex flex-wrap justify-center gap-2">
              <Button type="button" variant="cta" onClick={() => setCatalogOpen(true)}><Tags /> Usar meus preços</Button>
              <Button type="button" variant="outline" onClick={addRole}><Plus /> Adicionar cargo</Button>
            </div>
            {errors.positions && <p className="text-xs font-semibold text-destructive">Adicione pelo menos um cargo.</p>}
          </div>
        )}
        {catalogOpen && (
          <div className="space-y-3 rounded-2xl border bg-muted/40 p-4">
            <div className="flex items-center justify-between gap-2">
              <div>
                <p className="font-bold">Meus preços</p>
                <p className="text-sm text-muted-foreground">Digite quantas pessoas de cada cargo. O cargo entra na equipe com o seu valor.</p>
              </div>
              <Button type="button" variant="ghost" size="sm" onClick={() => setCatalogOpen(false)}>Fechar</Button>
            </div>
            {catalog.isLoading ? <p className="text-sm text-muted-foreground">Carregando seus preços…</p>
              : catalog.isError ? <p className="text-sm text-destructive">Não foi possível carregar seus preços.</p>
              : !activeItems.length ? <div className="flex flex-wrap items-center gap-3"><p className="text-sm text-muted-foreground">Você ainda não cadastrou cargos e valores.</p><Button type="button" variant="outline" size="sm" onClick={() => navigate({ to: "/contratante/precos" })}>Cadastrar em Meus preços</Button></div>
              : <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
                  {activeItems.map((item, i) => {
                    const q = catalogQty(item.name);
                    const c = roleColor(i);
                    return (
                      <div key={item.id} className="relative flex flex-col items-center gap-2 rounded-2xl border-2 bg-card p-3 text-center transition" style={{ borderColor: q > 0 ? c.main : "transparent", background: q > 0 ? c.soft : undefined }}>
                        {q > 0 && <span className="absolute right-2 top-2 grid size-6 place-items-center rounded-full text-xs font-extrabold text-white" style={{ background: c.main }}>{q}</span>}
                        <span className="grid size-12 place-items-center rounded-2xl text-white" style={{ background: c.main }}><RoleIcon name={item.name} className="size-6" /></span>
                        <div className="w-full min-w-0">
                          <p className="line-clamp-2 text-sm font-bold leading-tight">{item.name}</p>
                          <p className="text-xs text-muted-foreground">{brl(item.amount)} / diária</p>
                        </div>
                        <Stepper label={item.name} value={q} min={0} onChange={(v) => setCatalogQty(item, v)} />
                      </div>
                    );
                  })}
                </div>}
          </div>
        )}
        {roles.length > 0 && (
          <div className="space-y-3">
            <div className="flex flex-wrap gap-2">
              {roles.map((r, i) => (
                <span key={i} className="inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-sm font-bold" style={{ background: roleColor(i).soft, color: roleColor(i).ink }}>
                  {r.label.trim() || `Cargo ${i + 1}`} <span className="rounded-full bg-white/70 dark:bg-black/30 px-1.5 text-xs">{r.positions || 0}</span>
                </span>
              ))}
            </div>
            {roles.map((r, i) => {
              const c = roleColor(i);
              const fnName = cats.data?.find((x) => x.id === r.category_id)?.name ?? r.label.trim();
              const name = r.label.trim() || `cargo ${i + 1}`;
              return (
                <div key={i} className="overflow-hidden rounded-2xl border bg-card" style={{ borderLeft: `6px solid ${c.main}` }}>
                  <div className="flex items-center gap-3 px-4 pt-3" style={{ background: `linear-gradient(90deg, ${c.soft}, transparent 70%)` }}>
                    <span className="grid size-9 shrink-0 place-items-center rounded-xl text-white" style={{ background: c.main }}><RoleIcon name={cats.data?.find((x) => x.id === r.category_id)?.name || r.label} className="size-5" /></span>
                    <Input aria-label={`Nome do cargo ${i + 1}`} value={r.label} onChange={(e) => updRole(i, { label: e.target.value })} maxLength={80} placeholder="Escolha a função abaixo" className="h-10 border-0 bg-transparent px-0 text-base font-bold shadow-none focus-visible:ring-0" />
                    <Button type="button" variant="ghost" size="icon" aria-label={`Remover ${name}`} onClick={() => setRoles(roles.filter((_, j) => j !== i))}>
                      <Trash2 className="size-4 text-destructive" />
                    </Button>
                  </div>
                  <div className="grid grid-cols-2 gap-3 p-4 sm:grid-cols-4">
                    <Field label="Função *">
                      <FunctionPicker label={`Função de ${name}`} value={r.category_id}
                        categories={[...(cats.data?.filter((x) => x.active) ?? [])].sort((x, y) => x.name.localeCompare(y.name, "pt-BR"))}
                        onChange={(next) => {
                          const prev = cats.data?.find((x) => x.id === r.category_id);
                          // Fill the role name from the function unless the user typed a name of their own.
                          const keepName = r.label.trim() && r.label !== prev?.name;
                          updRole(i, { category_id: next.id, ...(keepName ? {} : { label: next.name }) });
                        }}
                        jobId={job?.id}
                        onRequested={(typed) => {
                          const outros = cats.data?.find((x) => x.active && normalizeText(x.name) === "outros");
                          updRole(i, { ...(outros ? { category_id: outros.id } : {}), label: typed });
                        }} />
                    </Field>
                    <Field label="Pessoas"><Stepper label={name} value={r.positions} min={1} onChange={(v) => updRole(i, { positions: v })} /></Field>
                    <Field label="Diária (R$)"><MoneyInput aria-label={`Diária de ${name}`} value={r.pay_amount ? moneyText(r.pay_amount) : ""} onValueChange={(v) => updRole(i, { pay_amount: Number.isNaN(moneyNumber(v)) ? 0 : moneyNumber(v) })} /></Field>
                    <Field label="Chega até"><Input aria-label={`${name} chega até`} type="time" value={r.entry_time} onChange={(e) => updRole(i, { entry_time: e.target.value })} /></Field>
                    <Field label="Comissão (%)" hint="Opcional: % sobre as vendas da pessoa, pago junto com a diária">
                      <Input aria-label={`Comissão de ${name} em porcentagem`} type="number" inputMode="decimal" min={0} max={50} step="0.5" placeholder="Ex.: 10"
                        value={r.commission_pct || ""} onChange={(e) => updRole(i, { commission_pct: e.target.value === "" ? 0 : Math.max(0, Math.min(50, Number(e.target.value))) })} />
                    </Field>
                  </div>
                  <PayHint name={fnName || "esta função"} pay={r.pay_amount || 0} ready={!!r.category_id && !!market.data}
                    market={market.data?.find((m) => m.category_id === r.category_id)} onUse={(v) => updRole(i, { pay_amount: v })} />
                  <div className="flex justify-between border-t px-4 py-2 text-sm">
                    <span className="text-muted-foreground">{r.positions || 0} × {brl(r.pay_amount || 0)}</span>
                    <strong style={{ color: c.ink }}>{brl((r.positions || 0) * (r.pay_amount || 0))}</strong>
                  </div>
                </div>
              );
            })}
            <Button type="button" variant="outline" className="w-full border-dashed" onClick={addRole}><Plus /> Adicionar outro cargo</Button>
            {errors.category_id && <p className="text-xs font-semibold text-destructive">Escolha a função de pelo menos um cargo.</p>}
            {errors.pay_amount && <p className="text-xs font-semibold text-destructive">Informe a diária dos cargos.</p>}
          </div>
        )}
        {!!teams.data?.length && !seriesMember && (
          <Field label="Convidar a equipe" hint={repeat ? "A equipe é convidada cada vez que uma vaga da repetição é publicada." : "A equipe é convidada quando você publicar a vaga."}>
            <select className={sel} aria-label="Convidar a equipe" value={teamId} onChange={(e) => setTeamId(e.target.value)}>
              <option value="">Não convidar</option>
              {teams.data.map((t) => <option key={t.id} value={t.id}>Convidar a equipe {t.name}</option>)}
            </select>
          </Field>
        )}
      </Section>

      {!girajobPaysOff && <Section n={5} title="Quem paga os contratados?">
        <div className="grid gap-3 sm:grid-cols-2">
          <button type="button" onClick={() => setPayer("company")} disabled={payerLocked} aria-pressed={payer === "company"}
            className={`rounded-xl border-2 p-4 text-left text-sm transition disabled:cursor-not-allowed ${payer === "company" ? "border-primary bg-primary-soft" : "border-border bg-card"} ${payerLocked && payer !== "company" ? "opacity-50" : ""}`}>
            <span className="block font-bold">Minha empresa paga diretamente</span>
            <span className="mt-1 block text-xs text-muted-foreground">Você acerta o valor com cada profissional por conta própria.</span>
          </button>
          <button type="button" onClick={() => setPayer("girajob")} disabled={payerLocked || girajobPaysOff} aria-pressed={payer === "girajob"}
            className={`rounded-xl border-2 p-4 text-left text-sm transition disabled:cursor-not-allowed ${payer === "girajob" ? "border-primary bg-primary-soft" : "border-border bg-card"} ${(payerLocked || girajobPaysOff) && payer !== "girajob" ? "opacity-50" : ""}`}>
            <span className="flex flex-wrap items-center gap-2 font-bold">A GiraJob paga por mim{girajobPaysOff && <span className="rounded-md bg-muted px-1.5 py-0.5 text-[11px] font-bold uppercase tracking-wide text-muted-foreground">Em desenvolvimento</span>}</span>
            <span className="mt-1 block text-xs text-muted-foreground">Você transfere o valor total à GiraJob (Pix ou boleto) e nós pagamos os contratados.</span>
          </button>
        </div>
        {payerLocked ? (
          <p className="rounded-xl bg-muted px-3 py-2 text-sm font-semibold text-muted-foreground">
            Não dá para mudar quem paga depois de contratar. Fale com o suporte se precisar.
          </p>
        ) : payer === "girajob" && (
          <p className="rounded-xl bg-cta-soft px-3 py-2 text-sm font-semibold text-cta-ink">
            Após as contratações, a cobrança aparece na tela Pagamentos, com a chave Pix para transferir o valor à GiraJob.
          </p>
        )}
      </Section>}

      <Section n={girajobPaysOff ? 5 : 6} title="Detalhes" hint="Opcional, mas ajuda a atrair as pessoas certas.">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Requisitos"><Textarea value={f.requirements} onChange={set("requirements")} maxLength={2000} placeholder="Ex.: experiência em festas grandes, roupa preta." /></Field>
          <Field label="Benefícios"><Textarea value={f.benefits} onChange={set("benefits")} maxLength={2000} placeholder="Ex.: alimentação no local, transporte na volta." /></Field>
        </div>
      </Section>

      {!editingLive && me?.company?.id && <PublishPlanNote companyId={me.company.id} />}
      {/* On phones the summary sits at the end of the form (a sticky panel covered the fields with the keyboard open). */}
      <div className="z-10 flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-sidebar p-4 text-sidebar-foreground shadow-card md:sticky md:bottom-4">
        <div className="flex gap-6 text-sm">
          <div><div className="opacity-70">Pessoas</div><div className="font-display text-xl font-extrabold">{totals.positions}</div></div>
          <div><div className="opacity-70">Total em diárias</div><div className="font-display text-xl font-extrabold text-cta">{brl(totals.amount)}</div></div>
        </div>
        <div className="flex w-full flex-wrap gap-2 max-md:[&>*]:flex-1 md:w-auto">
          <Button variant="ghost" className="text-sidebar-foreground hover:bg-sidebar-accent hover:text-sidebar-foreground" onClick={() => setPreview(true)}>Pré-visualizar</Button>
          {!editingLive && <Button variant="secondary" disabled={busy} onClick={() => save(false)}>Salvar rascunho</Button>}
          {editingLive
            ? <Button variant="cta" disabled={busy} onClick={() => save(false)}>Salvar alterações</Button>
            : me?.company && me.company.approval !== "aprovada" ? <span className="max-w-56 text-xs text-sidebar-foreground/80">Publicação liberada depois que a GiraJob aprovar o cadastro da empresa.</span>
            : <Button variant="cta" disabled={busy} onClick={() => save(true)}>{me?.company?.publish_trusted ? "Publicar vaga" : job?.approval === "pendente" && job.submitted_at ? "Salvar e manter em análise" : "Enviar para análise"}</Button>}
        </div>
      </div>
      <Dialog open={preview} onOpenChange={setPreview}>
        <DialogContent>
          <DialogHeader><DialogTitle>Como os profissionais verão</DialogTitle></DialogHeader>
          <JobCard job={{
            id: job?.id ?? "preview", title: f.title || "Nome do evento", venue_name: eventForm.venue_name, city: f.city || "Cidade",
            state: f.state.toUpperCase() || "UF", starts_at: (shift?.starts_at ?? new Date()).toISOString(),
            ends_at: (shift?.ends_at ?? new Date()).toISOString(), pay_amount: eventForm.pay_amount, status: "published",
            banner_url: banner, positions: eventForm.positions, professional_categories: cat ? { name: cat.name } : null,
          }} />
        </DialogContent>
      </Dialog>
    </div>
  );
}

function Section({ n, title, hint, action, children }: { n: number; title: string; hint?: string; action?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="space-y-4 rounded-2xl border bg-card p-5 shadow-card">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <span className="grid size-7 shrink-0 place-items-center rounded-full bg-primary-soft text-sm font-bold text-primary">{n}</span>
          <div>
            <h2 className="text-lg font-bold leading-7">{title}</h2>
            {hint && <p className="text-sm text-muted-foreground">{hint}</p>}
          </div>
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}

// Fixed order of role colors (brand violet, orange, magenta, green, blue, brown), repeated after six.
const ROLE_COLORS = [
  { main: "#5b12e0", soft: "#efe6ff", ink: "#4a0fb8" },
  { main: "#f07a2e", soft: "#fdeadb", ink: "#a33a06" },
  { main: "#c0399f", soft: "#fbe4f6", ink: "#8c2172" },
  { main: "#1f8a55", soft: "#dcf3e5", ink: "#126b41" },
  { main: "#1f4fa3", soft: "#e0eafb", ink: "#1f4fa3" },
  { main: "#b06a12", soft: "#fdf0cc", ink: "#7a4d00" },
];
function roleColor(i: number) { return ROLE_COLORS[i % ROLE_COLORS.length]!; }

function Stepper({ label, value, min, onChange }: { label: string; value: number; min: number; onChange: (v: number) => void }) {
  const v = Number.isFinite(value) ? value : min;
  return (
    <div className="flex h-10 shrink-0 items-center rounded-xl border border-input bg-card">
      <button type="button" aria-label={`Menos uma pessoa em ${label}`} disabled={v <= min} className="grid h-full w-10 place-items-center text-lg font-bold disabled:opacity-30" onClick={() => onChange(Math.max(min, v - 1))}>−</button>
      <input aria-label={`Quantidade de ${label}`} type="number" inputMode="numeric" min={min} max={500} value={v} onChange={(e) => onChange(Math.max(min, Math.min(500, Number(e.target.value) || 0)))} className="h-full w-12 min-w-0 bg-transparent text-center text-sm font-bold outline-none" />
      <button type="button" aria-label={`Mais uma pessoa em ${label}`} className="grid h-full w-10 place-items-center text-lg font-bold" onClick={() => onChange(Math.min(500, v + 1))}>+</button>
    </div>
  );
}
