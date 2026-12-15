// Mercado Pago (Orders API) — pure helpers, no secrets: building the Pix order, reading an order back, and checking the
// webhook signature. Used by the server functions and the webhook route; tested in mercadopago.test.ts.

export type MpMode = "teste" | "producao";
export const mpMode = (v: string | undefined): MpMode =>
  ((v ?? "").trim().toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z]/g, "") === "producao" ? "producao" : "teste");

/** Body of POST /v1/orders for one Pix payment. In test mode the payer is named APRO so the sandbox approves it. */
export function pixOrderBody(o: { reference: string; amount: number; description: string; email: string | null; name: string | null; mode: MpMode }) {
  const amount = o.amount.toFixed(2);
  return {
    type: "online",
    processing_mode: "automatic",
    external_reference: o.reference,
    total_amount: amount,
    description: o.description.slice(0, 140),
    payer: o.mode === "teste"
      ? { email: "test_payer@example.com", first_name: "APRO" }
      : { email: o.email ?? undefined, ...(o.name ? { first_name: o.name.split(" ")[0] } : {}) },
    transactions: { payments: [{ amount, payment_method: { id: "pix", type: "bank_transfer" }, expiration_time: "P1D" }] },
  };
}

type MpPayment = {
  status?: string;
  status_detail?: string;
  amount?: string | number;
  paid_amount?: string | number;
  date_of_expiration?: string;
  payment_method?: { ticket_url?: string; qr_code?: string; qr_code_base64?: string };
};
export type MpOrder = { id?: string; status?: string; status_detail?: string; total_paid_amount?: string | number; transactions?: { payments?: MpPayment[] } };

const CLOSED = new Set(["expired", "canceled", "cancelled", "failed", "refunded", "charged_back"]);

/** What matters to GiraJob in an order read back from Mercado Pago. */
export function readOrder(o: MpOrder) {
  const pays = o.transactions?.payments ?? [];
  const pay = pays[0];
  const paid = o.status === "processed" || pays.some((p) => p.status === "processed" || p.status === "approved" || p.status_detail === "accredited");
  const paidAmount = paid
    ? Number(o.total_paid_amount ?? pays.reduce((s, p) => s + Number(p.paid_amount ?? p.amount ?? 0), 0))
    : 0;
  return {
    id: o.id ?? null,
    status: [o.status, o.status_detail].filter(Boolean).join("/") || "desconhecido",
    paid,
    paidAmount: Math.round(paidAmount * 100) / 100,
    closed: !paid && CLOSED.has(o.status ?? ""),
    qrCode: pay?.payment_method?.qr_code ?? null,
    qrBase64: pay?.payment_method?.qr_code_base64 ?? null,
    ticketUrl: pay?.payment_method?.ticket_url ?? null,
    expiresAt: pay?.date_of_expiration ?? null,
  };
}

/** Parts of the x-signature header ("ts=…,v1=…"). */
export function signatureParts(header: string | null) {
  const out: { ts?: string; v1?: string } = {};
  for (const part of (header ?? "").split(",")) {
    const [k, v] = part.split("=").map((s) => s?.trim());
    if (k === "ts" && v) out.ts = v;
    if (k === "v1" && v) out.v1 = v;
  }
  return out;
}

/** Text Mercado Pago signs: id (lower case), request id and timestamp. */
export const signatureManifest = (dataId: string, requestId: string | null, ts: string) =>
  `id:${dataId.toLowerCase()};${requestId ? `request-id:${requestId};` : ""}ts:${ts};`;

/** Reads the parts of a Pix "copia e cola" (EMV BR Code) that tell who receives it and from which environment. */
export function readBrCode(code: string | null | undefined) {
  const out: { name: string | null; city: string | null; url: string | null; key: string | null; amount: string | null; valid: boolean } =
    { name: null, city: null, url: null, key: null, amount: null, valid: false };
  const s = (code ?? "").trim();
  if (!s.startsWith("000201")) return out;
  const fields = (t: string) => {
    const m = new Map<string, string>();
    let i = 0;
    while (i + 4 <= t.length) {
      const id = t.slice(i, i + 2); const len = Number(t.slice(i + 2, i + 4));
      if (!Number.isFinite(len)) break;
      m.set(id, t.slice(i + 4, i + 4 + len)); i += 4 + len;
    }
    return m;
  };
  const top = fields(s);
  const acct = fields(top.get("26") ?? "");
  out.key = acct.get("01") ?? null;
  out.url = acct.get("25") ?? null;
  out.name = top.get("59") ?? null;
  out.city = top.get("60") ?? null;
  out.amount = top.get("54") ?? null;
  out.valid = !!(out.name && (out.key || out.url));
  return out;
}
