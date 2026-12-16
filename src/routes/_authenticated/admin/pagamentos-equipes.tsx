import { createFileRoute, Link } from "@tanstack/react-router";
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { BellRing, ChevronDown, Phone, Wallet } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { EmptyState, PageHeader, Spinner } from "@/components/gj";
import { brl, errMsg, fmtDate, fmtTime } from "@/lib/format";
import {
  daysAfterText,
  FOLLOWUP_LABEL,
  followupState,
  methodLabel,
  methodsText,
  PAY_LATE_DAYS,
  type FollowupState,
} from "@/lib/pay-followup";
import { cn } from "@/lib/utils";

/** Admin: whether companies paid their teams after each event (company pays directly). */
export const Route = createFileRoute("/_authenticated/admin/pagamentos-equipes")({
  head: () => ({ meta: [{ title: "Pagamento das equipes — GiraJob" }] }),
  component: TeamPayments,
});

const FILTERS = [
  { v: "atrasados", label: `Atrasados (${PAY_LATE_DAYS}+ dias)` },
  { v: "abertos", label: "Em aberto" },
  { v: "todos", label: "Todos" },
] as const;

const TONE: Record<FollowupState, string> = {
  nao_recebi: "bg-destructive text-destructive-foreground",
  atrasado: "bg-destructive/10 text-destructive",
  aberto: "bg-cta-soft text-cta-ink",
  quitado: "bg-success-soft text-success",
};

