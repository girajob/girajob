// Horários que não se cruzam: two jobs may share a day when there is at least 1 hour between the end of one and the
// start of the other (application_day_conflict in the database, which also uses the exit time of who left early).
// These helpers only describe the conflict to the user.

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
const GAP = 60 * 60 * 1000;

/** Calendar day (yyyy-mm-dd) of an instant in America/Sao_Paulo. */
export function saoPauloDay(iso: string | Date) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date(iso));
}

type MyApplication = {
  id: string;
  job_id: string;
  status: string;
  job_roles: { label: string; entry_time: string | null } | null;
  jobs: { title: string; starts_at: string; ends_at?: string | null; status?: string | null; companies: { name: string } | null } | null;
  bookings?: { status: string; checked_out_at: string | null } | { status: string; checked_out_at: string | null }[] | null;
};

/** End that counts: the exit time of someone who already left, else the job end. */
const endOf = (a: MyApplication) => {
  const list = Array.isArray(a.bookings) ? a.bookings : a.bookings ? [a.bookings] : [];
  const left = list.find((b) => b.status === "confirmed" && b.checked_out_at)?.checked_out_at;
  return new Date(left ?? a.jobs?.ends_at ?? a.jobs?.starts_at ?? 0).getTime();
};

const roleStart = (a: MyApplication) => {
  const entry = a.job_roles?.entry_time;
  return entry && a.jobs ? new Date(`${saoPauloDay(a.jobs.starts_at)}T${entry.slice(0, 5)}:00-03:00`).toISOString() : a.jobs?.starts_at ?? "";
};

/** The active application whose hours cross the new job's (less than 1 hour apart), hired first. */
export function findDayConflict(apps: MyApplication[], jobStartsAt: string, jobEndsAt?: string | null, now = new Date()): DayConflict | null {
  const ns = new Date(jobStartsAt).getTime();
  const ne = new Date(jobEndsAt ?? jobStartsAt).getTime();
  const same = apps.filter((a) => {
    if (!a.jobs || !ACTIVE.includes(a.status)) return false;
    const end = endOf(a);
    if (a.status !== "hired" && (a.jobs.status === "closed" || end <= now.getTime())) return false;
    return ns < end + GAP && new Date(roleStart(a)).getTime() < ne + GAP;
  });
  const a = same.find((x) => x.status === "hired") ?? same[0];
  if (!a?.jobs) return null;
  return {
    application_id: a.id,
    job_id: a.job_id,
    job_title: a.jobs.title,
    company_name: a.jobs.companies?.name ?? null,
    role_label: a.job_roles?.label ?? null,
    starts_at: roleStart(a),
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
