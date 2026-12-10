import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { ArrowLeft, Building2, CalendarDays, Clock, MapPin, Users } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { EmptyState, Spinner } from "@/components/gj";
import { waitlistCallQuery } from "@/lib/presence-queries";
import { countdown } from "@/lib/presence";
import { brl, errMsg, fmtDate, fmtTime } from "@/lib/format";

export const Route = createFileRoute("/_authenticated/profissional/reserva/$id")({
  head: () => ({ meta: [{ title: "Abriu uma vaga para você — GiraJob" }, { name: "robots", content: "noindex" }] }),
  component: ReserveCall,
});

function ReserveCall() {
  const { id } = Route.useParams();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const q = useQuery({ ...waitlistCallQuery(id), refetchInterval: 20_000 });
  const [now, setNow] = useState(() => Date.now());
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  async function answer(accept: boolean) {
    setBusy(true);
    const { error } = accept
      ? await supabase.rpc("accept_waitlist_call", { _waitlist: id })
      : await supabase.rpc("decline_waitlist_call", { _waitlist: id });
    setBusy(false);
    await qc.invalidateQueries();
    if (error) { toast.error(errMsg(error)); return; }
    toast.success(accept ? "Vaga garantida! Ela já está na sua agenda." : "Tudo bem. Chamamos a próxima pessoa da fila.");
    navigate({ to: accept ? "/profissional/agenda" : "/profissional/candidaturas" });
  }

  if (q.isLoading) return <Spinner />;
  const w = q.data;
  if (!w) return <EmptyState icon={Users} title="Chamado não encontrado" action={<Button asChild variant="outline"><Link to="/profissional/candidaturas">Minhas candidaturas</Link></Button>} />;
  const left = countdown(w.expires_at, now);
  const open = w.status === "chamado" && !left.expired;
  const start = w.jobs?.starts_at;
  const pay = w.job_roles?.pay_amount ?? w.jobs?.pay_amount;

  return (
    <div className="mx-auto max-w-xl space-y-5">
      <Link to="/profissional/candidaturas" className="inline-flex items-center gap-1 text-sm font-semibold text-primary"><ArrowLeft className="size-4" /> Minhas candidaturas</Link>
      <div>
        <h1 className="text-2xl font-extrabold md:text-3xl">{open ? "Abriu uma vaga para você" : "Lista de reserva"}</h1>
        <p className="mt-1 text-sm text-muted-foreground">{open ? "Você era o próximo da fila. Aceite antes que o tempo acabe." : "Veja abaixo como está o seu lugar nesta vaga."}</p>
      </div>
      {open && (
        <div className="rounded-2xl bg-cta-soft p-5 text-center" role="timer" aria-label={`Tempo para aceitar: ${left.label}`}>
          <p className="text-xs font-bold uppercase tracking-wide text-cta-ink">Tempo para aceitar</p>
          <p className="font-display text-5xl font-extrabold tabular-nums text-cta-ink">{left.label}</p>
        </div>
      )}
      <div className="space-y-3 rounded-2xl border bg-card p-5 shadow-card">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-lg font-bold leading-tight">{w.job_roles?.label ?? w.jobs?.title}</p>
            {w.job_roles?.label && <p className="text-sm text-muted-foreground">{w.jobs?.title}</p>}
          </div>
          {pay != null && <p className="shrink-0 text-right"><span className="block font-display text-xl font-extrabold leading-none">{brl(pay)}</span><span className="text-xs text-muted-foreground">a diária</span></p>}
        </div>
        <div className="grid gap-2 text-sm">
          {w.jobs?.companies?.name && <span className="flex items-center gap-2"><Building2 className="size-4 shrink-0 text-primary" />{w.jobs.companies.name}</span>}
          {start && <span className="flex items-center gap-2"><CalendarDays className="size-4 shrink-0 text-primary" />{fmtDate(start)}</span>}
          {start && w.jobs && <span className="flex items-center gap-2"><Clock className="size-4 shrink-0 text-primary" />{w.job_roles?.entry_time ? `Chegue até ${w.job_roles.entry_time.slice(0, 5)} · evento ${fmtTime(start)}–${fmtTime(w.jobs.ends_at)}` : `${fmtTime(start)} às ${fmtTime(w.jobs.ends_at)}`}</span>}
          {w.jobs && <span className="flex items-center gap-2"><MapPin className="size-4 shrink-0 text-primary" />{[w.jobs.venue_name, `${w.jobs.city}/${w.jobs.state}`].filter(Boolean).join(" · ")}</span>}
        </div>
      </div>
      {open ? (
        <div className="space-y-3">
          <Button variant="cta" className="h-12 w-full text-base" disabled={busy} onClick={() => answer(true)}>Aceitar</Button>
          <Button variant="outline" className="h-12 w-full text-base" disabled={busy} onClick={() => answer(false)}>Recusar</Button>
          <p className="text-xs text-muted-foreground">Ao aceitar, sua presença já fica confirmada. Se recusar ou o tempo acabar, a vaga vai para a próxima pessoa.</p>
        </div>
      ) : (
        <p role="status" className="rounded-2xl border bg-card p-4 text-sm font-semibold">
          {w.status === "aceitou" ? "Você aceitou esta vaga. Ela está na sua agenda."
            : w.status === "aguardando" ? `Você está na fila desta vaga. Avisaremos se abrir um lugar.`
            : w.status === "chamado" || w.status === "expirou" ? "O tempo para aceitar acabou e a vaga foi oferecida para a próxima pessoa."
            : "Você não está mais nesta fila."}
        </p>
      )}
    </div>
  );
}
