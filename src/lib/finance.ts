/** Shapes of company_finance and the month summary shown on /contratante/financeiro. */
export type FinanceEvent = {
  job_id: string; title: string; starts_at: string; payer: "company" | "girajob" | string; finished: boolean; people: number;
  cost: number; paid: number; fee: number; deposit_id: string | null; deposit_status: string | null; deposit_total: number | null;
};
export type FinanceCharge = {
  id: string; kind: "deposito" | "taxa" | string; job_id: string | null; title: string | null; date: string | null;
  amount: number; status: string; paid_at: string | null;
};
export type FinancePlan = { id: string; plan: string; status: string; amount: number; current_period_end: string | null };
export type Finance = { events: FinanceEvent[]; charges: FinanceCharge[]; plans: FinancePlan[] };

const num = (v: unknown) => Number(v ?? 0) || 0;

/** What the company owes GiraJob itself: plan, single events and events over the plan. Team deposits stay in Pagamentos
 * and old per-person fees are not shown (companies pay no fee per person). */
export const GIRAJOB_CHARGE_KINDS = ["plano_mensal", "vaga_avulsa", "excedente"];
export const girajobCharges = (f: Pick<Finance, "charges">) => f.charges.filter((c) => GIRAJOB_CHARGE_KINDS.includes(c.kind));

export function monthSummary(f: Finance) {
  const team = f.events.reduce((s, e) => s + num(e.cost), 0);
  const paid = f.events.reduce((s, e) => s + num(e.paid), 0);
  const people = f.events.reduce((s, e) => s + num(e.people), 0);
  const own = girajobCharges(f);
  const girajobOpen = own.filter((c) => c.status !== "paid").reduce((s, c) => s + num(c.amount), 0);
  const girajobPaid = own.filter((c) => c.status === "paid").reduce((s, c) => s + num(c.amount), 0);
  return { team, paid, open: Math.max(team - paid, 0), people, events: f.events.length, girajobOpen, girajobPaid };
}

/** What is left on one event, in plain words. */
export function eventSituation(e: FinanceEvent): { label: string; tone: "ok" | "wait" | "off" } {
  const open = num(e.cost) - num(e.paid);
  if (!num(e.people)) return { label: "Sem equipe", tone: "off" };
  if (e.payer === "girajob") {
    if (e.deposit_status === "paid") return { label: "GiraJob paga a equipe", tone: "ok" };
    return { label: e.deposit_id ? "Depósito pendente" : "Falta pedir o depósito", tone: "wait" };
  }
  if (!e.finished) return { label: "Evento ainda não acabou", tone: "off" };
  return open <= 0.005 ? { label: "Equipe paga", tone: "ok" } : { label: "Falta pagar", tone: "wait" };
}

const KIND_LABEL: Record<string, string> = { deposito: "Depósito para a GiraJob pagar a equipe", taxa: "Taxa GiraJob", plano_mensal: "Mensalidade", vaga_avulsa: "Publicações avulsas", excedente: "Publicação extra", pacote_pessoas: "Pacote de pessoas", pessoas_extras: "Pessoas além do saldo" };
export const chargeLabel = (c: FinanceCharge) => KIND_LABEL[c.kind] ?? "Cobrança GiraJob";
/** The date of a team charge is the event; of a GiraJob charge, its due date. */
export const chargeDateLabel = (c: FinanceCharge) => (c.kind === "deposito" || c.kind === "taxa" ? "evento em" : "vence em");

export function monthParam(y: number, m: number) {
  return `${y}-${String(m + 1).padStart(2, "0")}-01`;
}
export function monthName(y: number, m: number) {
  const s = new Date(y, m, 1).toLocaleDateString("pt-BR", { month: "long", year: "numeric" });
  return s.charAt(0).toUpperCase() + s.slice(1);
}
