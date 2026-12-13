import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Briefcase, Copy } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { SeriesBadge } from "@/components/job-series";
import { Button } from "@/components/ui/button";
import { EmptyState, PageHeader, Spinner, StatusPill } from "@/components/gj";
import { jobPill } from "@/lib/job-approval";
import { Progress } from "@/components/ui/progress";
import { useCan, useMe } from "@/lib/session";
import { companyJobsQuery } from "@/lib/contractor-queries";
import { fillRate, JOB_STATUS_LABEL } from "@/lib/jobs";
import { brl, fmtShift } from "@/lib/format";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/contratante/vagas/")({
  head: () => ({ meta: [{ title: "Minhas vagas — GiraJob" }] }),
  component: Jobs,
});

function Jobs() {
  const { data: me } = useMe();
  const canEdit = useCan("editar_vagas");
  const cid = me?.company?.id ?? "";
  const q = useQuery({ ...companyJobsQuery(cid), enabled: !!cid });
  const [tab, setTab] = useState<string>("ativas");
  const series = useQuery({
    queryKey: ["job-series", "company", cid],
    enabled: !!cid,
    queryFn: async () => {
      const { data, error } = await supabase.from("job_series").select("id, weekdays, active").eq("company_id", cid);
      if (error) throw error;
      return data;
    },
  });
  if (q.isLoading || !q.data) return <Spinner />;
  const limitJobs = me?.areaJobs?.jobs?.length ? new Set(me.areaJobs.jobs) : null;
  const rows = q.data.filter((j) => (tab === "all" || (tab === "ativas" ? j.status !== "closed" : j.status === tab)) && (!limitJobs || limitJobs.has(j.id)));
  return (
    <div>
      <PageHeader title="Minhas vagas" action={canEdit ? <Button asChild variant="cta"><Link to="/contratante/vagas/nova">Nova vaga</Link></Button> : undefined} />
      {me?.area && <p className="rounded-2xl bg-primary-soft px-4 py-2.5 text-sm font-semibold text-primary">Sua área: {me.area.join(", ")}{me.areaJobs?.job_titles?.length ? ` em ${me.areaJobs.job_titles.join(", ")}` : ""}. Você contrata e acompanha só as pessoas dessas funções.</p>}
      <div className="mb-4 flex flex-wrap gap-2">
        {["ativas", "draft", "published", "paused", "filled", "closed", "all"].map((s) => (
          <button key={s} onClick={() => setTab(s)}
            className={cn("rounded-full border px-3 py-1 text-sm font-semibold", tab === s ? "border-primary bg-primary text-primary-foreground" : "bg-card")}>
            {s === "all" ? "Todas" : s === "ativas" ? "Ativas" : s === "closed" ? "Encerradas" : JOB_STATUS_LABEL[s]}
          </button>
        ))}
      </div>
      {!rows.length ? <EmptyState icon={Briefcase} title="Nenhuma vaga aqui" /> : (
        <div className="space-y-3">
          {rows.map((j) => {
            const h = j.bookings.filter((b) => b.status !== "cancelled").length;
            return (
              <div key={j.id} className="rounded-2xl border bg-card shadow-card hover:border-primary">
              <Link to="/contratante/vagas/$id" params={{ id: j.id }} className="block p-4 pb-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="flex flex-wrap items-center gap-2 font-bold">{j.title}{(() => { const s = series.data?.find((x) => x.id === j.series_id); return s?.active ? <SeriesBadge weekdays={s.weekdays} /> : null; })()}</div>
                    <div className="text-sm text-muted-foreground">{fmtShift(j.starts_at, j.ends_at)} · {j.city}/{j.state} · {brl(j.pay_amount)}</div>
                  </div>
                  <div className="flex items-center gap-3 text-sm">
                    <span className="font-semibold">{j.applications.length} candidatos</span>
                    <StatusPill {...jobPill(j)} />
                  </div>
                </div>
                <div className="mt-3 flex items-center gap-3 text-xs font-semibold">
                  <Progress value={fillRate(h, j.positions)} className="h-2" /><span>{h}/{j.positions}</span>
                </div>
              </Link>
              <div className="px-4 pb-3">
                {canEdit && <Button asChild variant="ghost" size="sm" className="px-0 text-primary"><Link to="/contratante/vagas/nova" search={{ de: j.id }} aria-label={`Duplicar ${j.title}`}><Copy /> Duplicar</Link></Button>}
              </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
