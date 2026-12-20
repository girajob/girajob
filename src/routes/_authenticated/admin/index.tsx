import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { ChevronRight } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { CompanyLogo, Spinner } from "@/components/gj";
import { brl, fmtDate } from "@/lib/format";
import { useMediaUrl } from "@/lib/media";
import { useMe } from "@/lib/session";
import { EnableNoticesCard } from "@/components/notices";
import { ago, deltaText, eventSeal, HOME_PERIOD_LABEL, homeRange, weeksConclusion, type HomePeriod } from "@/lib/admin-home";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/admin/")({
  head: () => ({ meta: [{ title: "Painel — GiraJob" }] }),
  component: AdminHome,
});

type Recent = { id: string; title: string; banner_url: string | null; city: string | null; venue: string | null; starts_at: string; published: string; positions: number; hired: number; company: string; logo_url: string | null };
type Client = { id: string; name: string; logo_url: string | null; city: string | null; events: number; hired: number; filled_pct: number | null; last_event: string | null; plan: string | null; spark: number[] };
type Home = {
  kpis: { events: number; events_prev: number; positions: number; hired: number; hired_prev: number; filled_pct: number | null; clients: number; clients_prev: number; new_clients: number; companies: number; fees: number; fees_prev: number; fees_open: number };
  weeks: { week: string; events: number }[];
  todo: { professionals: number; incidents: number; fee_people: number; live: number };
  recent: Recent[];
  clients: Client[];
  clients_share: number | null;
  idle: { count: number; list: { id: string; name: string; logo_url: string | null; events: number; last_event: string }[] };
};

const VIOLET = "#5b12e0";
const CLIENT_COLORS = ["#f07a2e", "#5b12e0", "#1f8a55", "#c0399f", "#2f6fd0", "#8a8296", "#b06a12", "#0e7c86"];
const card = "rounded-2xl border bg-card p-5 shadow-card";

