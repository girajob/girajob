// Admin home ("Painel"): small rules, pure and tested.

export type HomePeriod = "hoje" | "7d" | "30d" | "ano";
export const HOME_PERIOD_LABEL: Record<HomePeriod, string> = { hoje: "Hoje", "7d": "7 dias", "30d": "30 dias", ano: "Este ano" };
const PREV_LABEL: Record<HomePeriod, string> = { hoje: "ontem", "7d": "7 dias antes", "30d": "30 dias antes", ano: "mesmo tempo antes" };

/** Start of today/year in São Paulo (UTC-3, no daylight saving since 2019). */
export function homeRange(p: HomePeriod, now = new Date()): { from: Date; to: Date; prevLabel: string } {
  const sp = new Date(now.getTime() - 3 * 3_600_000);
  let from: Date;
  if (p === "hoje") from = new Date(Date.UTC(sp.getUTCFullYear(), sp.getUTCMonth(), sp.getUTCDate(), 3));
  else if (p === "ano") from = new Date(Date.UTC(sp.getUTCFullYear(), 0, 1, 3));
  else from = new Date(now.getTime() - (p === "7d" ? 7 : 30) * 86_400_000);
  return { from, to: now, prevLabel: PREV_LABEL[p] };
}

/** "↑ 54% vs. 30 dias antes"; null when there is nothing to compare with. */
export function deltaText(cur: number, prev: number, prevLabel: string): string | null {
  if (!prev) return cur > 0 ? `${cur} a mais que ${prevLabel}` : null;
  const pct = Math.round(((cur - prev) / prev) * 100);
  if (pct === 0) return `igual a ${prevLabel}`;
  return `${pct > 0 ? "↑" : "↓"} ${Math.abs(pct)}% vs. ${prevLabel}`;
}

/** "agora", "há 5 h", "ontem", "há 3 dias", then the date. */
export function ago(iso: string, now = new Date()): string {
  const h = (now.getTime() - new Date(iso).getTime()) / 3_600_000;
  if (h < 1) return "agora";
  if (h < 24) return `há ${Math.floor(h)} h`;
  const d = Math.floor(h / 24);
  if (d === 1) return "ontem";
  if (d < 7) return `há ${d} dias`;
  return new Date(iso).toLocaleDateString("pt-BR", { day: "2-digit", month: "short", timeZone: "America/Sao_Paulo" }).replace(".", "");
}

/** Seal on a recent event card. "Falta gente" = starts within 3 days and less than half hired. */
export function eventSeal(e: { positions: number; hired: number; starts_at: string }, now = new Date()): { label: string; tone: "ok" | "info" | "bad" | "muted" } {
  if (new Date(e.starts_at) < now) return { label: "Realizado", tone: "muted" };
  if (e.positions > 0 && e.hired >= e.positions) return { label: "Completo", tone: "ok" };
  const days = (new Date(e.starts_at).getTime() - now.getTime()) / 86_400_000;
  if (days <= 3 && e.hired < e.positions / 2) return { label: "Falta gente", tone: "bad" };
  return { label: "Contratando", tone: "info" };
}

/** One sentence over the weekly bars. */
export function weeksConclusion(counts: number[]): string | null {
  const done = counts.slice(0, -1); // the current week is still running
  if (done.filter((n) => n > 0).length < 2) return null;
  const first = done.find((n) => n > 0)!, last = done[done.length - 1]!;
  if (last >= first * 2) return `Mais que dobraram: de ${first} para ${last} por semana.`;
  if (last > first) return `Subiram de ${first} para ${last} por semana.`;
  if (last < first) return `Caíram de ${first} para ${last} por semana.`;
  return `Estáveis, em torno de ${last} por semana.`;
}
