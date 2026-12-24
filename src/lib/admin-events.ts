/** Admin panel: events by moment (admin_events_board, 0258). */
export type BoardEvent = {
  id: string; title: string; city: string | null; venue: string | null; starts_at: string; ends_at: string; status: string;
  company: string; logo_url: string | null; positions: number; hired: number; confirmed: number; worked: number; no_show: number; pay_open: number;
};
export type Board = {
  counts: { today: number; live: number; next7: number; next7_positions: number; next7_hired: number; next30: number; next30_companies: number;
    upcoming: number; done30: number; done30_worked: number; done: number; cancelled: number; at_risk: number };
  upcoming: BoardEvent[]; live: BoardEvent[]; done: BoardEvent[]; cancelled: BoardEvent[];
};
export type Tab = "upcoming" | "live" | "done" | "cancelled";

const TZ = "America/Sao_Paulo";
const dayKey = (d: Date) => d.toLocaleDateString("en-CA", { timeZone: TZ });

/** "Hoje", "Amanhã" or "Sábado, 26/12". */
export function dayLabel(iso: string, now = new Date()) {
  const d = new Date(iso);
  const k = dayKey(d);
  if (k === dayKey(now)) return "Hoje";
  if (k === dayKey(new Date(now.getTime() + 86_400_000))) return "Amanhã";
  const wd = d.toLocaleDateString("pt-BR", { weekday: "long", timeZone: TZ });
  return `${wd[0]!.toUpperCase()}${wd.slice(1)}, ${d.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit", timeZone: TZ })}`;
}

export function groupByDay(list: BoardEvent[], now = new Date()) {
  const out: { label: string; events: BoardEvent[] }[] = [];
  for (const e of list) {
    const label = dayLabel(e.starts_at, now);
    const last = out[out.length - 1];
    if (last && last.label === label) last.events.push(e); else out.push({ label, events: [e] });
  }
  return out;
}

/** "começa em 34 h", "começa em 3 dias", "começa em 40 min". */
export function startsIn(iso: string, now = new Date()) {
  const min = Math.round((new Date(iso).getTime() - now.getTime()) / 60_000);
  if (min < 60) return `começa em ${Math.max(min, 0)} min`;
  const h = Math.round(min / 60);
  if (h < 48) return `começa em ${h} h`;
  return `começa em ${Math.round(h / 24)} dias`;
}

export type Seal = { label: string; tone: "ok" | "bad" | "warn" | "muted" | "info" };

/** Upcoming: Completo / Faltam N (red when less than 48 h). Done: Realizado. */
export function seal(e: BoardEvent, tab: Tab, now = new Date()): Seal {
  if (tab === "cancelled") return { label: "Cancelado", tone: "muted" };
  if (tab === "done") return { label: "Realizado", tone: "muted" };
  if (tab === "live") return { label: "Acontecendo", tone: "info" };
  const missing = Math.max(e.positions - e.hired, 0);
  if (!missing) return { label: "Completo", tone: "ok" };
  const soon = new Date(e.starts_at).getTime() - now.getTime() < 48 * 3_600_000;
  return { label: `Faltam ${missing}`, tone: soon ? "bad" : "warn" };
}

export const pct = (a: number, b: number) => (b > 0 ? Math.min(100, Math.round((a / b) * 100)) : 0);
