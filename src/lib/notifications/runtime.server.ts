import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { dispatchNotice, type DispatchDeps, type Notice } from "./dispatch";
import { sendWebPush, vapidKeys } from "./webpush.server";
import { NOTIFICATION_APP_URL } from "./delivery-request";
import { EMAIL_FROM_DEFAULT } from "./email";

const GATEWAY_URL = "https://connector-gateway.lovable.dev/whatsapp";
// Account events after which Meta no longer lets this connection send.
const WHATSAPP_STOPPED = ["PARTNER_REMOVED", "PARTNER_APP_UNINSTALLED", "ACCOUNT_OFFBOARDED", "ACCOUNT_DELETED"];

async function whatsappSender(): Promise<DispatchDeps["whatsapp"]> {
  const lovableKey = process.env["LOVABLE_API_KEY"];
  const connectionKey = process.env["WHATSAPP_API_KEY"];
  if (!lovableKey || !connectionKey) return null;
  const { data: state } = await supabaseAdmin.from("platform_settings").select("value").eq("key", "whatsapp_account_state").maybeSingle();
  const v = (state?.value ?? {}) as { event?: string; ban?: string };
  const stopped = !!v.event && (WHATSAPP_STOPPED.includes(v.event) || (v.event === "DISABLED_UPDATE" && v.ban === "DISABLE"));
  return {
    async send(to, template, params) {
      if (stopped) throw new Error("Conta do WhatsApp desconectada. Reconecte em Conectores > WhatsApp.");
      const response = await fetch(`${GATEWAY_URL}/messages`, {
        method: "POST",
        headers: { Authorization: `Bearer ${lovableKey}`, "X-Connection-Api-Key": connectionKey, "Content-Type": "application/json" },
        body: JSON.stringify({
          messaging_product: "whatsapp", to, type: "template",
          template: { name: template, language: { code: "pt_BR" }, components: [{ type: "body", parameters: params.map((text) => ({ type: "text", text })) }] },
        }),
        signal: AbortSignal.timeout(10000),
      });
      const body = await response.text();
      if (!response.ok) {
        console.error(`WhatsApp send failed [${response.status}]: ${body}`);
        throw new Error(`WhatsApp [${response.status}]: ${body.slice(0, 400)}`);
      }
      const messageId = (JSON.parse(body) as { messages?: { id?: string }[] }).messages?.[0]?.id;
      if (!messageId) throw new Error(`WhatsApp sem código da mensagem: ${body.slice(0, 300)}`);
      return { messageId };
    },
  };
}

function emailSender(): NonNullable<DispatchDeps["email"]> | null {
  const key = process.env["RESEND_API_KEY"];
  if (!key) return null;
  const from = process.env["EMAIL_FROM"] || EMAIL_FROM_DEFAULT;
  return {
    async send(to, subject, html, text) {
      const response = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
        body: JSON.stringify({ from, to: [to], subject, html, text }),
        signal: AbortSignal.timeout(10000),
      });
      const body = await response.text();
      if (!response.ok) throw new Error(`E-mail [${response.status}]: ${body.slice(0, 300)}`);
      const id = (JSON.parse(body) as { id?: string }).id;
      return { id: id ?? "" };
    },
  };
}

export async function buildDeps(appUrl: string): Promise<DispatchDeps> {
  const seed = process.env["VAPID_PRIVATE_KEY"];
  const keys = seed ? await vapidKeys(seed) : null;
  return {
    appUrl,
    whatsapp: await whatsappSender(),
    email: emailSender(),
    async emailRecipient(userId) {
      const [{ data: prof }, { data: user }] = await Promise.all([
        supabaseAdmin.from("profiles").select("full_name, email_notices").eq("id", userId).maybeSingle(),
        supabaseAdmin.auth.admin.getUserById(userId),
      ]);
      const p = prof as { full_name?: string | null; email_notices?: boolean | null } | null;
      return { email: user?.user?.email ?? null, name: p?.full_name ?? null, on: p?.email_notices !== false };
    },
    async prefs(userId, kind) {
      if (!kind) return { push: true, whatsapp: true };
      const { data } = await supabaseAdmin.from("notification_preferences").select("push, whatsapp").eq("user_id", userId).eq("kind", kind).maybeSingle();
      return data ?? { push: true, whatsapp: true };
    },
    async recipient(userId) {
      const { data, error } = await supabaseAdmin.from("profiles").select("full_name, phone, whatsapp_opt_in").eq("id", userId).maybeSingle();
      if (error) throw new Error(error.message);
      return { name: data?.full_name ?? null, phone: data?.phone ?? null, whatsappOptIn: !!data?.whatsapp_opt_in };
    },
    async subscriptions(userId) {
      const { data, error } = await supabaseAdmin.from("push_subscriptions").select("id, endpoint, p256dh, auth").eq("user_id", userId).limit(20);
      if (error) throw new Error(error.message);
      return data;
    },
    async removeSubscription(id) {
      await supabaseAdmin.from("push_subscriptions").delete().eq("id", id);
    },
    async sendPush(sub, payload) {
      if (!keys) throw new Error("Chave de avisos não configurada");
      return sendWebPush(sub, payload, keys, appUrl, payload.urgent);
    },
    async record(row) {
      const { error } = await supabaseAdmin.from("notification_deliveries").insert(row);
      if (error) throw new Error(error.message);
      // A delivery receipt can arrive before the message id is saved: apply any that were waiting.
      if (row.provider_message_id) await supabaseAdmin.rpc("process_whatsapp_events", { _limit: 20 });
    },
  };
}

/** Marks the notice as taken (only once, even with repeated calls) and delivers it. */
async function claimAndSend(id: string, deps: DispatchDeps) {
  const { data, error } = await supabaseAdmin.from("notifications").update({ dispatched_at: new Date().toISOString() })
    .eq("id", id).is("dispatched_at", null)// "email" (0187) is read untyped until types.ts is regenerated.
    .select(("id, user_id, title, body, link, kind, urgent, data, email" as unknown) as "id, user_id, title, body, link, kind, urgent, data").maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) return false;
  await dispatchNotice({ ...data, data: (data.data ?? {}) as Notice["data"], email: (data as { email?: boolean }).email === true }, deps);
  return true;
}

export async function sendNotification(id: string, token: string): Promise<boolean> {
  const { data: authorized, error } = await supabaseAdmin.rpc("verify_notification_delivery", { _id: id, _token: token });
  if (error) throw new Error("Notification authorization failed");
  if (!authorized) return false;
  const deps = await buildDeps(NOTIFICATION_APP_URL);
  // Replays never send again or drain the pending queue.
  if (!await claimAndSend(id, deps)) return true;
  // Catch up on notices whose call never arrived (app was being updated, network failure).
  const { data: late } = await supabaseAdmin.from("notifications").select("id").is("dispatched_at", null)
    .lt("created_at", new Date(Date.now() - 60_000).toISOString()).gt("created_at", new Date(Date.now() - 6 * 3600_000).toISOString())
    .order("created_at").limit(3);
  for (const row of late ?? []) await claimAndSend(row.id, deps).catch((e) => console.error("late notice failed", e));
  return true;
}
