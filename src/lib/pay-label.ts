import { brl } from "@/lib/format";

/** "8" / "7,5" */
export const pctText = (pct: number) => String(pct).replace(".", ",").replace(/,0+$/, "");

/**
 * How a role's pay reads to the worker. A role with no daily pay is paid by commission only:
 * show the commission, never "R$ 0,00". With daily pay the text is unchanged (commission shown apart).
 */
export function rolePay(amount: number | string | null | undefined, pct?: number | string | null) {
  const a = Number(amount ?? 0);
  const p = pct == null ? 0 : Number(pct);
  if (a > 0) return { main: brl(a), sub: "a diária", extra: p > 0 ? `+ ${pctText(p)}% das suas vendas` : null, commissionOnly: false };
  return { main: p > 0 ? `${pctText(p)}% das vendas` : "Por comissão", sub: "sem diária fixa", extra: null, commissionOnly: true };
}

/** One line for lists: "R$ 200,00", "R$ 50,00 + 8% das vendas", "8% das vendas (sem diária fixa)". */
export function payLine(amount: number | string | null | undefined, pct?: number | string | null) {
  const r = rolePay(amount, pct);
  if (r.commissionOnly) return `${r.main} (sem diária fixa)`;
  return r.extra ? `${r.main} + ${pctText(Number(pct))}% das vendas` : r.main;
}

/** Range for an event with several roles; commission-only roles don't pull the range to R$ 0. */
export function payRange(roles: { pay_amount: number | string; commission_pct?: number | string | null }[], fallback: number | string) {
  const fixed = roles.map((r) => Number(r.pay_amount)).filter((v) => v > 0);
  const commission = roles.some((r) => !(Number(r.pay_amount) > 0));
  if (!roles.length) return brl(fallback);
  if (!fixed.length) return "Por comissão";
  const lo = Math.min(...fixed), hi = Math.max(...fixed);
  const base = lo === hi ? brl(lo) : `${brl(lo)} a ${brl(hi)}`;
  return commission ? `${base} ou comissão` : base;
}
