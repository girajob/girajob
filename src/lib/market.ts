// Market screen and suggested pay: pure helpers (tested).

/** Below this many jobs a city or function shows "Poucos dados ainda". */
export const MIN_SAMPLE = 5;

export type PeriodKey = "30d" | "90d" | "ano";
export const PERIOD_LABEL: Record<PeriodKey, string> = { "30d": "30 dias", "90d": "90 dias", ano: "Este ano" };

export function periodRange(key: PeriodKey, now = new Date()): { from: Date; to: Date; previousLabel: string } {
  const to = now;
  if (key === "ano") {
    const from = new Date(Date.UTC(now.getUTCFullYear(), 0, 1, 3)); // 1 Jan 00:00 in São Paulo
    return { from, to, previousLabel: "mesmo tempo antes" };
  }
  const days = key === "30d" ? 30 : 90;
  return { from: new Date(to.getTime() - days * 86_400_000), to, previousLabel: `${days} dias antes` };
}

/** "↑ 18%" / "↓ 4%" / null when there is nothing to compare. `goodWhenUp` decides the colour. */
export function variation(cur: number | null | undefined, prev: number | null | undefined, goodWhenUp = true): { text: string; good: boolean } | null {
  if (cur == null || prev == null || prev === 0) return null;
  const pct = Math.round(((cur - prev) / prev) * 100);
  if (pct === 0) return { text: "= igual", good: true };
  return { text: `${pct > 0 ? "↑" : "↓"} ${Math.abs(pct)}%`, good: pct > 0 === goodWhenUp };
}

/** Hours → "20 h" or "2,5 dias". */
export function fillTime(hours: number | null | undefined): string {
  if (hours == null) return "—";
  if (hours < 48) return `${Math.round(hours)} h`;
  return `${(hours / 24).toFixed(1).replace(".", ",").replace(",0", "")} dias`;
}

/** Approximate position of each state on a tile grid (column, row). */
export const UF_GRID: Record<string, [number, number]> = {
  RR: [2, 0], AP: [4, 0],
  AM: [1, 1], PA: [3, 1], MA: [4, 1], CE: [5, 1], RN: [6, 1],
  AC: [0, 2], RO: [1, 2], MT: [2, 2], TO: [3, 2], PI: [4, 2], PE: [5, 2], PB: [6, 2],
  MS: [2, 3], GO: [3, 3], BA: [4, 3], AL: [5, 3],
  PR: [2, 4], DF: [3, 4], MG: [4, 4], SE: [5, 4],
  SC: [2, 5], SP: [3, 5], RJ: [4, 5], ES: [5, 5],
  RS: [2, 6],
};

/** Five violet steps, lightest to darkest; 0 jobs gets the neutral tile. */
export const MAP_STEPS = ["#ede4fd", "#cdb4f8", "#a27cf0", "#7a44e6", "#5b12e0"] as const;
export function mapStep(jobs: number, max: number): number {
  if (jobs <= 0 || max <= 0) return -1;
  return Math.min(MAP_STEPS.length - 1, Math.floor((jobs / max) * MAP_STEPS.length - 1e-9));
}

/** One sentence over the monthly lines. */
export function monthlyConclusion(rows: { published: number; filled: number }[]): string | null {
  const withData = rows.filter((r) => r.published > 0);
  if (withData.length < 2) return null;
  const last = withData[withData.length - 1]!, first = withData[0]!;
  const growth = first.published ? Math.round(((last.published - first.published) / first.published) * 100) : 0;
  const rate = Math.round((withData.reduce((s, r) => s + r.filled, 0) / withData.reduce((s, r) => s + r.published, 0)) * 100);
  const trend = growth > 5 ? `As vagas cresceram ${growth}% no período` : growth < -5 ? `As vagas caíram ${Math.abs(growth)}% no período` : "As vagas ficaram estáveis no período";
  return `${trend}, e ${rate}% delas foram preenchidas.`;
}

export type Campaign = { kind: string; city: string; state: string; jobs: number; applicants_per_job: number | null; professionals: number | null; growth_pct: number | null };
export function campaignText(c: Campaign): { tag: string; title: string; text: string } {
  const where = `${c.city}/${c.state}`;
  if (c.kind === "falta_gente") return { tag: "FALTA GENTE", title: where, text: `${c.jobs} vagas e só ${String(c.applicants_per_job ?? 0).replace(".", ",")} candidato(s) por vaga. Chame profissionais da região.` };
  if (c.kind === "falta_vaga") return { tag: "FALTA VAGA", title: where, text: `${c.professionals} profissionais aprovados e ${c.jobs} vaga(s). Ofereça a GiraJob a empresas da cidade.` };
  return { tag: "CRESCENDO", title: where, text: `As vagas cresceram ${c.growth_pct}% (${c.jobs} no período). Reforce a presença ali.` };
}

export type MarketPay = { category_id: string; scope: string; low: number; mid: number; high: number; sample: number };

/** What the form says under a role's daily pay. */
export function payAdvice(pay: number, m: MarketPay | undefined): { level: "none" | "below" | "ok" | "above"; mid?: number } {
  if (!m) return { level: "none" };
  if (pay > 0 && pay < Number(m.low)) return { level: "below", mid: Number(m.mid) };
  if (pay > Number(m.high)) return { level: "above", mid: Number(m.mid) };
  return { level: "ok", mid: Number(m.mid) };
}
