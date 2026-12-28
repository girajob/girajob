import { MyKitButton, useMyKitPending } from "@/components/my-kit";
import { payLine } from "@/lib/pay-label";
import { MyRegisterButton, useMyRegisterPending } from "@/components/register-closing";
import { bookingDone } from "@/lib/hired";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { BellRing, CalendarDays, GraduationCap, MapPin, QrCode, ShieldAlert, Wallet } from "lucide-react";
import { IncidentDialog } from "@/components/incidents";
import { QRCodeSVG } from "qrcode.react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { EmptyState, PageHeader, Spinner, StatusPill } from "@/components/gj";
import { myBookingsQuery } from "@/lib/pro-queries";
import { errMsg, fmtDate, fmtTime } from "@/lib/format";
import { myWaitlistQuery } from "@/lib/presence-queries";
import { canConfirmNow, confirmBadge } from "@/lib/presence";
import { ProCheckin } from "@/components/pro-checkin";
import { RecadosLink } from "@/components/recados-link";
import { CannotGoButton } from "@/components/cannot-go";
import { ProPay, type MyPay } from "@/components/pro-pay";
import { ProReview } from "@/components/pro-review";
import { ProInvites } from "@/components/pro-invites";
import { myReviewsQuery } from "@/lib/team-queries";
import { reviewOpensAt, reviewWindow } from "@/lib/team";

export const Route = createFileRoute("/_authenticated/profissional/agenda")({
  head: () => ({ meta: [{ title: "Minha agenda — GiraJob" }] }),
  component: Agenda,
});

