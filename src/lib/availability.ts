/** The worker's availability (weekly rule + per-day exceptions) applied to job lists: jobs on days the person marked
 * as busy go to the end with a note, never hidden. weekday 0 = Sunday, as on /profissional/disponibilidade. */
export type AvailabilityRow = { weekday: number | null; day: string | null; available: boolean };

const WEEK = ["domingo", "segunda", "terça", "quarta", "quinta", "sexta", "sábado"];

/** Day (YYYY-MM-DD) and weekday of a moment in America/Sao_Paulo. */
export function spDay(iso: string): { day: string; weekday: number } {
  const day = new Date(iso).toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });
  const [y, m, d] = day.split("-").map(Number);
  return { day, weekday: new Date(Date.UTC(y!, m! - 1, d!)).getUTCDay() };
}

export function isFreeOn(rows: AvailabilityRow[] | null | undefined, iso: string): boolean {
  if (!rows?.length) return true;
  const { day, weekday } = spDay(iso);
  const exception = rows.find((r) => r.day === day);
  if (exception) return exception.available;
  const rule = rows.find((r) => r.weekday === weekday && !r.day);
  return rule ? rule.available : true;
}

/** Free days first, busy days last; the order inside each group is kept. */
export function sortByAvailability<T>(items: T[], startOf: (item: T) => string, rows: AvailabilityRow[] | null | undefined): { item: T; free: boolean }[] {
  const tagged = items.map((item) => ({ item, free: isFreeOn(rows, startOf(item)) }));
  return [...tagged.filter((t) => t.free), ...tagged.filter((t) => !t.free)];
}

export function busyText(iso: string): string {
  return `Você marcou ${WEEK[spDay(iso).weekday]} como indisponível`;
}
