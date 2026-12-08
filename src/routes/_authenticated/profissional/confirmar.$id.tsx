import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";
import { ArrowLeft, CalendarDays, CheckCircle2, Clock, MapPin, TimerReset } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { EmptyState, Spinner } from "@/components/gj";
import { bookingDetailQuery } from "@/lib/presence-queries";
import { presenceState } from "@/lib/presence";
import { errMsg, fmtDate, fmtTime } from "@/lib/format";

export const Route = createFileRoute("/_authenticated/profissional/confirmar/$id")({
  head: () => ({ meta: [{ title: "Confirme sua presença — GiraJob" }, { name: "robots", content: "noindex" }] }),
  component: ConfirmPresence,
});

function ConfirmPresence() {
  const { id } = Route.useParams();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const q = useQuery(bookingDetailQuery(id));
  const [busy, setBusy] = useState(false);

  async function answer(going: boolean) {
    setBusy(true);
    const { error } = going
      ? await supabase.rpc("confirm_presence", { _booking: id })
      : await supabase.rpc("decline_presence", { _booking: id });
    setBusy(false);
    if (error) { toast.error(errMsg(error)); void qc.invalidateQueries(); return; }
    toast.success(going ? "Presença confirmada. Bom trabalho!" : "Cancelamento registrado. A empresa foi avisada.");
    await qc.invalidateQueries();
    if (!going) navigate({ to: "/profissional/agenda" });
  }

  if (q.isLoading) return <Spinner />;
  const b = q.data;
  if (!b) return <EmptyState icon={CalendarDays} title="Trabalho não encontrado" action={<Button asChild variant="outline"><Link to="/profissional/agenda">Ver minha agenda</Link></Button>} />;
  const state = presenceState(b);
  const place = [b.jobs?.address ?? b.jobs?.venue_name, b.jobs?.city && `${b.jobs.city}/${b.jobs.state}`].filter(Boolean).join(" · ");

  return (
    <div className="mx-auto max-w-xl space-y-5">
      <Link to="/profissional/agenda" className="inline-flex items-center gap-1 text-sm font-semibold text-primary"><ArrowLeft className="size-4" /> Minha agenda</Link>
      <div>
        <h1 className="text-2xl font-extrabold md:text-3xl">Confirme sua presença</h1>
        <p className="mt-1 text-sm text-muted-foreground">A empresa conta com você. Responda para garantir a sua vaga.</p>
      </div>
      <div className="space-y-3 rounded-2xl border bg-card p-5 shadow-card">
        <div>
          <p className="text-lg font-bold leading-tight">{b.jobs?.title}</p>
          {b.role_label && <p className="font-semibold text-primary">{b.role_label}</p>}
          {b.jobs?.companies?.name && <p className="text-sm text-muted-foreground">{b.jobs.companies.name}</p>}
        </div>
        <dl className="grid gap-2 text-sm">
          <div className="flex items-start gap-2"><CalendarDays className="mt-0.5 size-4 shrink-0 text-primary" /><div><dt className="sr-only">Data</dt><dd>{fmtDate(b.starts_at)}</dd></div></div>
          <div className="flex items-start gap-2"><Clock className="mt-0.5 size-4 shrink-0 text-primary" /><div><dt className="font-semibold">Horário de chegada</dt><dd>{fmtTime(b.starts_at)} (até {fmtTime(b.ends_at)})</dd></div></div>
          <div className="flex items-start gap-2"><MapPin className="mt-0.5 size-4 shrink-0 text-primary" /><div><dt className="font-semibold">Endereço</dt><dd>{place || "A empresa ainda não informou"}</dd></div></div>
          {b.confirm_deadline && state !== "confirmed" && (
            <div className="flex items-start gap-2"><TimerReset className="mt-0.5 size-4 shrink-0 text-cta-ink" /><div><dt className="font-semibold">Responda até</dt><dd className="font-bold text-cta-ink">{fmtDate(b.confirm_deadline)} às {fmtTime(b.confirm_deadline)}</dd></div></div>
          )}
        </dl>
      </div>

      {state === "confirmed" ? (
        <p className="flex items-center gap-2 rounded-2xl bg-primary-soft p-4 font-semibold text-primary"><CheckCircle2 className="size-5 shrink-0" /> Presença confirmada. Até lá!</p>
      ) : state === "inactive" ? (
        <p role="status" className="rounded-2xl border bg-card p-4 text-sm font-semibold">Este trabalho não está mais na sua agenda.</p>
      ) : state === "expired" ? (
        <p role="status" className="rounded-2xl border bg-card p-4 text-sm font-semibold">O prazo para confirmar acabou. A vaga está sendo liberada para a lista de reserva.</p>
      ) : (
        <div className="space-y-3">
          {state === "not_asked" && <p className="text-sm text-muted-foreground">Você já pode adiantar a resposta. O pedido oficial chega 24 horas antes do início.</p>}
          <Button variant="cta" className="h-12 w-full text-base" disabled={busy} onClick={() => answer(true)}>Confirmo que vou</Button>
          <AlertDialog>
            <AlertDialogTrigger asChild><Button variant="outline" className="h-12 w-full text-base" disabled={busy}>Não vou conseguir</Button></AlertDialogTrigger>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>Cancelar este trabalho?</AlertDialogTitle>
                <AlertDialogDescription>Isso conta como cancelamento: você perde a vaga, a empresa é avisada e a vaga é oferecida para a lista de reserva. Não dá para desfazer.</AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>Voltar</AlertDialogCancel>
                <AlertDialogAction onClick={() => answer(false)}>Sim, não vou conseguir</AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        </div>
      )}
    </div>
  );
}
