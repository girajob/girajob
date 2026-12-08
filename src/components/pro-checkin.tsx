import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { LogIn, LogOut, MapPin, Timer } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { checkinOpensAt, NO_LOCATION_MESSAGE, problemText, proCheckinState, readCheckinProblem, workedLabel } from "@/lib/checkin";
import { fmtTime } from "@/lib/format";

type Booking = { id: string; status: string; starts_at: string; ends_at: string; checked_in_at: string | null; checked_out_at: string | null };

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
    const { error } = kind === "in" ? await supabase.rpc("check_in_by_location", args) : await supabase.rpc("check_out_by_location", args);
    setBusy(false);
    if (error) { setNote(problemText(readCheckinProblem(error))); return; }
    toast.success(kind === "in" ? "Check-in feito. Bom trabalho!" : "Check-out feito. Até a próxima!");
    await qc.invalidateQueries({ queryKey: ["my-bookings"] });
  }

  return (
    <div className="mt-3 space-y-2 border-t pt-3">
      {state === "soon" && (
        <p className="flex items-center gap-1.5 text-sm text-muted-foreground"><Timer className="size-4" /> O check-in abre às {fmtTime(checkinOpensAt(booking.starts_at))}.</p>
      )}
      {state === "open" && (
        <Button variant="cta" className="w-full sm:w-auto" disabled={busy} onClick={() => void send("in")}>
          <MapPin /> {busy ? "Conferindo onde você está…" : note ? "Tentar o check-in de novo" : "Fazer check-in"}
        </Button>
      )}
      {state === "inside" && booking.checked_in_at && (
        <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3">
          <p className="flex min-w-0 items-center gap-1.5 text-sm font-semibold text-success"><LogIn className="size-4 shrink-0" /> Entrada às {fmtTime(booking.checked_in_at)}</p>
          <Button variant="outline" size="sm" disabled={busy} onClick={() => void send("out")}><LogOut /> {busy ? "Conferindo…" : "Fazer check-out"}</Button>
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
