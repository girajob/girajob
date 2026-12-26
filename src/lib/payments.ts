export type PayRow = {
  booking_id: string; name: string; role_label: string | null;
  entry_at: string | null; exit_at: string | null; gross: number;
  payment_id: string | null; status: string; paid_at: string | null; paid_method: string | null;
  can_undo: boolean | null; not_received_at: string | null; not_received_note: string | null;
  pix_key: string | null; pix_key_type: string | null; city: string | null;
  /** Left before the end without pay (0126): kept as history, never to pay. */
  no_pay?: boolean | null; exit_outcome?: string | null; exit_note?: string | null;
  /** 0270: not payable yet because the exit is missing (by the company's rule); auto_exit = exit put by the system. */
  exit_pending?: boolean | null; auto_exit?: boolean | null;
};
export type PayBoard = { payer: "company" | "girajob"; fee_total: number; rows: PayRow[] };
export type PayFilter = "todos" | "a_pagar" | "pagos" | "sem_entrada";
export type PayMethod = "pix" | "dinheiro" | "outro";

export const METHOD_LABEL: Record<string, string> = { pix: "Pix", dinheiro: "Dinheiro no evento", outro: "Outro", girajob: "GiraJob" };
export const PIX_TYPE_LABEL: Record<string, string> = { cpf: "CPF", cnpj: "CNPJ", email: "e-mail", phone: "celular", random: "aleatória" };

export const isPaid = (r: Pick<PayRow, "status">) => r.status === "paid";

export const isNoPay = (r: Pick<PayRow, "no_pay">) => !!r.no_pay;
/** Never entered and no payment line yet (a no-show): not owed unless the company chooses to pay ("Sem entrada"). */
export const isNoEntryUnpaid = (r: Pick<PayRow, "entry_at" | "payment_id" | "status">) => !r.entry_at && !r.payment_id && r.status !== "paid";

/**
 * Still working (0263): entered, no exit and the event has not ended. No payment line yet: it is created
 * when the exit is registered or when the event ends, so whoever leaves on an emergency is never "a pagar".
 */
export const isWorking = (r: Pick<PayRow, "entry_at" | "exit_at" | "payment_id" | "status" | "exit_pending">, ended: boolean) =>
  r.exit_pending != null
    ? !!r.exit_pending && !r.payment_id && r.status !== "paid"
    : !ended && !!r.entry_at && !r.exit_at && !r.payment_id && r.status !== "paid";

export function payTotals(rows: PayRow[], ended = true) {
  rows = rows.filter((r) => !isNoPay(r) && !isNoEntryUnpaid(r) && !isWorking(r, ended));
  const total = rows.reduce((s, r) => s + Number(r.gross), 0);
  const paid = rows.filter(isPaid).reduce((s, r) => s + Number(r.gross), 0);
  return { total, paid, due: total - paid };
}

export function matchesPayFilter(r: PayRow, filter: PayFilter, ended = true) {
  if (filter === "a_pagar") return !isPaid(r) && !isNoPay(r) && !isNoEntryUnpaid(r) && !isWorking(r, ended);
  if (filter === "pagos") return isPaid(r);
  if (filter === "sem_entrada") return !r.entry_at;
  return true;
}

/** "20/12 22H10" */
export function paidStamp(at: string | Date) {
  const d = new Date(at);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${p(d.getDate())}/${p(d.getMonth() + 1)} ${p(d.getHours())}H${p(d.getMinutes())}`;
}

/** "7h13" between entry and exit; null while one of them is missing. */
export function workedHours(entry: string | null, exit: string | null) {
  if (!entry || !exit) return null;
  const minutes = Math.round((new Date(exit).getTime() - new Date(entry).getTime()) / 60_000);
  if (minutes < 0) return null;
  return `${Math.floor(minutes / 60)}h${String(minutes % 60).padStart(2, "0")}`;
}

/** What the professional reads about a job's pay. */
/** Lines of "Meus ganhos" without money to come (0200): they show what happened instead of "A receber". */
export const NO_PAY_STATUS: Record<string, string> = {
  sem_pagamento: "Sem pagamento (saiu antes do fim)",
  faltou: "Não entrou no trabalho",
  sem_entrada: "Entrada não validada na portaria",
  agendado: "Agendado",
  cancelled: "Pagamento cancelado",
  refunded: "Estornado",
};

export function proPayLabel(p: { status: string; paid_method: string | null; paid_at: string | null }) {
  if (NO_PAY_STATUS[p.status]) return NO_PAY_STATUS[p.status]!;
  if (p.status !== "paid") return "A receber";
  if (p.paid_method === "girajob") return "Pago pela GiraJob";
  const d = p.paid_at ? new Date(p.paid_at) : null;
  const day = d ? ` · ${String(d.getDate()).padStart(2, "0")}/${String(d.getMonth() + 1).padStart(2, "0")}` : "";
  const how = p.paid_method === "pix" ? " · Pix" : p.paid_method === "dinheiro" ? " · Dinheiro" : "";
  return `Pago pela empresa${how}${day}`;
}

/** "A GiraJob paga por mim" (Mercado Pago) is still being built: new jobs can't pick it. The database refuses it too (0160). */
export const GIRAJOB_PAYS_ENABLED = false;
