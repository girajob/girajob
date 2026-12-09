import { z } from "zod";

export const NOTIFICATION_APP_URL = "https://girajob.com.br";
const Body = z.object({ id: z.string().uuid(), token: z.string().uuid() }).strict();

export function notificationLink(path: string | null, appUrl: string): string {
  const base = new URL(appUrl);
  try {
    const link = new URL(path ?? "/inicio", base);
    if (link.origin === base.origin && !link.username && !link.password) return link.href;
  } catch { /* Invalid or external links go to the app home. */ }
  return new URL("/inicio", base).href;
}

export async function handleDeliveryRequest(
  request: Request,
  send: (id: string, token: string) => Promise<boolean>,
): Promise<Response> {
  const parsed = Body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return new Response("Invalid request", { status: 400 });
  if (!await send(parsed.data.id, parsed.data.token)) return new Response("Unauthorized", { status: 401 });
  return Response.json({ ok: true });
}