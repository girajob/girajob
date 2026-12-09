import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { List, Map as MapIcon, SearchX, SlidersHorizontal } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { EmptyState, Field, JobCard, PageHeader, Spinner } from "@/components/gj";
import { ProOpenFees } from "@/components/pro-open-fees";
import { ExploreMap } from "@/components/map/explore-map";
import { categoriesQuery, myCategoriesQuery, openJobsQuery } from "@/lib/pro-queries";
import { useMe } from "@/lib/session";
import { distanceFrom, EMPTY_FILTERS, matchesFilters, type Pos } from "@/lib/geo";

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
  const [device, setDevice] = useState<Pos | null>(null);
  const [showFilters, setShowFilters] = useState(false);
  const activeFilters = [f.cat, f.city, f.date, f.minPay].filter(Boolean).length;
  const p = me?.profile;
  const profilePos = useMemo<Pos | null>(
    () => (p?.approx_lat != null && p.approx_lng != null ? { lat: Number(p.approx_lat), lng: Number(p.approx_lng) } : null),
    [p?.approx_lat, p?.approx_lng],
  );
  const origin = device ?? profilePos;
  const rows = useMemo(() => {
    return (jobs.data ?? [])
      .map((j) => ({ j, km: distanceFrom(origin, j.approx_lat, j.approx_lng) }))
      .filter(({ j, km }) => matchesFilters(j, km, f));
  }, [jobs.data, f, origin]);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF({ ...f, [k]: e.target.value });
  return (
    <div>
      <PageHeader title={isMap ? "Vagas perto de você" : "Explorar vagas"} subtitle={isMap ? "Toque num pino para ver a vaga." : "Inclui oportunidades em outras cidades."}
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
      {isMap && (
        <Button type="button" variant="outline" size="sm" className="mb-3" aria-expanded={showFilters} onClick={() => setShowFilters(!showFilters)}>
          <SlidersHorizontal /> Filtros{activeFilters ? ` (${activeFilters})` : ""}
        </Button>
      )}
      <div className={`mb-6 gap-3 rounded-2xl border bg-card p-4 shadow-card sm:grid-cols-3 lg:grid-cols-6 ${isMap && !showFilters ? "hidden" : "grid"}`}>
        <Field label="Categoria">
          <select className={sel} value={f.cat} onChange={set("cat")}>
            <option value="">Todas</option>
            {cats.data?.filter((c) => c.active).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </Field>
        <Field label="Cidade"><Input value={f.city} onChange={set("city")} placeholder="Qualquer" /></Field>
        <Field label="Data"><Input type="date" value={f.date} onChange={set("date")} /></Field>
        <Field label="Pagamento mín."><Input type="number" min={0} value={f.minPay} onChange={set("minPay")} placeholder="R$" /></Field>
        <Field label="Distância máx." hint={!origin ? "Ative a localização no perfil" : undefined}>
          <Input type="number" min={1} value={f.maxKm} onChange={set("maxKm")} placeholder="km" disabled={!origin} />
        </Field>
        <div className="flex items-end"><Button variant="outline" className="w-full" onClick={() => setF(EMPTY_FILTERS)}>Limpar</Button></div>
      </div>
      {isMap ? (
        <ExploreMap filters={f} onFilters={setF} profilePos={profilePos} device={device} onDevice={setDevice}
          city={p?.city ?? null} state={p?.state ?? null} myCategories={myCats.data ?? []} />
      ) : jobs.isLoading ? <Spinner /> : !rows.length ? (
        <EmptyState icon={SearchX} title="Nenhuma vaga com esses filtros" text="Tente ampliar a busca." />
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {rows.map(({ j, km }) => <JobCard key={j.id} job={j} distanceKm={km} />)}
        </div>
      )}
    </div>
  );
}
