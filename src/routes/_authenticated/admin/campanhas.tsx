import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Megaphone, Send, Users } from "lucide-react";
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

  return (
    <div className="space-y-5">
      <PageHeader title="Campanhas" subtitle="Avise os profissionais de uma cidade sobre as vagas abertas e peça para divulgarem nos grupos com o link deles. Só o admin envia." />
      <section className="space-y-4 rounded-2xl border bg-card p-4 shadow-card">
        <h2 className="flex items-center gap-2 text-lg font-extrabold"><Users className="size-5 text-primary" /> 1. Quem recebe</h2>
        <div className="grid gap-3 sm:grid-cols-[1fr_90px]">
          <label className="space-y-1 text-sm font-semibold">Cidade<Input value={city} onChange={(e) => setCity(e.target.value)} placeholder="Ex.: Belo Horizonte" /></label>
          <label className="space-y-1 text-sm font-semibold">UF<Input value={uf} maxLength={2} onChange={(e) => setUf(e.target.value.toUpperCase())} placeholder="MG" /></label>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="space-y-1 text-sm font-semibold">Alcance
            <select className={sel} value={radius} onChange={(e) => setRadius(e.target.value)}>{RADII.map((r) => <option key={r.v} value={r.v}>{r.label}</option>)}</select>
          </label>
          <label className="space-y-1 text-sm font-semibold">Função
            <select className={sel} value={category} onChange={(e) => setCategory(e.target.value)}>
              <option value="">Todas as funções</option>
              {(cats.data ?? []).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </label>
        </div>
        <label className="flex items-center gap-2 text-sm font-semibold"><input type="checkbox" className="size-5" checked={onlyWorked} onChange={(e) => setOnlyWorked(e.target.checked)} /> Só quem já trabalhou pela GiraJob</label>
        <div role="status" className={cn("rounded-xl p-3 text-sm font-semibold", recent ? "bg-destructive/10 text-destructive" : "bg-primary-soft/50")}>
          {!ready ? "Digite a cidade e a UF para ver quantas pessoas recebem." : preview.isLoading ? "Contando…"
            : recent ? `Já saiu uma campanha para ${city} em ${fmtDate(p!.last_campaign!)}. Espere 24 horas para mandar outra.`
            : `${p?.people ?? 0} ${p?.people === 1 ? "profissional aprovado recebe" : "profissionais aprovados recebem"}${categoryName ? ` (${categoryName})` : ""}.`}
        </div>
      </section>

      <section className="space-y-4 rounded-2xl border bg-card p-4 shadow-card">
        <h2 className="flex items-center gap-2 text-lg font-extrabold"><Megaphone className="size-5 text-primary" /> 2. O que vai</h2>
        <label className="block space-y-1 text-sm font-semibold">Título do aviso<Input maxLength={80} value={title} onChange={(e) => setTitle(e.target.value)} /></label>
        <label className="block space-y-1 text-sm font-semibold">Texto<Textarea rows={3} maxLength={400} value={body} onChange={(e) => setBody(e.target.value)} /><span className="block text-right text-xs font-normal text-muted-foreground">{body.length}/400</span></label>
        <div className="space-y-2">
          <p className="text-sm font-semibold">Vagas abertas em {city || "…"} que vão junto</p>
          {!p?.jobs.length ? <p className="rounded-xl bg-muted p-3 text-sm text-muted-foreground">Nenhuma vaga aberta nessa cidade agora. A campanha vai só com o convite para trazer amigos.</p> : (
            <ul className="space-y-1">
              {p.jobs.map((j) => (
                <li key={j.id}>
                  <label className="flex items-center gap-2 rounded-xl border p-2 text-sm">
                    <input type="checkbox" className="size-5" checked={jobs.has(j.id)} onChange={() => setJobs((s) => { const n = new Set(s); if (n.has(j.id)) n.delete(j.id); else n.add(j.id); return n; })} />
                    <span className="min-w-0 flex-1"><strong>{j.title}</strong> · {j.company}<span className="block text-xs text-muted-foreground">{fmtShift(j.starts_at, j.starts_at)} · {brl(j.pay)}</span></span>
                  </label>
                </li>
              ))}
            </ul>
          )}
        </div>
        <p className="text-xs text-muted-foreground">O aviso abre uma página com as vagas e o botão “Mandar no grupo do WhatsApp”, com o link de indicação de cada pessoa. Uma campanha por cidade a cada 24 horas; quem não quiser pode desligar “Campanhas” nos avisos.</p>
        <Button variant="cta" disabled={!canSend || send.isPending} onClick={() => setConfirm(true)}><Send /> Enviar campanha</Button>
      </section>

      <section className="rounded-2xl border bg-card p-4 shadow-card">
        <h2 className="mb-3 text-lg font-extrabold">Campanhas enviadas</h2>
        {history.isLoading ? <Spinner /> : !history.data?.length ? <p className="text-sm text-muted-foreground">Nenhuma campanha ainda.</p> : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[560px] text-sm">
              <thead><tr className="text-left text-xs text-muted-foreground"><th className="py-1">Quando</th><th>Cidade</th><th>Título</th><th className="text-right">Receberam</th><th className="text-right">Abriram</th><th className="text-right">Compartilharam</th><th className="text-right">Cadastros</th><th className="text-right">Candidaturas</th></tr></thead>
              <tbody>
                {history.data.map((c) => (
                  <tr key={c.id} className="border-t">
                    <td className="py-2">{fmtDate(c.created_at)}</td><td>{c.city}/{c.state}</td><td className="max-w-[200px] truncate">{c.title}</td>
                    <td className="text-right tabular-nums">{c.sent}</td><td className="text-right tabular-nums">{c.opened}</td><td className="text-right tabular-nums">{c.shared}</td>
                    <td className="text-right font-bold tabular-nums">{c.signups}</td><td className="text-right tabular-nums">{c.applications}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="mt-2 text-xs text-muted-foreground">Cadastros e candidaturas: pessoas que entraram pelo link de quem recebeu, nos 30 dias seguintes.</p>
          </div>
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