function AdminHome() {
  const { data: me } = useMe();
  const [period, setPeriod] = useState<HomePeriod>("30d");
  const [sort, setSort] = useState<"events" | "hired">("events");
  // Same cache as the menu counts (admin layout).
  const navCounts = useQuery({
    queryKey: ["admin-nav-counts"],
    staleTime: 60_000,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("admin_nav_counts");
      if (error) throw error;
      return data as unknown as { pay_late?: number };
    },
  });
  const payLate = navCounts.data?.pay_late ?? 0;
  const r = homeRange(period);
  // Minute precision keeps the cache key stable while the screen is open.
  const from = new Date(Math.floor(r.from.getTime() / 60_000) * 60_000).toISOString();
  const to = new Date(Math.ceil(r.to.getTime() / 60_000) * 60_000).toISOString();
  const q = useQuery({
    queryKey: ["admin-home", period, from.slice(0, 13)],
    staleTime: 60_000,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("admin_home", { _from: from, _to: to });
      if (error) throw error;
      return data as unknown as Home;
    },
  });
  const first = (me?.profile?.full_name ?? "").split(" ")[0];
  const hour = Number(new Date().toLocaleString("en-US", { hour: "numeric", hourCycle: "h23", timeZone: "America/Sao_Paulo" }));
  const hello = hour < 12 ? "Bom dia" : hour < 18 ? "Boa tarde" : "Boa noite";
  const today = new Date().toLocaleDateString("pt-BR", { weekday: "long", day: "numeric", month: "long", timeZone: "America/Sao_Paulo" });
  const h = q.data;

  return (
    <div className="space-y-6">
      <EnableNoticesCard />
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl font-extrabold tracking-tight">{hello}{first ? `, ${first}` : ""}</h1>
          <p className="text-sm text-muted-foreground first-letter:uppercase">{today} · o GiraJob {period === "hoje" ? "hoje" : period === "ano" ? "neste ano" : `nos últimos ${HOME_PERIOD_LABEL[period]}`}</p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <div role="group" aria-label="Período" className="flex gap-1 rounded-xl bg-muted p-1">
            {(Object.keys(HOME_PERIOD_LABEL) as HomePeriod[]).map((p) => (
              <button key={p} type="button" aria-pressed={period === p} onClick={() => setPeriod(p)}
                className={cn("min-h-9 rounded-lg px-3 text-sm font-semibold", period === p ? "bg-card text-foreground shadow-sm" : "text-muted-foreground")}>{HOME_PERIOD_LABEL[p]}</button>
            ))}
          </div>
          {!!h?.todo.live && (
            <Link to="/admin/ao-vivo" className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-sidebar px-4 text-sm font-semibold text-sidebar-foreground">
              <span className="size-2.5 rounded-full bg-[#2fd07a]" aria-hidden="true" />{h.todo.live} {h.todo.live === 1 ? "evento acontecendo" : "eventos acontecendo"} agora
            </Link>
          )}
        </div>
      </div>

      {q.isLoading ? <Spinner /> : q.isError || !h ? <p role="alert" className="text-sm text-destructive">Não foi possível carregar o painel agora.</p> : (
        <>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <Kpi bg={VIOLET} fg="#ffffff" label="Eventos lançados" value={String(h.kpis.events)} delta={deltaText(h.kpis.events, h.kpis.events_prev, r.prevLabel)} note={`${h.kpis.positions} vagas abertas neles`} />
            <Kpi bg="#f07a2e" fg="#0d0822" label="Pessoas contratadas" value={String(h.kpis.hired)} delta={deltaText(h.kpis.hired, h.kpis.hired_prev, r.prevLabel)} note={h.kpis.filled_pct != null ? `${h.kpis.filled_pct}% das vagas preenchidas` : "Sem vagas no período"} />
            <Kpi bg="#d8f0e3" fg="#0b3d25" label="Clientes ativos" value={String(h.kpis.clients)} delta={h.kpis.new_clients ? `${h.kpis.new_clients} ${h.kpis.new_clients === 1 ? "novo" : "novos"} no período` : deltaText(h.kpis.clients, h.kpis.clients_prev, r.prevLabel)} note={`de ${h.kpis.companies} empresas cadastradas`} />
            <Kpi bg="#0d0822" fg="#f4ede2" label="Taxas da GiraJob" value={brl(h.kpis.fees).replace(",00", "")} delta={deltaText(Number(h.kpis.fees), Number(h.kpis.fees_prev), r.prevLabel)} note={Number(h.kpis.fees_open) > 0 ? `${brl(h.kpis.fees_open)} ainda em aberto` : "Nenhuma taxa em aberto"} />
          </div>

          <div className="grid gap-4 lg:grid-cols-[minmax(0,3fr)_minmax(0,1.2fr)]">
            <Weeks weeks={h.weeks} />
            <section className={cn(card, "space-y-2")}>
              <h2 className="text-lg font-bold">Precisa de você</h2>
              <Todo to="/admin/cadastros" n={h.todo.professionals} title="Cadastros para conferir" sub="Trabalhadores esperando aprovação" />
              <Todo to="/admin/ocorrencias" n={h.todo.incidents} title="Ocorrências para decidir" sub="Com resposta ou prazo de 48 h vencido" bad />
              <Todo to="/admin/financeiro" n={h.todo.fee_people} title="Pessoas com taxa em aberto" sub="Empresa pagou direto; falta a taxa" bad />
              <Todo to="/admin/pagamentos-equipes" n={payLate} title="Empresas atrasadas no pagamento" sub="7 dias sem baixa ou alguém disse “Não recebi”" bad />
              <Todo to="/admin/ao-vivo" n={h.todo.live} title="Eventos acontecendo agora" sub="Acompanhe entradas e atrasos" />
            </section>
          </div>

          <section className="space-y-3">
            <h2 className="text-lg font-bold">Últimos eventos lançados</h2>
            {!h.recent.length ? <p className="text-sm text-muted-foreground">Nenhum evento publicado ainda.</p> : (
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
                {h.recent.map((e, i) => <EventCard key={e.id} e={e} color={CLIENT_COLORS[i % CLIENT_COLORS.length]!} />)}
              </div>
            )}
          </section>

          <div className="grid gap-4 xl:grid-cols-[minmax(0,3fr)_minmax(0,1.1fr)]">
            <Clients clients={h.clients} share={h.clients_share} total={h.kpis.events} sort={sort} onSort={setSort} />
            <section className="space-y-3 rounded-2xl bg-sidebar p-5 text-sidebar-foreground">
              <div>
                <p className="text-xs font-bold tracking-wider text-[#ffb48a]">PARA O COMERCIAL</p>
                <h2 className="text-lg font-bold">Clientes parados</h2>
                <p className="text-sm opacity-75">{h.idle.count ? `${h.idle.count} ${h.idle.count === 1 ? "empresa" : "empresas"} sem lançar evento há mais de 30 dias. As que mais usavam:` : "Nenhum cliente parado há mais de 30 dias."}</p>
              </div>
              <ul>
                {h.idle.list.map((c) => (
                  <li key={c.id} className="flex items-center gap-3 border-t border-white/10 py-2.5">
                    <CompanyLogo name={c.name} path={c.logo_url} size="sm" />
                    <span className="min-w-0 flex-1 text-sm"><strong className="block truncate">{c.name}</strong><span className="opacity-70">{c.events} eventos antes · parado há {Math.floor((Date.now() - new Date(c.last_event).getTime()) / 86_400_000)} dias</span></span>
                    <Link to="/admin/auditoria" className="inline-flex min-h-9 items-center rounded-lg bg-[#f07a2e] px-3 text-xs font-bold text-[#0d0822]">Ver cliente</Link>
                  </li>
                ))}
              </ul>
            </section>
          </div>
        </>
      )}
    </div>
  );
}

