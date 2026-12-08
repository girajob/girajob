// "Uma vaga por dia": the professional may hold one active application per
// event day (America/Sao_Paulo). The database enforces it; these helpers only
// describe the conflict to the user.

export type DayConflict = {
  application_id: string;
  job_id: string;
  job_title: string;
  company_name: string | null;
  role_label: string | null;
  starts_at: string;
  status: string;
};

const ACTIVE = ["applied", "in_review", "approved", "hired"];
const DAY = 24 * 60 * 60 * 1000;

/** Calendar day (yyyy-mm-dd) of an instant in America/Sao_Paulo. */
export function saoPauloDay(iso: string | Date) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date(iso));
}

type MyApplication = {
  id: string;
  job_id: string;
  status: string;
  job_roles: { label: string; entry_time: string | null } | null;
  jobs: { title: string; starts_at: string; companies: { name: string } | null } | null;
};

/** The active application the professional already holds on the day of `jobStartsAt`, hired first. */
export function findDayConflict(apps: MyApplication[], jobStartsAt: string): DayConflict | null {
  const day = saoPauloDay(jobStartsAt);
  const same = apps.filter((a) => a.jobs && ACTIVE.includes(a.status) && saoPauloDay(a.jobs.starts_at) === day);
  const a = same.find((x) => x.status === "hired") ?? same[0];
  if (!a?.jobs) return null;
  const entry = a.job_roles?.entry_time;
  return {
    application_id: a.id,
    job_id: a.job_id,
    job_title: a.jobs.title,
    company_name: a.jobs.companies?.name ?? null,
    role_label: a.job_roles?.label ?? null,
    starts_at: entry ? new Date(`${saoPauloDay(a.jobs.starts_at)}T${entry.slice(0, 5)}:00-03:00`).toISOString() : a.jobs.starts_at,
    status: a.status,
  };
}

/** Reads the conflict the server sends with the 'ja_tem_vaga_no_dia' refusal. */
export function parseDayConflict(error: unknown): DayConflict | null {
  if (!error || typeof error !== "object") return null;
  const e = error as { message?: unknown; details?: unknown };
  if (e.message !== "ja_tem_vaga_no_dia" || typeof e.details !== "string") return null;
  try {
    const d = JSON.parse(e.details) as Partial<DayConflict>;
    if (!d.application_id || !d.job_id || !d.starts_at) return null;
    return {
      application_id: d.application_id, job_id: d.job_id, job_title: d.job_title ?? "", company_name: d.company_name ?? null,
      role_label: d.role_label ?? null, starts_at: d.starts_at, status: d.status ?? "applied",
    };
  } catch {
    return null;
  }
}

/** "<cargo> no <evento>, <empresa>, <horário>" */
export function conflictSummary(c: DayConflict, time: string) {
  const what = c.role_label ? `${c.role_label} no ${c.job_title}` : c.job_title;
  return [what, c.company_name, time].filter(Boolean).join(", ");
}

/** Cancelling a confirmed hire less than 24 h before it starts counts as a late cancellation. */
export function isLateCancellation(c: Pick<DayConflict, "status" | "starts_at">, now = new Date()) {
  return c.status === "hired" && new Date(c.starts_at).getTime() - now.getTime() < DAY;
}
