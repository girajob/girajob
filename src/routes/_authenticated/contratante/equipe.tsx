import { Textarea } from "@/components/ui/textarea";
import { PersonPhoto } from "@/components/hired-team";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";
import { Megaphone, Send, Star, Trash2, UserPlus, Users, Save, Check } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { EmptyState, Field, PageHeader, Spinner } from "@/components/gj";
import { BlockedProfessionals } from "@/components/block-professional";
import { useMe } from "@/lib/session";
import { myTeamQuery, openJobsForInviteQuery, teamsQuery } from "@/lib/team-queries";
import { RatingBadgeView, useRatingBadges } from "@/components/rating-badge";
import { allRoles, dayLabel, eventDay, filterByRole, initials, matchTeamRoles, personRoles, sortTeam, TEAM_SORTS, type TeamPerson, type TeamSort } from "@/lib/team";
import { brl, errMsg, fmtDate, fmtShift } from "@/lib/format";

export const Route = createFileRoute("/_authenticated/contratante/equipe")({
  head: () => ({ meta: [{ title: "Minha equipe — GiraJob" }, { name: "description", content: "Seus profissionais favoritos e equipes prontas para convidar para as próximas vagas." }, { property: "og:title", content: "Minha equipe — GiraJob" }, { property: "og:description", content: "Favoritos e equipes do contratante GiraJob." }, { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" }] }),
  component: MyTeam,
});

const SELECT = "h-10 w-full rounded-md border border-input bg-background px-3 text-sm";
type InviteResult = { invited: number; skipped: number; without_role?: { professional_id: string; full_name: string; role_label: string }[] };

function MyTeam() {
  const { data: me } = useMe();
  const companyId = me?.company?.id;
  if (!companyId) return <Spinner />;
  return (
    <div>
      <PageHeader title="Minha equipe" subtitle="Quem você já conhece e quer chamar de novo" />
      <Tabs defaultValue="favoritos">
        <TabsList><TabsTrigger value="favoritos">Favoritos</TabsTrigger><TabsTrigger value="equipes">Equipes</TabsTrigger></TabsList>
        <TabsContent value="favoritos"><Favorites companyId={companyId} /></TabsContent>
        <TabsContent value="equipes"><Teams companyId={companyId} /></TabsContent>
      </Tabs>
      <div className="mt-6"><BlockedProfessionals companyId={companyId} /></div>
    </div>
  );
}

function FreeBadge({ free, day }: { free: boolean | null; day: string }) {
  if (free == null || !day) return null;
  return free
    ? <span className="rounded-md bg-success-soft px-2 py-1 text-xs font-bold text-success">Livre no dia {dayLabel(day)}</span>
    : <span className="rounded-md bg-warning-soft px-2 py-1 text-xs font-bold text-foreground">Já tem vaga no dia {dayLabel(day)}</span>;
}

function Favorites({ companyId }: { companyId: string }) {
  const qc = useQueryClient();
  const [day, setDay] = useState("");
  const [role, setRole] = useState("");
  const [selected, setSelected] = useState<string[]>([]);
  const [inviting, setInviting] = useState(false);
  const team = useQuery(myTeamQuery(companyId, day || null));
  const badges = useRatingBadges((team.data ?? []).map((x) => x.professional_id));
  const favorites = (team.data ?? []).filter((p) => p.is_favorite);
  const [sort, setSort] = useState<TeamSort>("mais");
  const shown = sortTeam(filterByRole(favorites, role), sort);
  const chosen = selected.filter((id) => favorites.some((p) => p.professional_id === id));

  const [photo, setPhoto] = useState<TeamPerson | null>(null);
  async function remove(p: TeamPerson) {
    const { error } = await supabase.rpc("remove_favorite", { _company: companyId, _professional: p.professional_id });
    if (error) { toast.error(errMsg(error)); return; }
    toast.success(`${p.full_name} saiu dos favoritos`);
    qc.invalidateQueries({ queryKey: ["my-team"] });
  }
  async function saveNote(p: TeamPerson, note: string) {
    const value = note.trim() || null;
    if (value === (p.note ?? null)) return true;
    const { error } = await supabase.rpc("set_favorite_note", { _company: companyId, _professional: p.professional_id, _note: value ?? "" });
    if (error) { toast.error(errMsg(error)); return false; }
    toast.success("Anotação salva");
    await qc.invalidateQueries({ queryKey: ["my-team"] });
    return true;
  }

  if (team.isLoading && !team.data) return <Spinner />;
  if (team.isError) return <p role="alert" className="text-destructive">Não foi possível carregar sua equipe.</p>;
  if (!favorites.length) {
    return <EmptyState mascot icon={Star} title="Você ainda não tem favoritos" text="Depois de um evento, abra “Avaliar equipe” e ligue “+ Minha equipe” em quem você quer chamar de novo. Também dá para adicionar pela lista de candidatos." />;
  }
  return (
    <div className="space-y-4 pt-2">
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label="Cargo">
          <select className={SELECT} value={role} onChange={(e) => setRole(e.target.value)} aria-label="Filtrar por cargo">
            <option value="">Todos os cargos</option>
            {allRoles(favorites).map((r) => <option key={r} value={r}>{r}</option>)}
          </select>
        </Field>
        <Field label="Ver quem está livre no dia">
          <Input type="date" value={day} onChange={(e) => setDay(e.target.value)} aria-label="Ver quem está livre no dia" />
        </Field>
        <Field label="Ordenar por">
          <select className={SELECT} value={sort} onChange={(e) => setSort(e.target.value as TeamSort)} aria-label="Ordenar por">
            {TEAM_SORTS.map((o) => <option key={o.id} value={o.id} disabled={o.id === "livres" && !day}>{o.label}{o.id === "livres" && !day ? " (escolha o dia)" : ""}</option>)}
          </select>
        </Field>
      </div>
      {!shown.length ? <EmptyState icon={Users} title="Ninguém com esse cargo" /> : (
        <ul className="grid gap-3 md:grid-cols-2">
          {shown.map((p, i) => {
            const on = chosen.includes(p.professional_id);
            return (
              <li key={p.professional_id} className={`rounded-2xl border bg-card p-4 shadow-card ${on ? "border-primary" : ""}`}>
                <div className="grid grid-cols-[auto_auto_minmax(0,1fr)] items-start gap-3">
                  <input type="checkbox" className="mt-4 size-4" checked={on} aria-label={`Selecionar ${p.full_name}`}
                    onChange={() => setSelected((cur) => on ? cur.filter((x) => x !== p.professional_id) : [...cur, p.professional_id])} />
                  <button type="button" onClick={() => setPhoto(p)} aria-label={`Ver a foto de ${p.full_name}`} className="rounded-2xl">
                    <PersonPhoto path={p.avatar_url} name={p.full_name} className="size-14 text-lg" />
                  </button>
                  <div className="min-w-0">
                    <div className="truncate font-bold"><span className="mr-1.5 text-sm font-extrabold text-muted-foreground tabular-nums">{i + 1}.</span>{p.full_name}</div>
                    <div className="mt-0.5 flex flex-wrap gap-x-3 text-sm text-muted-foreground">
                      <RatingBadgeView b={badges.data?.get(p.professional_id)} />
                      <span>{p.jobs_with_company} {p.jobs_with_company === 1 ? "trabalho" : "trabalhos"} com você</span>
                    </div>
                    <div className="mt-0.5 flex flex-wrap gap-x-3 text-xs">
                      <span className="text-muted-foreground">{p.last_worked_at ? `Último trabalho: ${fmtDate(p.last_worked_at)}` : "Ainda não trabalhou com você"}</span>
                      {(p.no_shows ?? 0) > 0 && <span className="font-semibold text-destructive">{p.no_shows} {p.no_shows === 1 ? "falta" : "faltas"}</span>}
                      {(p.lates ?? 0) > 0 && <span className="font-semibold text-cta-ink">{p.lates} {p.lates === 1 ? "atraso" : "atrasos"}</span>}
                    </div>
                    <div className="mt-2 flex flex-wrap gap-1">
                      {personRoles(p).map((r) => <span key={r} className="rounded-full bg-muted px-2 py-0.5 text-xs font-semibold">{r}</span>)}
                      <FreeBadge free={p.free_on_date} day={day} />
                    </div>
                  </div>
                </div>
                <div className="mt-3 grid grid-cols-[minmax(0,1fr)_auto] gap-2 border-t pt-3">
                  <NoteField person={p} onSave={(v) => saveNote(p, v)} />
                  <Button variant="ghost" size="icon" className="self-start" aria-label={`Remover ${p.full_name} dos favoritos`} onClick={() => void remove(p)}><Trash2 /></Button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
      <div className="sticky bottom-20 z-10 flex flex-wrap items-center justify-between gap-3 rounded-2xl border bg-card p-3 shadow-card md:bottom-4">
        <span className="text-sm font-semibold">{chosen.length ? `${chosen.length} ${chosen.length === 1 ? "pessoa selecionada" : "pessoas selecionadas"}` : "Selecione quem você quer convidar"}</span>
        <Button variant="cta" disabled={!chosen.length} onClick={() => setInviting(true)}><Send /> Convidar para uma vaga</Button>
      </div>
      {inviting && <InviteDialog companyId={companyId} professionals={chosen} onClose={(done) => { setInviting(false); if (done) setSelected([]); }} />}
      {photo && (
        <Dialog open onOpenChange={(o) => { if (!o) setPhoto(null); }}>
          <DialogContent className="max-w-sm">
            <DialogHeader><DialogTitle>{photo.full_name}</DialogTitle><DialogDescription>{photo.jobs_with_company} {photo.jobs_with_company === 1 ? "trabalho" : "trabalhos"} com você</DialogDescription></DialogHeader>
            <PersonPhoto path={photo.avatar_url} name={photo.full_name} className="aspect-square w-full rounded-2xl text-5xl" />
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}

function InviteDialog({ companyId, professionals, onClose }: { companyId: string; professionals: string[]; onClose: (done: boolean) => void }) {
  const jobs = useQuery(openJobsForInviteQuery(companyId));
  const [jobId, setJobId] = useState("");
  const [roleId, setRoleId] = useState("");
  const [busy, setBusy] = useState(false);
  const job = jobs.data?.find((j) => j.id === jobId);

  async function send() {
    setBusy(true);
    const { data, error } = await supabase.rpc("invite_professionals", { _job_role: roleId, _professionals: professionals });
    setBusy(false);
    if (error) { toast.error(errMsg(error)); return; }
    const r = data as unknown as InviteResult;
    if (r.invited) toast.success(r.invited === 1 ? "1 convite enviado" : `${r.invited} convites enviados`);
    if (r.skipped) toast.info(`${r.skipped} ${r.skipped === 1 ? "pessoa já estava" : "pessoas já estavam"} nesta vaga ou já ${r.skipped === 1 ? "tinha" : "tinham"} convite`);
    onClose(true);
  }
  return (
    <Dialog open onOpenChange={(o) => !o && onClose(false)}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Convidar para uma vaga</DialogTitle>
          <DialogDescription>O convite avisa a pessoa. Ela abre a vaga e se candidata; a contratação continua com você.</DialogDescription>
        </DialogHeader>
        {jobs.isLoading ? <Spinner /> : !jobs.data?.length ? <p className="text-sm">Você não tem vaga publicada para convidar. Publique uma vaga primeiro.</p> : (
          <div className="space-y-3">
            <Field label="Vaga">
              <select className={SELECT} value={jobId} aria-label="Vaga" onChange={(e) => { setJobId(e.target.value); setRoleId(""); }}>
                <option value="">Escolha a vaga</option>
                {jobs.data.map((j) => <option key={j.id} value={j.id}>{j.title} · {fmtShift(j.starts_at, j.starts_at).split("–")[0]}</option>)}
              </select>
            </Field>
            {job && (job.job_roles.length ? (
              <Field label="Cargo">
                <select className={SELECT} value={roleId} aria-label="Cargo" onChange={(e) => setRoleId(e.target.value)}>
                  <option value="">Escolha o cargo</option>
                  {job.job_roles.map((r) => <option key={r.id} value={r.id}>{r.label} · {brl(r.pay_amount)}</option>)}
                </select>
              </Field>
            ) : <p className="text-sm text-destructive">Esta vaga não tem cargos cadastrados. Edite a vaga e adicione os cargos para convidar.</p>)}
          </div>
        )}
        <DialogFooter>
          <Button variant="ghost" onClick={() => onClose(false)}>Cancelar</Button>
          <Button variant="cta" disabled={busy || !roleId} onClick={send}>Enviar {professionals.length === 1 ? "convite" : `${professionals.length} convites`}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function Teams({ companyId }: { companyId: string }) {
  const qc = useQueryClient();
  const teams = useQuery(teamsQuery(companyId));
  const people = useQuery(myTeamQuery(companyId, null));
  const [name, setName] = useState("");
  const [calling, setCalling] = useState<string | null>(null);
  const favorites = (people.data ?? []).filter((p) => p.is_favorite);
  const nameOf = (id: string) => people.data?.find((p) => p.professional_id === id)?.full_name ?? "Profissional";
  const refresh = () => { qc.invalidateQueries({ queryKey: ["company-teams"] }); qc.invalidateQueries({ queryKey: ["my-team"] }); };

  async function run(action: PromiseLike<{ error: unknown }>, done?: string) {
    const { error } = await action;
    if (error) { toast.error(errMsg(error)); return false; }
    if (done) toast.success(done);
    refresh();
    return true;
  }
  async function create() {
    const value = name.trim();
    if (!value) return;
    if (await run(supabase.from("company_teams").insert({ company_id: companyId, name: value }), "Equipe criada")) setName("");
  }

  if (teams.isLoading) return <Spinner />;
  if (teams.isError) return <p role="alert" className="text-destructive">Não foi possível carregar as equipes.</p>;
  const callingTeam = teams.data?.find((t) => t.id === calling);
  return (
    <div className="space-y-4 pt-2">
      <form className="grid grid-cols-[minmax(0,1fr)_auto] gap-2" onSubmit={(e) => { e.preventDefault(); void create(); }}>
        <Input value={name} onChange={(e) => setName(e.target.value)} maxLength={80} placeholder="Nome da equipe (ex.: Equipe do bar)" aria-label="Nome da equipe" />
        <Button type="submit" variant="cta" disabled={!name.trim()}>Criar equipe</Button>
      </form>
      {!teams.data?.length ? <EmptyState icon={Users} title="Nenhuma equipe ainda" text="Monte uma equipe com seus favoritos e convoque todos de uma vez para uma vaga." /> : teams.data.map((t) => {
        const members = [...t.company_team_members].sort((a, b) => a.position - b.position);
        const available = favorites.filter((p) => !members.some((m) => m.professional_id === p.professional_id));
        return (
          <section key={t.id} aria-label={`Equipe ${t.name}`} className="rounded-2xl border bg-card p-4 shadow-card">
            <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2">
              <h2 className="truncate text-lg font-extrabold">{t.name} <span className="text-sm font-semibold text-muted-foreground">· {members.length} {members.length === 1 ? "pessoa" : "pessoas"}</span></h2>
              <Button variant="ghost" size="icon" aria-label={`Excluir a equipe ${t.name}`}
                onClick={() => { if (window.confirm(`Excluir a equipe ${t.name}? Os favoritos continuam na sua lista.`)) void run(supabase.from("company_teams").delete().eq("id", t.id), "Equipe excluída"); }}><Trash2 /></Button>
            </div>
            <ul className="mt-2 divide-y">
              {members.map((m) => (
                <li key={m.professional_id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 py-2">
                  <div className="min-w-0"><span className="font-semibold">{nameOf(m.professional_id)}</span> <span className="text-sm text-primary">· {m.role_label}</span></div>
                  <Button variant="ghost" size="sm" aria-label={`Tirar ${nameOf(m.professional_id)} da equipe`}
                    onClick={() => void run(supabase.from("company_team_members").delete().eq("team_id", t.id).eq("professional_id", m.professional_id))}>Tirar</Button>
                </li>
              ))}
            </ul>
            <AddMember available={available} onAdd={(professionalId, roleLabel) =>
              run(supabase.from("company_team_members").insert({ team_id: t.id, professional_id: professionalId, role_label: roleLabel, position: members.length }), "Adicionado à equipe")} />
            <Button className="mt-3" variant="cta" disabled={!members.length} onClick={() => setCalling(t.id)}><Megaphone /> Convocar esta equipe</Button>
          </section>
        );
      })}
      {callingTeam && (
        <CallTeamDialog companyId={companyId} team={{ id: callingTeam.id, name: callingTeam.name, members: callingTeam.company_team_members.map((m) => ({ ...m, full_name: nameOf(m.professional_id) })) }} onClose={() => setCalling(null)} />
      )}
    </div>
  );
}

function AddMember({ available, onAdd }: { available: TeamPerson[]; onAdd: (professionalId: string, roleLabel: string) => Promise<boolean> }) {
  const [who, setWho] = useState("");
  const [role, setRole] = useState("");
  if (!available.length) return <p className="mt-2 text-sm text-muted-foreground">Todos os seus favoritos já estão nesta equipe. Adicione mais favoritos para aumentar a equipe.</p>;
  const person = available.find((p) => p.professional_id === who);
  return (
    <form className="mt-3 grid gap-2 border-t pt-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto]"
      onSubmit={async (e) => { e.preventDefault(); if (who && role.trim() && await onAdd(who, role.trim())) { setWho(""); setRole(""); } }}>
      <select className={SELECT} value={who} aria-label="Favorito" onChange={(e) => { setWho(e.target.value); setRole(available.find((p) => p.professional_id === e.target.value)?.roles[0] ?? ""); }}>
        <option value="">Adicionar favorito…</option>
        {available.map((p) => <option key={p.professional_id} value={p.professional_id}>{p.full_name}</option>)}
      </select>
      <Input value={role} onChange={(e) => setRole(e.target.value)} maxLength={80} placeholder="Cargo de costume" aria-label="Cargo de costume" list={person ? `cargos-${person.professional_id}` : undefined} />
      {person && <datalist id={`cargos-${person.professional_id}`}>{personRoles(person).map((r) => <option key={r} value={r} />)}</datalist>}
      <Button type="submit" variant="secondary" disabled={!who || !role.trim()}><UserPlus /> Adicionar</Button>
    </form>
  );
}

type CallMember = { professional_id: string; role_label: string; full_name: string };
function CallTeamDialog({ companyId, team, onClose }: { companyId: string; team: { id: string; name: string; members: CallMember[] }; onClose: () => void }) {
  const jobs = useQuery(openJobsForInviteQuery(companyId));
  const [jobId, setJobId] = useState("");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<InviteResult | null>(null);
  const job = jobs.data?.find((j) => j.id === jobId);
  const day = job ? eventDay(job.starts_at) : null;
  const status = useQuery({ ...myTeamQuery(companyId, day), enabled: !!day });
  const { matched, withoutRole } = matchTeamRoles(team.members, job?.job_roles ?? []);
  const freeOf = (id: string) => status.data?.find((p) => p.professional_id === id)?.free_on_date ?? null;

  async function call() {
    setBusy(true);
    const { data, error } = await supabase.rpc("invite_team", { _job: jobId, _team: team.id });
    setBusy(false);
    if (error) { toast.error(errMsg(error)); return; }
    const r = data as unknown as InviteResult;
    toast.success(r.invited === 1 ? "1 convite enviado" : `${r.invited} convites enviados`);
    setResult(r);
  }
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Convocar {team.name}</DialogTitle>
          <DialogDescription>Cada pessoa recebe o convite do cargo com o mesmo nome do cargo de costume. Elas ainda precisam se candidatar.</DialogDescription>
        </DialogHeader>
        {result ? (
          <div className="space-y-2 text-sm">
            <p className="font-semibold">{result.invited} {result.invited === 1 ? "pessoa convidada" : "pessoas convidadas"}.</p>
            {result.skipped > 0 && <p>{result.skipped} já {result.skipped === 1 ? "estava" : "estavam"} na vaga ou já {result.skipped === 1 ? "tinha" : "tinham"} convite.</p>}
            {!!result.without_role?.length && (
              <div>
                <p className="font-bold">Sem cargo neste evento</p>
                <ul className="list-disc pl-5">{result.without_role.map((m) => <li key={m.professional_id}>{m.full_name} · {m.role_label}</li>)}</ul>
              </div>
            )}
          </div>
        ) : jobs.isLoading ? <Spinner /> : !jobs.data?.length ? <p className="text-sm">Você não tem vaga publicada para convocar a equipe. Publique uma vaga primeiro.</p> : (
          <div className="space-y-3">
            <Field label="Vaga">
              <select className={SELECT} value={jobId} aria-label="Vaga" onChange={(e) => setJobId(e.target.value)}>
                <option value="">Escolha a vaga</option>
                {jobs.data.map((j) => <option key={j.id} value={j.id}>{j.title} · {fmtShift(j.starts_at, j.starts_at).split("–")[0]}</option>)}
              </select>
            </Field>
            {job && day && (
              <ul className="divide-y text-sm">
                {matched.map((m) => (
                  <li key={m.professional_id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 py-2">
                    <span className="min-w-0"><span className="font-semibold">{m.full_name}</span> · {m.role_label}</span>
                    {status.isLoading ? <span className="text-muted-foreground">Conferindo…</span> : <FreeBadge free={freeOf(m.professional_id)} day={day} />}
                  </li>
                ))}
                {withoutRole.map((m) => (
                  <li key={m.professional_id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 py-2">
                    <span className="min-w-0"><span className="font-semibold">{m.full_name}</span> · {m.role_label}</span>
                    <span className="rounded-md bg-muted px-2 py-1 text-xs font-bold">Sem cargo neste evento</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>{result ? "Fechar" : "Cancelar"}</Button>
          {!result && <Button variant="cta" disabled={busy || !job || !matched.length} onClick={call}>Enviar convites</Button>}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Note about a favorite, only the company sees it. Saves with the button (or Enter); shows when it was saved. */
function NoteField({ person, onSave }: { person: TeamPerson; onSave: (v: string) => Promise<boolean> }) {
  const [value, setValue] = useState(person.note ?? "");
  const [busy, setBusy] = useState(false);
  const changed = value.trim() !== (person.note ?? "").trim();
  async function save() { setBusy(true); await onSave(value); setBusy(false); }
  return (
    <div className="space-y-1.5">
      <Textarea value={value} onChange={(e) => setValue(e.target.value)} maxLength={500} rows={2} placeholder="Anotação (só a sua empresa vê). Ex.: ótimo no caixa, pontual"
        aria-label={`Anotação sobre ${person.full_name}`} onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && changed) { e.preventDefault(); void save(); } }} />
      {changed ? <Button size="sm" disabled={busy} onClick={() => void save()}><Save /> {busy ? "Salvando…" : "Salvar anotação"}</Button>
        : person.note ? <p className="flex items-center gap-1 text-xs text-muted-foreground"><Check className="size-3" /> Anotação salva</p> : null}
    </div>
  );
}
