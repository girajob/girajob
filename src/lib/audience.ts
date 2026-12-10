// "Quero trabalhar" / "Quero contratar": the choice made on the public pages is kept across sign-up,
// so the profile choice screen does not ask again.

export type Intent = "trabalhar" | "contratar";
const KEY = "gj_quero";

export const accountTypeFor = (i: Intent) => (i === "trabalhar" ? "professional" : "contractor") as "professional" | "contractor";

export function saveIntent(i: Intent) {
  try { localStorage.setItem(KEY, i); } catch { /* private mode */ }
}
export function readIntent(): Intent | null {
  try {
    const v = localStorage.getItem(KEY);
    return v === "trabalhar" || v === "contratar" ? v : null;
  } catch { return null; }
}
export function clearIntent() {
  try { localStorage.removeItem(KEY); } catch { /* ignore */ }
}

/** Steps of the animated demos: which state each row is in at a given tick (loops). */
export function demoStep(tick: number, steps: number, hold = 2) {
  const cycle = steps + hold;
  return Math.min(tick % cycle, steps - 1);
}
