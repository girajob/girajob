import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { CalendarClock, ChevronRight } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { EmptyState, Spinner } from "@/components/gj";
import { fmtShift } from "@/lib/format";

export const Route = createFileRoute("/_authenticated/portaria/")({
  component: GateEvents,
});

function GateEvents() {
  const q = useQuery({
    queryKey: ["portaria-events"],
    refetchInterval: 60_000,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("portaria_events");
      if (error) throw error;
      return data;
    },
  });
  if (q.isLoading) return <Spinner />;
  if (q.isError) return <p role="alert" className="text-sm text-destructive">Não foi possível carregar agora.</p>;
  const rows = q.data ?? [];
  if (!rows.length) return <EmptyState icon={CalendarClock} title="Nenhum evento agora" text="Os eventos das empresas em que você trabalha aparecem aqui desde a véspera até 12 horas depois do fim." />;
  return (
    <div className="space-y-3">
      <h1 className="font-display text-2xl font-extrabold">Escolha o evento</h1>
      {rows.map((e) => (
        <Link key={e.job_id} to="/portaria/$job" params={{ job: e.job_id }} className="flex items-center gap-3 rounded-2xl border bg-card p-4 shadow-card">
          <div className="min-w-0 flex-1">
            <div className="text-xs font-semibold text-muted-foreground">{e.company}</div>
            <div className="truncate text-lg font-bold">{e.title}</div>
            <div className="text-sm text-muted-foreground">{fmtShift(e.starts_at, e.ends_at)}{e.venue ? ` · ${e.venue}` : ""}</div>
          </div>
          <div className="text-right">
            <div className="font-display text-2xl font-extrabold">{e.checked_in}<span className="text-base text-muted-foreground">/{e.hired}</span></div>
            <div className="text-xs text-muted-foreground">entraram</div>
          </div>
          <ChevronRight className="size-5 text-muted-foreground" />
        </Link>
      ))}
    </div>
  );
}
