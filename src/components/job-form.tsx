import { useEffect, useRef, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { ImagePlus, MapPin, Moon, Plus, Tags, Trash2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field, JobCard } from "@/components/gj";
import { categoriesQuery } from "@/lib/pro-queries";
import { buildShift, validateJob, type JobFormInput } from "@/lib/jobs";
import { brl, errMsg, toDateInput, toTimeInput } from "@/lib/format";
import { priceCatalogQuery } from "@/lib/price-catalog";
import { roleFromCatalog, staffingTotals, type StaffRole } from "@/lib/staffing";
import { uploadMedia } from "@/lib/media";
import { useMe } from "@/lib/session";
import { LocationPicker } from "@/components/map/location-picker";
import { geocodeAddress } from "@/lib/geocode.functions";
import { checkinPointQuery } from "@/lib/map-queries";
import { GEOCODE_FAILED_MESSAGE, type Pos } from "@/lib/geo";
import { fetchCep } from "@/lib/br-lookup";
import type { Database } from "@/integrations/supabase/types";

type Job = Database["public"]["Tables"]["jobs"]["Row"];
type RoleInput = StaffRole & { id?: string };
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

export function JobForm({ job }: { job?: Job | null }) {
  const { data: me } = useMe();
  const cats = useQuery(categoriesQuery);
  const catalog = useQuery(priceCatalogQuery(me?.company?.id));
  const [catalogOpen, setCatalogOpen] = useState(false);
  const [quantities, setQuantities] = useState<Record<string, number>>({});
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [f, setF] = useState<JobFormInput>(fromJob(job));
  const [payer, setPayer] = useState<"company" | "girajob">(job?.payer === "girajob" ? "girajob" : "company");
  const [banner, setBanner] = useState<string | null>(job?.banner_url ?? null);
  const [roles, setRoles] = useState<RoleInput[]>([]);
  const existingRoles = useQuery({
    queryKey: ["job-roles", job?.id],
    enabled: !!job?.id,
    queryFn: async () => {
      if (!job) return [];
      const { data, error } = await supabase.from("job_roles").select("*").eq("job_id", job.id).order("created_at");
      if (error) throw error;
      return data;
    },
  });
  useEffect(() => {
    if (existingRoles.data?.length && roles.length === 0) {
      setRoles(existingRoles.data.map((r) => ({
        id: r.id, category_id: r.category_id ?? "", label: r.label, positions: r.positions,
        pay_amount: Number(r.pay_amount), entry_time: r.entry_time ?? "",
      })));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [existingRoles.data]);
  // Check-in point: found from the address, then confirmed or dragged by the company.
  const findOnMap = useServerFn(geocodeAddress);
  const savedPoint = useQuery(checkinPointQuery(job?.id));
  const [cep, setCep] = useState("");
  const [pin, setPin] = useState<Pos | null>(null);
  const [geo, setGeo] = useState<"idle" | "loading" | "failed">("idle");
  const lastLookup = useRef(job ? ["", job.address ?? "", job.city, job.state].join("|") : "");
  useEffect(() => {
    if (savedPoint.data && !pin) setPin({ lat: Number(savedPoint.data.checkin_lat), lng: Number(savedPoint.data.checkin_lng) });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [savedPoint.data]);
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
    } catch { /* the job is saved without a position */ }
    setGeo("failed");
    return null;
  }
  async function onCep(value: string) {
    setCep(value);
    const info = await fetchCep(value);
    if (!info) return;
    setF((prev) => ({ ...prev, address: [info.logradouro, info.bairro].filter(Boolean).join(", "), city: info.localidade, state: info.uf }));
    toast.success("Endereço preenchido. Informe o número.");
  }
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

  function addCatalogRoles() {
    const selected = activeItems.filter((item) => (quantities[item.id] ?? 0) > 0);
    if (!selected.length) return;
    if (selected.some((item) => !Number.isInteger(quantities[item.id]) || (quantities[item.id] ?? 0) > 500)) {
      toast.error("Informe quantidades inteiras entre 1 e 500"); return;
    }
    const newRoles = selected.map((item) => roleFromCatalog(item, quantities[item.id] ?? 1, f.start_time, cats.data?.filter((c) => c.active) ?? []));
    setRoles([...roles, ...newRoles]);
    const first = newRoles[0];
    if (!roles.length && first) setF({ ...f, category_id: f.category_id || first.category_id, pay_amount: f.pay_amount || first.pay_amount });
    setCatalogOpen(false); setQuantities({});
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
    const errs = validateJob(eventForm, { publishing: publish || !!editingLive });
    setErrors(errs);
    if (Object.keys(errs).length) { toast.error("Revise os campos destacados"); return; }
    const s = buildShift(f.date, f.start_time, f.end_time);
    const row = {
      title: f.title.trim(), category_id: eventForm.category_id || null, description: f.description.trim(),
      venue_name: eventForm.venue_name.trim(), positions: eventForm.positions, address: f.address.trim() || null,
      city: f.city.trim(), state: f.state.trim().toUpperCase(), starts_at: s.starts_at.toISOString(),
      ends_at: s.ends_at.toISOString(), pay_amount: eventForm.pay_amount, requirements: f.requirements.trim() || null,
      benefits: f.benefits.trim() || null, banner_url: banner, payer,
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
    }));
    const { error: rErr } = await supabase.rpc("sync_job_roles", { _job: jobId, _roles: roleRows });
    if (rErr) { setBusy(false); toast.error(errMsg(rErr)); return; }
    // The position never blocks saving: without it the job is saved and stays off the map.
    const point = pin ?? (f.address.trim() ? await locate(true) : null);
    let located = !f.address.trim() || !!point;
    if (point) {
      const { error: locErr } = await supabase.rpc("set_job_location", { _job: jobId, _lat: point.lat, _lng: point.lng });
      if (locErr) located = false;
    }
    setBusy(false);
    toast.success(publish ? "Vaga publicada!" : "Alterações salvas");
    if (!located) toast.warning(GEOCODE_FAILED_MESSAGE, { duration: 10_000 });
    qc.invalidateQueries();
    navigate({ to: "/contratante/vagas/$id", params: { id: res.data.id } });
  }

  const cat = cats.data?.find((c) => c.id === eventForm.category_id);
  const addRole = () => setRoles([...roles, { category_id: f.category_id, label: "", positions: 1, pay_amount: 0, entry_time: f.start_time }]);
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
          <Field label="Início *" error={errors.start_time}><Input type="time" value={f.start_time} onChange={set("start_time")} /></Field>
          <Field label="Término *" error={errors.end_time}><Input type="time" value={f.end_time} onChange={set("end_time")} /></Field>
        </div>
        {shift?.crossesMidnight && (
          <p className="flex items-center gap-2 rounded-xl bg-primary-soft px-3 py-2 text-sm font-semibold text-primary">
            <Moon className="size-4" /> O serviço termina no dia seguinte.
          </p>
        )}
        <div className="sm:max-w-xs">
          <Field label="Receber candidaturas até" error={errors.deadline_date} hint="Opcional. Sem data, aceita até o início."><Input type="date" value={f.deadline_date} onChange={set("deadline_date")} /></Field>
        </div>
      </Section>

      <Section n={3} title="Onde" hint="O endereço exato só aparece para quem for contratado.">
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
            ? <LocationPicker value={pin} onChange={setPin} />
            : <p className="flex items-center gap-1.5 text-sm text-muted-foreground"><MapPin className="size-4 text-primary" /> Informe o endereço com número para a vaga aparecer no mapa e para marcar o ponto do check-in.</p>}
          {geo === "failed" && <p role="alert" className="text-sm font-semibold text-destructive">{GEOCODE_FAILED_MESSAGE}</p>}
          <Button type="button" variant="outline" size="sm" disabled={geo === "loading" || !f.address.trim() || !f.city.trim()} onClick={() => void locate(true)}>
            <MapPin /> {geo === "loading" ? "Procurando…" : pin ? "Procurar o endereço de novo" : "Localizar no mapa"}
          </Button>
        </div>
      </Section>

      <Section n={4} title="Equipe e diárias" hint="Um cargo por linha. Cada cargo aparece só para quem trabalha com ele."
        action={<div className="flex flex-wrap gap-2">
          <Button type="button" variant="outline" size="sm" onClick={() => setCatalogOpen(true)}><Tags /> Usar meus preços</Button>
          <Button type="button" size="sm" onClick={addRole}><Plus /> Adicionar cargo</Button>
        </div>}>
        {roles.length === 0 ? (
          <div className="space-y-3 rounded-xl border border-dashed p-4">
            <p className="text-sm text-muted-foreground">Só um tipo de função? Informe aqui. Para vários (garçom, segurança, limpeza…), use <strong>Adicionar cargo</strong>.</p>
            <div className="grid gap-4 sm:grid-cols-3">
              <Field label="Função *" error={errors.category_id}>
                <select className={sel} value={f.category_id} onChange={set("category_id")}>
                  <option value="">Escolha…</option>
                  {cats.data?.filter((c) => c.active).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
              </Field>
              <Field label="Quantas pessoas *" error={errors.positions}><Input type="number" min={1} max={500} value={f.positions} onChange={set("positions")} /></Field>
              <Field label="Diária por pessoa (R$) *" error={errors.pay_amount}><Input type="number" min={0} step="0.01" value={f.pay_amount} onChange={set("pay_amount")} /></Field>
            </div>
          </div>
        ) : (
          <div className="space-y-3">
            <div className="flex flex-wrap gap-2">
              {roles.map((r, i) => (
                <span key={i} className="inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-sm font-bold" style={{ background: roleColor(i).soft, color: roleColor(i).ink }}>
                  {r.label.trim() || `Cargo ${i + 1}`} <span className="rounded-full bg-white/70 px-1.5 text-xs">{r.positions || 0}</span>
                </span>
              ))}
            </div>
            {roles.map((r, i) => {
              const c = roleColor(i);
              const name = r.label.trim() || `cargo ${i + 1}`;
              return (
                <div key={i} className="overflow-hidden rounded-2xl border bg-card" style={{ borderLeft: `6px solid ${c.main}` }}>
                  <div className="flex items-center gap-3 px-4 pt-3" style={{ background: `linear-gradient(90deg, ${c.soft}, transparent 70%)` }}>
                    <span className="grid size-9 shrink-0 place-items-center rounded-xl text-sm font-extrabold text-white" style={{ background: c.main }} aria-hidden="true">{(r.label.trim()[0] ?? String(i + 1)).toUpperCase()}</span>
                    <Input aria-label={`Cargo ${i + 1}`} value={r.label} onChange={(e) => updRole(i, { label: e.target.value })} maxLength={80} placeholder="Nome do cargo, ex.: Segurança" className="h-10 border-0 bg-transparent px-0 text-base font-bold shadow-none focus-visible:ring-0" />
                    <Button type="button" variant="ghost" size="icon" aria-label={`Remover ${name}`} onClick={() => setRoles(roles.filter((_, j) => j !== i))}>
                      <Trash2 className="size-4 text-destructive" />
                    </Button>
                  </div>
                  <div className="grid grid-cols-2 gap-3 p-4 sm:grid-cols-4">
                    <Field label="Categoria">
                      <select aria-label={`Categoria de ${name}`} className={sel} value={r.category_id} onChange={(e) => updRole(i, { category_id: e.target.value })}>
                        <option value="">Escolha…</option>
                        {cats.data?.filter((x) => x.active).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
                      </select>
                    </Field>
                    <Field label="Pessoas">
                      <div className="flex h-10 items-center rounded-xl border border-input bg-card">
                        <button type="button" aria-label={`Menos uma pessoa em ${name}`} className="grid h-full w-10 place-items-center text-lg font-bold" onClick={() => updRole(i, { positions: Math.max(1, (r.positions || 1) - 1) })}>−</button>
                        <input aria-label={`Quantidade de ${name}`} type="number" min={1} max={500} value={r.positions} onChange={(e) => updRole(i, { positions: Number(e.target.value) })} className="h-full w-full min-w-0 bg-transparent text-center text-sm font-bold outline-none" />
                        <button type="button" aria-label={`Mais uma pessoa em ${name}`} className="grid h-full w-10 place-items-center text-lg font-bold" onClick={() => updRole(i, { positions: Math.min(500, (r.positions || 0) + 1) })}>+</button>
                      </div>
                    </Field>
                    <Field label="Diária (R$)"><Input aria-label={`Diária de ${name}`} type="number" min={0} step="0.01" value={r.pay_amount} onChange={(e) => updRole(i, { pay_amount: Number(e.target.value) })} /></Field>
                    <Field label="Entrada"><Input aria-label={`Entrada de ${name}`} type="time" value={r.entry_time} onChange={(e) => updRole(i, { entry_time: e.target.value })} /></Field>
                  </div>
                  <div className="flex justify-between border-t px-4 py-2 text-sm">
                    <span className="text-muted-foreground">{r.positions || 0} × {brl(r.pay_amount || 0)}</span>
                    <strong style={{ color: c.ink }}>{brl((r.positions || 0) * (r.pay_amount || 0))}</strong>
                  </div>
                </div>
              );
            })}
            <Button type="button" variant="outline" className="w-full border-dashed" onClick={addRole}><Plus /> Adicionar outro cargo</Button>
            {errors.category_id && <p className="text-xs font-semibold text-destructive">Escolha a categoria de pelo menos um cargo.</p>}
            {errors.positions && <p className="text-xs font-semibold text-destructive">{errors.positions}</p>}
            {errors.pay_amount && <p className="text-xs font-semibold text-destructive">Informe a diária dos cargos</p>}
          </div>
        )}
      </Section>

      <Section n={5} title="Quem paga os contratados?">
        <div className="grid gap-3 sm:grid-cols-2">
          <button type="button" onClick={() => setPayer("company")}
            className={`rounded-xl border-2 p-4 text-left text-sm transition ${payer === "company" ? "border-primary bg-primary-soft" : "border-border bg-card"}`}>
            <span className="block font-bold">Minha empresa paga diretamente</span>
            <span className="mt-1 block text-xs text-muted-foreground">Você acerta o valor com cada profissional por conta própria.</span>
          </button>
          <button type="button" onClick={() => setPayer("girajob")}
            className={`rounded-xl border-2 p-4 text-left text-sm transition ${payer === "girajob" ? "border-primary bg-primary-soft" : "border-border bg-card"}`}>
            <span className="block font-bold">A GiraJob paga por mim</span>
            <span className="mt-1 block text-xs text-muted-foreground">Você transfere o valor total à GiraJob (Pix ou boleto) e nós pagamos os contratados.</span>
          </button>
        </div>
        {payer === "girajob" && (
          <p className="rounded-xl bg-cta-soft px-3 py-2 text-sm font-semibold text-cta-ink">
            Após as contratações, gere a cobrança na tela Pagamentos: você recebe a chave Pix ou o boleto para transferir o valor à GiraJob.
          </p>
        )}
      </Section>

      <Section n={6} title="Detalhes" hint="Opcional, mas ajuda a atrair as pessoas certas.">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Requisitos"><Textarea value={f.requirements} onChange={set("requirements")} maxLength={2000} placeholder="Ex.: experiência em festas grandes, roupa preta." /></Field>
          <Field label="Benefícios"><Textarea value={f.benefits} onChange={set("benefits")} maxLength={2000} placeholder="Ex.: alimentação no local, transporte na volta." /></Field>
        </div>
      </Section>

      <div className="sticky bottom-20 z-10 flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-sidebar p-4 text-sidebar-foreground shadow-card md:bottom-4">
        <div className="flex gap-6 text-sm">
          <div><div className="opacity-70">Pessoas</div><div className="font-display text-xl font-extrabold">{eventForm.positions || 0}</div></div>
          <div><div className="opacity-70">Total em diárias</div><div className="font-display text-xl font-extrabold text-cta">{brl(roles.length ? totals.amount : (f.positions || 0) * (f.pay_amount || 0))}</div></div>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="ghost" className="text-sidebar-foreground hover:bg-sidebar-accent hover:text-sidebar-foreground" onClick={() => setPreview(true)}>Pré-visualizar</Button>
          {!editingLive && <Button variant="secondary" disabled={busy} onClick={() => save(false)}>Salvar rascunho</Button>}
          {editingLive
            ? <Button variant="cta" disabled={busy} onClick={() => save(false)}>Salvar alterações</Button>
            : <Button variant="cta" disabled={busy} onClick={() => save(true)}>Publicar vaga</Button>}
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
      <Dialog open={catalogOpen} onOpenChange={setCatalogOpen}>
        <DialogContent className="max-h-[85dvh] overflow-y-auto sm:max-w-2xl" aria-describedby={undefined}>
          <DialogHeader><DialogTitle>Montar quadro com meus preços</DialogTitle></DialogHeader>
          {catalog.isLoading ? <p className="text-sm text-muted-foreground">Carregando cargos…</p> : catalog.isError ? <p className="text-sm text-destructive">Não foi possível carregar seus preços.</p> : !activeItems.length ? <div className="space-y-3"><p className="text-sm text-muted-foreground">Nenhum cargo ativo cadastrado.</p><Button variant="outline" onClick={() => navigate({ to: "/contratante/precos" })}>Cadastrar em Meus preços</Button></div> : <>
            <div className="divide-y">
              {activeItems.map((item) => <div key={item.id} className="grid grid-cols-[1fr_100px] items-center gap-3 py-3">
                <div className="min-w-0"><p className="break-words font-semibold">{item.name}</p><p className="text-sm text-muted-foreground">{brl(item.amount)} por pessoa</p></div>
                <Field label="Quantidade"><Input aria-label={`Quantidade de ${item.name}`} type="number" min={0} max={500} value={quantities[item.id] ?? 0} onChange={(e) => setQuantities({ ...quantities, [item.id]: Number(e.target.value) })} /></Field>
              </div>)}
            </div>
            <Button onClick={addCatalogRoles} disabled={!activeItems.some((item) => (quantities[item.id] ?? 0) > 0)}><Plus /> Adicionar ao evento</Button>
          </>}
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
