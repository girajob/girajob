import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { AlertTriangle, ArrowUpRight, CalendarClock, Download, Repeat, Search, TrendingUp, Wallet } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { EmptyState, PageHeader, Spinner, StatCard } from "@/components/gj";
import { brl, fmtDate } from "@/lib/format";
import { changeText, monthLabel, PERIODS, periodRange, revenueCsv, SOURCES, sumSources, type PeriodKey, type Revenue, type RevenueCompany } from "@/lib/revenue";

export const Route = createFileRoute("/_authenticated/admin/receita")({
  head: () => ({ meta: [{ title: "Ganhos da GiraJob" }] }),
  component: RevenuePage,
});

type Sort = "total" | "mrr" | "aberto" | "nome";

function RevenuePage() {
  const [period, setPeriod] = useState<PeriodKey>("mes");
  const range = periodRange(period);
  const q = useQuery({
    queryKey: ["admin-receita", range.from, range.to],
    queryFn: async () => {
      const { data, error } = await supabase.rpc("admin_revenue", { _from: range.from, _to: range.to });
      if (error) throw error;
      return data as unknown as Revenue;
    },
  });
  const r = q.data;
  const total = sumSources(r?.by_source);
  const prevTotal = sumSources(r?.prev_by_source);

  return (
    <div className="space-y-6">
      <PageHeader title="Ganhos da GiraJob" subtitle="Só o que é da GiraJob: planos e cobranças pagas pelas empresas e a taxa dos profissionais. O que as empresas pagam às equipes não entra." />
      <div className="flex flex-wrap gap-2">
        {PERIODS.map((p) => (
          <button key={p.key} type="button" onClick={() => setPeriod(p.key)}
            className={`rounded-full border px-3 py-1.5 text-sm font-semibold ${period === p.key ? "border-transparent bg-foreground text-background" : "bg-card"}`}>{p.label}</button>
        ))}
        <span className="self-center text-xs text-muted-foreground">{fmtDate(range.from + "T12:00:00")} a {fmtDate(range.to + "T12:00:00")} · comparado ao período anterior do mesmo tamanho</span>
      </div>

      {q.isLoading || !r ? <Spinner /> : (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <StatCard label="Receita no período" value={brl(total)} icon={TrendingUp} hint={`${changeText(total, prevTotal)} · antes ${brl(prevTotal)}`} />
            <StatCard label="Receita recorrente" value={brl(r.mrr)} icon={Repeat} hint="Soma das mensalidades ativas, por mês" />
            <StatCard label="Em aberto" value={brl(r.open)} icon={CalendarClock} hint={r.overdue > 0 ? `${brl(r.overdue)} atrasado` : "Nada atrasado"} />
            <StatCard label="Líquido" value={brl(total - r.seller_commissions)} icon={Wallet} hint={`Menos ${brl(r.seller_commissions)} de comissão de vendedores`} />
          </div>

          <section className="space-y-3">
            <h2 className="text-lg font-extrabold">De onde veio</h2>
            <ul className="divide-y rounded-2xl border bg-card shadow-card">
              {SOURCES.map((s) => {
                const v = Number(r.by_source[s.key] ?? 0);
                const before = Number(r.prev_by_source[s.key] ?? 0);
                const share = total > 0 ? (v / total) * 100 : 0;
                return (
                  <li key={s.key} className="space-y-1.5 p-3">
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                      <span><span className="font-bold">{s.label}</span> <span className="text-xs text-muted-foreground">· {s.hint}</span></span>
                      <span className="font-bold tabular-nums">{brl(v)} <span className="text-xs font-semibold text-muted-foreground">{changeText(v, before)}</span></span>
                    </div>
                    <div className="h-1.5 overflow-hidden rounded-full bg-muted" aria-hidden>
                      <div className="h-full rounded-full bg-primary" style={{ width: `${share}%` }} />
                    </div>
                  </li>
                );
              })}
            </ul>
          </section>

          <TopPayers rows={r.companies} />

          <section className="space-y-3">
            <h2 className="text-lg font-extrabold">Últimos 6 meses</h2>
            <MonthsTable months={r.months} />
          </section>

          <section className="space-y-3">
            <h2 className="text-lg font-extrabold">Empresas por plano</h2>
            <div className="overflow-x-auto rounded-2xl border bg-card shadow-card">
              <table className="w-full text-sm">
                <thead className="bg-muted text-left text-xs uppercase text-muted-foreground">
                  <tr><th className="p-3">Plano</th><th className="p-3 text-right">Empresas</th><th className="p-3 text-right">Recorrente/mês</th><th className="p-3 text-right">Recebido no período</th></tr>
                </thead>
                <tbody>
                  {r.plans.map((p) => (
                    <tr key={p.plan + p.kind} className="border-t">
                      <td className="p-3 font-semibold">{p.plan}</td>
                      <td className="p-3 text-right tabular-nums">{p.companies}</td>
                      <td className="p-3 text-right tabular-nums">{p.mrr > 0 ? brl(p.mrr) : "—"}</td>
                      <td className="p-3 text-right tabular-nums">{brl(p.paid)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <CompaniesSection rows={r.companies} />
        </>
      )}
    </div>
  );
}

/** The companies that paid GiraJob the most in the period (plans and charges; workers' fees apart). */
function TopPayers({ rows }: { rows: RevenueCompany[] }) {
  const top = [...rows].filter((c) => Number(c.paid_company) > 0).sort((a, b) => Number(b.paid_company) - Number(a.paid_company)).slice(0, 5);
  if (!top.length) return null;
  const max = Number(top[0]?.paid_company ?? 1);
  return (
    <section className="space-y-3">
      <h2 className="text-lg font-extrabold">Empresas que mais pagam à GiraJob</h2>
      <ol className="space-y-2 rounded-2xl border bg-card p-3 shadow-card">
        {top.map((c, i) => (
          <li key={c.company_id} className="space-y-1 text-sm">
            <div className="flex items-baseline justify-between gap-2">
              <span className="min-w-0 truncate"><span className="font-bold">{i + 1}. {c.name}</span> <span className="text-xs text-muted-foreground">· {c.plan_name}</span></span>
              <span className="font-bold tabular-nums">{brl(c.paid_company)}</span>
            </div>
            <div className="h-1.5 overflow-hidden rounded-full bg-muted" aria-hidden><div className="h-full rounded-full bg-primary" style={{ width: `${(Number(c.paid_company) / max) * 100}%` }} /></div>
          </li>
        ))}
      </ol>
    </section>
  );
}

function MonthsTable({ months }: { months: Revenue["months"] }) {
  const max = Math.max(1, ...months.map((m) => Number(m.companies) + Number(m.pro_fees)));
  return (
    <ul className="space-y-2 rounded-2xl border bg-card p-3 shadow-card">
      {months.map((m) => {
        const c = Number(m.companies), f = Number(m.pro_fees);
        return (
          <li key={m.month} className="grid grid-cols-[3.5rem_1fr_auto] items-center gap-3 text-sm">
            <span className="font-semibold text-muted-foreground">{monthLabel(m.month)}</span>
            <div className="flex h-3 overflow-hidden rounded-full bg-muted" title={`Empresas ${brl(c)} · Profissionais ${brl(f)}`}>
              <div className="h-full bg-primary" style={{ width: `${(c / max) * 100}%` }} />
              <div className="h-full bg-cta" style={{ width: `${(f / max) * 100}%` }} />
            </div>
            <span className="font-bold tabular-nums">{brl(c + f)}</span>
          </li>
        );
      })}
      <li className="flex gap-4 pt-1 text-xs text-muted-foreground">
        <span className="flex items-center gap-1.5"><span className="size-2.5 rounded-full bg-primary" /> Empresas</span>
        <span className="flex items-center gap-1.5"><span className="size-2.5 rounded-full bg-cta" /> Taxa dos profissionais</span>
      </li>
    </ul>
  );
}

function CompaniesSection({ rows }: { rows: RevenueCompany[] }) {
  const [q, setQ] = useState("");
  const [plan, setPlan] = useState("");
  const [sort, setSort] = useState<Sort>("total");
  const [onlyAlerts, setOnlyAlerts] = useState(false);
  const plans = useMemo(() => [...new Set(rows.map((r) => r.plan_name))].sort(), [rows]);
  const list = useMemo(() => {
    const words = q.trim().toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").split(/\s+/).filter(Boolean);
    const out = rows.filter((r) => {
      if (plan && r.plan_name !== plan) return false;
      if (onlyAlerts && !(r.upgrade_hint || r.churn_risk || r.overdue_amount > 0)) return false;
      const hay = `${r.name} ${r.seller ?? ""}`.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
      return words.every((w) => hay.includes(w));
    });
    const total = (r: RevenueCompany) => Number(r.paid_company) + Number(r.pro_fees);
    return out.sort((a, b) => sort === "nome" ? a.name.localeCompare(b.name)
      : sort === "mrr" ? Number(b.mrr) - Number(a.mrr)
      : sort === "aberto" ? Number(b.open_amount) - Number(a.open_amount)
      : total(b) - total(a));
  }, [rows, q, plan, sort, onlyAlerts]);

  function download() {
    const blob = new Blob(["\uFEFF" + revenueCsv(list)], { type: "text/csv;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "receita-por-empresa.csv";
    a.click();
    URL.revokeObjectURL(a.href);
  }

  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-extrabold">Ganhos por empresa</h2>
        <Button size="sm" variant="outline" onClick={download} disabled={!list.length}><Download /> Baixar planilha</Button>
      </div>
      <div className="flex flex-wrap gap-2">
        <div className="relative min-w-52 flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar empresa ou vendedor" className="pl-9" />
        </div>
        <select aria-label="Plano" value={plan} onChange={(e) => setPlan(e.target.value)} className="h-10 rounded-lg border bg-card px-2 text-sm">
          <option value="">Todos os planos</option>
          {plans.map((p) => <option key={p} value={p}>{p}</option>)}
        </select>
        <select aria-label="Ordenar" value={sort} onChange={(e) => setSort(e.target.value as Sort)} className="h-10 rounded-lg border bg-card px-2 text-sm">
          <option value="total">Mais receita no período</option>
          <option value="mrr">Maior mensalidade</option>
          <option value="aberto">Mais em aberto</option>
          <option value="nome">Nome</option>
        </select>
        <button type="button" onClick={() => setOnlyAlerts(!onlyAlerts)}
          className={`rounded-lg border px-3 text-sm font-semibold ${onlyAlerts ? "border-transparent bg-warning-soft text-warning" : "bg-card"}`}>Só com alerta</button>
      </div>
      {!list.length ? <EmptyState icon={Wallet} title="Nenhuma empresa" text="Mude a busca ou os filtros." /> : (
        <ul className="divide-y overflow-hidden rounded-2xl border bg-card shadow-card">
          {list.map((c) => {
            const t = Number(c.paid_company) + Number(c.pro_fees);
            return (
              <li key={c.company_id} className="space-y-1.5 p-3">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="font-bold">{c.name}</p>
                    <p className="text-xs text-muted-foreground">
                      {c.plan_name}{Number(c.mrr) > 0 ? ` · ${brl(c.mrr)}/mês` : ""}{c.started_at ? ` · desde ${fmtDate(c.started_at)}` : ""}{c.seller ? ` · vendedor ${c.seller}` : ""}
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="font-extrabold tabular-nums">{brl(t)}</p>
                    <p className="text-xs text-muted-foreground">{changeText(t, Number(c.prev_total))} vs. antes</p>
                  </div>
                </div>
                <p className="text-xs text-muted-foreground">
                  Empresa pagou {brl(c.paid_company)} · taxa dos profissionais {brl(c.pro_fees)} · {c.events} {c.events === 1 ? "evento" : "eventos"} · {c.people} {c.people === 1 ? "pessoa" : "pessoas"}
                  {Number(c.open_amount) > 0 ? ` · em aberto ${brl(c.open_amount)}` : ""}
                </p>
                {(Number(c.overdue_amount) > 0 || c.upgrade_hint || c.churn_risk) && (
                  <div className="flex flex-wrap gap-1.5">
                    {Number(c.overdue_amount) > 0 && <Link to="/admin/cobrancas" className="rounded-full bg-destructive/10 px-2 py-0.5 text-xs font-bold text-destructive">Atrasado {brl(c.overdue_amount)}</Link>}
                    {c.upgrade_hint && <span className="inline-flex items-center gap-1 rounded-full bg-success-soft px-2 py-0.5 text-xs font-bold text-success"><ArrowUpRight className="size-3" /> Passa do plano todo mês: ofereça um plano maior</span>}
                    {c.churn_risk && <span className="inline-flex items-center gap-1 rounded-full bg-warning-soft px-2 py-0.5 text-xs font-bold text-warning"><AlertTriangle className="size-3" /> Paga e não usa há 60 dias: risco de cancelar</span>}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
