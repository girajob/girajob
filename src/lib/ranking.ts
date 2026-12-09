/** Worker ranking for the admin: score, medal and badges from the numbers admin_pro_ranking returns. Pure, tested. */
export type RankRow = {
  professional_id: string; full_name: string | null; avatar_url: string | null; city: string | null; state: string | null;
  member_since: string; events: number; compliments: number; rating: number | null; ratings: number; teams: number;
  referrals: number; referrals_worked: number; incidents: number; no_shows: number; rewards: number;
  last_reward: string | null; last_event: string | null;
};

export type Medal = { key: "diamante" | "ouro" | "prata" | "bronze" | "nenhuma"; label: string; color: string };
const MEDALS: { min: number; medal: Medal }[] = [
  { min: 60, medal: { key: "diamante", label: "Diamante", color: "#1f8fd6" } },
  { min: 30, medal: { key: "ouro", label: "Ouro", color: "#d4a017" } },
  { min: 15, medal: { key: "prata", label: "Prata", color: "#8a94a6" } },
  { min: 5, medal: { key: "bronze", label: "Bronze", color: "#b06a12" } },
];
const NONE: Medal = { key: "nenhuma", label: "Começando", color: "#9ca3af" };

const n = (v: unknown) => Number(v ?? 0) || 0;

/** Points: events, compliments, companies that keep the person, friends who worked, a good rating; faults take points away. */
export function score(r: RankRow) {
  const goodRating = r.rating != null && n(r.rating) >= 4.5 && n(r.ratings) >= 3 ? 20 : 0;
  return n(r.events) * 10 + n(r.compliments) * 15 + n(r.teams) * 20 + n(r.referrals_worked) * 10 + n(r.referrals) * 2 + goodRating
    - n(r.incidents) * 30 - n(r.no_shows) * 40;
}

/** Medal by events worked; three or more faults (no-shows or confirmed incidents) take it one level down. */
export function medal(r: RankRow): Medal {
  const idx = MEDALS.findIndex((m) => n(r.events) >= m.min);
  if (idx < 0) return NONE;
  const faults = n(r.incidents) + n(r.no_shows);
  const level = faults >= 3 ? idx + 1 : idx;
  return MEDALS[level]?.medal ?? NONE;
}

export function badges(r: RankRow): string[] {
  const out: string[] = [];
  if (n(r.teams) >= 3) out.push("Querida pelas empresas");
  if (n(r.compliments) >= 5) out.push("Muitos elogios");
  if (r.rating != null && n(r.rating) >= 4.8 && n(r.ratings) >= 5) out.push("Nota máxima");
  if (n(r.referrals_worked) >= 3) out.push("Traz gente boa");
  if (n(r.events) >= 10 && !n(r.no_shows)) out.push("Nunca faltou");
  return out;
}

export type SortKey = "score" | "events" | "compliments" | "teams" | "referrals";
export function ranked(rows: RankRow[], by: SortKey) {
  const val = (r: RankRow) => (by === "score" ? score(r) : by === "referrals" ? n(r.referrals) : n(r[by]));
  return [...rows].sort((a, b) => val(b) - val(a) || score(b) - score(a) || (a.full_name ?? "").localeCompare(b.full_name ?? "", "pt-BR"));
}
