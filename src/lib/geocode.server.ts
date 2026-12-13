// Address search (MapTiler) and the short-lived token that lets a signed-in browser load map images
// through /api/tiles without ever receiving the MapTiler key.
import type { Pos } from "@/lib/geo";
import { haversineKm } from "@/lib/jobs";

export type AddressInput = { cep?: string | undefined; address?: string | undefined; city: string; state: string };
export type GeocodeResult = ({ ok: true } & Pos) | { ok: false; reason: "no_key" | "not_found" | "failed" | "other_city" };

/** An address found farther than this from its city's center is taken as a wrong match (same street name in another city). */
export const OTHER_CITY_KM = 35;

async function search(query: string, key: string, fetchImpl: typeof fetch): Promise<GeocodeResult> {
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

export async function geocode(input: AddressInput, key: string | undefined, fetchImpl: typeof fetch = fetch): Promise<GeocodeResult> {
  if (!key) return { ok: false, reason: "no_key" };
  const query = [input.address, input.city, input.state, input.cep].map((p) => p?.trim()).filter(Boolean).join(", ");
  if (!query) return { ok: false, reason: "not_found" };
  const found = await search(query, key, fetchImpl);
  if (!found.ok || !input.address?.trim()) return found;
  // The search may answer with the same street in another city: compare with the city's own center.
  const city = await search([input.city, input.state].map((p) => p.trim()).join(", "), key, fetchImpl);
  if (city.ok && haversineKm(city.lat, city.lng, found.lat, found.lng) > OTHER_CITY_KM) return { ok: false, reason: "other_city" };
  return found;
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

export type PlaceHit = { name: string; label: string; address: string; city: string; state: string; lat: number; lng: number };
type Feature = {
  text?: string; place_name?: string; place_type?: string[]; center?: [number, number]; address?: string;
  context?: { id?: string; text?: string; ref?: string; iso_3166_2?: string }[]; properties?: { iso_3166_2?: string };
};

const UF_BY_NAME: Record<string, string> = {
  acre: "AC", alagoas: "AL", amapa: "AP", amazonas: "AM", bahia: "BA", ceara: "CE", "distrito federal": "DF", "espirito santo": "ES",
  goias: "GO", maranhao: "MA", "mato grosso": "MT", "mato grosso do sul": "MS", "minas gerais": "MG", para: "PA", paraiba: "PB",
  parana: "PR", pernambuco: "PE", piaui: "PI", "rio de janeiro": "RJ", "rio grande do norte": "RN", "rio grande do sul": "RS",
  rondonia: "RO", roraima: "RR", "santa catarina": "SC", "sao paulo": "SP", sergipe: "SE", tocantins: "TO",
};
const plain = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();

/** Reads name, street, city and UF from one search result; null when the city or UF is missing. */
export function placeFromFeature(f: Feature): PlaceHit | null {
  const center = f.center;
  if (!center || !Number.isFinite(center[0]) || !Number.isFinite(center[1])) return null;
  const ctx = f.context ?? [];
  const kind = (id: string | undefined) => (id ?? "").split(".")[0] ?? "";
  const types = f.place_type ?? [];
  const cityItem = ctx.find((c) => kind(c.id) === "municipality") ?? ctx.find((c) => kind(c.id) === "place") ?? ctx.find((c) => kind(c.id) === "county");
  const city = types.includes("municipality") ? f.text ?? "" : cityItem?.text ?? "";
  const region = ctx.find((c) => kind(c.id) === "region" || kind(c.id) === "subregion");
  const iso = [region?.iso_3166_2, region?.ref, f.properties?.iso_3166_2].map((v) => /BR-([A-Z]{2})/.exec(v ?? "")?.[1]).find(Boolean);
  const state = iso ?? UF_BY_NAME[plain(region?.text ?? "")] ?? "";
  if (!city || !state) return null;
  const street = ctx.find((c) => kind(c.id) === "street")?.text;
  const hood = ctx.find((c) => kind(c.id) === "neighbourhood" || kind(c.id) === "neighborhood")?.text;
  const isStreet = types.includes("address") || types.includes("street") || types.includes("road");
  const address = isStreet ? [[f.text, f.address].filter(Boolean).join(", "), hood].filter(Boolean).join(", ") : [street, hood].filter(Boolean).join(", ");
  const name = isStreet || types.includes("municipality") ? "" : f.text ?? "";
  return { name, label: f.place_name ?? [f.text, city, state].filter(Boolean).join(", "), address, city, state, lat: center[1], lng: center[0] };
}

/** Suggestions while typing a place ("Arena MRV", "Parque de Exposições Patos de Minas") or a street, in Brazil. */
export async function searchPlaces(query: string, key: string | undefined, fetchImpl: typeof fetch = fetch): Promise<PlaceHit[]> {
  const q = query.trim();
  if (!key || q.length < 3) return [];
  try {
    const res = await fetchImpl(
      `https://api.maptiler.com/geocoding/${encodeURIComponent(q)}.json?key=${encodeURIComponent(key)}&country=br&limit=6&language=pt&autocomplete=true`,
    );
    if (!res.ok) { console.error("place search failed with status", res.status); return []; }
    const data = (await res.json()) as { features?: Feature[] };
    return (data.features ?? []).map(placeFromFeature).filter((p): p is PlaceHit => !!p);
  } catch {
    console.error("place search request failed");
    return [];
  }
}
