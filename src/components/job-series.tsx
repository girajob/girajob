import { useQuery, useQueryClient, queryOptions } from "@tanstack/react-query";
import { Repeat } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { errMsg } from "@/lib/format";
import { seriesState, weekdaysLabel } from "@/lib/series";
import { eventDay } from "@/lib/team";

export const jobSeriesQuery = (id: string | null | undefined) => queryOptions({
  queryKey: ["job-series", id],
  enabled: !!id,
  queryFn: async () => {
    const { data, error } = await supabase.from("job_series").select("*").eq("id", id!).maybeSingle();
    if (error) throw error;
    return data;
  },
});

export function SeriesBadge({ weekdays, paused = false }: { weekdays: number[]; paused?: boolean }) {
  return (
    <span className="inline-flex items-center gap-1 rounded-md bg-primary-soft px-2 py-1 text-xs font-extrabold tracking-wide text-primary">
      <Repeat className="size-3.5" /> {paused ? "REPETIÇÃO PAUSADA" : "SE REPETE"} · {weekdaysLabel(weekdays)}
    </span>
  );
}

/** Badge and controls of a recurring job. Pausing or ending never removes jobs already created. */
export function JobSeriesBar({ seriesId }: { seriesId: string }) {
  const qc = useQueryClient();
  const series = useQuery(jobSeriesQuery(seriesId));
  const s = series.data;
  if (!s) return null;
  const today = eventDay(new Date());
  const state = seriesState(s, today);
  if (state === "ended") return <p className="text-sm font-semibold text-muted-foreground">Repetição encerrada · {weekdaysLabel(s.weekdays)}</p>;

  async function change(patch: { active: boolean; until?: string }, done: string) {
    const { error } = await supabase.from("job_series").update(patch).eq("id", seriesId);
    if (error) { toast.error(errMsg(error)); return; }
    toast.success(done);
    qc.invalidateQueries({ queryKey: ["job-series"] });
  }
  return (
    <div className="flex flex-wrap items-center gap-2 rounded-2xl border bg-card p-3 shadow-card">
      <SeriesBadge weekdays={s.weekdays} paused={state === "paused"} />
      <span className="text-sm text-muted-foreground">{s.auto_publish ? "Novas vagas são publicadas sozinhas." : "Novas vagas entram como rascunho."}</span>
      <div className="ml-auto flex flex-wrap gap-2">
        {state === "active"
          ? <Button size="sm" variant="outline" onClick={() => void change({ active: false }, "Repetição pausada")}>Pausar repetição</Button>
          : <Button size="sm" variant="outline" onClick={() => void change({ active: true }, "Repetição retomada")}>Retomar repetição</Button>}
        <AlertDialog>
          <AlertDialogTrigger asChild><Button size="sm" variant="ghost">Encerrar repetição</Button></AlertDialogTrigger>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Encerrar a repetição?</AlertDialogTitle>
              <AlertDialogDescription>Nenhuma vaga nova será criada. As vagas já criadas continuam como estão.</AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Cancelar</AlertDialogCancel>
              <AlertDialogAction onClick={() => void change({ active: false, until: today }, "Repetição encerrada")}>Encerrar repetição</AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </div>
    </div>
  );
}
