import { useEffect, useRef } from "react";
import { createBaseMap, L } from "./leaflet-base";
import { clusterPins, type Bounds, type Pos } from "@/lib/geo";

export type MapPin = { id: string; lat: number; lng: number; label: string; match: boolean };
const MAX_ZOOM = 15; // positions are approximate; zooming further would suggest a precision we do not have

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c] ?? c);

function pinIcon(p: MapPin, selected: boolean) {
  const tone = p.match ? "border-cta bg-cta text-cta-foreground" : "border-border bg-card text-muted-foreground";
  const ring = selected ? "outline outline-2 outline-offset-1 outline-primary" : "";
  return L.divIcon({
    className: "",
    iconSize: [76, 38],
    iconAnchor: [38, 36],
    html: `<div class="flex size-full flex-col items-center justify-start pt-1"><span class="whitespace-nowrap rounded-full border px-2.5 py-1 text-xs font-bold shadow-md ${tone} ${ring}">${esc(p.label)}</span><span class="-mt-1 size-2 rotate-45 border-b border-r ${tone}"></span></div>`,
  });
}
function clusterIcon(count: number, match: boolean, selected: boolean) {
  const tone = match ? "border-cta bg-cta text-cta-foreground" : "border-border bg-card text-muted-foreground";
  const ring = selected ? "outline outline-2 outline-offset-1 outline-primary" : "";
  return L.divIcon({
    className: "",
    iconSize: [76, 32],
    iconAnchor: [38, 16],
    html: `<div class="flex size-full items-center justify-center"><span class="whitespace-nowrap rounded-full border px-3 py-1 text-xs font-extrabold shadow-md ${tone} ${ring}">${count} vagas</span></div>`,
  });
}
const meIcon = L.divIcon({
  className: "",
  iconSize: [16, 16],
  iconAnchor: [8, 8],
  html: '<div class="size-4 rounded-full border-2 border-white bg-blue-700 shadow-[0_0_0_6px_rgb(29_78_216_/_0.25)]"></div>',
});

type Props = {
  token: string | null;
  center: Pos;
  zoom: number;
  origin: Pos | null;
  radiusKm: number | null;
  pins: MapPin[];
  selectedIds: string[];
  onSelect: (ids: string[]) => void;
  onBounds: (b: Bounds) => void;
};

export default function JobsMap(props: Props) {
  const el = useRef<HTMLDivElement>(null);
  const map = useRef<L.Map | null>(null);
  const pinLayer = useRef<L.LayerGroup | null>(null);
  const meLayer = useRef<L.LayerGroup | null>(null);
  const latest = useRef(props);
  latest.current = props;
  const draw = useRef(() => {});

  draw.current = () => {
    const m = map.current, layer = pinLayer.current;
    if (!m || !layer) return;
    const { pins, selectedIds, onSelect } = latest.current;
    layer.clearLayers();
    const zoom = m.getZoom();
    const projected = pins.map((p) => { const pt = m.project([p.lat, p.lng], zoom); return { ...p, x: pt.x, y: pt.y }; });
    for (const group of clusterPins(projected)) {
      const first = group[0];
      if (!first) continue;
      const ids = group.map((g) => g.id);
      const selected = ids.some((id) => selectedIds.includes(id));
      const lat = group.reduce((s, g) => s + g.lat, 0) / group.length;
      const lng = group.reduce((s, g) => s + g.lng, 0) / group.length;
      const samePoint = group.every((g) => g.lat === first.lat && g.lng === first.lng);
      const icon = group.length === 1 ? pinIcon(first, selected) : clusterIcon(group.length, group.some((g) => g.match), selected);
      const title = group.length === 1 ? `Vaga ${first.label}` : `${group.length} vagas`;
      const marker = L.marker([lat, lng], { icon, title, alt: title, keyboard: true, zIndexOffset: selected ? 1000 : group.some((g) => g.match) ? 500 : 0 });
      marker.on("click", () => {
        if (group.length > 1 && !samePoint && m.getZoom() < MAX_ZOOM) {
          m.fitBounds(L.latLngBounds(group.map((g) => [g.lat, g.lng] as [number, number])).pad(0.3), { maxZoom: MAX_ZOOM });
        }
        onSelect(ids);
      });
      marker.addTo(layer);
    }
  };

  // Create the map once.
  useEffect(() => {
    if (!el.current) return;
    const m = createBaseMap(el.current, latest.current.center, latest.current.zoom, latest.current.token, MAX_ZOOM);
    m.zoomControl.setPosition("bottomright");
    pinLayer.current = L.layerGroup().addTo(m);
    meLayer.current = L.layerGroup().addTo(m);
    const report = () => {
      const b = m.getBounds();
      latest.current.onBounds({ minLat: b.getSouth(), maxLat: b.getNorth(), minLng: b.getWest(), maxLng: b.getEast() });
      draw.current();
    };
    // "moveend" fires once when a drag or a zoom has finished, never while the map is moving.
    m.on("moveend", report);
    map.current = m;
    report();
    return () => { m.remove(); map.current = null; pinLayer.current = null; meLayer.current = null; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.token]);

  // Recenter, and draw the person and the radius.
  useEffect(() => {
    const m = map.current, layer = meLayer.current;
    if (!m || !layer) return;
    layer.clearLayers();
    const { origin, radiusKm, center, zoom } = props;
    if (origin) L.marker([origin.lat, origin.lng], { icon: meIcon, interactive: false, keyboard: false, zIndexOffset: -100 }).addTo(layer);
    if (origin && radiusKm) {
      const brand = getComputedStyle(document.documentElement).getPropertyValue("--primary").trim() || "#2563eb";
      const circle = L.circle([origin.lat, origin.lng], { radius: radiusKm * 1000, color: brand, weight: 1, opacity: 0.45, fillColor: brand, fillOpacity: 0.1, interactive: false }).addTo(layer);
      m.fitBounds(circle.getBounds(), { maxZoom: MAX_ZOOM, padding: [16, 16] });
    } else {
      m.setView([center.lat, center.lng], zoom);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.token, props.origin?.lat, props.origin?.lng, props.radiusKm, props.center.lat, props.center.lng, props.zoom]);

  useEffect(() => { draw.current(); }, [props.pins, props.selectedIds, props.token]);

  return <div ref={el} data-testid="jobs-map" className="h-[60dvh] max-h-[640px] min-h-[360px] w-full" role="application" aria-label="Mapa de vagas" />;
}
