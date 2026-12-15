// City search on Explorar: accent/case-free, tolerant to small typos, and the list of cities that have jobs (tested).
import { cityLabel } from "./travel";

export const cityKey = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

function editDistance(a: string, b: string) {
  const row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let prev = row[0]!; row[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const cur = row[j]!;
      row[j] = Math.min(row[j]! + 1, row[j - 1]! + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = cur;
    }
  }
  return row[b.length]!;
}

/** "natal", "Natal", "nattal" and "sao paulo" find "Natal" / "São Paulo"; part of the name also works ("gostoso"). */
export function cityMatches(city: string, typed: string): boolean {
  const c = cityKey(city), t = cityKey(typed);
  if (!t) return true;
  if (c.includes(t)) return true;
  if (t.length < 4) return false;
  const allowed = t.length >= 8 ? 2 : 1;
  return editDistance(c, t) <= allowed || c.split(" ").some((w) => w.length >= 4 && editDistance(w, t) <= allowed);
}

export type CityCount = { city: string; state: string; count: number };

/** Cities with open jobs, most jobs first. */
export function citiesWithJobs(jobs: { city: string; state?: string | null }[]): CityCount[] {
  const m = new Map<string, CityCount>();
  for (const j of jobs) {
    if (!j.city?.trim()) continue;
    const k = cityKey(j.city) + "|" + (j.state ?? "").toUpperCase();
    const cur = m.get(k);
    if (cur) cur.count += 1; else m.set(k, { city: cityLabel(j.city), state: (j.state ?? "").toUpperCase(), count: 1 });
  }
  return [...m.values()].sort((a, b) => b.count - a.count || a.city.localeCompare(b.city, "pt-BR"));
}
