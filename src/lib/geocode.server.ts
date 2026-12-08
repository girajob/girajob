// Address search (MapTiler) and the short-lived token that lets a signed-in browser load map images
// through /api/tiles without ever receiving the MapTiler key.
import type { Pos } from "@/lib/geo";

export type AddressInput = { cep?: string | undefined; address?: string | undefined; city: string; state: string };
export type GeocodeResult = ({ ok: true } & Pos) | { ok: false; reason: "no_key" | "not_found" | "failed" };

export async function geocode(input: AddressInput, key: string | undefined, fetchImpl: typeof fetch = fetch): Promise<GeocodeResult> {
  if (!key) return { ok: false, reason: "no_key" };
  const query = [input.address, input.city, input.state, input.cep].map((p) => p?.trim()).filter(Boolean).join(", ");
  if (!query) return { ok: false, reason: "not_found" };
  try {
    const res = await fetchImpl(
      `https://api.maptiler.com/geocoding/${encodeURIComponent(query)}.json?key=${encodeURIComponent(key)}&country=br&limit=1&language=pt`,
    );
    if (!res.ok) { console.error("geocode failed with status", res.status); return { ok: false, reason: "failed" }; }
    const data = (await res.json()) as { features?: { center?: [number, number] }[] };
    const center = data.features?.[0]?.center;
    if (!center || !Number.isFinite(center[0]) || !Number.isFinite(center[1])) return { ok: false, reason: "not_found" };
    return { ok: true, lat: center[1], lng: center[0] };
  } catch {
    console.error("geocode request failed");
    return { ok: false, reason: "failed" };
  }
}

const enc = new TextEncoder();
async function sign(message: string, secret: string) {
  const k = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = new Uint8Array(await crypto.subtle.sign("HMAC", k, enc.encode(message)));
  return [...sig].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export const TILE_TOKEN_TTL_MS = 12 * 60 * 60 * 1000;
export async function makeTileToken(secret: string, now = Date.now()) {
  const exp = now + TILE_TOKEN_TTL_MS;
  return `${exp}.${await sign(`tiles:${exp}`, secret)}`;
}
export async function verifyTileToken(token: string | null, secret: string, now = Date.now()) {
  const [exp, sig] = (token ?? "").split(".");
  if (!exp || !sig || !/^\d+$/.test(exp) || Number(exp) < now) return false;
  const expected = await sign(`tiles:${exp}`, secret);
  if (expected.length !== sig.length) return false;
  let diff = 0;
  for (let i = 0; i < expected.length; i++) diff |= expected.charCodeAt(i) ^ sig.charCodeAt(i);
  return diff === 0;
}