function Agenda() {
  const q = useQuery(myBookingsQuery);
  const [qr, setQr] = useState<string | null>(null);
  const [entryCode, setEntryCode] = useState<string | null>(null);
  const [report, setReport] = useState<{ id: string; about: string } | null>(null);
  const pays = useQuery({
    queryKey: ["my-booking-payments"],
    queryFn: async () => {
      const { data, error } = await supabase.rpc("my_booking_payments");
      if (error) throw error;
      return data as MyPay[];
    },
  });
  // Pay shows once there is something to receive: the person worked, or the company already paid.
  const payOf = (b: { id: string; checked_in_at: string | null }) => {
    const pay = pays.data?.find((p) => p.booking_id === b.id);
    return pay && (pay.status === "paid" || b.checked_in_at) ? pay : null;
  };
  const reviews = useQuery(myReviewsQuery);
  const training = useQuery({
    queryKey: ["my-training-pending"],
    queryFn: async () => {
      const { data, error } = await supabase.rpc("my_training_pending");
      if (error) throw error;
      return new Map((data ?? []).map((t) => [t.booking_id, t]));
    },
  });
  const kitPending = useMyKitPending();
  const registerPending = useMyRegisterPending();
  const calls = useQuery({ ...myWaitlistQuery, refetchInterval: 60_000 });
  const openCalls = (calls.data ?? []).filter((w) => w.status === "chamado" && w.expires_at && new Date(w.expires_at) > new Date());
  async function showQr(id: string) {
    const { data, error } = await supabase.rpc("get_booking_qr", { _booking: id });
    if (error || !data) { toast.error(error ? errMsg(error) : "QR Code indisponível"); return; }
    setQr(data);
    setEntryCode(q.data?.find((b) => b.id === id)?.entry_code ?? null);
  }
  const now = new Date();
  // Someone who already left is done with that job, even if the scheduled end is still ahead.
  // ... or when the company closed the job.
  const done = (b: Parameters<typeof bookingDone>[0]) => bookingDone(b, now);
  const upcoming = q.data?.filter((b) => !done(b)) ?? [];
  const past = (q.data?.filter(done) ?? []).reverse();
  return (
    <div>
      <PageHeader title="Minha agenda" subtitle="Trabalhos confirmados" />
      <RecadosLink />
      <ProInvites />
      {openCalls.map((w) => (
        <Link key={w.id} to="/profissional/reserva/$id" params={{ id: w.id }} className="mb-4 flex items-center gap-3 rounded-2xl bg-cta-soft p-4 font-semibold text-cta-ink">
          <BellRing className="size-5 shrink-0" />
          <span className="min-w-0">Abriu uma vaga para você: {w.job_roles?.label ?? w.jobs?.title}. Aceite até {w.expires_at ? fmtTime(w.expires_at) : ""}.</span>
        </Link>
      ))}
      {q.isLoading ? <Spinner /> : !q.data?.length ? (
        <EmptyState mascot icon={CalendarDays} title="Nenhum trabalho confirmado" text="Quando um contratante confirmar sua contratação, ela aparece aqui." />
      ) : (
        <div className="space-y-6">
          {[["Próximos", upcoming], ["Histórico", past]].map(([t, list]) => (list as typeof upcoming).length ? (
            <section key={t as string}>
              <h2 className="mb-3 text-lg font-extrabold">{t as string}</h2>
              <div className="space-y-3">
                {(list as typeof upcoming).map((b) => (
                  <div key={b.id} className="animate-rise rounded-2xl border bg-card p-4 shadow-card">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="text-lg font-extrabold leading-tight">{b.jobs?.title}</div>
                        {b.role_label && <div className="text-sm font-bold uppercase tracking-wide text-primary">{b.role_label}</div>}
                      </div>
                      <div className="shrink-0">
                        {canConfirmNow(b, now) ? (
                          <Link to="/profissional/confirmar/$id" params={{ id: b.id }} className="rounded-full bg-cta px-3 py-1.5 text-xs font-extrabold tracking-wide text-cta-foreground shadow-cta">{b.confirm_deadline ? confirmBadge(b.confirm_deadline) : "CONFIRMAR PRESENÇA"}</Link>
                        ) : (
                          b.no_show_at ? <StatusPill status="blocked" label="Falta" />
                            : <StatusPill status={b.status} label={b.status === "confirmed" ? (b.checked_out_at ? "Trabalhou" : b.jobs?.status === "closed" && new Date(b.ends_at) > now ? "Evento encerrado" : b.checked_in_at && new Date(b.ends_at) <= now ? "Evento terminou" : b.checked_in_at ? "Trabalhando" : b.confirmed_at ? "Presença confirmada" : "Contratado") : b.cancel_reason === "evento_cancelado" ? "Evento cancelado" : undefined} />
                        )}
                      </div>
                    </div>
                    <ul className="mt-3 space-y-1.5 text-sm">
                      <li className="flex items-start gap-2"><CalendarDays className="mt-0.5 size-4 shrink-0 text-muted-foreground" /><span>{shiftLine(b.starts_at, b.ends_at)}</span></li>
                      <li className="flex items-start gap-2"><Wallet className="mt-0.5 size-4 shrink-0 text-muted-foreground" /><span className="font-semibold">{payLine(b.pay_amount ?? b.jobs?.pay_amount, b.job_roles?.commission_pct)}</span></li>
                      <li className="flex items-start gap-2"><MapPin className="mt-0.5 size-4 shrink-0 text-muted-foreground" /><span className="min-w-0">{b.jobs?.address ?? b.jobs?.venue_name} · {b.jobs?.city}</span></li>
                    </ul>
                    {b.status === "confirmed" && !done(b) && (
                      <Button variant="outline" className="mt-3 w-full" onClick={() => showQr(b.id)}><QrCode /> Mostrar meu QR Code</Button>
                    )}
                    {training.data?.get(b.id) && (training.data.get(b.id)!.pending ? (
                      <div className="mt-3 rounded-xl bg-cta-soft p-3">
                        <p className="flex items-center gap-1.5 text-sm font-bold text-cta-ink"><GraduationCap className="size-4" /> A empresa mandou um treinamento</p>
                        <p className="mt-0.5 text-xs text-cta-ink/80">Leia antes do evento e toque em "Li e estou ciente".</p>
                        <Button asChild size="sm" variant="cta" className="mt-2">
                          <Link to="/profissional/treinamento/$id" params={{ id: b.id }}>
                            <GraduationCap /> Ver treinamento{training.data.get(b.id)!.pending > 1 ? ` (${training.data.get(b.id)!.pending})` : ""}
                          </Link>
                        </Button>
                      </div>
                    ) : (
                      <Link to="/profissional/treinamento/$id" params={{ id: b.id }} className="mt-2 inline-flex min-h-9 items-center gap-1.5 text-sm font-semibold text-success">
                        <GraduationCap className="size-4" /> Treinamento visto ✓ <span className="font-normal text-muted-foreground underline">rever</span>
                      </Link>
                    ))}
                    {kitPending.data?.get(b.id) ? <MyKitButton bookingId={b.id} pending={kitPending.data.get(b.id)!} /> : null}
                    {registerPending.data?.get(b.id) ? <MyRegisterButton bookingId={b.id} /> : null}
                    <ProCheckin booking={b} gateExit={!!b.jobs?.gate_validation} />
                    {b.status === "confirmed" && !b.checked_in_at && !b.arrived_at && <CannotGoButton booking={{ id: b.id, starts_at: b.starts_at, ends_at: b.ends_at, title: b.jobs?.title ?? "Trabalho" }} />}
                    {["confirmed", "completed"].includes(b.status) && new Date(b.starts_at) <= now && (
                      <button type="button" onClick={() => setReport({ id: b.id, about: "a empresa" })} className="mt-2 inline-flex min-h-9 items-center gap-1.5 text-sm font-semibold text-muted-foreground underline-offset-2 hover:underline">
                        <ShieldAlert className="size-4" /> Relatar problema ou elogiar a empresa
                      </button>
                    )}
                    {(() => { const pay = payOf(b); return pay ? <ProPay pay={pay} jobTitle={b.jobs?.title ?? "evento"} /> : null; })()}
                    {(() => {
                      if (!reviews.data || !["confirmed", "completed"].includes(b.status) || !b.checked_in_at) return null;
                      const rated = reviews.data.find((r) => r.booking_id === b.id)?.rating ?? null;
                      return rated || reviewWindow(reviewOpensAt(b)) === "open" ? <ProReview bookingId={b.id} jobTitle={b.jobs?.title ?? "evento"} rated={rated} /> : null;
                    })()}
                  </div>
                ))}
              </div>
            </section>
          ) : null)}
        </div>
      )}
      {report && <IncidentDialog bookingId={report.id} about={report.about} onClose={() => setReport(null)} />}
      <Dialog open={!!qr} onOpenChange={(o) => !o && setQr(null)}>
        <DialogContent className="max-w-sm">
          <DialogHeader><DialogTitle>Sua identificação</DialogTitle></DialogHeader>
          {qr && (
            <div className="flex flex-col items-center gap-3">
              <div className="rounded-2xl bg-white p-3"><QRCodeSVG value={qr} size={220} /></div>
              {entryCode && (
                <div className="text-center">
                  <p className="text-xs text-muted-foreground">Sem QR? Diga este código na portaria</p>
                  <p className="font-mono text-3xl font-extrabold tracking-[0.3em]">{entryCode}</p>
                </div>
              )}
              <p className="text-center text-xs text-muted-foreground">Mostre na portaria ao chegar. Quem confere vê sua foto do cadastro para confirmar que é você.</p>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}

const TZ = "America/Sao_Paulo";
const dayKey = (iso: string) => new Date(iso).toLocaleDateString("en-CA", { timeZone: TZ });
/** "sex., 25 de dez. · chegue até 15:00 · termina às 16:00", with the end day when the event ends on another day. */
function shiftLine(starts: string, ends: string) {
  const end = dayKey(starts) === dayKey(ends) ? `termina às ${fmtTime(ends)}` : `termina ${fmtDate(ends)} às ${fmtTime(ends)}`;
  return `${fmtDate(starts)} · chegue até ${fmtTime(starts)} · ${end}`;
}
