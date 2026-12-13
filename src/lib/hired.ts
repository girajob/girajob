// "Você foi contratado!" on opening the worker app: hires this device has not celebrated yet. The push may never have
// reached this phone (another account was signed in on it, or notices are off), so the app shows it once on its own.
const KEY = "gj-hired-seen";
/** Fired when a hire is marked seen, so open screens switch to the compact "Contratado" card. */
export const SEEN_EVENT = "gj-hired-seen";
export const HIRED_RECENT_DAYS = 3;

type B = { id: string; status: string; created_at: string; ends_at: string; checked_in_at?: string | null; checked_out_at?: string | null; jobs?: { status?: string | null } | null };

/** Hires made in the last few days, for work not over yet and not started by the person (no entry), that this device has not shown. Oldest first. */
export function unseenHires<T extends B>(bookings: T[], seen: ReadonlySet<string>, now = new Date()): T[] {
  const since = now.getTime() - HIRED_RECENT_DAYS * 86_400_000;
  return bookings
    .filter((b) => b.status === "confirmed" && !b.checked_in_at && !b.checked_out_at && b.jobs?.status !== "closed" && !seen.has(b.id) && new Date(b.created_at).getTime() >= since && new Date(b.ends_at) > now)
    .sort((a, b) => a.created_at.localeCompare(b.created_at));
}

export function readSeenHires(): Set<string> {
  try { return new Set(JSON.parse(localStorage.getItem(KEY) ?? "[]") as string[]); } catch { return new Set(); }
}

export function markHiresSeen(ids: string[]) {
  try {
    const all = [...readSeenHires(), ...ids].slice(-200);
    localStorage.setItem(KEY, JSON.stringify([...new Set(all)]));
  } catch { /* private mode: shown again next time */ }
  try { window.dispatchEvent(new Event(SEEN_EVENT)); } catch { /* not in a browser */ }
}

/** A booking is over for the worker when the event ended, the person left, or the company closed the job. */
export function bookingDone(b: { ends_at: string; checked_out_at?: string | null; jobs?: { status?: string | null } | null }, now = new Date()) {
  return new Date(b.ends_at) <= now || !!b.checked_out_at || b.jobs?.status === "closed";
}
