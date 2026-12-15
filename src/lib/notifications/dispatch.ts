import { whatsappNumber, whatsappTemplateFor } from "./kinds";
import { notificationLink } from "./delivery-request";
import { emailContent, validEmail } from "./email";

export type Notice = {
  id: string; user_id: string; title: string; body: string | null; link: string | null;
  kind: string | null; urgent: boolean; data: Record<string, unknown>; email?: boolean;
};
export type Subscription = { id: string; endpoint: string; p256dh: string; auth: string };
export type Delivery = {
  notification_id: string; channel: "push" | "whatsapp" | "email"; status: "enviado" | "falhou" | "sem_inscricao";
  error?: string | null; provider_message_id?: string | null; provider_status?: string | null;
};
export type PushPayload = { id: string; title: string; body: string; link: string; urgent: boolean };

export type DispatchDeps = {
  prefs(userId: string, kind: string | null): Promise<{ push: boolean; whatsapp: boolean }>;
  recipient(userId: string): Promise<{ name: string | null; phone: string | null; whatsappOptIn: boolean }>;
  subscriptions(userId: string): Promise<Subscription[]>;
  removeSubscription(id: string): Promise<void>;
  sendPush(sub: Subscription, payload: PushPayload): Promise<{ status: number }>;
  /** null while WhatsApp is not connected. */
  whatsapp: null | { send(to: string, template: string, params: string[]): Promise<{ messageId: string }> };
  record(row: Delivery): Promise<void>;
  appUrl: string;
  /** Address and choice for the important notices by e-mail. Absent in old callers: no e-mail. */
  emailRecipient?(userId: string): Promise<{ email: string | null; name: string | null; on: boolean }>;
  /** null while the e-mail service is not configured. */
  email?: null | { send(to: string, subject: string, html: string, text: string): Promise<{ id: string }> };
};

const text = (e: unknown) => (e instanceof Error ? e.message : String(e)).slice(0, 500);
const str = (v: unknown, fallback: string) => (typeof v === "string" && v.trim() ? v : fallback);

async function push(n: Notice, deps: DispatchDeps): Promise<Delivery | null> {
  const base = { notification_id: n.id, channel: "push" as const };
  const subs = await deps.subscriptions(n.user_id);
  if (!subs.length) return { ...base, status: "sem_inscricao" };
  const payload: PushPayload = { id: n.id, title: n.title, body: n.body ?? "", link: notificationLink(n.link, deps.appUrl), urgent: n.urgent };
  let sent = 0;
  const errors: string[] = [];
  // Server runtime allows 6 outbound requests at a time.
  for (let i = 0; i < subs.length; i += 5) {
    await Promise.all(subs.slice(i, i + 5).map(async (sub) => {
      try {
        const { status } = await deps.sendPush(sub, payload);
        if (status >= 200 && status < 300) { sent += 1; return; }
        if (status === 404 || status === 410) {
          await deps.removeSubscription(sub.id);
          errors.push(`${status} inscrição expirada`);
        } else errors.push(`resposta ${status}`);
      } catch (e) { errors.push(text(e)); }
    }));
  }
  return sent > 0 ? { ...base, status: "enviado" } : { ...base, status: "falhou", error: errors.join("; ").slice(0, 500) };
}

async function whatsapp(n: Notice, deps: DispatchDeps): Promise<Delivery | null> {
  const template = whatsappTemplateFor(n.kind, n.urgent);
  if (!template) return null;
  const base = { notification_id: n.id, channel: "whatsapp" as const };
  const who = await deps.recipient(n.user_id);
  if (!who.whatsappOptIn) return null; // no consent: push only
  if (!deps.whatsapp) return { ...base, status: "sem_inscricao", error: "WhatsApp ainda não conectado" };
  const to = whatsappNumber(who.phone);
  if (!to) return { ...base, status: "sem_inscricao", error: "Sem número de WhatsApp válido" };
  const link = notificationLink(n.link, deps.appUrl);
  const params = [
    str(who.name?.split(" ")[0], "Olá"), str(n.data["cargo"], n.title), str(n.data["evento"], n.body ?? n.title),
    str(n.data["data"], "-"), link,
  ];
  const { messageId } = await deps.whatsapp.send(to, template, params);
  return { ...base, status: "enviado", provider_message_id: messageId, provider_status: "accepted" };
}

async function email(n: Notice, deps: DispatchDeps): Promise<Delivery | null> {
  if (!n.email || !deps.emailRecipient) return null;
  const base = { notification_id: n.id, channel: "email" as const };
  const who = await deps.emailRecipient(n.user_id);
  if (!who.on) return null;
  if (!deps.email) return { ...base, status: "sem_inscricao", error: "E-mail ainda não configurado" };
  if (!validEmail(who.email)) return { ...base, status: "sem_inscricao", error: "Sem e-mail válido" };
  const c = emailContent(n, notificationLink(n.link, deps.appUrl), who.name);
  const { id } = await deps.email.send(who.email!, c.subject, c.html, c.text);
  return { ...base, status: "enviado", provider_message_id: id, provider_status: "accepted" };
}

/** Delivers one notice to every allowed channel. A failure in one channel never blocks the other. */
export async function dispatchNotice(n: Notice, deps: DispatchDeps): Promise<Delivery[]> {
  const out: Delivery[] = [];
  let prefs = { push: true, whatsapp: true };
  try { prefs = await deps.prefs(n.user_id, n.kind); } catch { /* defaults: everything on */ }
  const run = async (channel: Delivery["channel"], on: boolean, fn: () => Promise<Delivery | null>) => {
    if (!on) return;
    let row: Delivery | null;
    try { row = await fn(); } catch (e) { row = { notification_id: n.id, channel, status: "falhou", error: text(e) }; }
    if (!row) return;
    out.push(row);
    try { await deps.record(row); } catch (e) { console.error("notification delivery not recorded", text(e)); }
  };
  await run("push", prefs.push, () => push(n, deps));
  await run("whatsapp", prefs.whatsapp, () => whatsapp(n, deps));
  await run("email", true, () => email(n, deps));
  return out;
}
