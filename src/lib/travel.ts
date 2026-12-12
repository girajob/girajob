import { haversineKm } from "@/lib/jobs";

/** Radius used when the worker never chose one (mirrors platform_settings 'raio_padrao_km'). */
export const DEFAULT_RADIUS_KM = 50;

type Place = { approx_lat: number | string | null; approx_lng: number | string | null; city?: string | null; state?: string | null };

export const radiusOf = (maxDistanceKm: number | null | undefined) => (maxDistanceKm && maxDistanceKm > 0 ? maxDistanceKm : DEFAULT_RADIUS_KM);

/** Distance between the worker and the job, or null when one of them has no position. */
export function kmBetween(me: Place | null | undefined, job: Place) {
  if (!me || me.approx_lat == null || me.approx_lng == null || job.approx_lat == null || job.approx_lng == null) return null;
  return haversineKm(Number(me.approx_lat), Number(me.approx_lng), Number(job.approx_lat), Number(job.approx_lng));
}

const key = (s: string | null | undefined) => (s ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").trim().toLowerCase();

/** Inside the radius. Without a distance: same city counts as inside; nothing known about the worker shows everything. */
export function inRadius(me: Place | null | undefined, job: Place, radiusKm: number) {
  const km = kmBetween(me, job);
  if (km != null) return km <= radiusKm;
  if (!me || (!me.city && me.approx_lat == null)) return true;
  return !!me.city && key(me.city) === key(job.city) && (!me.state || !job.state || key(me.state) === key(job.state));
}

/** The worker must promise to be in the job's city: only when the distance is known and beyond the radius (the server checks the same). */
export const needsTravel = (km: number | null, radiusKm: number) => km != null && km > radiusKm;

export const kmText = (km: number) => `${km < 10 ? km.toFixed(1).replace(".", ",") : Math.round(km)} km`;

// Common short names people type for their city.
const SHORT: Record<string, string> = {
  bh: "Belo Horizonte", bhz: "Belo Horizonte", sp: "São Paulo", sampa: "São Paulo", rj: "Rio de Janeiro", rio: "Rio de Janeiro",
  poa: "Porto Alegre", bsb: "Brasília", cwb: "Curitiba", ssa: "Salvador", rec: "Recife", for: "Fortaleza", bel: "Belém",
  floripa: "Florianópolis", bh_mg: "Belo Horizonte",
};
const SMALL = new Set(["de", "da", "do", "das", "dos", "e"]);
/** "bh" → "Belo Horizonte", "SÃO MIGUEL ARCANJO" → "São Miguel Arcanjo" (display only; the stored text is not changed). */
export function cityLabel(city: string | null | undefined) {
  const t = (city ?? "").trim();
  if (!t) return "";
  const short = SHORT[key(t).replace(/[\s./-]+/g, "_")];
  if (short) return short;
  return t.toLowerCase().split(/\s+/).map((w, n) => (n > 0 && SMALL.has(w) ? w : w.charAt(0).toUpperCase() + w.slice(1))).join(" ");
}

/** The phone was this close to the event when applying: counts as "in the city now". */
export const NEAR_NOW_KM = 30;

export type TravelInfo = { distance_km: number | null; travel_city: string | null; here_km?: number | null; home_city?: string | null; home_state?: string | null };

/** What the company sees next to an applicant: where they are now (phone, at application time) and where they live. */
export function travelBadge(t: TravelInfo | null | undefined): { text: string; tone: "near" | "far" | "info" } | null {
  if (!t) return null;
  const home = t.home_city ? `mora em ${cityLabel(t.home_city)}${t.home_state ? `/${t.home_state}` : ""}` : null;
  const km = t.distance_km == null ? null : Number(t.distance_km);
  if (t.here_km != null && Number(t.here_km) <= NEAR_NOW_KM && (km == null || km > NEAR_NOW_KM)) {
    return { text: `Está na cidade do evento agora (pelo celular, na candidatura)${home ? ` · ${home}` : ""}`, tone: "near" };
  }
  if (t.travel_city) return { text: `${km != null ? `${kmText(km)} · ` : ""}fora da cidade, vai estar em ${t.travel_city} no dia${home ? ` · ${home}` : ""}`, tone: "far" };
  return km != null && km >= 1 ? { text: `${kmText(km)} do evento`, tone: "info" } : null;
}

/** The server's "fora_do_raio" refusal (DETAIL JSON), so the page can ask for the commitment instead of only showing an error. */
export function parseOutsideRadius(error: unknown): { km: number; radius: number; city: string } | null {
  const d = (error as { details?: unknown } | null)?.details;
  if (typeof d !== "string") return null;
  try {
    const j = JSON.parse(d) as { code?: string; km?: number; radius?: number; city?: string };
    return j.code === "fora_do_raio" ? { km: Number(j.km), radius: Number(j.radius), city: j.city ?? "" } : null;
  } catch { return null; }
}
