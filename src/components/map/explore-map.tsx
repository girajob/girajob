import { lazy, Suspense, useCallback, useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Building2, CalendarDays, LocateFixed, MapPin, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/gj";
import { useMapToken } from "./use-map-token";
import type { MapPin as Pin } from "./jobs-map";
import { geocodeAddress } from "@/lib/geocode.functions";
import { jobsInAreaQuery } from "@/lib/map-queries";
import { distanceFrom, matchesFilters, RADIUS_OPTIONS, snapBounds, type Bounds, type ExploreFilters, type Pos } from "@/lib/geo";
import { brl, fmtDate, fmtTime } from "@/lib/format";

const JobsMap = lazy(() => import("./jobs-map"));
const BRAZIL: Pos = { lat: -15.78, lng: -47.93 };

type Props = {
  filters: ExploreFilters;
  onFilters: (f: ExploreFilters) => void;
  profilePos: Pos | null;
  device: Pos | null;
  onDevice: (p: Pos | null) => void;
  city: string | null;
  state: string | null;
  myCategories: string[];
};

export function ExploreMap({ filters, onFilters, profilePos, device, onDevice, city, state, myCategories }: Props) {
  const { token, ready } = useMapToken();
  const findCity = useServerFn(geocodeAddress);
  const origin = device ?? profilePos;
  const cityPos = useQuery({
    queryKey: ["city-position", city, state],
    enabled: !origin && !!city && !!state && state.length === 2,
    staleTime: Infinity,
    queryFn: async () => {
      const r = await findCity({ data: { city: city ?? "", state: state ?? "" } });
      return r.ok ? { lat: r.lat, lng: r.lng } : null;
    },
  });
  const center = origin ?? cityPos.data ?? BRAZIL;
  const zoom = origin ? 13 : cityPos.data ? 11 : 4;
  const radiusKm = origin && filters.maxKm ? Number(filters.maxKm) : null;

  const [visible, setVisible] = useState<Bounds | null>(null);
  const [selected, setSelected] = useState<string[]>([]);
  const [locating, setLocating] = useState(false);
  const onBounds = useCallback((b: Bounds) => {
    const next = snapBounds(b);
    setVisible((prev) => (prev && prev.minLat === next.minLat && prev.maxLat === next.maxLat && prev.minLng === next.minLng && prev.maxLng === next.maxLng ? prev : next));
  }, []);
  const jobs = useQuery({ ...jobsInAreaQuery(visible), placeholderData: keepPreviousData });

  const rows = useMemo(() => (jobs.data ?? []).flatMap((j) => {
    if (j.approx_lat == null || j.approx_lng == null) return [];
    const km = distanceFrom(origin, j.approx_lat, j.approx_lng);
    const roleCategoryIds = j.roles.flatMap((r) => (r.category_id ? [r.category_id] : []));
    if (!matchesFilters({ ...j, roleCategoryIds }, km, filters)) return [];
    const myRole = j.roles.find((r) => r.category_id && myCategories.includes(r.category_id));
    const match = !!myRole || (!!j.category_id && myCategories.includes(j.category_id));
    const pay = Number(myRole?.pay_amount ?? j.pay_amount);
    const role = myRole?.label ?? (j.roles.length === 1 ? j.roles[0]?.label : undefined) ?? j.category_name ?? "Geral";
    return [{ j, km, match, pay, role }];
  }), [jobs.data, origin, filters, myCategories]);

  const pins = useMemo<Pin[]>(() => rows.map(({ j, match, pay }) => ({
    id: j.id, lat: Number(j.approx_lat), lng: Number(j.approx_lng), label: `R$ ${Math.round(pay)}`, match,
  })), [rows]);
  const open = rows.filter((r) => selected.includes(r.j.id));
  const total = rows.length;

  function nearMe() {
    const fallback = () => {
      onDevice(null);
      toast.message(profilePos ? "Sem acesso à localização do aparelho. Usando a do seu perfil." : city ? `Sem acesso à localização do aparelho. Mostrando ${city}.` : "Sem acesso à localização do aparelho.");
    };
    if (!("geolocation" in navigator)) { fallback(); return; }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (p) => { setLocating(false); onDevice({ lat: p.coords.latitude, lng: p.coords.longitude }); },
      () => { setLocating(false); fallback(); },
      { enableHighAccuracy: false, timeout: 10_000, maximumAge: 300_000 },
    );
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" variant="outline" size="sm" onClick={nearMe} disabled={locating}><LocateFixed /> Perto de mim</Button>
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Raio de distância">
          {RADIUS_OPTIONS.map((km) => {
            const active = radiusKm === km;
            return (
              <button key={km} type="button" disabled={!origin} aria-pressed={active}
                onClick={() => onFilters({ ...filters, maxKm: active ? "" : String(km) })}
                className={`min-h-9 rounded-full border px-3 text-sm font-semibold transition disabled:opacity-50 ${active ? "border-primary bg-primary text-primary-foreground" : "bg-card"}`}>
                {km} km
              </button>
            );
          })}
        </div>
        <p className="text-sm font-semibold text-muted-foreground" aria-live="polite">
          {jobs.isLoading ? "Buscando vagas…" : radiusKm ? `${total} ${total === 1 ? "vaga" : "vagas"} até ${radiusKm} km` : `${total} ${total === 1 ? "vaga" : "vagas"} nesta área`}
        </p>
      </div>
      {!origin && <p className="text-xs text-muted-foreground">Para filtrar por distância, toque em "Perto de mim" ou informe sua localização no perfil.</p>}
      <div className="relative isolate z-0 overflow-hidden rounded-2xl border bg-muted shadow-card">
        {ready
          ? <Suspense fallback={<div className="flex h-[60dvh] max-h-[640px] min-h-[360px] items-center justify-center"><Spinner label="Abrindo o mapa…" /></div>}>
              <JobsMap token={token} center={center} zoom={zoom} origin={origin} radiusKm={radiusKm} pins={pins} selectedIds={selected} onSelect={setSelected} onBounds={onBounds} />
            </Suspense>
          : <div className="flex h-[60dvh] max-h-[640px] min-h-[360px] items-center justify-center"><Spinner label="Abrindo o mapa…" /></div>}
        {ready && !token && <p className="absolute left-3 top-3 z-[1000] rounded-lg bg-card px-3 py-2 text-xs font-semibold shadow-card">O fundo do mapa está indisponível no momento. Os pinos continuam funcionando.</p>}
        {open.length > 0 && (
          <div className="absolute inset-x-2 bottom-2 z-[1000] max-h-[50%] space-y-2 overflow-y-auto rounded-2xl border bg-card p-3 shadow-card" role="region" aria-label="Vaga selecionada">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-semibold text-muted-foreground">{open.length === 1 ? "Vaga selecionada" : `${open.length} vagas neste ponto`}</p>
              <button type="button" onClick={() => setSelected([])} aria-label="Fechar" className="flex size-8 items-center justify-center rounded-full hover:bg-muted"><X className="size-4" /></button>
            </div>
            {open.map(({ j, km, pay, role, match }) => (
              <article key={j.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 rounded-xl border p-3">
                <div className="min-w-0 space-y-1">
                  <h3 className="truncate font-bold leading-tight">{role}{match && <span className="ml-2 rounded-full bg-cta-soft px-2 py-0.5 text-[11px] font-bold text-cta-ink">Para você</span>}</h3>
                  <p className="truncate text-sm text-muted-foreground">{j.title}</p>
                  <div className="flex flex-wrap gap-x-3 gap-y-1 text-sm">
                    <span className="flex items-center gap-1"><Building2 className="size-3.5 text-primary" />{j.company_name}</span>
                    <span className="flex items-center gap-1"><MapPin className="size-3.5 text-primary" />{km != null ? `${km} km · ` : ""}{j.city}/{j.state}</span>
                    <span className="flex items-center gap-1"><CalendarDays className="size-3.5 text-primary" />{fmtDate(j.starts_at)} · {fmtTime(j.starts_at)}</span>
                  </div>
                </div>
                <div className="flex shrink-0 flex-col items-end gap-2">
                  <span className="font-display text-lg font-extrabold">{brl(pay)}</span>
                  <Button asChild variant="cta" size="sm"><Link to="/profissional/vagas/$id" params={{ id: j.id }}>Ver vaga</Link></Button>
                </div>
              </article>
            ))}
            <p className="text-xs text-muted-foreground">A posição é aproximada. O endereço exato aparece quando você for contratado.</p>
          </div>
        )}
      </div>
    </div>
  );
}
