/** Tags a professional can attach to a company review (the database refuses any other). */
export const REVIEW_TAGS = ["Pagou certo", "Bem organizado", "Equipe respeitosa", "Atrasou o pagamento", "Desorganizado"] as const;
export const REVIEW_DAYS = 7;
const DAY = 86_400_000;

/** When a hire can be reviewed: the exit time if the person already left, else the scheduled end (database: review_opens_at). */
export function reviewOpensAt(b: { ends_at: string; checked_out_at?: string | null }): string {
  return b.checked_out_at && new Date(b.checked_out_at) < new Date(b.ends_at) ? b.checked_out_at : b.ends_at;
}

/** A job can be reviewed from its end (or the person's exit) until 7 days later. */
export function reviewWindow(endsAt: string | Date, now: Date = new Date()): "early" | "open" | "closed" {
  const end = new Date(endsAt).getTime();
  if (now.getTime() < end) return "early";
  return now.getTime() <= end + REVIEW_DAYS * DAY ? "open" : "closed";
}

/** Event day in São Paulo as YYYY-MM-DD: the day the "one job per day" rule counts. */
export function eventDay(iso: string | Date): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(iso));
}
export const dayLabel = (day: string) => `${day.slice(8, 10)}/${day.slice(5, 7)}`;

export type TeamRef = { team_id: string; name: string; role_label: string };
export type TeamPerson = {
  professional_id: string; full_name: string; avatar_url: string | null; is_favorite: boolean; note: string | null;
  teams: TeamRef[]; roles: string[]; avg_rating: number | null; jobs_with_company: number; free_on_date: boolean | null;
  last_worked_at?: string | null; no_shows?: number; lates?: number;
};

const same = (a: string, b: string) => a.trim().toLocaleLowerCase("pt-BR") === b.trim().toLocaleLowerCase("pt-BR");

/** Everything the person does: profile categories plus the usual role in each team, without repeats. */
export function personRoles(p: Pick<TeamPerson, "roles" | "teams">): string[] {
  const out: string[] = [];
  for (const label of [...p.roles, ...p.teams.map((t) => t.role_label)]) if (!out.some((x) => same(x, label))) out.push(label);
  return out;
}
export function allRoles(people: Pick<TeamPerson, "roles" | "teams">[]): string[] {
  const out: string[] = [];
  for (const p of people) for (const label of personRoles(p)) if (!out.some((x) => same(x, label))) out.push(label);
  return out.sort((a, b) => a.localeCompare(b, "pt-BR"));
}
export function filterByRole<T extends Pick<TeamPerson, "roles" | "teams">>(people: T[], role: string): T[] {
  return role ? people.filter((p) => personRoles(p).some((x) => same(x, role))) : people;
}

/** Invited candidates first, keeping the original order inside each group. */
export function invitedFirst<T extends { invited?: boolean | null }>(rows: T[]): T[] {
  return [...rows.filter((r) => r.invited), ...rows.filter((r) => !r.invited)];
}

/** Which role of the event each team member would be invited to (same name, ignoring case and spaces). */
export function matchTeamRoles<M extends { role_label: string }, R extends { id: string; label: string }>(members: M[], roles: R[]) {
  const matched: (M & { job_role_id: string })[] = [];
  const withoutRole: M[] = [];
  for (const m of members) {
    const role = roles.find((r) => same(r.label, m.role_label));
    if (role) matched.push({ ...m, job_role_id: role.id }); else withoutRole.push(m);
  }
  return { matched, withoutRole };
}

export const initials = (name: string | null | undefined) =>
  (name ?? "Profissional").split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w.charAt(0).toUpperCase()).join("");

export type TeamSort = "mais" | "recente" | "nome" | "livres";
export const TEAM_SORTS: { id: TeamSort; label: string }[] = [
  { id: "mais", label: "Mais trabalhos com você" },
  { id: "recente", label: "Trabalhou por último" },
  { id: "livres", label: "Livres no dia primeiro" },
  { id: "nome", label: "Nome (A–Z)" },
];

/** Orders the favorites list; ties fall back to the name. */
export function sortTeam<T extends TeamPerson>(people: T[], sort: TeamSort): T[] {
  const name = (a: T, b: T) => a.full_name.localeCompare(b.full_name, "pt-BR");
  const by: Record<TeamSort, (a: T, b: T) => number> = {
    mais: (a, b) => b.jobs_with_company - a.jobs_with_company || name(a, b),
    recente: (a, b) => (b.last_worked_at ?? "").localeCompare(a.last_worked_at ?? "") || name(a, b),
    livres: (a, b) => Number(b.free_on_date === true) - Number(a.free_on_date === true) || b.jobs_with_company - a.jobs_with_company || name(a, b),
    nome: name,
  };
  return [...people].sort(by[sort]);
}
