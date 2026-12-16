// "Instalar no celular": Android/Chrome gives an install prompt event; iPhone needs Share › Add to Home Screen.
import { useEffect, useState } from "react";

type PromptEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: "accepted" | "dismissed" }> };
let deferred: PromptEvent | null = null;
const listeners = new Set<() => void>();

/** Called once from the root: the browser fires the event early, before any screen asks for it. */
export function captureInstallPrompt() {
  if (typeof window === "undefined") return;
  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    deferred = e as PromptEvent;
    listeners.forEach((l) => l());
  });
  window.addEventListener("appinstalled", () => { deferred = null; listeners.forEach((l) => l()); });
}

export type InstallWay = "installed" | "android" | "ios" | "none";

export function installWayFor(env: { standalone: boolean; ios: boolean; hasPrompt: boolean }): InstallWay {
  if (env.standalone) return "installed";
  if (env.hasPrompt) return "android";
  if (env.ios) return "ios";
  return "none";
}

function readEnv() {
  const nav = navigator as Navigator & { standalone?: boolean };
  const ios = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  const standalone = window.matchMedia("(display-mode: standalone)").matches || !!nav.standalone
    || document.referrer.startsWith("android-app://");
  return { standalone, ios, hasPrompt: !!deferred };
}

export function useInstall() {
  const [way, setWay] = useState<InstallWay>("none");
  useEffect(() => {
    const update = () => setWay(installWayFor(readEnv()));
    update();
    listeners.add(update);
    return () => { listeners.delete(update); };
  }, []);
  async function install() {
    if (!deferred) return false;
    await deferred.prompt();
    const { outcome } = await deferred.userChoice;
    deferred = null;
    listeners.forEach((l) => l());
    return outcome === "accepted";
  }
  return { way, install };
}

/** True on iPhone/iPad (also iPad with desktop user agent). */
export function isIOSDevice(): boolean {
  if (typeof navigator === "undefined") return false;
  return /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
}
