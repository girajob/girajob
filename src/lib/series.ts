import type { JobFormInput } from "./jobs";

/** Weekday names by number, 0 = domingo (same numbering as the database). */
export const WEEKDAYS = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"] as const;

/** "sex e sáb", "seg, qua e sex". */
export function weekdaysLabel(days: number[]): string {
  const names = [...new Set(days)].filter((d) => d >= 0 && d <= 6).sort((a, b) => a - b).map((d) => WEEKDAYS[d]!);
  if (names.length <= 1) return names[0] ?? "";
  return `${names.slice(0, -1).join(", ")} e ${names[names.length - 1]}`;
}

const DAY = 86_400_000;
const utc = (day: string) => new Date(`${day}T00:00:00Z`);
const iso = (d: Date) => d.toISOString().slice(0, 10);
export const addDays = (day: string, n: number) => iso(new Date(utc(day).getTime() + n * DAY));

export type SeriesRule = { weekdays: number[]; until: string | null; weeks: number | null };

/** Last date the series can produce: "por N semanas" counts from the first job's date. */
export function seriesLastDay(firstDay: string, rule: Pick<SeriesRule, "until" | "weeks">): string | null {
  const byWeeks = rule.weeks ? addDays(firstDay, rule.weeks * 7 - 1) : null;
  if (!byWeeks) return rule.until;
  return rule.until && rule.until < byWeeks ? rule.until : byWeeks;
}

/** Dates the routine will create after the first job (which is the first date of the series). Capped at one year. */
export function seriesDates(firstDay: string, rule: SeriesRule): string[] {
  const last = seriesLastDay(firstDay, rule);
  const out: string[] = [];
  for (let i = 1; i <= 366; i++) {
    const day = addDays(firstDay, i);
    if (last && day > last) break;
    if (rule.weekdays.includes(utc(day).getUTCDay())) out.push(day);
  }
  return out;
}

export type SeriesState = "active" | "paused" | "ended";
/** Paused series can be resumed; one whose end date has passed (or that was ended by hand) cannot. */
export function seriesState(s: { active: boolean; until: string | null }, today: string): SeriesState {
  if (s.active) return "active";
  return s.until && s.until <= today ? "ended" : "paused";
}

/** What the form needs to tell the user before saving a repetition; null when it is fine. */
export function seriesProblem(firstDay: string, rule: SeriesRule): string | null {
  if (!rule.weekdays.length) return "Escolha os dias da semana em que a vaga se repete";
  if (!rule.until && !rule.weeks) return "Informe até quando a vaga se repete";
  if (rule.weeks && (rule.weeks < 1 || rule.weeks > 52)) return "Informe de 1 a 52 semanas";
  if (rule.until && firstDay && rule.until <= firstDay) return "A data final deve ser depois da primeira vaga";
  return null;
}

type RoleLike = { id?: string; category_id: string | null; label: string; positions: number; pay_amount: number | string; entry_time: string | null };

/** "Duplicar": everything the form shows, except the dates. Photos and hired people never come along. */
export function duplicateForm(form: JobFormInput): JobFormInput {
  return { ...form, date: "", deadline_date: "", deadline_time: "" };
}
/** Roles of the copy: same function, people, daily rate and entry time, as new roles (no ids). */
export function duplicateRoles(roles: RoleLike[]) {
  return roles.map((r) => ({ category_id: r.category_id ?? "", label: r.label, positions: r.positions, pay_amount: Number(r.pay_amount), entry_time: r.entry_time ?? "" }));
}
