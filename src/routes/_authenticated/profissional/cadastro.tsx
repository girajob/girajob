import { useServerFn } from "@tanstack/react-start";
import { geocodeAddress } from "@/lib/geocode.functions";
import { approxPos } from "@/lib/geo";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { maskCep, maskPhone } from "@/lib/masks";
import { cpfDigits, formatCpf, isValidCpf } from "@/lib/cpf";
import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Check, ChevronDown, Crosshair, FileCheck2, RefreshCw, Upload } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { WelcomeCelebration } from "@/components/welcome-celebration";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import { Progress } from "@/components/ui/progress";
import { Field, Spinner } from "@/components/gj";
import { SelfieCapture, type Selfie } from "@/components/selfie-capture";
import { useMe } from "@/lib/session";
import { categoriesQuery } from "@/lib/pro-queries";
import { uploadMedia, useMediaUrl } from "@/lib/media";
import { errMsg } from "@/lib/format";
import { fetchCep } from "@/lib/br-lookup";
import { readPhoto } from "@/lib/face";
import { faceDistance } from "@/lib/face-rules";
import { CONSENT_ITEMS, TERMS_VERSION, latestConsents, myConsentsQuery, type ConsentItem } from "@/lib/consents";
import { TERMS_SUMMARY } from "@/lib/terms";
import { STEP_FROM_OLD, signupProblem } from "@/lib/signup";
import { cn } from "@/lib/utils";
import type { Database } from "@/integrations/supabase/types";

export const Route = createFileRoute("/_authenticated/profissional/cadastro")({
  head: () => ({ meta: [
    { title: "Cadastro do profissional — GiraJob" },
    { name: "description", content: "Complete seus dados, funções, identidade e Pix para trabalhar nos eventos da GiraJob." },
    { property: "og:title", content: "Cadastro do profissional — GiraJob" },
    { property: "og:description", content: "Complete seu cadastro de profissional para trabalhar nos eventos da GiraJob." },
    { property: "og:type", content: "website" },
    { name: "twitter:card", content: "summary" },
  ] }),
  component: Wizard,
});

const STEPS = ["Seus dados", "O que você faz", "Quem é você", "Pix e termos"];

// PostgreSQL accepts null here; generated RPC argument types omit that nullability.
const identityRpc = supabase.rpc.bind(supabase) as (
  name: "set_identity_check", args: { _distance: number | null }
) => ReturnType<typeof supabase.rpc>;

