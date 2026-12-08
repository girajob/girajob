// Pure map and distance rules shared by Explorar, the job form and tests.
import { haversineKm } from "@/lib/jobs";
import { toDateInput } from "@/lib/format";

export type Pos = { lat: number; lng: number };
export const RADIUS_OPTIONS = [5, 10, 20, 50] as const;
export const GEOCODE_FAILED_MESSAGE = "Não conseguimos achar o endereço no mapa. Confira o CEP e o número.";

/** Showcase position: 2 decimal places, about 1 km. The exact point never leaves the check-in record. */
export const approxCoord = (v: number) => Math.round(v * 100) / 100;
export const approxPos = (p: Pos): Pos => ({ lat: approxCoord(p.lat), lng: approxCoord(p.lng) });

export function distanceFrom(origin: Pos | null, lat: number | string | null, lng: number | string | null) {
  if (!origin || lat == null || lng == null) return null;
  return haversineKm(origin.lat, origin.lng, Number(lat), Number(lng));
}

export type ExploreFilters = { cat: string; city: string; date: string; minPay: string; maxKm: string };
export const EMPTY_FILTERS: ExploreFilters = { cat: "", city: "", date: "", minPay: "", maxKm: "" };
type Filterable = { category_id: string | null; city: string; starts_at: string; pay_amount: number | string; roleCategoryIds?: string[] };

/** Same filters for the list and the map. A job without a position never passes a distance filter. */
export function matchesFilters(j: Filterable, km: number | null, f: ExploreFilters) {
  return (
    (!f.cat || j.category_id === f.cat || (j.roleCategoryIds ?? []).includes(f.cat)) &&
    (!f.city || j.city.toLowerCase().includes(f.city.toLowerCase())) &&
    (!f.date || toDateInput(j.starts_at) === f.date) &&
    (!f.minPay || Number(j.pay_amount) >= Number(f.minPay)) &&
    (!f.maxKm || (km != null && km <= Number(f.maxKm)))
  );
}

export type Bounds = { minLat: number; maxLat: number; minLng: number; maxLng: number };
/** Snap the visible area outward to a 0.1° grid so small moves reuse the same request. */
export function snapBounds(b: Bounds): Bounds {
  const down = (v: number) => Math.floor(v * 10) / 10;
  const up = (v: number) => Math.ceil(v * 10) / 10;
  return { minLat: down(b.minLat), maxLat: up(b.maxLat), minLng: down(b.minLng), maxLng: up(b.maxLng) };
}

/** Group pins that fall in the same screen cell; x and y are pixels at the current zoom. */
export function clusterPins<T extends { x: number; y: number }>(pins: T[], cell = 72): T[][] {
  const groups = new Map<string, T[]>();
  for (const p of pins) {
    const key = `${Math.floor(p.x / cell)}:${Math.floor(p.y / cell)}`;
    const g = groups.get(key);
    if (g) g.push(p); else groups.set(key, [p]);
  }
  return [...groups.values()];
}
