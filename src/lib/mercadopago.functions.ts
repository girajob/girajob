import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { mpMode, pixOrderBody, readBrCode, readOrder, type MpOrder } from "./mercadopago";

// Pix paid TO GiraJob through Mercado Pago. The amount always comes from the database (RPC run as the signed-in person),
// the token never leaves the server, and "paid" is only ever decided by reading the order back from Mercado Pago.
const API = "https://api.mercadopago.com";

export type PixCharge =
  | { ok: true; id: string; amount: number; description: string; qrCode: string | null; qrBase64: string | null; ticketUrl: string | null; expiresAt: string | null; test: boolean }
  | { ok: false; reason: "nao_configurado" | "erro"; message: string };

type Started = { id: string; reuse: boolean; amount: number; description: string; email: string | null; qr_code?: string; qr_base64?: string; ticket_url?: string; expires_at?: string };

async function mpFetch(path: string, init: RequestInit & { idempotency?: string } = {}) {
  const token = process.env["MERCADOPAGO_ACCESS_TOKEN"];
  if (!token) throw new Error("nao_configurado");
  const res = await fetch(`${API}${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
      ...(init.idempotency ? { "X-Idempotency-Key": init.idempotency } : {}),
    },
  });
  const text = await res.text();
  let body: unknown = null;
  try { body = text ? JSON.parse(text) : null; } catch { body = text; }
  if (!res.ok) {
    console.error("mercadopago", path, res.status, typeof body === "string" ? body.slice(0, 300) : JSON.stringify(body).slice(0, 300));
    throw new Error(`Mercado Pago respondeu ${res.status}`);
  }
  return body as MpOrder;
}

/** Updates GiraJob from an order read back from Mercado Pago. Returns the charge status. */
export async function syncOrder(orderId: string) {
  const order = readOrder(await mpFetch(`/v1/orders/${encodeURIComponent(orderId)}`));
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { data, error } = await supabaseAdmin.rpc("mp_order_update", {
    _order: orderId, _mp_status: order.status, _paid: order.paid, _paid_amount: order.paidAmount, _closed: order.closed,
  });
  if (error) throw new Error(error.message);
  return data as string;
}

async function createPix(started: Started, name: string | null): Promise<PixCharge> {
  const mode = mpMode(process.env["MERCADOPAGO_MODE"]);
  const base = { id: started.id, amount: Number(started.amount), description: started.description, test: mode === "teste" };
  // A code made while the server still had a test account (receiver "TESTUSER…") is never shown again in production.
  const staleTest = mode === "producao" && /^TESTUSER/i.test(readBrCode(started.qr_code).name ?? "");
  if (started.reuse && started.qr_code && !staleTest) {
    return { ok: true, ...base, qrCode: started.qr_code, qrBase64: started.qr_base64 ?? null, ticketUrl: started.ticket_url ?? null, expiresAt: started.expires_at ?? null };
  }
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  try {
    const order = readOrder(await mpFetch("/v1/orders", {
      method: "POST",
      idempotency: staleTest ? `${started.id}-producao` : started.id,
      body: JSON.stringify(pixOrderBody({ reference: started.id, amount: Number(started.amount), description: started.description, email: started.email, name, mode })),
    }));
    if (!order.id || !order.qrCode) throw new Error("Pedido sem Pix");
    await supabaseAdmin.rpc("mp_charge_created", {
      _id: started.id, _order: order.id, _mp_status: order.status, _qr: order.qrCode, _qr64: order.qrBase64 ?? "", _ticket: order.ticketUrl ?? "",
      _expires: order.expiresAt ?? new Date(Date.now() + 86_400_000).toISOString(),
    });
    return { ok: true, ...base, qrCode: order.qrCode, qrBase64: order.qrBase64, ticketUrl: order.ticketUrl, expiresAt: order.expiresAt };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    await supabaseAdmin.rpc("mp_charge_failed", { _id: started.id, _error: msg });
    if (msg === "nao_configurado") return { ok: false, reason: "nao_configurado", message: "O pagamento por Pix automático ainda não está ligado." };
    return { ok: false, reason: "erro", message: "Não foi possível gerar o Pix agora. Tente de novo em instantes." };
  }
}

/** Professional: Pix for all open usage fees. */
export const startProFeePix = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<PixCharge> => {
    if (!process.env["MERCADOPAGO_ACCESS_TOKEN"]) return { ok: false, reason: "nao_configurado", message: "O pagamento por Pix automático ainda não está ligado." };
    const { data, error } = await context.supabase.rpc("mp_start_pro_fee_charge");
    if (error) return { ok: false, reason: "erro", message: error.message };
    return createPix(data as unknown as Started, (await context.supabase.from("profiles").select("full_name").eq("id", context.userId).maybeSingle()).data?.full_name ?? null);
  });

/** Company: Pix for one GiraJob charge (plan, extra events, single job, event deposit). */
export const startCompanyPix = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ payment: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }): Promise<PixCharge> => {
    if (!process.env["MERCADOPAGO_ACCESS_TOKEN"]) return { ok: false, reason: "nao_configurado", message: "O pagamento por Pix automático ainda não está ligado." };
    const res = await context.supabase.rpc("mp_start_company_charge", { _payment: data.payment });
    if (res.error) return { ok: false, reason: "erro", message: res.error.message };
    return createPix(res.data as unknown as Started, (await context.supabase.from("profiles").select("full_name").eq("id", context.userId).maybeSingle()).data?.full_name ?? null);
  });

/** Whether a Pix was paid (asks Mercado Pago when still open; the webhook does the same without anyone waiting). */
export const checkPix = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ id: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    const { data: mine, error } = await context.supabase.rpc("mp_my_charge", { _id: data.id });
    const c = mine as unknown as { status: string; mp_order_id: string | null } | null;
    if (error || !c) return { status: "desconhecido" };
    if (c.status === "pago" || !c.mp_order_id || !["aguardando", "substituido"].includes(c.status)) return { status: c.status };
    try {
      const s = await syncOrder(c.mp_order_id);
      return { status: s === "valor_menor" ? "aguardando" : s };
    } catch {
      return { status: c.status };
    }
  });

/** Admin: what the server sees of the Mercado Pago settings (never the token itself). */
export const mpDiagnostics = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { data: isAdmin } = await context.supabase.rpc("has_role", { _user_id: context.userId, _role: "admin" });
    if (!isAdmin) throw new Error("Sem permissão");
    const rawMode = process.env["MERCADOPAGO_MODE"];
    const token = process.env["MERCADOPAGO_ACCESS_TOKEN"] ?? "";
    // Names of other settings that look like the mode, to catch a typo in the secret's name (names only, never values).
    const lookalikes = Object.keys(process.env).filter((k) => /MERCADO|_MODE$|^MODE$|MP_/i.test(k) && k !== "MERCADOPAGO_MODE" && k !== "MERCADOPAGO_ACCESS_TOKEN");
    let account: { testUser: boolean; site: string | null } | null = null;
    let accountError: string | null = null;
    if (token) {
      try {
        const res = await fetch(`${API}/users/me`, { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(8000) });
        const me = (await res.json()) as { nickname?: string; site_id?: string; tags?: string[] };
        if (!res.ok) accountError = `Mercado Pago respondeu ${res.status}`;
        else account = { testUser: /^TEST/i.test(me.nickname ?? "") || (me.tags ?? []).includes("test_user"), site: me.site_id ?? null };
      } catch (e) { accountError = e instanceof Error ? e.message : String(e); }
    }
    // The last Pix code made, read back (who receives it, from which environment) and its order status at Mercado Pago.
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: lastRow } = await supabaseAdmin.from("mp_charges").select("created_at, status, mp_order_id, mp_status, qr_code, ticket_url, amount, error")
      .order("created_at", { ascending: false }).limit(1).maybeSingle();
    const last = lastRow ? {
      at: lastRow.created_at, status: lastRow.status, mpStatus: lastRow.mp_status, amount: Number(lastRow.amount), error: lastRow.error,
      code: readBrCode(lastRow.qr_code), ticketHost: lastRow.ticket_url ? new URL(lastRow.ticket_url).host : null,
      sandbox: /sandbox|test/i.test(`${lastRow.ticket_url ?? ""} ${lastRow.qr_code ?? ""}`),
    } : null;
    return {
      last,
      modeSet: rawMode !== undefined,
      modeValue: rawMode === undefined ? null : rawMode.slice(0, 20),
      mode: mpMode(rawMode),
      tokenSet: !!token,
      tokenKind: token.startsWith("TEST-") ? "TEST" : token.startsWith("APP_USR-") ? "APP_USR" : token ? "outro" : null,
      account, accountError, lookalikes,
    };
  });
