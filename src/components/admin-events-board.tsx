import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, Banknote, CalendarClock, ChevronRight, UserX, Users } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { CompanyLogo, Spinner } from "@/components/gj";
import { fmtDate, fmtTime } from "@/lib/format";
import { groupByDay, pct, seal, startsIn, type Board, type BoardEvent, type Tab } from "@/lib/admin-events";
import { cn } from "@/lib/utils";

const TONE = {
  ok: "bg-success/10 text-success", bad: "bg-destructive/10 text-destructive", warn: "bg-cta-soft text-cta-ink",
  muted: "bg-muted text-muted-foreground", info: "bg-primary-soft text-primary",
} as const;
const BAR = { ok: "bg-success", bad: "bg-destructive", warn: "bg-cta", muted: "bg-muted-foreground/50", info: "bg-primary" } as const;

/** Admin panel: next events, live, done and cancelled, with counters (admin_events_board). */
export function AdminEventsBoard() {
  const [tab, setTab] = useState<Tab>("upcoming");
  const q = useQuery({
    queryKey: ["admin-events-board"],
    staleTime: 60_000,
    refetchInterval: 120_000,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("admin_events_board");
      if (error) throw error;
      return data as unknown as Board;
    },
  });
  const b = q.data;
  if (q.isLoading) return <div className="grid place-items-center py-10"><Spinner /></div>;
  if (!b) return <p className="text-sm text-destructive">Não foi possível carregar os eventos.</p>;
  const c = b.counts;
  const tabs: { value: Tab; label: string; n: number }[] = [
    { value: "upcoming", label: "Próximos", n: c.upcoming },
    { value: "live", label: "Agora", n: c.live },
    { value: "done", label: "Realizados", n: c.done },
    { value: "cancelled", label: "Cancelados", n: c.cancelled },
  ];
  const list = b[tab];

  return (
    <section className="min-w-0 space-y-4">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-lg font-bold">Eventos</h2>
        <Link to="/admin/eventos" className="flex items-center text-sm font-semibold text-primary">Todos os eventos <ChevronRight className="size-4" /></Link>
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Count label="Hoje" value={c.today} note={c.live ? `${c.live} acontecendo agora` : "Nenhum acontecendo agora"} />
        <Count label="Próximos 7 dias" value={c.next7} note={c.next7_positions ? `${c.next7_positions} vagas · ${pct(c.next7_hired, c.next7_positions)}% preenchidas` : "Sem vagas na semana"} />
        <Count label="Próximos 30 dias" value={c.next30} note={`${c.next30_companies} ${c.next30_companies === 1 ? "empresa" : "empresas"}`} />
        <Count label="Realizados em 30 dias" value={c.done30} note={`${c.done30_worked} ${c.done30_worked === 1 ? "pessoa trabalhou" : "pessoas trabalharam"}`} />
      </div>

      {c.at_risk > 0 && (
        <button type="button" onClick={() => setTab("upcoming")}
          className="flex w-full items-center gap-2 rounded-xl border border-destructive/40 bg-destructive/10 px-4 py-3 text-left text-sm font-semibold text-destructive">
          <AlertTriangle className="size-4 shrink-0" />
          {c.at_risk === 1 ? "1 evento começa em menos de 48 h com vaga aberta" : `${c.at_risk} eventos começam em menos de 48 h com vagas abertas`}
        </button>
      )}

      <div className="flex flex-wrap gap-2" role="tablist">
        {tabs.map((t) => (
          <button key={t.value} type="button" role="tab" aria-selected={tab === t.value} onClick={() => setTab(t.value)}
            className={cn("rounded-full border px-3.5 py-1.5 text-sm font-semibold", tab === t.value ? "border-foreground bg-foreground text-background" : "bg-card")}>
            {t.label} <span className="opacity-70">{t.n}</span>
          </button>
        ))}
      </div>

      {!list.length ? (
        <p className="rounded-xl bg-muted p-4 text-sm text-muted-foreground">
          {tab === "upcoming" ? "Nenhum evento marcado nos próximos meses." : tab === "live" ? "Nenhum evento acontecendo agora." : tab === "done" ? "Nenhum evento realizado nos últimos 60 dias." : "Nenhum evento cancelado nos últimos 60 dias."}
        </p>
      ) : tab === "upcoming" ? (
        <div className="min-w-0 space-y-4">
          {groupByDay(list).map((g) => (
            <div key={g.label} className="space-y-2">
              <p className="text-sm font-bold text-muted-foreground">{g.label}</p>
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">{g.events.map((e) => <EventRow key={e.id} e={e} tab={tab} />)}</div>
            </div>
          ))}
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">{list.map((e) => <EventRow key={e.id} e={e} tab={tab} />)}</div>
      )}
    </section>
  );
}

