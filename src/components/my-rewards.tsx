import { useQuery } from "@tanstack/react-query";
import { Gift } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { brl, fmtDate } from "@/lib/format";

/** Worker profile: presents and highlights GiraJob gave this person. Hidden while there are none. */
export function MyRewards() {
  const q = useQuery({
    queryKey: ["my-rewards"],
    queryFn: async () => { const { data, error } = await supabase.rpc("my_rewards"); if (error) throw error; return data ?? []; },
  });
  if (!q.data?.length) return null;
  return (
    <section aria-labelledby="premios-titulo" className="rounded-2xl border border-cta/40 bg-cta-soft/60 p-5 shadow-card">
      <h2 id="premios-titulo" className="flex items-center gap-2 text-lg font-extrabold"><Gift className="size-5 text-cta-ink" /> Reconhecimentos da GiraJob</h2>
      <ul className="mt-2 space-y-1 text-sm">
        {q.data.map((r, i) => <li key={i}><strong>{r.title}</strong>{r.amount ? ` · ${brl(r.amount)}` : ""} <span className="text-muted-foreground">· {fmtDate(r.created_at)}</span></li>)}
      </ul>
    </section>
  );
}
