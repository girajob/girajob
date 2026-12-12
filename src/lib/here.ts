import { useCallback, useEffect, useState } from "react";
import type { Pos } from "@/lib/geo";

/** Where the phone is right now, kept for 2 hours in this tab, so lists show jobs near where the worker IS
 *  (traveling) and not only near the address of the sign-up. Never sent to the server. */
const KEY = "gj_here";
const MAX_AGE = 2 * 3600_000;

export function freshHere(raw: string | null, now = Date.now()): Pos | null {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as { lat?: number; lng?: number; at?: number };
    if (typeof v.lat !== "number" || typeof v.lng !== "number" || typeof v.at !== "number" || now - v.at > MAX_AGE) return null;
    return { lat: v.lat, lng: v.lng };
  } catch { return null; }
}

const read = () => { try { return freshHere(sessionStorage.getItem(KEY)); } catch { return null; } };
const save = (p: Pos) => { try { sessionStorage.setItem(KEY, JSON.stringify({ ...p, at: Date.now() })); } catch { /* private mode */ } };

export function useHere() {
  const [here, setHere] = useState<Pos | null>(() => (typeof window === "undefined" ? null : read()));
  const [state, setState] = useState<"idle" | "locating" | "denied">("idle");
  const locate = useCallback(() => {
    if (typeof navigator === "undefined" || !navigator.geolocation) { setState("denied"); return; }
    setState("locating");
    navigator.geolocation.getCurrentPosition(
      (p) => { const pos = { lat: p.coords.latitude, lng: p.coords.longitude }; save(pos); setHere(pos); setState("idle"); },
      () => setState("denied"),
      { enableHighAccuracy: false, timeout: 15_000, maximumAge: 10 * 60_000 },
    );
  }, []);
  // Already allowed before: use it silently. Never opens the permission prompt by itself.
  useEffect(() => {
    if (here || typeof navigator === "undefined" || !navigator.permissions?.query) return;
    void navigator.permissions.query({ name: "geolocation" as PermissionName }).then((s) => { if (s.state === "granted") locate(); }).catch(() => {});
  }, [here, locate]);
  return { here, locate, state };
}
