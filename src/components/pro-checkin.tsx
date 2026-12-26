import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { DoorOpen, LogIn, LogOut, MapPin, Timer } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { checkinOpensAt, NO_LOCATION_MESSAGE, problemText, proCheckinState, readCheckinProblem, workedLabel } from "@/lib/checkin";
import { errMsg, fmtTime } from "@/lib/format";
import { Textarea } from "@/components/ui/textarea";

type Booking = { id: string; status: string; starts_at: string; ends_at: string; checked_in_at: string | null; checked_out_at: string | null; arrived_at?: string | null; entry_code?: string | null; leave_requested_at?: string | null; leave_request_note?: string | null };

/** The worker's own exit opens in the last 30 minutes (mirrors check_out_by_location); before that the gate does it. */
export const SELF_EXIT_MINUTES = 30;
export const selfExitOpen = (endsAt: string, now = Date.now()) => now >= new Date(endsAt).getTime() - SELF_EXIT_MINUTES * 60_000;

/** The device location is only requested when the button is tapped. */
function currentPosition() {
  return new Promise<GeolocationPosition>((resolve, reject) => {
    if (!("geolocation" in navigator)) { reject(new Error("unavailable")); return; }
    navigator.geolocation.getCurrentPosition(resolve, reject, { enableHighAccuracy: true, timeout: 15_000, maximumAge: 0 });
  });
}

/** Check-in and check-out by location on the professional's agenda card. */
/** gateExit: the event has a gate, which registers the exit too (the worker only asks to leave early). */
export function ProCheckin({ booking, gateExit = false }: { booking: Booking; gateExit?: boolean }) {
  const qc = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [asking, setAsking] = useState(false);
  const [reason, setReason] = useState("");
  const state = proCheckinState(booking);
  if (state === "hidden") return null;

  async function send(kind: "in" | "out") {
    setBusy(true); setNote(null);
    let pos: GeolocationPosition;
    try { pos = await currentPosition(); } catch { setBusy(false); setNote(NO_LOCATION_MESSAGE); return; }
    const args = { _booking: booking.id, _lat: pos.coords.latitude, _lng: pos.coords.longitude };
    const { data, error } = kind === "in" ? await supabase.rpc("check_in_by_location", args) : await supabase.rpc("check_out_by_location", args);
    setBusy(false);
    if (error) { setNote(problemText(readCheckinProblem(error))); return; }
    const needsGate = kind === "in" && !!(data as { needs_gate?: boolean } | null)?.needs_gate;
    toast.success(needsGate ? "Chegada registrada! Agora valide a entrada na portaria." : kind === "in" ? "Entrada registrada. Bom trabalho!" : "Saída registrada. Até a próxima!");
    await qc.invalidateQueries({ queryKey: ["my-bookings"] });
  }

  async function askToLeave() {
    if (reason.trim().length < 3) { setNote("Conte o motivo para a empresa."); return; }
    setBusy(true); setNote(null);
    const { error } = await supabase.rpc("request_early_leave", { _booking: booking.id, _note: reason.trim() });
    setBusy(false);
    if (error) { setNote(errMsg(error)); return; }
    setAsking(false);
    toast.success("A empresa foi avisada. Vá até a portaria para registrar a saída.");
    await qc.invalidateQueries({ queryKey: ["my-bookings"] });
  }
  const lastMinutes = selfExitOpen(booking.ends_at);
  const canSelfExit = !gateExit && lastMinutes;

  return (
    <div className="mt-3 space-y-2 border-t pt-3">
      {state === "soon" && (
        <p className="flex items-center gap-1.5 text-sm text-muted-foreground"><Timer className="size-4" /> O "Cheguei" abre às {fmtTime(checkinOpensAt(booking.starts_at))}.</p>
      )}
      {state === "open" && (
        <Button variant="cta" className="w-full sm:w-auto" disabled={busy} onClick={() => void send("in")}>
          <MapPin /> {busy ? "Conferindo onde você está…" : note ? "Tentar de novo" : "Cheguei"}
        </Button>
      )}
      {state === "arrived" && booking.arrived_at && (
        <div className="space-y-1 rounded-xl bg-primary-soft p-3 text-sm">
          <p className="flex items-center gap-1.5 font-bold text-primary"><DoorOpen className="size-4 shrink-0" /> Você chegou às {fmtTime(booking.arrived_at)}. Falta a portaria validar a entrada.</p>
          <p className="text-foreground/80">Vá até a portaria: olhe para a câmera, mostre o seu QR{booking.entry_code ? <> ou diga o código <strong className="tracking-widest">{booking.entry_code}</strong></> : null}.</p>
        </div>
      )}
      {state === "inside" && booking.checked_in_at && (
        <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3">
          <p className="flex min-w-0 items-center gap-1.5 text-sm font-semibold text-success"><LogIn className="size-4 shrink-0" /> Entrada às {fmtTime(booking.checked_in_at)}</p>
          {canSelfExit
            ? <Button variant="outline" size="sm" disabled={busy} onClick={() => void send("out")}><LogOut /> {busy ? "Conferindo…" : "Registrar saída"}</Button>
            : gateExit && new Date(booking.ends_at).getTime() <= Date.now() ? <span className="text-right text-xs text-muted-foreground">O evento terminou: a portaria registra a sua saída</span>
            : gateExit && lastMinutes ? <span className="text-right text-xs text-muted-foreground">Na saída, passe na portaria</span>
            : !booking.leave_requested_at && !asking && <Button variant="ghost" size="sm" className="text-destructive" onClick={() => setAsking(true)}>Preciso sair antes</Button>}
        </div>
      )}
      {state === "inside" && !canSelfExit && !(gateExit && lastMinutes) && booking.leave_requested_at && (
        <p className="rounded-xl bg-cta-soft px-3 py-2 text-sm text-cta-ink"><strong>Você avisou que precisa sair</strong>{booking.leave_request_note ? ` (“${booking.leave_request_note}”)` : ""}. Vá até a portaria para registrar a saída. A empresa decide sobre a diária.</p>
      )}
      {state === "inside" && asking && (
        <div className="space-y-2 rounded-xl border p-3">
          <label className="block space-y-1 text-sm font-semibold">Por que você precisa sair antes?
            <Textarea rows={2} maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Ex.: passei mal" />
          </label>
          <p className="text-xs text-muted-foreground">A empresa recebe o aviso na hora. A saída é registrada na portaria e a empresa decide sobre a diária.</p>
          <div className="flex gap-2">
            <Button size="sm" variant="cta" disabled={busy} onClick={() => void askToLeave()}>{busy ? "Enviando…" : "Avisar a empresa"}</Button>
            <Button size="sm" variant="ghost" disabled={busy} onClick={() => setAsking(false)}>Voltar</Button>
          </div>
        </div>
      )}
      {state === "left" && booking.checked_in_at && booking.checked_out_at && (
        <p className="flex items-center gap-1.5 text-sm font-semibold"><LogOut className="size-4 shrink-0 text-primary" />
          Você trabalhou {workedLabel(booking.checked_in_at, booking.checked_out_at)} ({fmtTime(booking.checked_in_at)}–{fmtTime(booking.checked_out_at)})</p>
      )}
      {note && <p role="alert" className="rounded-xl bg-cta-soft px-3 py-2 text-sm font-semibold text-cta-ink">{note}</p>}
    </div>
  );
}
