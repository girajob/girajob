import { createFileRoute, Link } from "@tanstack/react-router";
import { categoriesQuery } from "@/lib/pro-queries";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Copy, MessageCircle, ScanLine, UserPlus } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Field, PageHeader, Spinner } from "@/components/gj";
import { errMsg, fmtDate, fmtTime } from "@/lib/format";
import { maskPhone } from "@/lib/masks";
import { useMe } from "@/lib/session";
import { inviteLink, PERMS, PRESETS, presetOf, profileLabel, whatsappInvite, type Perm } from "@/lib/team-access";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/contratante/acessos")({
  head: () => ({ meta: [{ title: "Acessos da equipe — GiraJob" }] }),
  component: TeamAccess,
});

type Member = { id: string; name: string; contact: string | null; perms: string[]; status: string; created_at: string; accepted_at: string | null; invite_expires_at: string | null; entries: number; last_entry_at: string | null };

function TeamAccess() {
  const { data: me } = useMe();
  const qc = useQueryClient();
  const [editing, setEditing] = useState<Member | null>(null);
  const [name, setName] = useState("");
  const [contact, setContact] = useState("");
  const [perms, setPerms] = useState<Perm[]>(["portaria"]);
  const [area, setArea] = useState<string[] | null>(null);
  const [areaJobs, setAreaJobs] = useState<string[] | null>(null);
  const cats = useQuery(categoriesQuery);
  // "Convidar para a portaria deste evento" (página da vaga) abre aqui com o evento marcado.
  useEffect(() => {
    const ev = new URLSearchParams(window.location.search).get("evento");
    if (ev) { setPerms(["portaria"]); setAreaJobs([ev]); }
  }, []);
  const options = useQuery({
    queryKey: ["company-area-options"],
    queryFn: async () => {
      const { data, error } = await supabase.rpc("company_area_options");
      if (error) throw error;
      return data ?? [];
    },
  });
  const openEvents = [...new Map((options.data ?? []).filter((o) => o.open).map((o) => [o.job_id, o])).values()];
  // Functions to choose from: those of the chosen events, or every function the company has used.
  const areaChoices = [...new Map((options.data ?? []).filter((o) => !areaJobs || areaJobs.includes(o.job_id)).map((o) => [o.category_id, o.category])).entries()]
    .sort((a, b) => a[1].localeCompare(b[1]));
  const scopes = useQuery({
    queryKey: ["company-member-scopes"],
    queryFn: async () => {
      const { data, error } = await supabase.rpc("company_member_scopes");
      if (error) throw error;
      return new Map((data ?? []).map((r) => [r.member_id, { categories: r.categories, jobs: r.jobs, until: r.until, titles: r.job_titles }] as const));
    },
  });
  const catName = (id: string) => cats.data?.find((c) => c.id === id)?.name ?? options.data?.find((o) => o.category_id === id)?.category ?? "função";
  const [busy, setBusy] = useState(false);
  const [share, setShare] = useState<{ link: string; name: string; contact: string | null } | null>(null);
  const list = useQuery({
    queryKey: ["company-members"],
    queryFn: async () => {
      const { data, error } = await supabase.rpc("company_members_list");
      if (error) throw error;
      return data as Member[];
    },
  });
  const company = me?.company?.name ?? "sua empresa";
  const reset = () => { setEditing(null); setName(""); setContact(""); setPerms(["portaria"]); setArea(null); setAreaJobs(null); };
  const refresh = () => { void qc.invalidateQueries({ queryKey: ["company-members"] }); void qc.invalidateQueries({ queryKey: ["company-member-scopes"] }); };

  function edit(m: Member) {
    setEditing(m); setName(m.name); setContact(m.contact ?? ""); setPerms(m.perms as Perm[]); setArea(scopes.data?.get(m.id)?.categories ?? null); setAreaJobs(scopes.data?.get(m.id)?.jobs ?? null); setShare(null);
  }
  async function save() {
    setBusy(true);
    if (editing) {
      const { error } = await supabase.rpc("update_company_member", { _member: editing.id, _perms: perms, _name: name });
      const scoped = error ? null : await supabase.rpc("set_member_scope", { _member: editing.id, _categories: area ?? [], _jobs: areaJobs ?? [] });
      setBusy(false);
      if (scoped?.error) { toast.error(errMsg(scoped.error)); return; }
      if (error) { toast.error(errMsg(error)); return; }
      toast.success("Permissões salvas. Valem a partir de agora.");
      reset(); void refresh();
      return;
    }
    const { data, error } = await supabase.rpc("create_company_member", { _name: name, _contact: contact, _perms: perms });
    if (!error && (area?.length || areaJobs?.length)) {
      const { error: e2 } = await supabase.rpc("set_member_scope", { _member: (data as unknown as { id: string }).id, _categories: area ?? [], _jobs: areaJobs ?? [] });
      if (e2) toast.error(errMsg(e2));
    }
    setBusy(false);
    if (error) { toast.error(errMsg(error)); return; }
    const token = (data as unknown as { token: string }).token;
    setShare({ link: inviteLink(window.location.origin, token), name, contact: contact || null });
    reset(); void refresh();
  }
  async function renew(m: Member) {
    const { data, error } = await supabase.rpc("renew_member_invite", { _member: m.id });
    if (error) { toast.error(errMsg(error)); return; }
    setShare({ link: inviteLink(window.location.origin, String(data)), name: m.name, contact: m.contact });
    void refresh();
  }
  async function remove(m: Member) {
    if (!window.confirm(`Tirar o acesso de ${m.name}? Ela sai do GiraJob da sua empresa na hora.`)) return;
    const { error } = await supabase.rpc("remove_company_member", { _member: m.id });
    if (error) { toast.error(errMsg(error)); return; }
    toast.success(`Acesso de ${m.name.split(" ")[0]} retirado`);
    if (editing?.id === m.id) reset();
    void refresh();
  }
  const toggle = (p: Perm) => setPerms(perms.includes(p) ? perms.filter((x) => x !== p) : [...perms, p]);
  const preset = presetOf(perms);

  return (
    <div className="space-y-5">
      <PageHeader title="Acessos da equipe" subtitle="Pessoas da sua empresa que entram no GiraJob com o próprio celular. Cada uma vê só o que você liberar, e você tira o acesso quando quiser."
        action={<Button asChild variant="outline"><Link to="/portaria"><ScanLine /> Abrir a portaria</Link></Button>} />
      <div className="grid gap-5 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
        <section aria-label="Pessoas com acesso" className="space-y-3">
          <div className="flex items-center gap-3 rounded-2xl border bg-card p-4">
            <span className="grid size-11 place-items-center rounded-full bg-sidebar font-bold text-sidebar-foreground" aria-hidden="true">{(me?.profile?.full_name ?? "V").trim()[0]?.toUpperCase()}</span>
            <span className="min-w-0 flex-1"><strong className="block">{me?.profile?.full_name ?? "Você"} (você)</strong><span className="text-sm text-muted-foreground">Dono da empresa · vê e faz tudo</span></span>
            <span className="rounded-full bg-sidebar px-2.5 py-1 text-xs font-bold text-sidebar-foreground">DONO</span>
          </div>
          {list.isLoading ? <Spinner /> : (list.data ?? []).map((m) => {
            const sc = scopes.data?.get(m.id);
            const ended = !!sc?.until && new Date(sc.until) < new Date();
            const can = PERMS.filter((p) => m.perms.includes(p.id)).map((p) => p.label);
            return (
              <article key={m.id} className={cn("space-y-3 rounded-2xl border-2 bg-card p-4", editing?.id === m.id ? "border-primary" : "border-transparent shadow-card")}>
                <div className="flex items-start gap-3">
                  <span className="grid size-11 shrink-0 place-items-center rounded-full bg-primary-soft font-bold text-primary" aria-hidden="true">{m.name.trim()[0]?.toUpperCase()}</span>
                  <span className="min-w-0 flex-1">
                    <strong className="block break-words leading-tight">{m.name}</strong>
                    <span className="block text-sm text-muted-foreground">{m.contact ? (/^\d{10,13}$/.test(m.contact.replace(/\D/g, "")) && !m.contact.includes("@") ? maskPhone(m.contact.replace(/\D/g, "").replace(/^55(?=\d{10,11}$)/, "")) : m.contact) : "sem contato"}</span>
                  </span>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  <span className="rounded-full bg-warning-soft px-2.5 py-1 text-xs font-bold text-cta-ink">{profileLabel(m.perms)}</span>
                  {sc?.categories?.length ? <span className="rounded-full bg-primary-soft px-2.5 py-1 text-xs font-bold text-primary">Área: {sc.categories.map(catName).join(", ")}</span> : null}
                  {sc?.jobs?.length ? (
                    <span className={cn("rounded-full px-2.5 py-1 text-xs font-bold", ended ? "bg-muted text-muted-foreground" : "bg-primary-soft text-primary")}>
                      {(sc.titles ?? []).join(", ") || `${sc.jobs.length} evento(s)`}{sc.until ? (ended ? " · acesso encerrado" : ` · até ${fmtDate(sc.until)}`) : ""}
                    </span>
                  ) : <span className="rounded-full bg-muted px-2.5 py-1 text-xs font-bold text-muted-foreground">Todos os eventos</span>}
                </div>
                <p className="text-sm"><span className="text-muted-foreground">Pode: </span><span className="font-semibold">{can.length ? can.join(" · ") : "nada liberado"}</span></p>
                <p className={cn("text-xs", m.status === "ativo" ? "text-success" : "text-cta-ink")}>
                  {m.status === "ativo"
                    ? `Ativo desde ${fmtDate(m.accepted_at!)}${m.entries ? ` · ${m.entries} ${m.entries === 1 ? "entrada confirmada" : "entradas confirmadas"}, a última em ${fmtDate(m.last_entry_at!)} às ${fmtTime(m.last_entry_at!)}` : ""}`
                    : <>Convite enviado · ainda não entrou. <button type="button" className="font-semibold underline" onClick={() => void renew(m)}>Gerar novo link</button></>}
                </p>
                <div className="flex gap-2 border-t pt-3">
                  <Button size="sm" variant="outline" className="flex-1" onClick={() => edit(m)}>Editar</Button>
                  <Button size="sm" variant="ghost" className="flex-1 text-destructive" onClick={() => void remove(m)}>Tirar acesso</Button>
                </div>
              </article>
            );
          })}
          {!list.isLoading && !(list.data ?? []).length && <p className="text-sm text-muted-foreground">Ninguém da sua equipe tem acesso ainda. Comece por quem fica na portaria.</p>}
        </section>

        <section aria-label={editing ? "Editar acesso" : "Adicionar pessoa"} className="space-y-4 self-start rounded-2xl border-2 border-primary bg-card p-5">
          {share ? (
            <div className="space-y-3">
              <h2 className="text-lg font-bold">Convite pronto para {share.name.split(" ")[0]}</h2>
              <p className="text-sm text-muted-foreground">Mande o link para o celular da pessoa. Ela cria a senha e entra já no GiraJob da {company}. O link vale 7 dias.</p>
              <Input readOnly value={share.link} aria-label="Link do convite" onFocus={(e) => e.currentTarget.select()} />
              <div className="grid gap-2 sm:grid-cols-2">
                <Button asChild variant="cta"><a href={whatsappInvite(share.link, company, share.name, share.contact)} target="_blank" rel="noreferrer"><MessageCircle /> Enviar pelo WhatsApp</a></Button>
                <Button variant="outline" onClick={() => { void navigator.clipboard.writeText(share.link).then(() => toast.success("Link copiado"), () => toast.error("Não foi possível copiar")); }}><Copy /> Copiar link</Button>
              </div>
              <Button variant="ghost" onClick={() => setShare(null)}>Adicionar outra pessoa</Button>
            </div>
          ) : (
            <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); void save(); }}>
              <h2 className="text-lg font-bold">{editing ? `Editar acesso de ${editing.name.split(" ")[0]}` : "Adicionar pessoa"}</h2>
              <Field label="Nome"><Input value={name} onChange={(e) => setName(e.target.value)} maxLength={80} required /></Field>
              {!editing && <Field label="Celular ou e-mail" hint="Com o celular, o convite já abre no WhatsApp dela."><Input value={contact} onChange={(e) => setContact(e.target.value)} maxLength={120} /></Field>}
              <fieldset className="space-y-2">
                <legend className="mb-2 text-sm font-semibold">Perfil pronto</legend>
                <div className="grid grid-cols-2 gap-2">
                  {PRESETS.map((p) => (
                    <button key={p.id} type="button" aria-pressed={preset === p.id} onClick={() => setPerms(p.perms)}
                      className={cn("min-h-14 rounded-xl border-2 px-3 py-2 text-left text-sm font-semibold", preset === p.id ? "border-primary bg-primary-soft" : "border-border")}>
                      {p.label}<span className="block text-xs font-normal text-muted-foreground">{p.hint}</span>
                    </button>
                  ))}
                  <span className={cn("min-h-14 rounded-xl border-2 px-3 py-2 text-sm font-semibold", !preset ? "border-primary bg-primary-soft" : "border-border text-muted-foreground")}>
                    Personalizado<span className="block text-xs font-normal text-muted-foreground">Você escolhe abaixo</span>
                  </span>
                </div>
              </fieldset>
              <fieldset>
                <legend className="mb-1 text-sm font-semibold">O que essa pessoa pode fazer</legend>
                {PERMS.map((p) => (
                  <label key={p.id} className="flex cursor-pointer items-start gap-3 border-b py-2.5 last:border-0">
                    <input type="checkbox" checked={perms.includes(p.id)} onChange={() => toggle(p.id)} className="mt-0.5 size-5 accent-[#5b12e0]" />
                    <span className="text-sm"><strong className="font-semibold">{p.label}</strong><span className="block text-muted-foreground">{p.what}</span></span>
                  </label>
                ))}
              </fieldset>
              <fieldset className="space-y-2">
                <legend className="mb-1 text-sm font-semibold">Em quais eventos</legend>
                <div className="flex flex-wrap gap-1.5">
                  <button type="button" aria-pressed={!areaJobs} onClick={() => setAreaJobs(null)}
                    className={cn("rounded-full border-2 px-3 py-1 text-sm font-semibold", !areaJobs ? "border-primary bg-primary-soft text-primary" : "bg-card")}>Todos os eventos</button>
                  {[...openEvents, ...((areaJobs ?? []).filter((id) => !openEvents.some((e) => e.job_id === id)).map((id) => ({ job_id: id, title: "Evento escolhido", starts_at: null as string | null })))].map((e) => {
                    const on = !!areaJobs?.includes(e.job_id);
                    return (
                      <button key={e.job_id} type="button" aria-pressed={on}
                        onClick={() => {
                          const next = on ? (areaJobs ?? []).filter((x) => x !== e.job_id) : [...(areaJobs ?? []), e.job_id];
                          setAreaJobs(next.length ? next : null);
                          if (area) {
                            const valid = new Set((options.data ?? []).filter((o) => !next.length || next.includes(o.job_id)).map((o) => o.category_id));
                            setArea(area.filter((c) => valid.has(c)));
                          }
                        }}
                        className={cn("rounded-full border-2 px-3 py-1 text-left text-sm font-semibold", on ? "border-primary bg-primary-soft text-primary" : "bg-card")}>
                        {e.title}{e.starts_at && <span className="ml-1 text-xs font-normal text-muted-foreground">{fmtDate(e.starts_at)}</span>}
                      </button>
                    );
                  })}
                </div>
                <p className={cn("text-xs", areaJobs ? "text-muted-foreground" : "text-cta-ink")}>
                  {areaJobs
                    ? `Só vê ${areaJobs.length === 1 ? "este evento" : "estes eventos"}. O acesso termina sozinho 24 h depois do fim${areaJobs.length === 1 ? " do evento" : " do último"}.`
                    : "Vai ver todos os eventos da empresa, inclusive os próximos."}
                </p>
              </fieldset>
              <fieldset className="space-y-2">
                <legend className="mb-1 text-sm font-semibold">Área</legend>
                <div className="grid grid-cols-2 gap-2">
                  <button type="button" aria-pressed={!area} onClick={() => setArea(null)} className={cn("min-h-12 rounded-xl border-2 px-3 py-2 text-left text-sm font-semibold", !area ? "border-primary bg-primary-soft" : "border-border")}>
                    Todas as funções<span className="block text-xs font-normal text-muted-foreground">Vê e cuida de todo mundo</span>
                  </button>
                  <button type="button" aria-pressed={!!area} onClick={() => setArea(area ?? [])} className={cn("min-h-12 rounded-xl border-2 px-3 py-2 text-left text-sm font-semibold", area ? "border-primary bg-primary-soft" : "border-border")}>
                    Gerente de área<span className="block text-xs font-normal text-muted-foreground">Só as funções escolhidas</span>
                  </button>
                </div>
                {area && (
                  <div className="space-y-3 rounded-xl bg-muted/50 p-3">
                    <div>
                      <p className="mb-1.5 text-xs font-bold uppercase tracking-wide text-muted-foreground">Quais funções</p>
                      {areaChoices.length ? (
                        <div className="flex flex-wrap gap-1.5">
                          {areaChoices.map(([id, label]) => {
                            const on = area.includes(id);
                            return (
                              <button key={id} type="button" aria-pressed={on} onClick={() => setArea(on ? area.filter((x) => x !== id) : [...area, id])}
                                className={cn("rounded-full border-2 px-3 py-1 text-sm font-semibold", on ? "border-cta bg-cta-soft text-cta-ink" : "bg-card")}>{label}</button>
                            );
                          })}
                        </div>
                      ) : <p className="text-xs text-muted-foreground">Cadastre as funções na vaga primeiro: elas aparecem aqui.</p>}
                    </div>
                    <p className="text-xs text-muted-foreground">
                      {area.length
                        ? `Vai contratar, acompanhar a chegada e imprimir a lista só de ${area.map(catName).join(", ")}${areaJobs ? ` em ${openEvents.filter((e) => areaJobs.includes(e.job_id)).map((e) => e.title).join(", ") || "eventos escolhidos"}` : ", em todos os eventos"}. Não cria nem altera vagas e não vê o financeiro.`
                        : "Escolha pelo menos uma função."}
                    </p>
                  </div>
                )}
              </fieldset>
              <p className="rounded-xl bg-muted p-3 text-xs text-muted-foreground">
                {perms.includes("financeiro") ? "Com Financeiro, a pessoa vai ver diárias, Pix da equipe e pagamentos. Libere só para quem cuida do dinheiro." : "Esta pessoa não vê diárias, chave Pix nem pagamentos. O CPF completo fica só com você."}

              </p>
              <div className="flex gap-2">
                <Button variant="cta" className="flex-1" disabled={busy || name.trim().length < 2 || !perms.length || (!!area && !area.length)}><UserPlus /> {editing ? "Salvar permissões" : "Criar convite"}</Button>
                {editing && <Button type="button" variant="ghost" onClick={reset}>Cancelar</Button>}
              </div>
            </form>
          )}
        </section>
      </div>
    </div>
  );
}
