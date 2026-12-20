import { CalendarX2 } from "lucide-react";
import { Link } from "@tanstack/react-router";
import { busyText } from "@/lib/availability";

/** Footer of a job card on a day the worker marked as busy (the job still shows). */
export function BusyDayNote({ startsAt }: { startsAt: string }) {
  return (
    <p className="flex items-center gap-2 text-xs text-muted-foreground">
      <CalendarX2 className="size-4 shrink-0" />
      <span>{busyText(startsAt)}. <Link to="/profissional/disponibilidade" className="font-semibold text-primary underline">Mudar</Link></span>
    </p>
  );
}
