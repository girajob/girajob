// Payments page: which group each event goes in (tested in payment-overview.test.ts).

export type EventPay = {
  job_id: string; title: string; starts_at: string; ends_at: string; payer: string;
  hired: number; entered: number; paid: number; to_pay: number; to_pay_amount: number; open_disputes: number; deposit_open: boolean;
  /** The job was closed (Encerrar, cancelled or 3 h after the end): with nothing open it is done, whatever its date. */
  closed?: boolean;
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
  return e.paid ? `${e.paid} ${e.paid === 1 ? "pago" : "pagos"} · tudo certo` : "Ninguém para pagar";
}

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
