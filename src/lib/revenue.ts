/** Admin "Receita": labels, period presets, change vs previous period and the CSV export. */
export const SOURCES: { key: string; label: string; hint: string }[] = [
  { key: "mensalidades", label: "Mensalidades", hint: "Planos mensais pagos" },
  { key: "excedentes", label: "Além do plano", hint: "Pessoas ou eventos além do limite do plano ou do saldo" },
  { key: "avulsas", label: "Avulsas", hint: "Eventos pagos sem plano" },
  { key: "pacotes", label: "Pacotes", hint: "Pacotes de pessoas comprados" },
  { key: "taxas_profissionais", label: "Taxa dos profissionais", hint: "Taxa de uso recebida de quem trabalhou" },
];

export type RevenueCompany = {
  company_id: string; name: string; plan_name: string; kind: string; mrr: number; started_at: string | null; seller: string | null;
  paid_company: number; pro_fees: number; prev_total: number; open_amount: number; overdue_amount: number;
  events: number; people: number; last_event: string | null; upgrade_hint: boolean; churn_risk: boolean;
};
export type Revenue = {
  from: string; to: string; by_source: Record<string, number>; prev_by_source: Record<string, number>; seller_commissions: number;
  mrr: number; open: number; overdue: number; months: { month: string; companies: number; pro_fees: number }[];
  plans: { plan: string; kind: string; companies: number; mrr: number; paid: number }[]; companies: RevenueCompany[];
};

const num = (v: unknown) => Number(v ?? 0);
export const sumSources = (m: Record<string, number> | null | undefined) => Object.values(m ?? {}).reduce((a, v) => a + num(v), 0);

/** "+12%" / "-5%" / "novo" / "—" against the previous period. */
export function changeText(now: number, before: number): string {
  if (before <= 0) return now > 0 ? "novo" : "—";
  const pct = Math.round(((now - before) / before) * 100);
  return `${pct > 0 ? "+" : ""}${pct}%`;
}

const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
export type PeriodKey = "mes" | "mes_passado" | "3_meses" | "ano";
export const PERIODS: { key: PeriodKey; label: string }[] = [
  { key: "mes", label: "Este mês" }, { key: "mes_passado", label: "Mês passado" }, { key: "3_meses", label: "3 meses" }, { key: "ano", label: "Este ano" },
];
export function periodRange(key: PeriodKey, today = new Date()): { from: string; to: string } {
  const y = today.getFullYear(), m = today.getMonth();
  if (key === "mes_passado") return { from: iso(new Date(y, m - 1, 1)), to: iso(new Date(y, m, 0)) };
  if (key === "3_meses") return { from: iso(new Date(y, m - 2, 1)), to: iso(today) };
  if (key === "ano") return { from: iso(new Date(y, 0, 1)), to: iso(today) };
  return { from: iso(new Date(y, m, 1)), to: iso(today) };
}

const MONTHS = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
export const monthLabel = (ym: string) => { const [y, m] = ym.split("-"); return `${MONTHS[Number(m) - 1] ?? m}/${(y ?? "").slice(2)}`; };

/** CSV (semicolon, comma decimals: opens right in Excel pt-BR). */
export function revenueCsv(rows: RevenueCompany[]): string {
  const money = (v: number) => num(v).toFixed(2).replace(".", ",");
  const cell = (s: string | number | null) => { const t = String(s ?? ""); return /[;"\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t; };
  const head = ["Empresa", "Plano", "Mensalidade", "Pago pela empresa", "Taxa dos profissionais", "Total no período", "Período anterior", "Em aberto", "Atrasado", "Eventos", "Pessoas", "Vendedor", "Cliente desde"];
  const lines = rows.map((r) => [cell(r.name), cell(r.plan_name), money(r.mrr), money(r.paid_company), money(r.pro_fees), money(num(r.paid_company) + num(r.pro_fees)),
    money(r.prev_total), money(r.open_amount), money(r.overdue_amount), r.events, r.people, cell(r.seller), r.started_at ? r.started_at.slice(0, 10) : ""].join(";"));
  return [head.join(";"), ...lines].join("\n");
}