function Wizard() {
  const { data: me, isLoading } = useMe();
  const cats = useQuery(categoriesQuery);
  const consents = useQuery(myConsentsQuery);
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [welcome, setWelcome] = useState(false);
  const [step, setStep] = useState(1);
  const [busy, setBusy] = useState(false);
  const [more, setMore] = useState(false);
  const [f, setF] = useState({ full_name: "", phone: "", birth_date: "", address_line: "", postal_code: "", city: "", state: "", bio: "", skills: "", experience_years: "", pix_key_type: "", pix_key: "", cpf: "" });
  const [lat, setLat] = useState<number | null>(null);
  const [lng, setLng] = useState<number | null>(null);
  const [avatar, setAvatar] = useState<string | null>(null);
  const [retake, setRetake] = useState(false);
  const [selfie, setSelfie] = useState<Selfie | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [useFace, setUseFace] = useState(true);
  const faceOffer = useQuery({
    queryKey: ["face-entry-available"],
    queryFn: async () => (await supabase.rpc("face_entry_available")).data === true,
  });
  const [picked, setPicked] = useState<string[]>([]);
  const [docFile, setDocFile] = useState<File | null>(null);
  const [usedGps, setUsedGps] = useState(false);
  const findOnMap = useServerFn(geocodeAddress);
  const [hasDoc, setHasDoc] = useState(false);
  const [checked, setChecked] = useState<Record<string, boolean>>({});
  const avatarUrl = useMediaUrl(avatar);

  useEffect(() => {
    const p = me?.profile;
    if (!p) return;
    setF({ full_name: p.full_name ?? "", phone: p.phone ?? "", birth_date: p.birth_date ?? "", address_line: p.address_line ?? "",
      postal_code: p.postal_code ?? "", city: p.city ?? "", state: p.state ?? "", bio: p.bio ?? "", skills: p.skills.join(", "),
      experience_years: p.experience_years?.toString() ?? "", pix_key_type: p.pix_key_type ?? "", pix_key: p.pix_key ?? "", cpf: p.cpf ? formatCpf(p.cpf) : "" });
    setLat(p.approx_lat != null ? Number(p.approx_lat) : null);
    setLng(p.approx_lng != null ? Number(p.approx_lng) : null);
    setAvatar(p.avatar_url);
    setStep(p.status === "incomplete" ? STEP_FROM_OLD[Math.min(7, Math.max(1, p.onboarding_step))] ?? 1 : 1);
    supabase.from("professional_categories_map").select("category_id").eq("professional_id", p.id)
      .then(({ data }) => setPicked((data ?? []).map((d) => d.category_id)));
    supabase.storage.from("documents").list(p.id, { search: "documento-", limit: 1 })
      .then(({ data }) => setHasDoc(!!data?.some((x) => x.name.startsWith("documento-"))));
  }, [me?.profile]);

  useEffect(() => {
    if (!consents.data) return;
    const latest = latestConsents(consents.data);
    setChecked(Object.fromEntries(CONSENT_ITEMS.map((c) => {
      const r = latest.get(c.item);
      return [c.item, !!r?.accepted && (!c.required || r.version === TERMS_VERSION)];
    })));
  }, [consents.data]);

  if (isLoading || !me?.profile) return <Spinner />;
  const profile = me.profile;
  const uid = me.user.id;
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setF({ ...f, [k]: e.target.value });
  const editing = me.profile.status !== "incomplete";

  async function next() {
    const err = signupProblem(step, {
      ...f, picked: picked.length, hasSelfie: !!selfie || (!!avatar && !retake), hasDoc: hasDoc || !!docFile,
      requiredOk: CONSENT_ITEMS.filter((c) => c.required).every((c) => checked[c.item]),
    });
    if (err) { toast.error(err); return; }
    setBusy(true);
    try {
      const patch: Database["public"]["Tables"]["profiles"]["Update"] = { onboarding_step: Math.max(profile.onboarding_step, [0, 4, 6, 7, 7][step] ?? 7) };
      if (step === 1) {
        // Position for nearby notices: the phone's (if tapped) or the CEP/address found on the map (~1 km); when that
        // fails, the database uses the city's position (0211).
        let pos = lat != null && lng != null ? { lat, lng } : null;
        const placeChanged = f.city.trim() !== (profile.city ?? "") || f.state.toUpperCase() !== (profile.state ?? "") || f.postal_code.trim() !== (profile.postal_code ?? "");
        if (!usedGps && (pos == null || placeChanged)) {
          const found = await findOnMap({ data: { cep: f.postal_code.trim() || undefined, address: f.address_line.trim() || undefined, city: f.city.trim(), state: f.state.toUpperCase() } }).catch(() => null);
          pos = found?.ok ? approxPos(found) : null;
          setLat(pos?.lat ?? null); setLng(pos?.lng ?? null);
        }
        Object.assign(patch, { full_name: f.full_name.trim(), phone: f.phone.trim(), birth_date: f.birth_date, cpf: cpfDigits(f.cpf),
          address_line: f.address_line.trim() || null, postal_code: f.postal_code.trim() || null, city: f.city.trim(), state: f.state.toUpperCase(),
          approx_lat: pos?.lat ?? null, approx_lng: pos?.lng ?? null });
      }
      if (step === 2) {
        const { error: d } = await supabase.from("professional_categories_map").delete().eq("professional_id", uid);
        if (d) throw d;
        const { error: i } = await supabase.from("professional_categories_map").insert(picked.map((c) => ({ professional_id: uid, category_id: c })));
        if (i) throw i;
        Object.assign(patch, { bio: f.bio.trim() || null, skills: f.skills.split(",").map((x) => x.trim()).filter(Boolean).slice(0, 20), experience_years: f.experience_years ? Number(f.experience_years) : null });
      }
      if (step === 3) await saveIdentity(patch);
      if (step === 4) {
        Object.assign(patch, { pix_key: f.pix_key.trim(), pix_key_type: f.pix_key_type, terms_accepted_at: new Date().toISOString() });
        if (!editing || profile.status === "rejected") Object.assign(patch, { status: "pending_verification" });
        await saveConsents();
      }
      const { error } = await supabase.from("profiles").update(patch).eq("id", uid);
      if (error) throw error;
      if (step === 4) {
        await qc.invalidateQueries({ queryKey: ["me"] });
        await qc.invalidateQueries({ queryKey: ["my-consents"] });
        if (editing) { toast.success("Cadastro atualizado"); navigate({ to: "/profissional" }); }
        else setWelcome(true);
      } else setStep(step + 1);
    } catch (e) { toast.error(errMsg(e)); } finally { setBusy(false); }
  }

  /** Uploads what is new, compares the selfie with the ID photo (hint for the admin) and, if wanted, registers the face. */
  async function saveIdentity(patch: Database["public"]["Tables"]["profiles"]["Update"]) {
    if (selfie) {
      const path = await uploadMedia(uid, selfie.file, "avatar");
      Object.assign(patch, { avatar_url: path });
      setAvatar(path);
    }
    if (docFile) {
      const path = `${uid}/documento-${Date.now()}.${docFile.name.split(".").pop() || "jpg"}`;
      const { error } = await supabase.storage.from("documents").upload(path, docFile);
      if (error) throw error;
      setHasDoc(true);
    }
    if (selfie?.descriptor && docFile && docFile.type.startsWith("image/")) {
      const url = URL.createObjectURL(docFile);
      const fromDoc = await readPhoto(url).catch(() => null);
      URL.revokeObjectURL(url);
      await identityRpc("set_identity_check", { _distance: fromDoc ? faceDistance(fromDoc, selfie.descriptor) : null });
    } else if (selfie || docFile) {
      await identityRpc("set_identity_check", { _distance: null });
    }
    if (selfie?.descriptor && useFace && faceOffer.data) {
      await supabase.rpc("set_my_face", { _descriptor: selfie.descriptor, _consent: true });
    }
    setSelfie(null);
    setDocFile(null);
    setRetake(false);
  }

  async function saveConsents() {
    const latest = latestConsents(consents.data ?? []);
    const rows = CONSENT_ITEMS.filter((c) => {
      const r = latest.get(c.item);
      return !r || r.accepted !== !!checked[c.item] || r.version !== TERMS_VERSION;
    }).map((c) => ({ item: c.item as ConsentItem, version: TERMS_VERSION, accepted: !!checked[c.item] }));
    if (!rows.length) return;
    const { error } = await supabase.from("consents").insert(rows);
    if (error) throw error;
  }

  async function lookupCep(value = f.postal_code) {
    const digits = value.replace(/\D/g, "");
    if (digits.length !== 8) return;
    const info = await fetchCep(digits);
    if (!info) { toast.error("CEP não encontrado"); return; }
    setF((p) => ({
      ...p,
      address_line: [info.logradouro, info.bairro].filter(Boolean).join(", ") || p.address_line,
      city: info.localidade || p.city,
      state: info.uf || p.state,
    }));
  }

  function locate() {
    navigator.geolocation.getCurrentPosition(
      (p) => { setLat(Math.round(p.coords.latitude * 100) / 100); setLng(Math.round(p.coords.longitude * 100) / 100); setUsedGps(true); toast.success("Localização aproximada salva"); },
      () => toast.error("Não foi possível obter a localização"),
    );
  }

  function pickDoc(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 10 * 1024 * 1024) { toast.error("Arquivo maior que 10 MB"); return; }
    setDocFile(file);
  }

  const showSelfieCamera = (!avatar || retake) && !selfie;
  const selfiePreview = selfie ? preview : avatarUrl;

  return (
    <div className="mx-auto max-w-xl">
      {welcome && (
        // Approved on the spot when the selfie matches the ID and the data checks out (0209); otherwise GiraJob reviews it.
        me?.profile?.status === "approved" ? (
        <WelcomeCelebration title="Cadastro aprovado! 🎉" text="Tudo certo com a sua selfie e o seu documento. Você já pode se candidatar às vagas." onClose={() => navigate({ to: "/profissional" })}>
          <Button variant="cta" size="lg" onClick={() => navigate({ to: "/profissional/explorar" })}>Ver vagas</Button>
        </WelcomeCelebration>
        ) : (
        <WelcomeCelebration title="Cadastro enviado! 🎉" text="A GiraJob confere seus dados e libera a sua conta. Você recebe um aviso assim que estiver tudo certo." onClose={() => navigate({ to: "/profissional" })}>
          <Button variant="cta" size="lg" onClick={() => navigate({ to: "/profissional" })}>Continuar</Button>
        </WelcomeCelebration>
        )
      )}
      <p className="text-sm font-semibold text-muted-foreground">Passo {step} de 4</p>
      <h1 className="text-2xl font-extrabold">{STEPS[step - 1]}</h1>
      <Progress value={(step / 4) * 100} className="mt-3" />
      <div className="mt-6 space-y-4 rounded-2xl border bg-card p-5 shadow-card">
        {step === 1 && <>
          <Field label="Nome completo"><Input value={f.full_name} onChange={set("full_name")} maxLength={120} autoComplete="name" /></Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Celular (WhatsApp)"><Input value={f.phone} onChange={(e) => setF((p) => ({ ...p, phone: maskPhone(e.target.value) }))} inputMode="tel" autoComplete="tel" placeholder="(11) 99999-9999" maxLength={15} /></Field>
            <Field label="Data de nascimento"><Input type="date" value={f.birth_date} onChange={set("birth_date")} /></Field>
          </div>
          <Field label="CPF" hint="Só aparece na lista de presença dos eventos em que você for contratado.">
            <Input value={f.cpf} onChange={(e) => setF({ ...f, cpf: formatCpf(e.target.value) })} inputMode="numeric" autoComplete="off" placeholder="000.000.000-00" maxLength={14} />
          </Field>
          <div className="grid gap-4 grid-cols-[1fr_1fr_70px]">
            <Field label="CEP"><Input value={f.postal_code} onChange={(e) => { const v = maskCep(e.target.value); setF((p) => ({ ...p, postal_code: v })); if (v.replace(/\D/g, "").length === 8 && v.replace(/\D/g, "") !== f.postal_code.replace(/\D/g, "")) void lookupCep(v); }} maxLength={9} inputMode="numeric" autoComplete="postal-code" placeholder="00000-000" /></Field>
            <Field label="Cidade"><Input value={f.city} onChange={set("city")} maxLength={80} /></Field>
            <Field label="UF"><Input value={f.state} onChange={set("state")} maxLength={2} /></Field>
          </div>
          <Button type="button" variant="outline" size="sm" onClick={locate}><Crosshair /> {lat != null ? "Localização aproximada salva" : "Usar minha localização (vagas mais perto)"}</Button>
          <p className="text-xs text-muted-foreground">Seu endereço nunca é mostrado às empresas.</p>
        </>}

        {step === 2 && <>
          <p className="text-sm text-muted-foreground">Toque em tudo o que você sabe fazer. Você recebe vagas dessas funções.</p>
          <div className="flex flex-wrap gap-2">
            {cats.data?.filter((c) => c.active).map((c) => {
              const on = picked.includes(c.id);
              return (
                <button key={c.id} type="button" aria-pressed={on} onClick={() => setPicked(on ? picked.filter((x) => x !== c.id) : [...picked, c.id])}
                  className={cn("flex min-h-10 items-center gap-1.5 rounded-full border-2 px-4 py-2 text-sm font-semibold", on ? "border-cta bg-cta-soft text-cta-ink" : "bg-card")}>
                  {on && <Check className="size-4" />}{c.name}
                </button>
              );
            })}
          </div>
          <button type="button" onClick={() => setMore(!more)} aria-expanded={more} className="flex items-center gap-1 text-sm font-semibold text-primary">
            <ChevronDown className={cn("size-4 transition", more && "rotate-180")} /> Contar mais sobre você (opcional)
          </button>
          {more && <>
            <Field label="Anos de experiência"><Input type="number" min={0} max={80} value={f.experience_years} onChange={set("experience_years")} /></Field>
            <Field label="Habilidades" hint="Separe por vírgula"><Input value={f.skills} onChange={set("skills")} placeholder="Coquetelaria, inglês, atendimento VIP" /></Field>
            <Field label="Sobre você"><Textarea value={f.bio} onChange={set("bio")} maxLength={1000} /></Field>
          </>}
        </>}

        {step === 3 && <>
          <div>
            <h2 className="font-bold">1. Selfie</h2>
            <p className="text-sm text-muted-foreground">Vira a foto do seu perfil e é a que a portaria confere na entrada.</p>
            <div className="mt-3">
              {showSelfieCamera ? <SelfieCapture onTaken={(x) => { if (preview) URL.revokeObjectURL(preview); setPreview(URL.createObjectURL(x.file)); setSelfie(x); }} /> : (
                <div className="flex items-center gap-4">
                  {selfiePreview && <img src={selfiePreview} alt="Sua selfie" className="size-24 rounded-2xl object-cover" />}
                  <Button type="button" variant="outline" size="sm" onClick={() => { setSelfie(null); setRetake(true); }}><RefreshCw /> Tirar outra</Button>
                </div>
              )}
            </div>
            {selfie?.descriptor && faceOffer.data && (
              <label className="mt-3 flex cursor-pointer items-start gap-3 rounded-xl border p-3 text-sm">
                <Checkbox className="mt-0.5" checked={useFace} onCheckedChange={(v) => setUseFace(v === true)} />
                <span><strong>Usar meu rosto para entrar nos eventos</strong> (opcional). Guardamos só uma assinatura em números, não a foto. Dá para apagar em Perfil.</span>
              </label>
            )}
          </div>
          <div className="border-t pt-4">
            <h2 className="font-bold">2. Documento com foto</h2>
            <p className="text-sm text-muted-foreground">Foto do RG ou da CNH, com o rosto e os dados legíveis. Fica guardado em sigilo e nunca aparece para as empresas.</p>
            <label className="mt-3 flex min-h-12 cursor-pointer items-center gap-2 rounded-xl border-2 border-dashed p-3 font-semibold text-primary">
              {docFile || hasDoc ? <FileCheck2 className="size-5 text-success" /> : <Upload className="size-5" />}
              {docFile ? docFile.name : hasDoc ? "Documento enviado · trocar" : "Enviar foto do documento"}
              <input type="file" accept="image/*,application/pdf" className="hidden" onChange={pickDoc} />
            </label>
          </div>
        </>}

        {step === 4 && <>
          <div className="grid gap-4 sm:grid-cols-[170px_1fr]">
            <Field label="Tipo de chave Pix">
              <select value={f.pix_key_type} onChange={(e) => setF({ ...f, pix_key_type: e.target.value })}
                className="h-10 w-full rounded-xl border border-input bg-card px-3 text-sm">
                <option value="">Escolha…</option>
                <option value="cpf">CPF</option>
                <option value="cnpj">CNPJ</option>
                <option value="email">E-mail</option>
                <option value="phone">Telefone</option>
                <option value="random">Chave aleatória</option>
              </select>
            </Field>
            <Field label="Chave Pix" hint="Para receber. Só a empresa que te contratar vê.">
              <Input value={f.pix_key} onChange={set("pix_key")} maxLength={120} placeholder="Sua chave Pix" />
            </Field>
          </div>
          <div className="rounded-xl bg-muted/60 p-3">
            <p className="text-sm font-bold">Antes de aceitar, em poucas linhas</p>
            <ul className="mt-2 space-y-1.5 text-sm">
              {TERMS_SUMMARY.map((t) => <li key={t.title} className="flex gap-2"><Check className="mt-0.5 size-4 shrink-0 text-success" /><span><strong>{t.title}.</strong> {t.text}</span></li>)}
            </ul>
            <Link to="/termos" target="_blank" className="mt-2 inline-block text-sm font-semibold text-primary underline">Ler os termos completos</Link>
            <Link to="/privacidade" target="_blank" className="ml-4 mt-2 inline-block text-sm font-semibold text-primary underline">Política de privacidade</Link>
          </div>
          <div className="space-y-1">
            {CONSENT_ITEMS.map((c) => (
              <label key={c.item} className="flex cursor-pointer items-start gap-3 rounded-xl p-2 hover:bg-muted/50">
                <Checkbox className="mt-0.5" checked={!!checked[c.item]} onCheckedChange={(v) => setChecked({ ...checked, [c.item]: v === true })} />
                <span className="text-sm"><span className="font-semibold">{c.label}</span>{!c.required && <span className="ml-1.5 text-xs text-muted-foreground">opcional</span>}</span>
              </label>
            ))}
          </div>
        </>}
      </div>
      <div className="mt-5 flex justify-between">
        <Button variant="ghost" disabled={step === 1 || busy} onClick={() => setStep(step - 1)}>Voltar</Button>
        <Button variant="cta" disabled={busy} onClick={() => void next()}>{busy ? "Salvando…" : step === 4 ? (editing ? "Salvar" : "Enviar cadastro") : "Continuar"}</Button>
      </div>
    </div>
  );
}