function TeamPayments() {
  const qc = useQueryClient();
  const [filter, setFilter] = useState<(typeof FILTERS)[number]["v"]>("atrasados");
  const [openId, setOpenId] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const list = useQuery({
    queryKey: ["admin-payment-followup", filter],
    queryFn: async () => {
      const { data, error } = await supabase.rpc("admin_payment_followup", { _filter: filter });
      if (error) throw error;
      return data ?? [];
    },
  });
  async function nudge(jobId: string, company: string) {
    setBusy(jobId);
    const { data, error } = await supabase.rpc("admin_nudge_company_payment", { _job: jobId });
    setBusy(null);
    if (error) {
      toast.error(errMsg(error));
      return;
    }
    toast.success(`Lembrete enviado para ${company}`, {
      description: `${data} ${data === 1 ? "pessoa" : "pessoas"} sem pagamento marcado.`,
    });
    void qc.invalidateQueries({ queryKey: ["admin-payment-followup"] });
  }
  return (
    <div className="space-y-4">
      <PageHeader
        title="Pagamento das equipes"
        subtitle={`Eventos que a empresa paga direto: quem já foi pago, como, e quem ainda falta. A empresa recebe lembrete 1, 3 e ${PAY_LATE_DAYS} dias depois do evento; com ${PAY_LATE_DAYS} dias você é avisado.`}
      />
      <div role="radiogroup" aria-label="Mostrar" className="flex flex-wrap gap-1.5">
        {FILTERS.map((f) => (
          <button
            key={f.v}
            type="button"
            role="radio"
            aria-checked={filter === f.v}
            onClick={() => setFilter(f.v)}
            className={cn(
              "rounded-full border px-3 py-1.5 text-sm font-semibold",
              filter === f.v
                ? "border-primary bg-primary text-primary-foreground"
                : "border-border",
            )}
          >
            {f.label}
          </button>
        ))}
      </div>
      {list.isLoading ? (
        <Spinner />
      ) : list.isError ? (
        <p role="alert" className="text-sm text-destructive">
          Não foi possível carregar agora.
        </p>
      ) : !list.data?.length ? (
        <EmptyState
          icon={Wallet}
          title={filter === "todos" ? "Nenhum evento pago pela empresa ainda" : "Nada pendente"}
          {...(filter === "todos" ? {} : { text: "Todas as empresas estão com os pagamentos em dia." })}
        />
      ) : (
        <ul className="space-y-3">
          {list.data.map((r) => {
            const st = followupState(r);
            const open = openId === r.job_id;
            const methods = methodsText(r.methods as Record<string, number>);
            return (
              <li key={r.job_id} className="rounded-2xl border bg-card p-4 shadow-card">
                <div className="flex flex-wrap items-start gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <strong className="truncate">{r.company_name}</strong>
                      <span className={cn("rounded-md px-1.5 py-0.5 text-xs font-bold", TONE[st])}>
                        {FOLLOWUP_LABEL[st]}
                      </span>
                    </div>
                    <Link
                      to="/admin/eventos/$id"
                      params={{ id: r.job_id }}
                      className="text-sm font-semibold text-primary hover:underline"
                    >
                      {r.title}
                    </Link>
                    <p className="text-sm text-muted-foreground">
                      {fmtDate(r.starts_at)} · {daysAfterText(r.days_after)}
                    </p>
                  </div>
                  <div className="text-right text-sm">
                    <div className="font-display text-xl font-extrabold">
                      {r.paid}/{r.worked}
                    </div>
                    <div className="text-muted-foreground">pagos</div>
                  </div>
                </div>
                <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-sm">
                  {r.to_pay > 0 && (
                    <span className="font-semibold text-destructive">
                      Falta pagar {r.to_pay} · {brl(r.to_pay_amount)}
                    </span>
                  )}
                  {r.not_received > 0 && (
                    <span className="font-semibold text-destructive">
                      {r.not_received} disse “Não recebi”
                    </span>
                  )}
                  {methods && <span className="text-muted-foreground">Pagos: {methods}</span>}
                  {r.company_reminded_at && (
                    <span className="text-muted-foreground">
                      Lembrete automático {fmtDate(r.company_reminded_at)}
                    </span>
                  )}
                  {r.nudges > 0 && r.last_nudge_at && (
                    <span className="text-muted-foreground">
                      Você cobrou {r.nudges}× · última {fmtDate(r.last_nudge_at)}
                    </span>
                  )}
                </div>
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  {r.to_pay > 0 && (
                    <Button
                      size="sm"
                      variant="cta"
                      disabled={busy === r.job_id}
                      onClick={() => void nudge(r.job_id, r.company_name)}
                    >
                      <BellRing /> {busy === r.job_id ? "Enviando…" : "Cobrar empresa"}
                    </Button>
                  )}
                  {r.owner_phone && (
                    <a
                      href={`tel:${r.owner_phone}`}
                      className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border px-3 text-sm font-semibold"
                    >
                      <Phone className="size-4" /> {r.owner_name?.split(" ")[0] ?? "Ligar"}
                    </a>
                  )}
                  <Button
                    size="sm"
                    variant="ghost"
                    aria-expanded={open}
                    onClick={() => setOpenId(open ? null : r.job_id)}
                  >
                    <ChevronDown className={cn("transition-transform", open && "rotate-180")} /> Ver
                    pessoas
                  </Button>
                </div>
                {open && <People jobId={r.job_id} />}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

function People({ jobId }: { jobId: string }) {
  const q = useQuery({
    queryKey: ["admin-job-payment-people", jobId],
    queryFn: async () => {
      const { data, error } = await supabase.rpc("admin_job_payment_people", { _job: jobId });
      if (error) throw error;
      return data ?? [];
    },
  });
  if (q.isLoading) return <p className="mt-3 text-sm text-muted-foreground">Carregando…</p>;
  if (!q.data?.length)
    return <p className="mt-3 text-sm text-muted-foreground">Ninguém encontrado.</p>;
  return (
    <ol className="mt-3 divide-y rounded-xl border">
      {q.data.map((p, i) => (
        <li key={p.booking_id} className="flex flex-wrap items-center gap-x-3 gap-y-1 p-3 text-sm">
          <span className="w-5 text-muted-foreground">{i + 1}.</span>
          {/* On phones the name takes the line and the status goes below it, so names are not cut to "Lu…". */}
          <span className="min-w-[60%] flex-1">
            <strong className="block break-words leading-tight">{p.name ?? "Profissional"}</strong>
            <span className="whitespace-nowrap text-muted-foreground">
              {p.role_label ?? "Equipe"} · {brl(p.amount)}
            </span>
          </span>
          {p.not_received_at ? (
            <span className="ml-8 rounded-md bg-destructive px-1.5 py-0.5 text-xs font-bold text-destructive-foreground sm:ml-0">
              Não recebi · {fmtDate(p.not_received_at)}
            </span>
          ) : p.status === "pago" ? (
            <span className="ml-8 rounded-md bg-success-soft px-1.5 py-0.5 text-xs font-bold text-success sm:ml-0">
              Pago{p.paid_method ? ` · ${methodLabel(p.paid_method)}` : ""}
              {p.paid_at ? ` · ${fmtDate(p.paid_at)} ${fmtTime(p.paid_at)}` : ""}
            </span>
          ) : (
            <span className="ml-8 rounded-md bg-cta-soft px-1.5 py-0.5 text-xs font-bold text-cta-ink sm:ml-0">
              A pagar
            </span>
          )}
          {p.paid_note && (
            <span className="w-full pl-8 text-muted-foreground">
              Obs. da empresa: {p.paid_note}
            </span>
          )}
        </li>
      ))}
    </ol>
  );
}
