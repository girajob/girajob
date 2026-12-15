// Fechamento de caixa: pure helpers (tested). The server recomputes everything in close_register.

export const DEFAULT_METHODS = ["Débito", "Crédito", "Dinheiro", "Pix"];

export type ClosingLine = { method: string; amount: number };
export type Closing = {
  id: string;
  booking_id: string;
  day_no: number;
  amounts: ClosingLine[];
  total: number;
  cash_sales: number;
  change_given: number;
  cash_counted: number | null;
  difference: number | null;
  note: string | null;
  closed_at: string;
  closed_by_name?: string;
  status: "aguardando" | "aceito" | "contestado";
  answer_note: string | null;
};
export type RegisterPerson = { booking_id: string; name: string; role_label: string; checked_in_at: string | null; day_no: number; change?: number };
export type JobRegister = { methods: string[]; can_close: boolean; can_type?: boolean; roles: string[]; people: RegisterPerson[]; closings: Closing[] };

const CASH = ["dinheiro", "especie", "em especie", "dinheiro em especie"];
const plain = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").trim().toLowerCase();

export function isCash(method: string): boolean {
  return CASH.includes(plain(method));
}

/** "1.234,56" / "1234.5" / "" → number (empty = 0). */
export function parseMoney(raw: string): number {
  const t = raw.replace(/[^\d,.-]/g, "");
  if (!t) return 0;
  const n = t.includes(",") ? Number(t.replace(/\./g, "").replace(",", ".")) : Number(t);
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : NaN;
}

export function money(n: number | null | undefined): string {
  return `R$ ${Number(n ?? 0).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

/** Totals while typing: sum, cash sold, cash expected in the drawer (change handed over + cash sold), difference. */
export function closingTotals(methods: string[], typed: Record<string, string>, change: number, counted: string) {
  let total = 0;
  let cash = 0;
  let invalid = false;
  for (const m of methods) {
    const v = parseMoney(typed[m] ?? "");
    if (Number.isNaN(v) || v < 0) { invalid = true; continue; }
    total += v;
    if (isCash(m)) cash += v;
  }
  const expected = Math.round((change + cash) * 100) / 100;
  const c = counted.trim() ? parseMoney(counted) : null;
  const difference = c === null || Number.isNaN(c) ? null : Math.round((c - expected) * 100) / 100;
  return { total: Math.round(total * 100) / 100, cash, expected, difference, invalid: invalid || (c !== null && Number.isNaN(c)) };
}

export function differenceText(d: number | null): { text: string; tone: "ok" | "bad" | "info" } | null {
  if (d === null) return null;
  if (Math.abs(d) < 0.005) return { text: "Dinheiro confere", tone: "ok" };
  return d < 0 ? { text: `Faltou ${money(-d)} no dinheiro`, tone: "bad" } : { text: `Sobrou ${money(d)} no dinheiro`, tone: "info" };
}

export const CLOSING_STATUS: Record<Closing["status"], { label: string; tone: "ok" | "bad" | "info" }> = {
  aguardando: { label: "Aguardando o aceite", tone: "info" },
  aceito: { label: "Aceito pelo profissional", tone: "ok" },
  contestado: { label: "Contestado", tone: "bad" },
};

/** Sum of every closing by payment method, in the event's order (job page). */
export function totalsByMethod(methods: string[], closings: Closing[]): ClosingLine[] {
  const acc = new Map<string, number>(methods.map((m) => [m, 0]));
  for (const c of closings) {
    if (c.status === "contestado") continue;
    for (const l of c.amounts) acc.set(l.method, (acc.get(l.method) ?? 0) + Number(l.amount));
  }
  return [...acc].map(([method, amount]) => ({ method, amount: Math.round(amount * 100) / 100 }));
}

/** Methods typed in the editor: trimmed, no repeats (case/accents ignored), 1 to 10. */
export function cleanMethods(list: string[]): string[] {
  const out: string[] = [];
  for (const raw of list) {
    const m = raw.trim();
    if (m && !out.some((o) => plain(o) === plain(m))) out.push(m);
  }
  return out.slice(0, 10);
}