function Kpi({ bg, fg, label, value, delta, note }: { bg: string; fg: string; label: string; value: string; delta: string | null; note: string }) {
  return (
    <div className="flex flex-col gap-1 rounded-2xl p-5" style={{ background: bg, color: fg }}>
      <p className="text-sm font-semibold opacity-85">{label}</p>
      <p className="font-display text-4xl font-extrabold tracking-tight">{value}</p>
      <p className="text-sm font-semibold">{delta ?? "Sem período anterior para comparar"}</p>
      <p className="text-sm opacity-80">{note}</p>
    </div>
  );
}

function Todo({ to, n, title, sub, bad }: { to: string; n: number; title: string; sub: string; bad?: boolean }) {
  return (
    <Link to={to as never} className={cn("flex min-h-14 items-center gap-3 rounded-xl px-3 py-2", n && bad ? "bg-destructive-soft" : "bg-muted/60")}>
      <span className={cn("min-w-10 font-display text-2xl font-extrabold", n ? (bad ? "text-destructive" : "text-primary") : "text-muted-foreground")}>{n}</span>
      <span className="min-w-0 flex-1 text-sm"><strong className="block font-semibold">{title}</strong><span className="text-muted-foreground">{sub}</span></span>
      <ChevronRight className="size-4 text-muted-foreground" />
    </Link>
  );
}

function Weeks({ weeks }: { weeks: Home["weeks"] }) {
  const max = Math.max(1, ...weeks.map((w) => w.events));
  const conclusion = weeksConclusion(weeks.map((w) => w.events));
  const label = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString("pt-BR", { day: "numeric", month: "numeric" });
  return (
    <section className={cn(card, "space-y-3")}>
      <div>
        <h2 className="text-lg font-bold">Eventos lançados por semana</h2>
        <p className="text-sm text-muted-foreground">{conclusion ?? "Últimas 8 semanas."} A última barra é a semana atual, ainda em andamento.</p>
      </div>
      <div role="img" aria-label={`Eventos por semana: ${weeks.map((w) => w.events).join(", ")}`} className="flex h-56 items-end gap-3 border-b pt-2">
        {weeks.map((w, i) => {
          const current = i === weeks.length - 1;
          return (
            <div key={w.week} title={`Semana de ${label(w.week)}: ${w.events} eventos`} className="flex h-full flex-1 flex-col items-center justify-end gap-1.5">
              <span className="text-xs font-bold">{w.events}</span>
              <span className="w-full max-w-14 rounded-t-md" style={{ height: `${Math.max(2, (w.events / max) * 85)}%`, background: current ? "#d6c2ff" : VIOLET }} />
            </div>
          );
        })}
      </div>
      <div className="flex gap-3">{weeks.map((w) => <span key={w.week} className="flex-1 text-center text-xs text-muted-foreground">{label(w.week)}</span>)}</div>
    </section>
  );
}

function EventCard({ e, color }: { e: Recent; color: string }) {
  const banner = useMediaUrl(e.banner_url);
  const seal = eventSeal(e);
  const pct = e.positions ? Math.min(100, Math.round((e.hired / e.positions) * 100)) : 0;
  const tone = { ok: "text-success", info: "text-primary", bad: "text-destructive", muted: "text-muted-foreground" }[seal.tone];
  const bar = { ok: "#1f8a55", info: VIOLET, bad: "#b3192c", muted: "#8a8296" }[seal.tone];
  return (
    <Link to="/admin/eventos/$id" params={{ id: e.id }} className="flex flex-col overflow-hidden rounded-2xl border bg-card shadow-card transition hover:border-primary">
      <div className="relative aspect-video overflow-hidden" style={{ background: `${color}22` }}>
        {banner ? <img src={banner} alt="" className="absolute inset-0 size-full object-cover" loading="lazy" />
          : <span aria-hidden="true" className="grid size-full place-items-center font-display text-5xl font-extrabold" style={{ color }}>{e.title.trim()[0]?.toUpperCase()}</span>}
        <span className={cn("absolute left-2.5 top-2.5 rounded-md bg-white px-2 py-0.5 text-[11px] font-extrabold uppercase", tone)}>{seal.label}</span>
      </div>
      <div className="flex flex-1 flex-col gap-2 p-4">
        <div className="flex items-center gap-2 text-xs text-muted-foreground">
          <CompanyLogo name={e.company} path={e.logo_url} size="sm" />
          <span className="truncate">{e.company} · {ago(e.published)}</span>
        </div>
        <h3 className="font-bold leading-snug">{e.title}</h3>
        <p className="text-xs text-muted-foreground">{fmtDate(e.starts_at)}{e.venue ? ` · ${e.venue}` : ""}{e.city ? `, ${e.city}` : ""}</p>
        <div className="mt-auto flex items-center gap-2">
          <span className="h-2 flex-1 rounded-full bg-muted"><span className="block h-2 rounded-full" style={{ width: `${pct}%`, background: bar }} /></span>
          <span className="text-xs font-bold">{e.hired} de {e.positions}</span>
        </div>
      </div>
    </Link>
  );
}

