// "Equipe chega até": one arrival time for the whole team, kept in each role's entry_time
// (bookings start there; 15 minutes later without an entry counts as late).

export const LATE_TOLERANCE_MIN = 15;

/** The team time to show: the time all roles share, or the event start when they differ or there are none. */
export function teamArrival(roles: { entry_time: string }[], start: string) {
  const times = [...new Set(roles.map((r) => r.entry_time).filter(Boolean))];
  return times.length === 1 ? times[0]! : start;
}

/** Moves the roles that followed the team time (or had none) to the new one; roles with their own time stay. */
export function retimeRoles<T extends { entry_time: string }>(roles: T[], from: string, to: string): T[] {
  return roles.map((r) => (!r.entry_time || r.entry_time === from ? { ...r, entry_time: to } : r));
}

/** Worker-facing line: "Chegue até 17:00 · evento das 18:00 às 23:00". */
export function arrivalText(arrive: string, start: string, end: string) {
  return arrive && arrive !== start ? `Chegue até ${arrive} · evento das ${start} às ${end}` : `Chegue até ${start} · termina às ${end}`;
}
