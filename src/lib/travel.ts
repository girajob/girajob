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

/** What the company sees next to an applicant. */
export function travelBadge(km: number | null, travelCity: string | null) {
  if (travelCity) return `${km != null ? `${kmText(km)} · ` : ""}fora da cidade, vai estar em ${travelCity} no dia`;
  return km != null && km >= 1 ? `${kmText(km)} do evento` : null;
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
