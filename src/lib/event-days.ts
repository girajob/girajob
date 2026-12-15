// Several-day events: how the days and hours are written for workers and visitors (tested).

export type EventDay = { day_no: number; starts_at: string; ends_at: string };
export type RoleDay = { job_role_id: string; day_no: number; starts_at: string; ends_at: string };

const TZ = "America/Sao_Paulo";
const weekday = (d: string) => new Intl.DateTimeFormat("pt-BR", { weekday: "short", timeZone: TZ }).format(new Date(d)).replace(".", "");
const dayMonth = (d: string) => new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "2-digit", timeZone: TZ }).format(new Date(d));
const hm = (d: string) => new Intl.DateTimeFormat("pt-BR", { hour: "2-digit", minute: "2-digit", timeZone: TZ }).format(new Date(d));

/** "2 dias · sex 18/12 a sáb 19/12" */
export function daysSummary(days: EventDay[]): string | null {
  if (days.length < 2) return null;
  const a = days[0]!, b = days[days.length - 1]!;
  return `${days.length} dias · ${weekday(a.starts_at)} ${dayMonth(a.starts_at)} a ${weekday(b.starts_at)} ${dayMonth(b.starts_at)}`;
}

/** One line per day: "Dia 1 · sex 18/12 · 17:00–04:00"; a role's own hours on that day win. */
export function dayLines(days: EventDay[], roleDays: RoleDay[] = [], roleId?: string | null) {
  return days.map((d) => {
    const own = roleId ? roleDays.find((r) => r.job_role_id === roleId && r.day_no === d.day_no) : undefined;
    const s = own?.starts_at ?? d.starts_at, e = own?.ends_at ?? d.ends_at;
    return { day_no: d.day_no, text: `Dia ${d.day_no} · ${weekday(d.starts_at)} ${dayMonth(d.starts_at)} · ${hm(s)}–${hm(e)}`, own: !!own };
  });
}

/** "R$ 150,00 por dia · R$ 300,00 nos 2 dias" */
export function payPerDayText(pay: number, days: number, brl: (v: number) => string): string {
  return days > 1 ? `${brl(pay)} por dia · ${brl(pay * days)} nos ${days} dias` : brl(pay);
}

/** "HH:MM" in São Paulo time, for time inputs. */
export const timeOf = (iso: string) => hm(iso);