function Clients({ clients, share, total, sort, onSort }: { clients: Client[]; share: number | null; total: number; sort: "events" | "hired"; onSort: (s: "events" | "hired") => void }) {
  const rows = [...clients].sort((a, b) => sort === "events" ? b.events - a.events || b.hired - a.hired : b.hired - a.hired).slice(0, 6);
  const top = rows.reduce((s, c) => s + Number(c.events), 0);
  return (
    <section className={cn(card, "min-w-0 space-y-3")}>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold">Clientes que mais usam</h2>
          <p className="text-sm text-muted-foreground">
            {rows.length ? `${rows.length === 1 ? "Este cliente lançou" : `Estes ${rows.length} clientes lançaram`} ${top} dos ${total} eventos${share != null ? ` (${share}%)` : ""} no período.` : "Nenhum evento no período."}
          </p>
        </div>
        <div role="group" aria-label="Ordenar clientes" className="flex gap-1 rounded-xl bg-muted p-1">
          {([["events", "Mais eventos"], ["hired", "Mais contratados"]] as const).map(([k, l]) => (
            <button key={k} type="button" aria-pressed={sort === k} onClick={() => onSort(k)}
              className={cn("min-h-9 rounded-lg px-3 text-xs font-semibold", sort === k ? "bg-card shadow-sm" : "text-muted-foreground")}>{l}</button>
          ))}
        </div>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[680px] text-sm">
          <thead className="text-left text-[11px] uppercase tracking-wide text-muted-foreground">
            <tr className="border-b"><th className="w-8 py-2" /><th className="py-2">Cliente</th><th className="py-2">Eventos</th><th className="py-2">Contratados</th><th className="py-2">Preenchidas</th><th className="py-2">Últimas 8 semanas</th><th className="py-2">Último evento</th></tr>
          </thead>
          <tbody>
            {rows.map((c, i) => {
              const color = CLIENT_COLORS[i % CLIENT_COLORS.length]!;
              const smax = Math.max(1, ...c.spark);
              const low = c.filled_pct != null && c.filled_pct < 70;
              return (
                <tr key={c.id} className="border-b last:border-0">
                  <td className="py-3 font-display text-lg font-extrabold text-muted-foreground">{i + 1}</td>
                  <td className="py-3">
                    <span className="flex items-center gap-2.5">
                      <CompanyLogo name={c.name} path={c.logo_url} size="sm" />
                      <span className="min-w-0"><strong className="block truncate font-semibold">{c.name}</strong><span className="text-xs text-muted-foreground">{[c.city, c.plan ? `Plano ${c.plan}` : null].filter(Boolean).join(" · ") || "—"}</span></span>
                    </span>
                  </td>
                  <td className="py-3 font-display text-xl font-extrabold">{c.events}</td>
                  <td className="py-3">{c.hired}</td>
                  <td className="py-3">
                    {c.filled_pct == null ? "—" : (
                      <span className="flex items-center gap-2">
                        <span className="h-1.5 w-16 rounded-full bg-muted"><span className="block h-1.5 rounded-full" style={{ width: `${Math.min(100, c.filled_pct)}%`, background: low ? "#b3192c" : "#1f8a55" }} /></span>
                        <span className={cn("font-semibold", low ? "text-destructive" : "text-success")}>{c.filled_pct}%</span>
                      </span>
                    )}
                  </td>
                  <td className="py-3">
                    <span role="img" aria-label={`Eventos nas últimas 8 semanas: ${c.spark.join(", ")}`} className="flex h-7 w-28 items-end gap-[3px]">
                      {c.spark.map((v, k) => <span key={k} className="flex-1 rounded-sm" style={{ height: `${Math.max(8, (v / smax) * 100)}%`, background: color, opacity: v ? 1 : 0.2 }} />)}
                    </span>
                  </td>
                  <td className="py-3 text-xs text-muted-foreground">{c.last_event ? ago(c.last_event) : "—"}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}
