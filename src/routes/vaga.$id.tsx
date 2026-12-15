import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useEffect } from "react";
import { CalendarDays, Clock, MapPin, Share2, Wallet } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { CompanyLogo, Logo, Spinner } from "@/components/gj";
import { brl, fmtDate, fmtTime } from "@/lib/format";
import { daysSummary, hoursText, type EventDay } from "@/lib/event-days";
import { EventDaysCard } from "@/components/event-days";
import { jobShareText, jobShareUrl, pendingRef, readRef, saveRef, savePendingJob, shareLink } from "@/lib/share";

export const Route = createFileRoute("/vaga/$id")({
  ssr: false,
  head: () => ({ meta: [{ title: "Vaga na GiraJob" }, { name: "description", content: "Trabalho em evento, bar ou restaurante. Veja a diária e candidate-se pelo celular." }, { property: "og:title", content: "Vaga na GiraJob" }] }),
  component: PublicJob,
});

type Role = { label: string; pay: number; positions: number; filled: number };
type Job = {
  id: string; title: string; company: string; logo_url: string | null; venue_name: string | null; city: string; state: string;
  starts_at: string; ends_at: string; pay_amount: number; description: string; requirements: string | null; benefits: string | null;
  open: boolean; roles: Role[]; days?: EventDay[];
};

function PublicJob() {
  const { id } = Route.useParams();
  const navigate = useNavigate();
  useEffect(() => { const r = readRef(window.location.search); if (r) saveRef(r); }, []);
  const q = useQuery({
    queryKey: ["public-job", id],
    queryFn: async () => {
      const { data, error } = await supabase.rpc("public_job", { _job: id });
      if (error) throw error;
      return data as unknown as Job | null;
    },
  });
  const user = useQuery({ queryKey: ["auth-user"], queryFn: async () => (await supabase.auth.getUser()).data.user });

  function want() {
    if (user.data) { navigate({ to: "/profissional/vagas/$id", params: { id } }); return; }
    savePendingJob(id);
    navigate({ to: "/auth", search: { mode: "signup" } });
  }

  if (q.isLoading) return <div className="grid min-h-dvh place-items-center"><Spinner /></div>;
  const j = q.data;
  const pays = (j?.roles ?? []).map((r) => Number(r.pay)).filter((n) => n > 0);
  const pay = pays.length ? (Math.min(...pays) === Math.max(...pays) ? brl(pays[0]) : `${brl(Math.min(...pays))} a ${brl(Math.max(...pays))}`) : j && Number(j.pay_amount) ? brl(j.pay_amount) : null;
  return (
    <main className="mx-auto min-h-dvh max-w-xl space-y-5 p-5">
      <Link to="/" aria-label="GiraJob"><Logo /></Link>
      {!j ? (
        <div className="space-y-3 rounded-2xl border bg-card p-6 text-center shadow-card">
          <h1 className="font-display text-2xl font-extrabold">Esta vaga não está mais no ar</h1>
          <p className="text-muted-foreground">Ela já foi preenchida ou encerrada. Tem muitas outras na GiraJob.</p>
          <Button asChild variant="cta"><Link to="/auth" search={{ mode: "signup" }}>Ver vagas perto de mim</Link></Button>
        </div>
      ) : (
        <>
          <div className="flex items-center gap-3">
            <CompanyLogo name={j.company} path={j.logo_url} />
            <div className="min-w-0">
              <p className="truncate font-semibold">{j.company}</p>
              {j.venue_name && j.venue_name !== j.company && <p className="truncate text-sm text-muted-foreground">{j.venue_name}</p>}
            </div>
          </div>
          <h1 className="font-display text-3xl font-extrabold leading-tight">{j.title}</h1>
          <div className="grid grid-cols-2 gap-4 rounded-2xl border bg-card p-4 shadow-card text-sm">
            <p className="flex gap-2"><CalendarDays className="size-5 text-primary" />{daysSummary(j.days ?? []) ?? fmtDate(j.starts_at)}</p>
            <p className="flex gap-2"><Clock className="size-5 text-primary" />{(j.days?.length ?? 0) > 1 ? "Horário de cada dia abaixo" : `${fmtTime(j.starts_at)} às ${fmtTime(j.ends_at)} · ${hoursText(j.starts_at, j.ends_at)}`}</p>
            <p className="flex gap-2"><MapPin className="size-5 text-primary" />{j.city}/{j.state}</p>
            {pay && <p className="flex gap-2 font-bold"><Wallet className="size-5 text-primary" />{pay}{(j.days?.length ?? 0) > 1 ? " por dia" : ""}</p>}
          </div>
          {(j.days?.length ?? 0) > 1 && <EventDaysCard days={j.days!} pay={pays.length && Math.min(...pays) === Math.max(...pays) ? pays[0] : null} />}
          {!!j.roles.length && (
            <ul className="divide-y rounded-2xl border bg-card shadow-card">
              {j.roles.map((r, i) => {
                const left = Math.max(Number(r.positions) - Number(r.filled), 0);
                return (
                  <li key={i} className="flex items-center justify-between gap-3 p-3.5 text-sm">
                    <span className="font-semibold">{r.label}</span>
                    <span className="text-right"><strong>{brl(r.pay)}</strong><span className="block text-xs text-muted-foreground">{left ? `${left} ${left === 1 ? "vaga" : "vagas"}` : "preenchido"}</span></span>
                  </li>
                );
              })}
            </ul>
          )}
          {j.description && <p className="whitespace-pre-line text-sm">{j.description}</p>}
          {j.requirements && <p className="whitespace-pre-line text-sm"><strong>Requisitos:</strong> {j.requirements}</p>}
          {j.benefits && <p className="whitespace-pre-line text-sm"><strong>Benefícios:</strong> {j.benefits}</p>}
          <p className="text-xs text-muted-foreground">O endereço exato aparece para quem for contratado.</p>
          <div className="sticky bottom-4 grid gap-2">
            {j.open
              ? <Button variant="cta" size="lg" onClick={want}>Quero esta vaga</Button>
              : <p role="status" className="rounded-2xl bg-muted p-4 text-center text-sm font-semibold">Esta vaga não está mais aceitando candidaturas.</p>}
            <Button variant="outline" onClick={() => void shareLink(jobShareText(j.title, j.city, fmtDate(j.starts_at), pay), jobShareUrl(window.location.origin, j.id, pendingRef()), j.title)}><Share2 /> Mandar para um amigo</Button>
          </div>
        </>
      )}
    </main>
  );
}
