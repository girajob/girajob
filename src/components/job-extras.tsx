import { useQuery } from "@tanstack/react-query";
import { ChevronDown, Sparkles } from "lucide-react";
import { useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { JobKitSetup, useJobKit } from "@/components/job-kit";
import { RegisterSetup, useJobRegister } from "@/components/register-closing";
import { TeamTraining } from "@/components/team-training";
import { extrasSplit, type ExtraKey } from "@/lib/job-extras";

type Props = { jobId: string; companyId: string; canVagas: boolean; canGate: boolean; canMoney: boolean; closed: boolean };

/** Which optional tools this event already uses (same queries the panels themselves read, so nothing loads twice). */
function useExtrasInUse(jobId: string) {
  const kit = useJobKit(jobId);
  const reg = useJobRegister(jobId);
  const training = useQuery({
    queryKey: ["job-training-materials", jobId],
    queryFn: async () => {
      const { data, error } = await supabase.rpc("job_training_materials", { _job: jobId });
      if (error) throw error;
      return data ?? [];
    },
  });
  const loading = kit.isLoading || reg.isLoading || training.isLoading;
  return {
    loading,
    used: { training: (training.data?.length ?? 0) > 0, kit: (kit.data?.length ?? 0) > 0, register: (reg.data?.roles?.length ?? 0) > 0 } as Record<ExtraKey, boolean>,
  };
}

function Panel({ k, p }: { k: ExtraKey; p: Props }) {
  const canEdit = p.canVagas && !p.closed;
  if (k === "training") return (p.canVagas || p.canGate) ? <TeamTraining jobId={p.jobId} companyId={p.companyId} canEdit={canEdit} /> : null;
  if (k === "kit") return (p.canVagas || p.canGate) ? <JobKitSetup jobId={p.jobId} canEdit={canEdit} /> : null;
  return (p.canVagas || p.canGate || p.canMoney) ? <RegisterSetup jobId={p.jobId} canEdit={canEdit} canMoney={p.canMoney} /> : null;
}

/** Simple mode: the extras this event uses show here, in the page. */
export function JobExtrasInUse(p: Props) {
  const x = useExtrasInUse(p.jobId);
  if (x.loading) return null;
  return <>{extrasSplit(x.used).inUse.map((e) => <Panel key={e.key} k={e.key} p={p} />)}</>;
}

/** Simple mode: the extras not used yet, folded at the end of the page under "Mais recursos". */
export function JobExtrasMore(p: Props) {
  const x = useExtrasInUse(p.jobId);
  const [open, setOpen] = useState(false);
  if (x.loading || !p.canVagas || p.closed) return null;
  const { more } = extrasSplit(x.used);
  if (!more.length) return null;
  return (
    <section className="rounded-2xl border border-dashed bg-card/60">
      <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} className="flex w-full items-center gap-3 p-4 text-left">
        <Sparkles className="size-5 shrink-0 text-primary" />
        <span className="min-w-0 flex-1">
          <span className="block font-extrabold">Mais recursos <span className="font-semibold text-muted-foreground">· opcionais</span></span>
          <span className="block text-sm text-muted-foreground">{more.map((m) => m.label).join(" · ")}</span>
        </span>
        <ChevronDown className={`size-5 shrink-0 transition-transform ${open ? "rotate-180" : ""}`} />
      </button>
      {open && (
        <div className="space-y-4 border-t p-4">
          {more.map((m) => (
            <div key={m.key} className="space-y-2">
              <p className="text-sm text-muted-foreground"><strong className="text-foreground">{m.label}:</strong> {m.hint}</p>
              <Panel k={m.key} p={p} />
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
