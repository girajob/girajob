import { createServerFn } from "@tanstack/react-start";

/** Public half of the push key; the browser needs it to subscribe. */
export const getPushPublicKey = createServerFn({ method: "GET" }).handler(async () => {
  const seed = process.env["VAPID_PRIVATE_KEY"];
  if (!seed) return { key: null as string | null };
  const { vapidKeys } = await import("./webpush.server");
  return { key: (await vapidKeys(seed)).publicKey as string | null };
});
