// Loaded only in the browser, through React.lazy: Leaflet touches window on import.
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import type { Pos } from "@/lib/geo";

export function createBaseMap(el: HTMLElement, center: Pos, zoom: number, token: string | null, maxZoom: number) {
  const map = L.map(el, { center: [center.lat, center.lng], zoom, minZoom: 3, maxZoom, worldCopyJump: true });
  map.attributionControl.setPrefix(false);
  if (token) {
    L.tileLayer(`/api/tiles/{z}/{x}/{y}?t=${encodeURIComponent(token)}`, {
      maxZoom,
      attribution: '&copy; <a href="https://www.maptiler.com/copyright/" target="_blank" rel="noreferrer">MapTiler</a> &copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap</a>',
    }).addTo(map);
  }
  return map;
}

export { L };
