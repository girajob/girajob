import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { DoorOpen, LogIn, LogOut, MapPin, Timer } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { checkinOpensAt, NO_LOCATION_MESSAGE, problemText, proCheckinState, readCheckinProblem, workedLabel } from "@/lib/checkin";
import { fmtTime } from "@/lib/format";

type Booking = { id: string; status: string; starts_at: string; ends_at: string; checked_in_at: string | null; checked_out_at: string | null; arrived_at?: string | null; entry_code?: string | null };

/** The device location is only requested when the button is tapped. */
function currentPosition() {
  return new Promise<GeolocationPosition>((resolve, reject) => {
    if (!("geolocation" in navigator)) { reject(new Error("unavailable")); return; }
    navigator.geolocation.getCurrentPosition(resolve, reject, { enableHighAccuracy: true, timeout: 15_000, maximumAge: 0 });
  });
}

/** Check-in and check-out by location on the professional's agenda card. */
export function ProCheckin({ booking }: { booking: Booking }) {
  const qc = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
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
          <Button variant="outline" size="sm" disabled={busy} onClick={() => void send("out")}><LogOut /> {busy ? "Conferindo…" : "Registrar saída"}</Button>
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
