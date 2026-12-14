import { MascotCelebrate } from "@/components/mascot-pose";
import { useEffect, useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { CalendarCheck } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { myBookingsQuery } from "@/lib/pro-queries";
import { markHiresSeen, readSeenHires, unseenHires } from "@/lib/hired";
import { fmtShift } from "@/lib/format";

/** Opens once per new hire on this device: the mascot celebrates and leads to the agenda to confirm presence. */
export function HiredCelebration() {
  const bookings = useQuery(myBookingsQuery);
  const [seen, setSeen] = useState<Set<string> | null>(null);
  useEffect(() => { setSeen(readSeenHires()); }, []);
  const fresh = useMemo(() => (seen && bookings.data ? unseenHires(bookings.data, seen) : []), [seen, bookings.data]);
  const close = () => { markHiresSeen(fresh.map((b) => b.id)); setSeen(readSeenHires()); };
  if (!fresh.length) return null;
  return (
    <Dialog open onOpenChange={(o) => { if (!o) close(); }}>
      <DialogContent className="max-w-sm text-center">
        <MascotCelebrate className="mx-auto -mb-2 w-44" />
        <DialogTitle className="text-2xl font-extrabold">Você foi contratado! 🎉</DialogTitle>
        <DialogDescription>{fresh.length === 1 ? "A empresa escolheu você para este trabalho:" : `A empresa escolheu você para ${fresh.length} trabalhos:`}</DialogDescription>
        <ul className="space-y-2 text-left">
          {fresh.map((b) => (
            <li key={b.id} className="rounded-xl border bg-muted/40 p-3">
              <p className="font-bold">{b.jobs?.title ?? "Trabalho"}{b.role_label ? ` · ${b.role_label}` : ""}</p>
              <p className="text-sm text-muted-foreground">{fmtShift(b.starts_at, b.ends_at)}{b.jobs?.city ? ` · ${b.jobs.city}` : ""}</p>
            </li>
          ))}
        </ul>
        <Button asChild variant="cta" size="lg" className="w-full" onClick={close}>
          <Link to="/profissional/agenda"><CalendarCheck /> Ver na Agenda e confirmar</Link>
        </Button>
      </DialogContent>
    </Dialog>
  );
}
