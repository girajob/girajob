import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Briefcase, Flame, MapPin, Megaphone, Send } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import type { Database } from "@/integrations/supabase/types";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { PageHeader, Spinner } from "@/components/gj";
import { brl, errMsg, fmtDate, fmtShift } from "@/lib/format";
import { cn } from "@/lib/utils";

/** Campaigns: only the admin sends them. A push to approved workers of a city asking them to share the open jobs in their
 *  WhatsApp groups with their own referral link. */
export const Route = createFileRoute("/_authenticated/admin/campanhas")({
  validateSearch: (s: Record<string, unknown>): { cidade?: string; uf?: string } => ({
    ...(typeof s["cidade"] === "string" ? { cidade: s["cidade"] } : {}),
    ...(typeof s["uf"] === "string" ? { uf: s["uf"] } : {}),
  }),
  head: () => ({ meta: [{ title: "Campanhas — GiraJob" }] }),
  component: Campaigns,
});

type Preview = { people: number; last_campaign: string | null; jobs: { id: string; title: string; starts_at: string; pay: number; company: string }[] };
const RADII = [{ v: "", label: "Só quem mora na cidade" }, { v: "10", label: "Cidade + 10 km" }, { v: "20", label: "Cidade + 20 km" }, { v: "50", label: "Cidade + 50 km" }];
const sel = "h-10 w-full rounded-xl border border-input bg-card px-3 text-sm";
// PostgreSQL accepts NULL for these required arguments; generated types omit that nullability.
type SendCampaignArgs = Database["public"]["Functions"]["admin_send_campaign"]["Args"];
const sendCampaign = supabase.rpc.bind(supabase) as unknown as (
  name: "admin_send_campaign",
  args: Omit<SendCampaignArgs, "_radius_km" | "_category"> & { _radius_km: number | null; _category: string | null },
) => ReturnType<typeof supabase.rpc<"admin_send_campaign">>;

