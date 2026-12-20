import { createFileRoute, Link } from "@tanstack/react-router";
import { MoneyInput } from "@/components/money-input";
import { useQuery } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { citiesWithJobs, cityKey } from "@/lib/city-search";
import { List, LocateFixed, Map as MapIcon, Search, SearchX, SlidersHorizontal } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { EmptyState, Field, JobCard, PageHeader, Spinner } from "@/components/gj";
import { sortByAvailability } from "@/lib/availability";
import { BusyDayNote } from "@/components/busy-day-note";
import { ProOpenFees } from "@/components/pro-open-fees";
import { ExploreMap } from "@/components/map/explore-map";
import { categoriesQuery, myAvailabilityQuery, myCategoriesQuery, openJobsQuery } from "@/lib/pro-queries";
import { useMe } from "@/lib/session";
import { distanceFrom, EMPTY_FILTERS, matchesFilters, type Pos } from "@/lib/geo";
import { inRadius, radiusOf } from "@/lib/travel";
import { useHere } from "@/lib/here";

export const Route = createFileRoute("/_authenticated/profissional/explorar")({
  validateSearch: (search: Record<string, unknown>): { view?: "mapa" } => (search["view"] === "mapa" ? { view: "mapa" } : {}),
  head: () => ({ meta: [{ title: "Explorar vagas — GiraJob" }] }),
  component: Explore,
});

const sel = "h-10 w-full rounded-xl border border-input bg-card px-3 text-sm";

