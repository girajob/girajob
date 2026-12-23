import { createFileRoute, Link } from "@tanstack/react-router";
import { payLine } from "@/lib/pay-label";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { FileText } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { EmptyState, PageHeader, Spinner, StatusPill } from "@/components/gj";
import { StatusHistory } from "@/components/status-history";
import { myApplicationsQuery } from "@/lib/pro-queries";
import { myInvitedJobsQuery } from "@/lib/team-queries";
import { brl, errMsg, fmtShift } from "@/lib/format";

export const Route = createFileRoute("/_authenticated/profissional/candidaturas")({
  head: () => ({ meta: [{ title: "Minhas candidaturas — GiraJob" }, { name: "description", content: "Acompanhe o cargo escolhido e o andamento das suas candidaturas GiraJob." }, { property: "og:title", content: "Minhas candidaturas — GiraJob" }, { property: "og:description", content: "Cargos e situação das candidaturas do profissional." }, { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" }] }),
  component: Apps,
});

function Apps() {
  const q = useQuery(myApplicationsQuery);
  const invited = useQuery(myInvitedJobsQuery);
  const qc = useQueryClient();
  async function withdraw(id: string) {
    const { error } = await supabase.rpc("withdraw_application", { _app: id });
    if (error) { toast.error(errMsg(error)); return; }
    toast.success("Candidatura retirada");
    qc.invalidateQueries({ queryKey: ["my-applications"] });
  }
  return (
    <div>
      <PageHeader title="Minhas candidaturas" />
      {q.isLoading ? <Spinner /> : !q.data?.length ? (
        <EmptyState mascot icon={FileText} title="Você ainda não se candidatou" text="Explore as vagas e envie sua primeira candidatura."
          action={<Button asChild variant="cta"><Link to="/profissional/explorar">Explorar vagas</Link></Button>} />
      ) : (
        <div className="space-y-3">
          {q.data.map((a) => a.jobs && (
            <div key={a.id} className="animate-rise flex flex-wrap items-center justify-between gap-3 rounded-2xl border bg-card p-4 shadow-card">
              <Link to="/profissional/vagas/$id" params={{ id: a.job_id }} className="min-w-0">
                <div className="font-bold">{a.jobs.title}</div>
                {a.job_roles && <div className="font-semibold text-primary">{a.job_roles.label} · chegar até {a.job_roles.entry_time?.slice(0,5) ?? new Date(a.jobs.starts_at).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}</div>}
                <div className="text-sm text-muted-foreground">{fmtShift(a.jobs.starts_at, a.jobs.ends_at)} · {a.jobs.city} · {a.job_roles ? payLine(a.job_roles.pay_amount, a.job_roles.commission_pct) : brl(a.jobs.pay_amount)}</div>
              </Link>
              <details className="mt-1"><summary className="cursor-pointer text-xs font-semibold text-primary">Histórico</summary><StatusHistory entity="application" id={a.id} /></details>
              <div className="flex items-center gap-2">
                {invited.data?.includes(a.job_id) && a.status !== "withdrawn" && <span className="rounded-md bg-cta-soft px-2 py-1 text-xs font-extrabold tracking-wide text-cta-ink">CONVIDADO</span>}
                <StatusPill status={a.status} />
                {["applied", "in_review", "approved"].includes(a.status) && (
                  <Button size="sm" variant="ghost" onClick={() => withdraw(a.id)}>Retirar</Button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
