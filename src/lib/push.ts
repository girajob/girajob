import { supabase } from "@/integrations/supabase/client";

export type PushState = "unsupported" | "embedded" | "ios-install" | "prompt" | "denied" | "on";

type Env = {
  userAgent: string; platform: string; maxTouchPoints: number; standalone: boolean; embedded: boolean;
  hasPush: boolean; permission: "default" | "granted" | "denied"; subscribed: boolean;
};

/** Decides what the "Ativar avisos" card shows. iPhone only receives push from the installed app. */
export function pushStateFor(env: Env): PushState {
  const ios = /iPad|iPhone|iPod/.test(env.userAgent) || (env.platform === "MacIntel" && env.maxTouchPoints > 1);
  if (ios && !env.standalone) return "ios-install";
  if (env.embedded) return "embedded";
  if (!env.hasPush) return "unsupported";
  if (env.permission === "denied") return "denied";
  return env.permission === "granted" && env.subscribed ? "on" : "prompt";
}

const supported = () => typeof window !== "undefined" && "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
const embedded = () => { try { return window.self !== window.top; } catch { return true; } };

/** Registers the notices worker. Never asks for permission. */
export async function registerNoticesWorker() {
  if (!supported() || embedded()) return null;
  return navigator.serviceWorker.register("/sw.js");
}

async function currentSubscription() {
  const reg = await navigator.serviceWorker.getRegistration("/");
  return (await reg?.pushManager.getSubscription()) ?? null;
}

export async function readPushState(): Promise<PushState> {
  if (typeof window === "undefined") return "unsupported";
  const has = supported();
  const nav = navigator as Navigator & { standalone?: boolean };
  return pushStateFor({
    userAgent: navigator.userAgent, platform: navigator.platform, maxTouchPoints: navigator.maxTouchPoints,
    standalone: window.matchMedia("(display-mode: standalone)").matches || !!nav.standalone,
    embedded: embedded(), hasPush: has, permission: has ? Notification.permission : "default",
    subscribed: has && !embedded() ? !!(await currentSubscription().catch(() => null)) : false,
  });
}

async function save(sub: PushSubscription) {
  const j = sub.toJSON();
  if (!j.endpoint || !j.keys?.["p256dh"] || !j.keys["auth"]) throw new Error("Não foi possível ativar os avisos neste aparelho");
  const { error } = await supabase.rpc("save_push_subscription", {
    _endpoint: j.endpoint, _p256dh: j.keys["p256dh"], _auth: j.keys["auth"], _user_agent: navigator.userAgent,
  });
  if (error) throw error;
}

function keyBytes(key: string) {
  const b = key.replace(/-/g, "+").replace(/_/g, "/");
  return Uint8Array.from(atob(b + "=".repeat((4 - (b.length % 4)) % 4)), (c) => c.charCodeAt(0));
}

/** Must run from a tap: asks permission, subscribes this device and saves it for the signed-in user. */
export async function enablePush(getKey: () => Promise<{ key: string | null }>): Promise<PushState> {
  const permission = await Notification.requestPermission();
  if (permission !== "granted") return permission === "denied" ? "denied" : "prompt";
  const reg = await navigator.serviceWorker.register("/sw.js");
  await navigator.serviceWorker.ready;
  const { key } = await getKey();
  if (!key) throw new Error("Os avisos ainda não estão configurados");
  const sub = (await reg.pushManager.getSubscription())
    ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(key) as unknown as BufferSource }));
  await save(sub);
  return "on";
}

/** Keeps an already-active device tied to whoever is signed in now. */
export async function refreshPushSubscription() {
  const sub = await currentSubscription();
  if (sub) await save(sub);
}

export async function disablePush() {
  const sub = await currentSubscription();
  if (!sub) return;
  await supabase.from("push_subscriptions").delete().eq("endpoint", sub.endpoint);
  await sub.unsubscribe();
}