function Campaigns() {
  const search = Route.useSearch();
  const qc = useQueryClient();
  const [city, setCity] = useState(search.cidade ?? "");
  const [uf, setUf] = useState(search.uf ?? "");
  const [radius, setRadius] = useState("");
  const [category, setCategory] = useState("");
  const [onlyWorked, setOnlyWorked] = useState(false);
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [jobs, setJobs] = useState<Set<string>>(new Set());
  const [confirm, setConfirm] = useState(false);
  const [debounced, setDebounced] = useState({ city, uf, radius, category, onlyWorked });
  useEffect(() => { const t = setTimeout(() => setDebounced({ city, uf, radius, category, onlyWorked }), 400); return () => clearTimeout(t); }, [city, uf, radius, category, onlyWorked]);

  const cats = useQuery({
    queryKey: ["categories-active"],
    queryFn: async () => {
      const { data, error } = await supabase.from("professional_categories").select("id, name").eq("active", true).order("name");
      if (error) throw error;
      return data ?? [];
    },
  });
  const ready = debounced.city.trim().length >= 2 && debounced.uf.trim().length === 2;
  const preview = useQuery({
    queryKey: ["campaign-preview", debounced],
    enabled: ready,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("admin_campaign_preview", {
        _city: debounced.city.trim(), _state: debounced.uf.trim().toUpperCase(),
        ...(debounced.radius ? { _radius_km: Number(debounced.radius) } : {}),
        ...(debounced.category ? { _category: debounced.category } : {}), _only_worked: debounced.onlyWorked,
      });
      if (error) throw error;
      return data as unknown as Preview;
    },
  });
  // Suggested text from the open jobs, until the admin writes their own.
  useEffect(() => {
    const p = preview.data;
    if (!p || !ready) return;
    setJobs(new Set(p.jobs.map((j) => j.id)));
    if (!title) setTitle(`Vagas abertas em ${city.trim()}`);
    if (!body) setBody(p.jobs.length
      ? `Tem ${p.jobs.length} ${p.jobs.length === 1 ? "evento precisando" : "eventos precisando"} de gente em ${city.trim()}. Se candidate e mande no seu grupo do WhatsApp: quem entrar pelo seu link fica como sua indicação.`
      : `A GiraJob está crescendo em ${city.trim()}. Chame seus amigos que trabalham com eventos, bares e restaurantes: quem entrar pelo seu link fica como sua indicação.`);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [preview.data]);

  // City chips: where the market says people are missing first, then the cities with most jobs (last 90 days).
  const suggest = useQuery({
    queryKey: ["campaign-city-suggestions"],
    staleTime: 5 * 60_000,
    queryFn: async () => {
      const to = new Date(); const from = new Date(to.getTime() - 90 * 86400_000);
      const args = { _from: from.toISOString(), _to: to.toISOString() };
      const [hot, top] = await Promise.all([supabase.rpc("admin_market_campaigns", args), supabase.rpc("admin_market_by_city", args)]);
      const out: { city: string; state: string; note: string; hot: boolean }[] = [];
      for (const c of hot.data ?? []) if (c.kind === "falta_gente") out.push({ city: c.city, state: c.state, note: "falta gente", hot: true });
      for (const c of [...(top.data ?? [])].sort((a, b) => b.jobs - a.jobs)) {
        if (out.length >= 8) break;
        if (!out.some((o) => o.city === c.city && o.state === c.state)) out.push({ city: c.city, state: c.state, note: `${c.jobs} ${c.jobs === 1 ? "vaga" : "vagas"}`, hot: false });
      }
      return out.slice(0, 8);
    },
  });
  const history = useQuery({
    queryKey: ["admin-campaigns"],
    queryFn: async () => {
      const { data, error } = await supabase.rpc("admin_campaigns");
      if (error) throw error;
      return data ?? [];
    },
  });

  const send = useMutation({
    mutationFn: async () => {
      const { data, error } = await sendCampaign("admin_send_campaign", {
        _city: city.trim(), _state: uf.trim().toUpperCase(), _radius_km: radius ? Number(radius) : null, _category: category || null,
        _only_worked: onlyWorked, _title: title.trim(), _body: body.trim(), _job_ids: [...jobs],
      });
      if (error) throw error;
      return data as unknown as { sent: number };
    },
    onSuccess: (r) => {
      toast.success(`Campanha enviada para ${r.sent} ${r.sent === 1 ? "profissional" : "profissionais"}`);
      setConfirm(false); setTitle(""); setBody("");
      void qc.invalidateQueries({ queryKey: ["admin-campaigns"] });
      void qc.invalidateQueries({ queryKey: ["campaign-preview"] });
    },
    onError: (e) => { setConfirm(false); toast.error(errMsg(e)); },
  });

  const p = preview.data;
  const recent = p?.last_campaign && Date.now() - new Date(p.last_campaign).getTime() < 24 * 3600_000;
  const canSend = ready && !!p?.people && title.trim().length >= 3 && body.trim().length >= 10 && !recent;
  const categoryName = useMemo(() => cats.data?.find((c) => c.id === category)?.name, [cats.data, category]);
  const place = city.trim() || "sua cidade";
  const templates = [
    { k: "vagas", label: "Vagas abertas", title: `Vagas abertas em ${place}`, body: `${p?.jobs.length ? `${p.jobs.length} ${p.jobs.length === 1 ? "evento precisa" : "eventos precisam"}` : "Eventos precisam"} de profissionais em ${place}. Candidate-se e compartilhe no seu grupo de WhatsApp: quem se cadastrar pelo seu link fica registrado como sua indicação.` },
    { k: "amigos", label: "Indique amigos", title: `Indique colegas em ${place}`, body: `A GiraJob está crescendo em ${place}. Convide colegas que trabalham com eventos, bares e restaurantes: quem se cadastrar pelo seu link fica registrado como sua indicação.` },
    { k: "fds", label: "Fim de semana", title: `Trabalho neste fim de semana em ${place}`, body: `Há vagas para este fim de semana em ${place}. Veja as diárias, candidate-se e compartilhe com quem também quer trabalhar.` },
  ];

  return (
    <div className="space-y-5">
      <PageHeader title="Campanhas" subtitle="Avise os profissionais de uma cidade sobre as vagas abertas e peça para divulgarem com o link de indicação de cada um." />
      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_360px]">
        <div className="space-y-5">
          <section className="space-y-4 rounded-2xl border bg-card p-4 shadow-card">
            <h2 className="flex items-center gap-2 text-lg font-extrabold"><MapPin className="size-5 text-primary" /> 1. Para onde</h2>
            {(suggest.data?.length ?? 0) > 0 && (
              <div className="space-y-1.5">
                <p className="text-xs font-semibold text-muted-foreground">Sugestões</p>
                <div className="flex flex-wrap gap-2">
                  {suggest.data!.map((c) => (
                    <button key={c.city + c.state} type="button" onClick={() => { setCity(c.city); setUf(c.state); }}
                      className={cn("rounded-full border px-3 py-1.5 text-sm font-semibold", city === c.city && uf === c.state ? "border-primary bg-primary-soft text-primary" : "bg-card hover:bg-muted")}>
                      {c.hot && <Flame className="mr-1 inline size-3.5 text-cta-ink" />}{c.city}/{c.state}<span className="ml-1 font-normal text-muted-foreground">· {c.note}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}
            <div className="grid gap-3 sm:grid-cols-[1fr_90px]">
              <label className="space-y-1 text-sm font-semibold">Cidade<Input value={city} onChange={(e) => setCity(e.target.value)} placeholder="Ex.: Belo Horizonte" /></label>
              <label className="space-y-1 text-sm font-semibold">UF<Input value={uf} maxLength={2} onChange={(e) => setUf(e.target.value.toUpperCase())} placeholder="MG" /></label>
            </div>
            <div className="space-y-1.5">
              <p className="text-sm font-semibold">Alcance</p>
              <div className="flex flex-wrap gap-2">
                {RADII.map((r) => (
                  <button key={r.v} type="button" onClick={() => setRadius(r.v)}
                    className={cn("rounded-full border px-3 py-1.5 text-sm font-semibold", radius === r.v ? "border-primary bg-primary text-primary-foreground" : "bg-card hover:bg-muted")}>{r.label}</button>
                ))}
              </div>
            </div>
            <div className="grid items-end gap-3 sm:grid-cols-2">
              <label className="space-y-1 text-sm font-semibold">Função
                <select className={sel} value={category} onChange={(e) => setCategory(e.target.value)}>
                  <option value="">Todas as funções</option>
                  {(cats.data ?? []).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
              </label>
              <label className="flex h-10 items-center gap-2 text-sm font-semibold"><input type="checkbox" className="size-5" checked={onlyWorked} onChange={(e) => setOnlyWorked(e.target.checked)} /> Só quem já trabalhou pela GiraJob</label>
            </div>
          </section>

          <section className="space-y-4 rounded-2xl border bg-card p-4 shadow-card">
            <h2 className="flex items-center gap-2 text-lg font-extrabold"><Megaphone className="size-5 text-primary" /> 2. Mensagem</h2>
            <div className="flex flex-wrap gap-2">
              <span className="self-center text-xs font-semibold text-muted-foreground">Modelos:</span>
              {templates.map((t) => (
                <button key={t.k} type="button" onClick={() => { setTitle(t.title.slice(0, 80)); setBody(t.body.slice(0, 400)); }} className="rounded-full border bg-card px-3 py-1.5 text-sm font-semibold hover:bg-muted">{t.label}</button>
              ))}
            </div>
            <label className="block space-y-1 text-sm font-semibold">Título do aviso<Input maxLength={80} value={title} onChange={(e) => setTitle(e.target.value)} /><span className="block text-right text-xs font-normal text-muted-foreground">{title.length}/80</span></label>
            <label className="block space-y-1 text-sm font-semibold">Texto<Textarea rows={4} maxLength={400} value={body} onChange={(e) => setBody(e.target.value)} /><span className="block text-right text-xs font-normal text-muted-foreground">{body.length}/400</span></label>
          </section>

          <section className="space-y-3 rounded-2xl border bg-card p-4 shadow-card">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="flex items-center gap-2 text-lg font-extrabold"><Briefcase className="size-5 text-primary" /> 3. Vagas que vão junto</h2>
              {!!p?.jobs.length && (
                <span className="flex gap-1">
                  <Button size="sm" variant="ghost" onClick={() => setJobs(new Set(p.jobs.map((j) => j.id)))}>Todas</Button>
                  <Button size="sm" variant="ghost" onClick={() => setJobs(new Set())}>Nenhuma</Button>
                </span>
              )}
            </div>
            {!ready ? <p className="text-sm text-muted-foreground">Escolha a cidade para ver as vagas abertas.</p>
              : !p?.jobs.length ? <p className="rounded-xl bg-muted p-3 text-sm text-muted-foreground">Nenhuma vaga aberta em {city} agora. A campanha vai só com o convite para indicar colegas.</p> : (
              <ul className="grid gap-2 sm:grid-cols-2">
                {p.jobs.map((j) => (
                  <li key={j.id}>
                    <label className={cn("flex h-full cursor-pointer items-start gap-2 rounded-xl border p-3 text-sm", jobs.has(j.id) && "border-primary bg-primary-soft/40")}>
                      <input type="checkbox" className="mt-0.5 size-5" checked={jobs.has(j.id)} onChange={() => setJobs((s) => { const n = new Set(s); if (n.has(j.id)) n.delete(j.id); else n.add(j.id); return n; })} />
                      <span className="min-w-0 flex-1"><strong className="block truncate">{j.title}</strong><span className="block truncate text-muted-foreground">{j.company}</span><span className="block text-xs text-muted-foreground">{fmtShift(j.starts_at, j.starts_at)} · {brl(j.pay)}</span></span>
                    </label>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>

        <aside className="space-y-3 lg:sticky lg:top-4 lg:self-start">
          <div className="space-y-3 rounded-2xl border bg-card p-4 shadow-card">
            <h2 className="text-lg font-extrabold">Prévia</h2>
            <div className="rounded-2xl bg-muted p-3">
              <div className="flex gap-3 rounded-xl bg-card p-3 shadow-sm">
                <img src="/apple-touch-icon.png" alt="" className="size-9 shrink-0 rounded-lg" onError={(e) => { e.currentTarget.style.display = "none"; }} />
                <div className="min-w-0 flex-1 text-sm">
                  <p className="flex justify-between text-xs text-muted-foreground"><span>GiraJob</span><span>agora</span></p>
                  <p className="font-bold">{title.trim() || "Título do aviso"}</p>
                  <p className="line-clamp-4 text-muted-foreground">{body.trim() || "O texto aparece aqui."}</p>
                </div>
              </div>
              <p className="mt-2 text-xs text-muted-foreground">Ao tocar, abre uma página com {jobs.size ? `${jobs.size} ${jobs.size === 1 ? "vaga" : "vagas"}` : "o convite"} e o botão “Mandar no grupo do WhatsApp”, com o link de indicação de cada pessoa.</p>
            </div>
            <div role="status" className={cn("rounded-xl p-3 text-sm font-semibold", recent ? "bg-destructive/10 text-destructive" : "bg-primary-soft/50")}>
              {!ready ? "Escolha a cidade e a UF para ver quantas pessoas recebem." : preview.isLoading ? "Contando…"
                : recent ? `Já saiu uma campanha para ${city} em ${fmtDate(p!.last_campaign!)}. Aguarde 24 horas para enviar outra.`
                : <><span className="text-2xl font-extrabold">{p?.people ?? 0}</span> {p?.people === 1 ? "profissional aprovado recebe" : "profissionais aprovados recebem"}<span className="block text-xs font-normal text-muted-foreground">{city}/{uf}{radius ? ` + ${radius} km` : ""}{categoryName ? ` · ${categoryName}` : ""}{onlyWorked ? " · só quem já trabalhou" : ""}</span></>}
            </div>
            <Button variant="cta" className="w-full" disabled={!canSend || send.isPending} onClick={() => setConfirm(true)}><Send /> {canSend ? `Enviar para ${p?.people} ${p?.people === 1 ? "pessoa" : "pessoas"}` : "Enviar campanha"}</Button>
            <p className="text-xs text-muted-foreground">Uma campanha por cidade a cada 24 horas. Quem não quiser recebê-las pode desligar “Campanhas” nos avisos.</p>
          </div>
        </aside>
      </div>

      <section className="space-y-3">
        <h2 className="text-lg font-extrabold">Campanhas enviadas</h2>
        {history.isLoading ? <Spinner /> : !history.data?.length ? <p className="rounded-2xl border bg-card p-4 text-sm text-muted-foreground">Nenhuma campanha ainda.</p> : (
          <>
            <div className="grid gap-3 md:grid-cols-2">
              {history.data.map((c) => (
                <div key={c.id} className="rounded-2xl border bg-card p-4 shadow-card">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0"><p className="truncate font-bold">{c.title}</p><p className="text-xs text-muted-foreground">{c.city}/{c.state} · {fmtDate(c.created_at)}</p></div>
                    <span className="shrink-0 rounded-full bg-success/15 px-2.5 py-1 text-xs font-bold text-success">{c.signups} {c.signups === 1 ? "cadastro" : "cadastros"}</span>
                  </div>
                  <div className="mt-3 grid grid-cols-4 gap-2 text-center">
                    {[["Receberam", c.sent, null], ["Abriram", c.opened, c.sent], ["Compartilharam", c.shared, c.sent], ["Candidaturas", c.applications, null]].map(([label, n, of]) => (
                      <div key={label as string} className="rounded-xl bg-muted p-2">
                        <p className="text-lg font-extrabold tabular-nums">{n as number}</p>
                        <p className="text-[11px] leading-tight text-muted-foreground">{label as string}{of ? ` · ${Math.round(((n as number) / Math.max(1, of as number)) * 100)}%` : ""}</p>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
            <p className="text-xs text-muted-foreground">Cadastros e candidaturas: pessoas que entraram pelo link de quem recebeu, nos 30 dias seguintes.</p>
          </>
        )}
      </section>
      <AlertDialog open={confirm} onOpenChange={(o) => !send.isPending && setConfirm(o)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Enviar para {p?.people} {p?.people === 1 ? "pessoa" : "pessoas"}?</AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div className="space-y-2 text-sm">
                <p><strong>{title}</strong></p>
                <p>{body}</p>
                <p>{city}/{uf}{radius ? ` + ${radius} km` : ""}{categoryName ? ` · ${categoryName}` : ""}{onlyWorked ? " · só quem já trabalhou" : ""} · {jobs.size} {jobs.size === 1 ? "vaga" : "vagas"}</p>
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={send.isPending}>Voltar</AlertDialogCancel>
            <AlertDialogAction disabled={send.isPending} onClick={(e) => { e.preventDefault(); send.mutate(); }}>{send.isPending ? "Enviando…" : "Enviar agora"}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