function Explore() {
  const { data: me } = useMe();
  const jobs = useQuery(openJobsQuery);
  const cats = useQuery(categoriesQuery);
  const { view } = Route.useSearch();
  const isMap = view === "mapa";
  const myCats = useQuery({ ...myCategoriesQuery, enabled: isMap });
  const [f, setF] = useState(EMPTY_FILTERS);
  const { here, locate, state: hereState } = useHere();
  const [picked, setDevice] = useState<Pos | null>(null);
  const device = picked ?? here;
  const [showFilters, setShowFilters] = useState(false);
  const [everywhere, setEverywhere] = useState(false);
  const otherFilters = [f.cat, isMap ? f.city : "", f.date, f.minPay, f.maxKm].filter(Boolean).length;
  const cities = useMemo(() => citiesWithJobs(jobs.data ?? []), [jobs.data]);
  const p = me?.profile;
  const profilePos = useMemo<Pos | null>(
    () => (p?.approx_lat != null && p.approx_lng != null ? { lat: Number(p.approx_lat), lng: Number(p.approx_lng) } : null),
    [p?.approx_lat, p?.approx_lng],
  );
  const origin = device ?? profilePos;
  const radius = radiusOf(p?.max_distance_km);
  // By default only jobs inside the worker's radius; a city typed in the filter, a distance or "Mostrar todas" opens it up.
  const nearOnly = !everywhere && !f.city && !f.maxKm;
  const usingPhone = !!device;
  const near = { approx_lat: origin?.lat ?? null, approx_lng: origin?.lng ?? null, city: usingPhone ? null : p?.city ?? null, state: usingPhone ? null : p?.state ?? null };
  const all = useMemo(() => (jobs.data ?? [])
    .map((j) => ({ j, km: distanceFrom(origin, j.approx_lat, j.approx_lng) }))
    .filter(({ j, km }) => matchesFilters(j, km, f)), [jobs.data, f, origin]);
  const avail = useQuery(myAvailabilityQuery);
  const rows = nearOnly ? all.filter(({ j }) => inRadius(near, j, radius)) : all;
  const farCount = all.length - rows.length;
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF({ ...f, [k]: e.target.value });
  return (
    <div>
      <PageHeader title={isMap ? "Vagas perto de você" : "Explorar vagas"} subtitle={isMap ? "Arraste o mapa para ver vagas em outras cidades." : "Primeiro as vagas perto de você."}
        action={<div className="inline-flex rounded-xl border bg-card p-1 shadow-card" role="group" aria-label="Como ver as vagas">
        <Link to="." from={Route.fullPath} search={{}} aria-current={isMap ? undefined : "page"}
          className={`flex min-h-10 items-center gap-1.5 rounded-lg px-4 text-sm font-semibold ${isMap ? "text-muted-foreground" : "bg-primary text-primary-foreground"}`}>
          <List className="size-4" /> Lista
        </Link>
        <Link to="." from={Route.fullPath} search={{ view: "mapa" }} aria-current={isMap ? "page" : undefined}
          className={`flex min-h-10 items-center gap-1.5 rounded-lg px-4 text-sm font-semibold ${isMap ? "bg-primary text-primary-foreground" : "text-muted-foreground"}`}>
          <MapIcon className="size-4" /> Mapa
        </Link>
      </div>} />
      <ProOpenFees className="mb-4" />
      <datalist id="cidades-com-vagas">{cities.map((c) => <option key={c.city + c.state} value={c.city} />)}</datalist>
      {!isMap && (
        <div className="mb-3 space-y-2">
          <label className="relative block">
            <span className="sr-only">Buscar cidade</span>
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input className="pl-9" value={f.city} onChange={set("city")} placeholder="Buscar cidade (ex.: Belém, Natal)" list="cidades-com-vagas" />
          </label>
          <div className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1" role="group" aria-label="Cidades com vagas">
            <button type="button" onClick={() => { setF({ ...f, city: "" }); setEverywhere(false); }}
              className={`shrink-0 rounded-full border px-3.5 py-1.5 text-sm font-semibold ${!f.city && nearOnly ? "border-primary bg-primary text-primary-foreground" : "bg-card"}`}>Perto de mim</button>
            {cities.map((c) => {
              const on = !!f.city && cityKey(f.city) === cityKey(c.city);
              return (
                <button key={c.city + c.state} type="button" aria-pressed={on} onClick={() => setF({ ...f, city: on ? "" : c.city })}
                  className={`shrink-0 rounded-full border px-3.5 py-1.5 text-sm font-semibold ${on ? "border-primary bg-primary text-primary-foreground" : "bg-card"}`}>
                  {c.city}{c.state ? `/${c.state}` : ""} <span className={on ? "opacity-80" : "text-muted-foreground"}>· {c.count}</span>
                </button>
              );
            })}
          </div>
        </div>
      )}
      <Button type="button" variant="outline" size="sm" className="mb-3" aria-expanded={showFilters} onClick={() => setShowFilters(!showFilters)}>
        <SlidersHorizontal /> {showFilters ? "Fechar filtros" : "Mais filtros"}{otherFilters ? ` (${otherFilters})` : ""}
      </Button>
      <div className={`mb-6 gap-3 rounded-2xl border bg-card p-4 shadow-card sm:grid-cols-3 lg:grid-cols-6 [&>*]:min-w-0 ${!showFilters ? "hidden" : "grid"}`}>
        <Field label="Categoria">
          <select className={sel} value={f.cat} onChange={set("cat")}>
            <option value="">Todas</option>
            {cats.data?.filter((c) => c.active).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </Field>
        {isMap && <Field label="Cidade"><Input value={f.city} onChange={set("city")} placeholder="Qualquer" list="cidades-com-vagas" /></Field>}
        <Field label="Data"><Input type="date" className="w-full min-w-0 appearance-none" value={f.date} onChange={set("date")} /></Field>
        <Field label="Pagamento mín."><MoneyInput value={f.minPay} onValueChange={(v) => setF({ ...f, minPay: v })} /></Field>
        <Field label="Distância máx." hint={!origin ? "Ative a localização no perfil" : undefined}>
          <Input type="number" min={1} value={f.maxKm} onChange={set("maxKm")} placeholder="km" disabled={!origin} />
        </Field>
        <div className="flex items-end"><Button variant="outline" className="w-full" onClick={() => setF(EMPTY_FILTERS)}>Limpar</Button></div>
      </div>
      {!isMap && (
        <div className="mb-4 flex flex-wrap items-center gap-2 rounded-xl bg-muted p-3 text-sm">
          {nearOnly ? <span>Vagas até <strong>{radius} km</strong> {usingPhone ? "de onde você está agora" : `do seu endereço${p?.city ? ` (${p.city})` : ""}`}.{farCount > 0 && ` Mais ${farCount} em outras cidades.`}</span>
            : <span>{f.city ? <>Vagas em <strong>{f.city}</strong> ({rows.length}).</> : "Mostrando vagas de todas as cidades."}</span>}
          {!usingPhone && <Button size="sm" variant="cta" disabled={hereState === "locating"} onClick={locate}><LocateFixed /> {hereState === "locating" ? "Localizando…" : "Usar onde estou agora"}</Button>}
          {hereState === "denied" && !usingPhone && <span className="text-xs text-destructive">Libere a localização no navegador para usar onde você está.</span>}
          <Button size="sm" variant="outline" onClick={() => setEverywhere(nearOnly)}>{nearOnly ? "Mostrar todas" : `Só até ${radius} km`}</Button>
          <Button asChild size="sm" variant="ghost"><Link to="." from={Route.fullPath} search={{ view: "mapa" }}><MapIcon /> Ver outras cidades no mapa</Link></Button>
          <Link to="/profissional/disponibilidade" className="text-xs font-semibold text-primary underline">Mudar meu raio</Link>
        </div>
      )}
      {isMap ? (
        <ExploreMap filters={f} onFilters={setF} profilePos={profilePos} device={device} onDevice={setDevice}
          city={p?.city ?? null} state={p?.state ?? null} myCategories={myCats.data ?? []} />
      ) : jobs.isLoading ? <Spinner /> : !rows.length ? (
        <EmptyState mascot icon={SearchX} title={nearOnly ? `Nenhuma vaga até ${radius} km agora` : f.city ? `Nenhuma vaga em “${f.city}” agora` : "Nenhuma vaga com esses filtros"} text={nearOnly && farCount ? "Toque em “Mostrar todas” ou veja outras cidades no mapa." : "Tente ampliar a busca."} />
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {sortByAvailability(rows, (r) => r.j.starts_at, avail.data).map(({ item: { j, km }, free }) => <JobCard key={j.id} job={j} distanceKm={km} footer={free ? undefined : <BusyDayNote startsAt={j.starts_at} />} />)}
        </div>
      )}
    </div>
  );
}