function Count({ label, value, note }: { label: string; value: number; note: string }) {
  return (
    <div className="rounded-2xl border bg-card p-4 shadow-card">
      <p className="text-xs font-semibold text-muted-foreground">{label}</p>
      <p className="font-display text-2xl font-extrabold leading-tight">{value} {value === 1 ? "evento" : "eventos"}</p>
      <p className="text-xs text-muted-foreground">{note}</p>
    </div>
  );
}

function EventRow({ e, tab }: { e: BoardEvent; tab: Tab }) {
  const s = seal(e, tab);
  const done = tab === "done";
  return (
    <Link to="/admin/eventos/$id" params={{ id: e.id }} className="block min-w-0 rounded-2xl border bg-card p-4 shadow-card transition hover:border-primary">
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-start gap-2.5">
          <CompanyLogo name={e.company} path={e.logo_url} size="sm" />
          <div className="min-w-0">
            <p className="truncate font-bold leading-tight">{e.title}</p>
            <p className="truncate text-xs text-muted-foreground">{e.company}{e.city ? ` · ${e.city}` : ""} · {done ? fmtDate(e.starts_at) : `${fmtTime(e.starts_at)} às ${fmtTime(e.ends_at)}`}</p>
          </div>
        </div>
        <span className={cn("shrink-0 rounded-md px-2 py-0.5 text-[11px] font-extrabold uppercase", TONE[s.tone])}>{s.label}</span>
      </div>
      {done ? (
        <div className="mt-3 grid grid-cols-2 gap-1.5 text-xs">
          <span className="flex items-center gap-1"><Users className="size-3.5" /> {e.worked} de {e.positions} trabalharam</span>
          <span className={cn("flex items-center gap-1", e.no_show ? "text-destructive" : "text-muted-foreground")}><UserX className="size-3.5" /> {e.no_show ? `${e.no_show} ${e.no_show === 1 ? "falta" : "faltas"}` : "Sem faltas"}</span>
          <span className={cn("col-span-2 flex items-center gap-1", e.pay_open ? "font-semibold text-cta-ink" : "text-muted-foreground")}>
            <Banknote className="size-3.5" /> {e.pay_open ? `${e.pay_open} ${e.pay_open === 1 ? "pagamento pendente" : "pagamentos pendentes"}` : "Pagamentos em dia"}
          </span>
        </div>
      ) : (
        <>
          <div className="mt-3 h-1.5 rounded-full bg-muted"><div className={cn("h-1.5 rounded-full", BAR[s.tone])} style={{ width: `${pct(e.hired, e.positions)}%` }} /></div>
          <p className="mt-1.5 flex flex-wrap items-center gap-x-1 gap-y-0.5 text-xs text-muted-foreground">
            {e.hired} de {e.positions} contratados · {e.confirmed} {e.confirmed === 1 ? "confirmou" : "confirmaram"}
            {tab === "upcoming" && <span className="inline-flex items-center gap-1 whitespace-nowrap"><span aria-hidden="true">·</span><CalendarClock className="size-3.5" /> {startsIn(e.starts_at)}</span>}
          </p>
        </>
      )}
    </Link>
  );
}
