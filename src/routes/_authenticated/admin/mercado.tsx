import { createFileRoute, Link } from "@tanstack/react-router";
import { useQueries, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { supabase } from "@/integrations/supabase/client";
import { PageHeader, Spinner } from "@/components/gj";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { brl } from "@/lib/format";
import {
  campaignText, fillTime, MAP_STEPS, mapStep, MIN_SAMPLE, monthlyConclusion, PERIOD_LABEL, periodRange, UF_GRID, variation,
  type Campaign, type MarketPay, type PeriodKey,
} from "@/lib/market";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/admin/mercado")({
  head: () => ({ meta: [{ title: "Mercado — GiraJob" }] }),
  component: Market,
});

const FIVE_MIN = 5 * 60_000;
const VIOLET = "#5b12e0", ORANGE = "#f07a2e";
type Kpi = { jobs: number; hired: number; filled_pct: number | null; hours_to_fill: number | null; applicants_per_job: number | null };

function rpc<T>(name: string, args: Record<string, unknown>) {
  return async () => {
    const { data, error } = await (supabase.rpc as unknown as (n: string, a: Record<string, unknown>) => PromiseLike<{ data: unknown; error: { message: string } | null }>)(name, args);
    if (error) throw error;
    return data as T;
  };
}

function Market() {
  const [period, setPeriod] = useState<PeriodKey>("30d");
  const [tab, setTab] = useState("mapa");
  const range = periodRange(period);
  // Rounded to the minute so the cache key stays the same while the screen is open.
  const args = { _from: new Date(Math.floor(range.from.getTime() / 60_000) * 60_000).toISOString(), _to: new Date(Math.ceil(range.to.getTime() / 60_000) * 60_000).toISOString() };
  const kpis = useQuery({ queryKey: ["market-kpis", args], staleTime: FIVE_MIN, queryFn: rpc<{ current: Kpi; previous: Kpi }>("admin_market_kpis", args) });
  const k = kpis.data?.current, p = kpis.data?.previous;
  const cards: { label: string; value: string; v: ReturnType<typeof variation> }[] = [
    { label: "Vagas publicadas", value: String(k?.jobs ?? 0), v: variation(k?.jobs, p?.jobs) },
    { label: "Pessoas contratadas", value: String(k?.hired ?? 0), v: variation(k?.hired, p?.hired) },
    { label: "Vagas preenchidas", value: k?.filled_pct != null ? `${String(k.filled_pct).replace(".", ",")}%` : "—", v: variation(k?.filled_pct, p?.filled_pct) },
    { label: "Tempo para encher", value: fillTime(k?.hours_to_fill), v: variation(k?.hours_to_fill, p?.hours_to_fill, false) },
    { label: "Candidatos por vaga", value: k?.applicants_per_job != null ? String(k.applicants_per_job).replace(".", ",") : "—", v: variation(k?.applicants_per_job, p?.applicants_per_job) },
  ];

  return (
    <div className="space-y-5">
      <PageHeader title="Mercado" subtitle="Onde há vagas, quanto se paga e onde fazer campanha. Só números somados, sem dados de pessoas."
        action={
          <div className="flex gap-1.5" role="radiogroup" aria-label="Período">
            {(Object.keys(PERIOD_LABEL) as PeriodKey[]).map((key) => (
              <button key={key} type="button" role="radio" aria-checked={period === key} onClick={() => setPeriod(key)}
                className={cn("min-h-9 rounded-full border px-3 text-sm font-semibold", period === key ? "border-foreground bg-foreground text-background" : "bg-card")}>{PERIOD_LABEL[key]}</button>
            ))}
          </div>
        } />
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
        {cards.map((c) => (
          <div key={c.label} className="rounded-2xl border bg-card p-4 shadow-card">
            <div className="text-sm text-muted-foreground">{c.label}</div>
            <div className="font-display text-3xl font-extrabold">{kpis.isLoading ? "…" : c.value}</div>
            <div className={cn("text-xs font-semibold", !c.v ? "text-muted-foreground" : c.v.good ? "text-success" : "text-destructive")}>
              {c.v ? `${c.v.text} vs. ${range.previousLabel}` : "sem período anterior para comparar"}
            </div>
          </div>
        ))}
      </div>
      <Tabs value={tab} onValueChange={setTab}>
        <TabsList className="h-auto flex-wrap justify-start">
          <TabsTrigger value="mapa">Mapa e evolução</TabsTrigger>
          <TabsTrigger value="cidade">Por cidade</TabsTrigger>
          <TabsTrigger value="cargo">Por cargo</TabsTrigger>
          <TabsTrigger value="pay">Remuneração</TabsTrigger>
        </TabsList>
        <TabsContent value="mapa">{tab === "mapa" && <MapTab args={args} />}</TabsContent>
        <TabsContent value="cidade">{tab === "cidade" && <CityTab args={args} />}</TabsContent>
        <TabsContent value="cargo">{tab === "cargo" && <RoleTab args={args} />}</TabsContent>
        <TabsContent value="pay">{tab === "pay" && <PayTab args={args} />}</TabsContent>
      </Tabs>
    </div>
  );
}

