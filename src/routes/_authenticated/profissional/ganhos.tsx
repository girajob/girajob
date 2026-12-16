import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { ChevronLeft, ChevronRight, Wallet } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { EmptyState, PageHeader, Spinner } from "@/components/gj";
import { ProOpenFees } from "@/components/pro-open-fees";
import { brl, fmtDate, fmtTime } from "@/lib/format";
import { NO_PAY_STATUS, proPayLabel, workedHours } from "@/lib/payments";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/profissional/ganhos")({
  head: () => ({ meta: [{ title: "Meus ganhos — GiraJob" }] }),
  component: Earnings,
});

const MONTHS = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];

function Earnings() {
  const now = new Date();
  const [ym, setYm] = useState({ y: now.getFullYear(), m: now.getMonth() });
  const month = `${ym.y}-${String(ym.m + 1).padStart(2, "0")}-01`;
  const q = useQuery({
    queryKey: ["my-earnings", month],
    queryFn: async () => {
      const { data, error } = await supabase.rpc("my_earnings", { _month: month });
      if (error) throw error;
      return data;
    },
  });
  const shift = (d: number) => setYm(({ y, m }) => { const t = new Date(y, m + d, 1); return { y: t.getFullYear(), m: t.getMonth() }; });
  const rows = q.data ?? [];
  const paid = rows.filter((r) => r.status === "paid");
  // What reaches the person: paid by the company = the whole daily pay + bonus (the GiraJob fee is paid apart, in the
  // fee card); paid through GiraJob = the daily pay less the fee, + bonus.
  const value = (r: (typeof rows)[number]) => Number((r.payer === "girajob" ? r.net ?? r.gross : r.gross) ?? 0) + Number(r.bonus ?? 0);
  const sum = (list: typeof rows) => list.reduce((s, r) => s + value(r), 0);
  const minutes = rows.reduce((s, r) => s + (r.entry_at && r.exit_at ? Math.max(0, (new Date(r.exit_at).getTime() - new Date(r.entry_at).getTime()) / 60_000) : 0), 0);

  return (
    <div className="max-w-2xl space-y-5">
      <PageHeader title="Meus ganhos" subtitle="Quanto você trabalhou e recebeu no mês." />
      <ProOpenFees className="mb-4" />
      <div className="flex items-center justify-between rounded-2xl border bg-card p-2 shadow-card">
        <Button variant="ghost" size="icon" aria-label="Mês anterior" onClick={() => shift(-1)}><ChevronLeft /></Button>
        <span className="font-bold capitalize">{MONTHS[ym.m]} de {ym.y}</span>
        <Button variant="ghost" size="icon" aria-label="Próximo mês" onClick={() => shift(1)}><ChevronRight /></Button>
      </div>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        <Stat label="Recebido" value={brl(sum(paid))} tone="bg-success-soft text-success" />
        <Stat label="A receber" value={brl(sum(rows.filter((r) => r.status === "pending" || r.status === "failed")))} tone="bg-cta-soft text-cta-ink" />
        <Stat label="Horas" value={`${Math.floor(minutes / 60)}h${String(Math.round(minutes % 60)).padStart(2, "0")}`} tone="bg-card" className="col-span-2 sm:col-span-1" />
      </div>
      {q.isLoading ? <Spinner /> : q.isError ? (
        <p role="alert" className="text-sm text-destructive">Não foi possível carregar seus ganhos agora.</p>
      ) : !rows.length ? (
        <EmptyState icon={Wallet} title="Nenhum trabalho neste mês" text="Os trabalhos em que você foi contratado aparecem aqui." />
      ) : (
        <div className="space-y-3">
          {rows.map((r) => {
            const hours = workedHours(r.entry_at, r.exit_at);
            const isPaid = r.status === "paid";
            return (
              <article key={r.booking_id} className="rounded-2xl border bg-card p-4 shadow-card">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <h3 className="font-bold leading-tight">{r.job_title}</h3>
                    <p className="text-sm text-muted-foreground">{r.company_name}{r.role_label ? ` · ${r.role_label}` : ""}</p>
                    <p className="text-sm text-muted-foreground">
                      {fmtDate(r.starts_at)} · {r.entry_at ? `${fmtTime(r.entry_at)} às ${r.exit_at ? fmtTime(r.exit_at) : "—"}` : `${fmtTime(r.starts_at)} às ${fmtTime(r.ends_at)}`}
                      {hours ? ` · ${hours}` : ""}
                    </p>
                  </div>
                  <div className="text-right">
                    <div className="font-display text-xl font-extrabold">{brl(value(r))}</div>
                    {r.pro_fee ? <div className="text-xs text-muted-foreground">{r.payer === "girajob" ? `diária ${brl(r.gross)} · taxa ${brl(r.pro_fee)}` : `taxa GiraJob ${brl(r.pro_fee)} à parte`}</div> : null}
                    {r.bonus ? <div className="text-xs font-bold text-success">+ bônus {brl(r.bonus)}</div> : null}
                  </div>
                </div>
                <span className={cn("mt-3 inline-block rounded-md px-2 py-0.5 text-sm font-bold", isPaid ? "bg-success-soft text-success" : NO_PAY_STATUS[r.status] ? "bg-muted text-muted-foreground" : "bg-cta-soft text-cta-ink")}>
                  {proPayLabel(r)}
                </span>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}

function Stat({ label, value, tone, className }: { label: string; value: string; tone: string; className?: string }) {
  return (
    <div className={cn("@container min-w-0 rounded-2xl border p-3 shadow-card", tone, className)}>
      <div className="text-xs font-semibold opacity-80">{label}</div>
      <div className="font-display text-[clamp(0.95rem,14cqi,1.25rem)] font-extrabold leading-tight">{value}</div>
    </div>
  );
}
