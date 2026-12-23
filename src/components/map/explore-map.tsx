import { lazy, Suspense, useCallback, useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { LocateFixed, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/gj";
import { useMapToken } from "./use-map-token";
import type { MapPin as Pin } from "./jobs-map";
import { geocodeAddress } from "@/lib/geocode.functions";
import { jobsInAreaQuery } from "@/lib/map-queries";
import { distanceFrom, matchesFilters, preciseKm, RADIUS_OPTIONS, shortHour, snapBounds, type Bounds, type ExploreFilters, type Pos } from "@/lib/geo";
import { fmtDate } from "@/lib/format";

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
    id: j.id, lat: Number(j.approx_lat), lng: Number(j.approx_lng), label: pay > 0 ? `R$ ${Math.round(pay)}` : "Comissão", match,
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

  const countLabel = jobs.isLoading ? "Buscando vagas…" : radiusKm ? `${total} ${total === 1 ? "vaga" : "vagas"} até ${radiusKm} km` : `${total} ${total === 1 ? "vaga" : "vagas"} nesta área`;
  const initials = (name: string) => name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]?.toUpperCase() ?? "").join("");
  const money = (v: number) => `R$ ${v.toLocaleString("pt-BR", { maximumFractionDigits: 2 })}`;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Raio de distância">
        <span className="mr-1 text-sm font-semibold text-muted-foreground">Até</span>
        {RADIUS_OPTIONS.map((km) => {
          const active = radiusKm === km;
          return (
            <button key={km} type="button" disabled={!origin} aria-pressed={active}
              onClick={() => onFilters({ ...filters, maxKm: active ? "" : String(km) })}
              className={`min-h-9 rounded-full border px-3 text-sm font-semibold transition disabled:opacity-50 ${active ? "border-foreground bg-foreground text-background" : "bg-card"}`}>
              {km} km
            </button>
          );
        })}
      </div>
      {!origin && <p className="text-xs text-muted-foreground">Para filtrar por distância, toque em "Perto de mim" ou informe sua localização no perfil.</p>}
      <div className="relative isolate z-0 overflow-hidden rounded-2xl border bg-muted shadow-card">
        {ready
          ? <Suspense fallback={<div className="flex h-[60dvh] max-h-[640px] min-h-[360px] items-center justify-center"><Spinner label="Abrindo o mapa…" /></div>}>
              <JobsMap token={token} center={center} zoom={zoom} origin={origin} radiusKm={radiusKm} pins={pins} selectedIds={selected} onSelect={setSelected} onBounds={onBounds} />
            </Suspense>
          : <div className="flex h-[60dvh] max-h-[640px] min-h-[360px] items-center justify-center"><Spinner label="Abrindo o mapa…" /></div>}
        <p className="pointer-events-none absolute left-3 top-3 z-[1000] rounded-full bg-card px-3 py-1.5 text-xs font-bold shadow-card" aria-live="polite">{countLabel}</p>
        <Button type="button" variant="outline" size="sm" onClick={nearMe} disabled={locating} className="absolute right-3 top-3 z-[1000] rounded-full bg-card shadow-card"><LocateFixed /> Perto de mim</Button>
        {ready && !token && <p className="absolute inset-x-3 top-14 z-[1000] rounded-lg bg-card px-3 py-2 text-xs font-semibold shadow-card">O fundo do mapa está indisponível no momento. Os pinos continuam funcionando.</p>}
        {open.length > 0 && (
          <div className="absolute inset-x-2 bottom-2 z-[1000] max-h-[60%] space-y-3 overflow-y-auto rounded-2xl border bg-card p-3 shadow-card" role="region" aria-label="Vaga selecionada">
            {open.length > 1 && <p className="pr-9 text-xs font-semibold text-muted-foreground">{open.length} vagas neste ponto</p>}
            <button type="button" onClick={() => setSelected([])} aria-label="Fechar" className="absolute right-2 top-2 flex size-8 items-center justify-center rounded-full bg-card hover:bg-muted"><X className="size-4" /></button>
            {open.map(({ j, pay, role, match }) => {
              const km = preciseKm(origin, Number(j.approx_lat), Number(j.approx_lng));
              const place = j.venue_name || j.company_name;
              return (
                <article key={j.id} className="space-y-3">
                  <div className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-start gap-3 pr-7">
                    <span aria-hidden className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-primary-soft text-sm font-extrabold text-primary">{initials(j.company_name)}</span>
                    <div className="min-w-0">
                      {match && <p className="text-[11px] font-extrabold uppercase tracking-wide text-cta-ink">Cargo do seu perfil</p>}
                      <h3 className="line-clamp-2 font-bold leading-tight">{role} · {j.title}</h3>
                      <p className="text-sm text-muted-foreground">{place}{km != null ? ` · ${km.toLocaleString("pt-BR")} km de você` : ` · ${j.city}/${j.state}`}</p>
                      <p className="text-sm text-muted-foreground">{fmtDate(j.starts_at)} · {shortHour(j.starts_at)} às {shortHour(j.ends_at)}</p>
                    </div>
                    <div className="shrink-0 text-right">
                      <p className="font-display text-xl font-extrabold leading-none">{pay > 0 ? money(pay) : "Comissão"}</p>
                      <p className="text-xs text-muted-foreground">{pay > 0 ? "a diária" : "sem diária fixa"}</p>
                    </div>
                  </div>
                  <Button asChild variant="cta" className="w-full"><Link to="/profissional/vagas/$id" params={{ id: j.id }}>Ver vaga</Link></Button>
                </article>
              );
            })}
            <p className="text-xs text-muted-foreground">A posição é aproximada. O endereço exato aparece quando você for contratado.</p>
          </div>
        )}
      </div>
    </div>
  );
}