type Args = { _from: string; _to: string };
const card = "rounded-2xl border bg-card p-5 shadow-card";
const few = <span className="text-xs text-muted-foreground">Poucos dados ainda</span>;

function MapTab({ args }: { args: Args }) {
  const states = useQuery({ queryKey: ["market-states", args], staleTime: FIVE_MIN, queryFn: rpc<{ state: string; jobs: number }[]>("admin_market_by_state", args) });
  const cities = useQuery({ queryKey: ["market-top-cities", args], staleTime: FIVE_MIN, queryFn: rpc<{ city: string; state: string; jobs: number }[]>("admin_market_top_cities", { ...args, _limit: 6 }) });
  const monthly = useQuery({ queryKey: ["market-monthly"], staleTime: FIVE_MIN, queryFn: rpc<{ month: string; published: number; filled: number }[]>("admin_market_monthly", { _months: 8 }) });
  const campaigns = useQuery({ queryKey: ["market-campaigns", args], staleTime: FIVE_MIN, queryFn: rpc<Campaign[]>("admin_market_campaigns", args) });
  const byUf = new Map((states.data ?? []).map((s) => [s.state, s.jobs]));
  const max = Math.max(0, ...byUf.values());
  const topMax = Math.max(1, ...(cities.data ?? []).map((c) => c.jobs));
  const months = (monthly.data ?? []).map((m) => ({ ...m, label: new Date(`${m.month}T12:00:00`).toLocaleDateString("pt-BR", { month: "short" }).replace(".", "") }));
  const conclusion = monthlyConclusion(months);

  return (
    <div className="space-y-4">
      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_320px]">
        <section className={card} aria-label="Vagas por estado">
          <h2 className="font-semibold">Vagas por estado</h2>
          {states.isLoading ? <Spinner /> : (
            <>
              <div className="mx-auto mt-3 grid max-w-sm grid-cols-7 gap-1" role="img" aria-label={[...byUf].map(([uf, n]) => `${uf}: ${n}`).join(", ") || "Sem vagas no período"}>
                {Object.entries(UF_GRID).map(([uf, [c, r]]) => {
                  const n = byUf.get(uf) ?? 0, step = mapStep(n, max);
                  return (
                    <div key={uf} title={`${uf}: ${n} vaga(s)`} style={{ gridColumn: c + 1, gridRow: r + 1, background: step < 0 ? undefined : MAP_STEPS[step] }}
                      className={cn("flex aspect-square flex-col items-center justify-center rounded-md text-[10px] font-bold leading-tight", step < 0 && "bg-muted text-muted-foreground", step >= 3 && "text-white")}>
                      <span>{uf}</span>{n > 0 && <span className="text-[11px]">{n}</span>}
                    </div>
                  );
                })}
              </div>
              <div className="mt-3 flex items-center justify-center gap-1.5 text-xs text-muted-foreground">
                Menos {MAP_STEPS.map((c) => <span key={c} className="size-3 rounded-sm" style={{ background: c }} />)} Mais vagas
              </div>
            </>
          )}
        </section>
        <section className={card}>
          <h2 className="font-semibold">Cidades com mais vagas</h2>
          {cities.isLoading ? <Spinner /> : !(cities.data ?? []).length ? <p className="mt-2 text-sm text-muted-foreground">Sem vagas no período.</p> : (
            <ul className="mt-3 space-y-2">
              {(cities.data ?? []).map((c) => (
                <li key={`${c.city}-${c.state}`} className="grid grid-cols-[120px_1fr_36px] items-center gap-2 text-sm">
                  <span className="truncate">{c.city}/{c.state}</span>
                  <span className="h-3 rounded bg-muted"><span className="block h-3 rounded" style={{ width: `${(c.jobs / topMax) * 100}%`, background: VIOLET }} /></span>
                  <strong className="text-right">{c.jobs}</strong>
                </li>
              ))}
            </ul>
          )}
        </section>
        <section className={card}>
          <div className="flex items-center justify-between"><h2 className="font-semibold">Onde fazer campanha</h2><Link to="/admin/campanhas" className="text-sm font-semibold text-primary">Criar campanha</Link></div>
          {campaigns.isLoading ? <Spinner /> : !(campaigns.data ?? []).length ? <p className="mt-2 text-sm text-muted-foreground">Nenhum sinal forte no período. Com mais vagas, as sugestões aparecem aqui.</p> : (
            <ul className="mt-3 space-y-3">
              {(campaigns.data ?? []).map((c) => {
                const t = campaignText(c);
                return (
                  <li key={c.kind} className="rounded-xl bg-muted/60 p-3 text-sm">
                    <span className={cn("rounded px-1.5 py-0.5 text-[10px] font-extrabold", c.kind === "falta_gente" ? "bg-destructive-soft text-destructive" : c.kind === "falta_vaga" ? "bg-warning-soft text-cta-ink" : "bg-success-soft text-success")}>{t.tag}</span>
                    <div className="mt-1 font-bold">{t.title}</div>
                    <p className="text-muted-foreground">{t.text}</p>
                    {c.kind !== "falta_vaga" && <Link to="/admin/campanhas" search={{ cidade: c.city, uf: c.state }} className="mt-1 inline-block text-xs font-bold text-primary">Fazer campanha aqui →</Link>}
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </div>
      <section className={card}>
        <h2 className="font-semibold">Evolução por mês</h2>
        {conclusion && <p className="text-sm text-muted-foreground">{conclusion}</p>}
        <div className="mt-2 flex gap-4 text-xs">
          <span className="flex items-center gap-1.5"><span className="h-0.5 w-4" style={{ background: VIOLET }} />Publicadas</span>
          <span className="flex items-center gap-1.5"><span className="h-0.5 w-4" style={{ background: ORANGE }} />Preenchidas</span>
        </div>
        {monthly.isLoading ? <Spinner /> : (
          <div className="mt-2 h-64">
            <ResponsiveContainer>
              <LineChart data={months} margin={{ top: 8, right: 16, left: -16, bottom: 0 }}>
                <CartesianGrid vertical={false} stroke="#e7e2ee" />
                <XAxis dataKey="label" fontSize={12} tickLine={false} axisLine={false} />
                <YAxis allowDecimals={false} fontSize={12} tickLine={false} axisLine={false} />
                <Tooltip formatter={(v: number, n: string) => [v, n === "published" ? "Publicadas" : "Preenchidas"]} />
                <Line type="monotone" dataKey="published" stroke={VIOLET} strokeWidth={2} dot={{ r: 4 }} activeDot={{ r: 6 }} />
                <Line type="monotone" dataKey="filled" stroke={ORANGE} strokeWidth={2} dot={{ r: 4 }} activeDot={{ r: 6 }} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        )}
      </section>
    </div>
  );
}

function CityTab({ args }: { args: Args }) {
  const q = useQuery({ queryKey: ["market-by-city", args], staleTime: FIVE_MIN, queryFn: rpc<{ city: string; state: string; jobs: number; applicants_per_job: number; filled_pct: number; hours_to_fill: number | null }[]>("admin_market_by_city", args) });
  if (q.isLoading) return <Spinner />;
  const rows = q.data ?? [];
  return (
    <div className="overflow-x-auto rounded-2xl border bg-card shadow-card">
      <table className="w-full min-w-[620px] text-sm">
        <thead className="bg-muted text-left text-xs uppercase text-muted-foreground">
          <tr><th className="p-3">Cidade</th><th className="p-3">Vagas</th><th className="p-3">Candidatos por vaga</th><th className="p-3">Preenchidas</th><th className="p-3">Tempo para encher</th></tr>
        </thead>
        <tbody>
          {!rows.length && <tr><td colSpan={5} className="p-4 text-muted-foreground">Sem vagas no período.</td></tr>}
          {rows.map((r) => {
            const ok = r.jobs >= MIN_SAMPLE;
            return (
              <tr key={`${r.city}-${r.state}`} className="border-t">
                <td className="p-3 font-semibold">{r.city}/{r.state}</td>
                <td className="p-3">{r.jobs}</td>
                <td className={cn("p-3", ok && r.applicants_per_job < 2 && "font-bold text-destructive")}>{ok ? String(r.applicants_per_job).replace(".", ",") : few}</td>
                <td className={cn("p-3", ok && r.filled_pct < 70 && "font-bold text-destructive")}>{ok ? `${String(r.filled_pct).replace(".", ",")}%` : few}</td>
                <td className={cn("p-3", ok && (r.hours_to_fill ?? 0) > 72 && "font-bold text-destructive")}>{ok ? fillTime(r.hours_to_fill) : few}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function RoleTab({ args }: { args: Args }) {
  const q = useQuery({ queryKey: ["market-by-role", args], staleTime: FIVE_MIN, queryFn: rpc<{ category_id: string; name: string; jobs: number; positions: number; applicants_per_job: number; filled_pct: number; no_show_pct: number | null; mid_pay: number }[]>("admin_market_by_role", args) });
  if (q.isLoading) return <Spinner />;
  const rows = q.data ?? [];
  return (
    <div className="overflow-x-auto rounded-2xl border bg-card shadow-card">
      <table className="w-full min-w-[680px] text-sm">
        <thead className="bg-muted text-left text-xs uppercase text-muted-foreground">
          <tr><th className="p-3">Função</th><th className="p-3">Vagas</th><th className="p-3">Pessoas pedidas</th><th className="p-3">Candidatos por vaga</th><th className="p-3">Preenchidas</th><th className="p-3">Faltas</th><th className="p-3">Diária do meio</th></tr>
        </thead>
        <tbody>
          {!rows.length && <tr><td colSpan={7} className="p-4 text-muted-foreground">Sem vagas com função no período.</td></tr>}
          {rows.map((r) => {
            const ok = r.jobs >= MIN_SAMPLE;
            return (
              <tr key={r.category_id} className="border-t">
                <td className="p-3 font-semibold">{r.name}</td>
                <td className="p-3">{r.jobs}</td>
                <td className="p-3">{r.positions}</td>
                <td className={cn("p-3", ok && r.applicants_per_job < 2 && "font-bold text-destructive")}>{ok ? String(r.applicants_per_job).replace(".", ",") : few}</td>
                <td className={cn("p-3", ok && r.filled_pct < 70 && "font-bold text-destructive")}>{ok ? `${String(r.filled_pct).replace(".", ",")}%` : few}</td>
                <td className={cn("p-3", ok && (r.no_show_pct ?? 0) > 10 && "font-bold text-destructive")}>{ok ? (r.no_show_pct == null ? "—" : `${String(r.no_show_pct).replace(".", ",")}%`) : few}</td>
                <td className="p-3">{ok ? brl(r.mid_pay) : few}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function PayTab({ args }: { args: Args }) {
  const roles = useQuery({ queryKey: ["market-by-role", args], staleTime: FIVE_MIN, queryFn: rpc<{ category_id: string; name: string; jobs: number }[]>("admin_market_by_role", args) });
  const cities = useQuery({ queryKey: ["market-top-cities", args, 8], staleTime: FIVE_MIN, queryFn: rpc<{ city: string; state: string; jobs: number }[]>("admin_market_top_cities", { ...args, _limit: 8 }) });
  const [cat, setCat] = useState("");
  const [place, setPlace] = useState("");
  const catId = cat || roles.data?.[0]?.category_id || "";
  const list = cities.data ?? [];
  const pays = useQueries({
    queries: list.map((c) => ({
      queryKey: ["market-pay", c.city, c.state], staleTime: FIVE_MIN,
      queryFn: rpc<MarketPay[]>("market_pay", { _city: c.city, _state: c.state }),
    })),
  });
  if (roles.isLoading || cities.isLoading) return <Spinner />;
  if (!roles.data?.length || !list.length) return <p className="text-sm text-muted-foreground">Ainda não há vagas com função preenchidas para mostrar a remuneração.</p>;
  const perCity = list.map((c, i) => ({ ...c, pay: (pays[i]?.data ?? []).find((m) => m.category_id === catId) }));
  const chosen = perCity.find((c) => `${c.city}|${c.state}` === place) ?? perCity.find((c) => c.pay) ?? perCity[0]!;
  const withPay = perCity.filter((c) => c.pay);
  const lo = Math.min(...withPay.map((c) => Number(c.pay!.low))), hi = Math.max(...withPay.map((c) => Number(c.pay!.high)));
  const pos = (v: number) => (hi > lo ? ((v - lo) / (hi - lo)) * 100 : 50);
  const roleName = roles.data.find((r) => r.category_id === catId)?.name ?? "";

  return (
    <div className="grid gap-4 lg:grid-cols-[320px_1fr]">
      <section className={cn(card, "space-y-3")}>
        <label className="block text-sm font-semibold">Função
          <select value={catId} onChange={(e) => setCat(e.target.value)} className="mt-1 h-10 w-full rounded-lg border border-input bg-card px-2">
            {roles.data.map((r) => <option key={r.category_id} value={r.category_id}>{r.name}</option>)}
          </select>
        </label>
        <label className="block text-sm font-semibold">Cidade
          <select value={`${chosen.city}|${chosen.state}`} onChange={(e) => setPlace(e.target.value)} className="mt-1 h-10 w-full rounded-lg border border-input bg-card px-2">
            {perCity.map((c) => <option key={`${c.city}|${c.state}`} value={`${c.city}|${c.state}`}>{c.city}/{c.state}</option>)}
          </select>
        </label>
        {chosen.pay ? (
          <div>
            <div className="text-sm text-muted-foreground">{roleName} em {chosen.city}{chosen.pay.scope === "estado" ? ` (dados do estado ${chosen.state})` : ""}</div>
            <div className="font-display text-4xl font-extrabold" style={{ color: VIOLET }}>{brl(chosen.pay.mid)}</div>
            <div className="text-sm">metade das vagas paga de {brl(chosen.pay.low)} a {brl(chosen.pay.high)}</div>
            <div className="text-xs text-muted-foreground">{chosen.pay.sample} vagas preenchidas nos últimos 90 dias</div>
          </div>
        ) : <p className="text-sm text-muted-foreground">Poucos dados ainda para {roleName} aqui (menos de {MIN_SAMPLE} vagas preenchidas em 90 dias).</p>}
      </section>
      <section className={card}>
        <h2 className="font-semibold">{roleName}: faixa por cidade</h2>
        <p className="text-sm text-muted-foreground">Linha = metade das vagas; ponto = valor do meio. Últimos 90 dias.</p>
        {!withPay.length ? <p className="mt-3 text-sm text-muted-foreground">Poucos dados ainda.</p> : (
          <ul className="mt-4 space-y-3">
            {perCity.map((c) => (
              <li key={`${c.city}-${c.state}`} className="grid grid-cols-[130px_1fr_80px] items-center gap-3 text-sm">
                <span className="truncate">{c.city}/{c.state}</span>
                {c.pay ? (
                  <span className="relative h-4" title={`${brl(c.pay.low)} a ${brl(c.pay.high)} · meio ${brl(c.pay.mid)} · ${c.pay.sample} vagas`}>
                    <span className="absolute top-1.5 h-1 rounded-full" style={{ left: `${pos(Number(c.pay.low))}%`, width: `${Math.max(1, pos(Number(c.pay.high)) - pos(Number(c.pay.low)))}%`, background: "#c4a6f7" }} />
                    <span className="absolute top-0 size-4 -translate-x-1/2 rounded-full border-2 border-white" style={{ left: `${pos(Number(c.pay.mid))}%`, background: VIOLET }} />
                  </span>
                ) : <span className="text-xs text-muted-foreground">Poucos dados ainda</span>}
                <strong className="text-right">{c.pay ? brl(c.pay.mid) : ""}</strong>
              </li>
            ))}
          </ul>
        )}
        {withPay.length > 0 && <div className="mt-2 flex justify-between pl-[142px] pr-[92px] text-xs text-muted-foreground"><span>{brl(lo)}</span><span>{brl(hi)}</span></div>}
      </section>
    </div>
  );
}
