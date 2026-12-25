// Payments page: which group each event goes in (tested in payment-overview.test.ts).

export type EventPay = {
  job_id: string; title: string; starts_at: string; ends_at: string; payer: string;
  hired: number; entered: number; paid: number; to_pay: number; to_pay_amount: number; open_disputes: number; deposit_open: boolean;
  /** The job was closed (Encerrar, cancelled or 3 h after the end): with nothing open it is done, whatever its date. */
  closed?: boolean;
  /** Paid so far in this event (daily pay + bonuses), from company_paid_by_job (0264). */
  paid_amount?: number;
};
export type PayGroup = "pendente" | "proximo" | "concluido";

export function payGroup(e: EventPay, now = new Date()): PayGroup {
  if (e.to_pay > 0 || e.open_disputes > 0 || e.deposit_open) return "pendente";
  if (!e.closed && new Date(e.ends_at).getTime() > now.getTime()) return "proximo";
  return "concluido";
}

/** Short line under each event: what is open, or that it is done. */
export function payLine(e: EventPay, group: PayGroup) {
  if (group === "pendente") {
    const parts = [
      e.to_pay ? `${e.to_pay} a pagar` : null,
      e.open_disputes ? `${e.open_disputes} "não recebi"` : null,
      e.deposit_open ? "depósito para a GiraJob" : null,
    ].filter(Boolean);
    return parts.join(" · ");
  }
  if (group === "proximo") return e.entered ? `${e.entered} já entraram` : `${e.hired} contratados`;
  if (endedEarly(e)) return "Encerrado antes da data · ninguém para pagar";
  return e.paid ? `${e.paid} ${e.paid === 1 ? "pago" : "pagos"} · tudo certo` : "Ninguém para pagar";
}

/** Closed before it happened (Encerrar or cancelled): not "concluído com tudo pago". */
export function endedEarly(e: Pick<EventPay, "closed" | "starts_at" | "entered">, now = new Date()) {
  return !!e.closed && new Date(e.starts_at).getTime() > now.getTime() && !e.entered;
}

const TZ = "America/Sao_Paulo";
const monthKey = (iso: string) => new Date(iso).toLocaleDateString("en-CA", { timeZone: TZ }).slice(0, 7);
const monthName = (iso: string) => {
  const m = new Date(iso).toLocaleDateString("pt-BR", { month: "long", year: "numeric", timeZone: TZ });
  return m[0]!.toUpperCase() + m.slice(1);
};

/** Finished events by month (newest first) with the month's totals: events, people paid, amount paid. */
export function doneByMonth(list: EventPay[]) {
  const out: { key: string; label: string; events: EventPay[]; people: number; amount: number }[] = [];
  for (const e of [...list].sort((a, b) => b.starts_at.localeCompare(a.starts_at))) {
    const key = monthKey(e.starts_at);
    let g = out.find((x) => x.key === key);
    if (!g) { g = { key, label: monthName(e.starts_at), events: [], people: 0, amount: 0 }; out.push(g); }
    g.events.push(e);
    g.people += e.paid;
    g.amount += Number(e.paid_amount ?? 0);
  }
  return out;
}

const fold = (t: string) => t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
export const matchesEvent = (e: Pick<EventPay, "title">, q: string) => !q.trim() || fold(e.title).includes(fold(q.trim()));

/** Groups in display order; pending events by date (oldest debt first), the others newest first. */
export function groupEvents(list: EventPay[], now = new Date()) {
  const out: Record<PayGroup, EventPay[]> = { pendente: [], proximo: [], concluido: [] };
  for (const e of list) out[payGroup(e, now)].push(e);
  out.pendente.sort((a, b) => a.starts_at.localeCompare(b.starts_at));
  out.proximo.sort((a, b) => a.starts_at.localeCompare(b.starts_at));
  out.concluido.sort((a, b) => b.starts_at.localeCompare(a.starts_at));
  return out;
}

/** The event the page opens on: the oldest pending, else the next upcoming, else the latest finished. */
export function firstEvent(g: ReturnType<typeof groupEvents>) {
  return g.pendente[0]?.job_id ?? g.proximo[0]?.job_id ?? g.concluido[0]?.job_id ?? null;
}
