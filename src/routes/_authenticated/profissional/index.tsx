import { bookingDone } from "@/lib/hired";
import { SeasonBanner, SeasonHeroDecor, SeasonHeroTag } from "@/components/seasonal";
import { Mascot } from "@/components/mascot";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect } from "react";
import { clearPendingCall, clearPendingJob, pendingCall, pendingJob } from "@/lib/share";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { errMsg } from "@/lib/format";
import { useQuery } from "@tanstack/react-query";
import { sortByAvailability } from "@/lib/availability";
import { BusyDayNote } from "@/components/busy-day-note";
import { CalendarCheck, Compass, Hourglass } from "lucide-react";
import { Button } from "@/components/ui/button";
import { EmptyState, JobCard, Spinner } from "@/components/gj";
import { EnableNoticesCard } from "@/components/notices";
import { CpfCard } from "@/components/cpf-card";
import { ProInvites } from "@/components/pro-invites";
import { ProOpenFees } from "@/components/pro-open-fees";
import { HowItWorksCard } from "@/components/how-it-works";
import { InstallAppCard } from "@/components/install-app";
import { useMe } from "@/lib/session";
import { myAvailabilityQuery, myBookingsQuery, openJobsQuery } from "@/lib/pro-queries";
import { inRadius, radiusOf } from "@/lib/travel";
import { useHere } from "@/lib/here";
import { fmtShift } from "@/lib/format";
import { haversineKm, PROFILE_STATUS_LABEL } from "@/lib/jobs";
import { RecadosLink } from "@/components/recados-link";

export const Route = createFileRoute("/_authenticated/profissional/")({
  head: () => ({ meta: [{ title: "Início — GiraJob" }] }),
  component: ProHome,
});

function ProHome() {
  const { data: me } = useMe();
  const navigate = useNavigate();
  // Came from a substitute-call link before signing in: join it and open it.
  useEffect(() => {
    const t = pendingCall();
    if (!t || !me?.profile) return;
    clearPendingCall();
    void supabase.rpc("join_substitute_link", { _token: t }).then(({ data, error }) => {
      if (error) toast.error(errMsg(error)); else if (data) navigate({ to: "/profissional/substituto/$id", params: { id: data } });
    });
  }, [me?.profile, navigate]);
  // Came from a shared job link before having an account: open that job now.
  useEffect(() => {
    const id = pendingJob();
    if (id && me?.profile?.status !== "incomplete") { clearPendingJob(); navigate({ to: "/profissional/vagas/$id", params: { id } }); }
  }, [me?.profile?.status, navigate]);
  const jobs = useQuery(openJobsQuery);
  const bookings = useQuery(myBookingsQuery);
  const p = me?.profile;
  const { here } = useHere();
  const spot = here ? { approx_lat: here.lat, approx_lng: here.lng } : p;
  const avail = useQuery(myAvailabilityQuery);
  const near = sortByAvailability((jobs.data ?? []).filter((j) => inRadius(spot, j, radiusOf(p?.max_distance_km))), (j) => j.starts_at, avail.data);
  const next = bookings.data?.find((b) => b.status === "confirmed" && !bookingDone(b));
  return (
    <div className="space-y-8">
      <RecadosLink only="urgent" />
      <ProOpenFees />
      <HowItWorksCard audience="pro" />
      <InstallAppCard audience="pro" />
      <section className="animate-rise relative overflow-hidden rounded-3xl bg-hero p-6 text-primary-foreground">
        <SeasonHeroDecor />
        <Mascot entrance="inicio" className="absolute right-3 top-3 w-24 sm:right-5 sm:w-32" />
        <p className="relative pr-28 text-sm opacity-80 sm:pr-36">Olá, {p?.full_name?.split(" ")[0] ?? "profissional"} 👋</p>
        <h1 className="relative mt-1 pr-28 text-3xl font-extrabold sm:pr-36">Bora girar uma renda hoje?</h1>
        <SeasonHeroTag />
        {p && p.status !== "approved" && (
          <p className="relative mt-3 inline-flex items-center gap-2 rounded-full bg-card/15 px-3 py-1 text-xs font-bold">
            <Hourglass className="size-3.5" /> {PROFILE_STATUS_LABEL[p.status]}
          </p>
        )}
        {p?.status === "rejected" && (
          <Link to="/profissional/cadastro" className="relative mt-3 block rounded-2xl bg-card p-3 text-sm text-card-foreground">
            <strong>Seu cadastro não foi aprovado.</strong> Veja o motivo no aviso que você recebeu, corrija os dados e envie de novo. <span className="font-bold text-primary">Corrigir cadastro →</span>
          </Link>
        )}
        {next && (
          <Link to="/profissional/agenda" className="relative mt-5 block rounded-2xl bg-card p-4 text-card-foreground">
            <span className="flex items-center gap-2 text-xs font-bold text-cta-ink"><CalendarCheck className="size-4" /> Próximo trabalho</span>
            <span className="mt-1 block font-bold">{next.jobs?.title}</span>
            <span className="text-sm text-muted-foreground">{fmtShift(next.starts_at, next.ends_at)}</span>
          </Link>
        )}
      </section>
      <RecadosLink only="normal" />
      <SeasonBanner audience="pro" />
      <ProInvites />
      <CpfCard onlyWhenMissing />
      <EnableNoticesCard />
      <section>
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-xl font-extrabold">Vagas perto de você</h2>
          <Button asChild variant="ghost" size="sm"><Link to="/profissional/explorar">Ver todas</Link></Button>
        </div>
        {jobs.isLoading ? <Spinner /> : !near.length ? (
          <EmptyState mascot icon={Compass} title="Nenhuma vaga perto de você agora" text={jobs.data?.length ? "Veja outras cidades em Ver todas." : "Novas oportunidades aparecem aqui assim que forem publicadas."} />
        ) : (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {near.slice(0, 6).map(({ item: j, free }) => (
              <JobCard key={j.id} job={j} footer={free ? undefined : <BusyDayNote startsAt={j.starts_at} />}
                distanceKm={spot?.approx_lat != null && spot.approx_lng != null && j.approx_lat != null ? haversineKm(+spot.approx_lat, +spot.approx_lng, +j.approx_lat, +j.approx_lng!) : null} />
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
