import { useEffect, useRef } from "react";
import { createBaseMap, L } from "./leaflet-base";
import type { Pos } from "@/lib/geo";

const pinIcon = L.divIcon({
  className: "",
  iconSize: [36, 36],
  iconAnchor: [18, 34],
  html: '<div class="flex size-9 items-center justify-center rounded-full border-2 border-white bg-cta text-lg text-cta-foreground shadow-lg">●</div>',
});

/** Small map with one pin the company can drag or reposition with a tap. */
export default function PinPicker({ token, value, onChange, radius }: { token: string | null; value: Pos; onChange: (p: Pos) => void; radius: number }) {
  const el = useRef<HTMLDivElement>(null);
  const marker = useRef<L.Marker | null>(null);
  const map = useRef<L.Map | null>(null);
  const area = useRef<L.Circle | null>(null);
  const change = useRef(onChange);
  change.current = onChange;

  useEffect(() => {
    if (!el.current) return;
    const m = createBaseMap(el.current, value, 16, token, 18);
    const mk = L.marker([value.lat, value.lng], { draggable: true, icon: pinIcon, title: "Ponto do check-in", keyboard: true }).addTo(m);
    mk.on("dragend", () => { const p = mk.getLatLng(); change.current({ lat: p.lat, lng: p.lng }); });
    m.on("click", (e) => { mk.setLatLng(e.latlng); change.current({ lat: e.latlng.lat, lng: e.latlng.lng }); });
    // Check-in area: the phone check-in is only accepted inside this circle.
    const color = getComputedStyle(document.documentElement).getPropertyValue("--primary").trim() || "#00BFA6";
    const circle = L.circle([value.lat, value.lng], { radius, color, weight: 2, fillColor: color, fillOpacity: 0.15, interactive: false }).addTo(m);
    mk.on("drag", () => circle.setLatLng(mk.getLatLng()));
    m.on("click", (e) => circle.setLatLng(e.latlng));
    map.current = m; marker.current = mk; area.current = circle;
    return () => { m.remove(); map.current = null; marker.current = null; area.current = null; };
    // The map is created once; later positions are applied by the effect below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);

  useEffect(() => {
    const mk = marker.current, m = map.current;
    if (!mk || !m) return;
    const cur = mk.getLatLng();
    if (cur.lat !== value.lat || cur.lng !== value.lng) { mk.setLatLng([value.lat, value.lng]); m.panTo([value.lat, value.lng]); }
    area.current?.setLatLng([value.lat, value.lng]);
  }, [value.lat, value.lng]);

  useEffect(() => {
    const circle = area.current, m = map.current;
    if (!circle || !m) return;
    circle.setRadius(radius);
    // Keep the whole circle in view when the area grows.
    m.fitBounds(circle.getBounds(), { maxZoom: 16, padding: [16, 16], animate: false });
  }, [radius]);

  return <div ref={el} data-testid="pin-map" className="h-56 w-full" role="application" aria-label="Mapa para conferir o ponto do check-in" />;
}
