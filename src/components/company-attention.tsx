import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, ChevronRight, CircleCheck, Clock, Info } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { attentionItems, type AttentionRow, type AttentionTone } from "@/lib/attention";

const TONE: Record<AttentionTone, { box: string; icon: typeof Info }> = {
  urgent: { box: "border-destructive/40 bg-destructive/5 text-destructive", icon: AlertTriangle },
  todo: { box: "border-cta/40 bg-cta-soft/60 text-cta-ink", icon: Clock },
  info: { box: "border-border bg-muted/50 text-muted-foreground", icon: Info },
};

/** Portal home: what needs someone now. Each person only sees what their permissions allow. */
export function CompanyAttention({ companyId }: { companyId: string }) {
  const q = useQuery({
    queryKey: ["company-attention", companyId],
    enabled: !!companyId,
    refetchInterval: 60_000,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("company_attention", { _company: companyId });
      if (error) throw error;
      return attentionItems((data ?? []) as AttentionRow[]);
    },
  });
  if (q.isLoading || q.isError) return null;
  const items = q.data ?? [];
  return (
    <section aria-labelledby="atencao-titulo">
      <h2 id="atencao-titulo" className="mb-3 text-xl font-extrabold">Precisa da sua atenção</h2>
      {!items.length ? (
        <p className="flex items-center gap-2 rounded-2xl border bg-card p-4 text-sm font-semibold text-primary shadow-card">
          <CircleCheck className="size-5" /> Tudo em dia por aqui.
        </p>
      ) : (
        <ul className="space-y-2">
          {items.map((it) => {
            const t = TONE[it.tone];
            const Icon = t.icon;
            return (
              <li key={it.key}>
                <Link {...it.link} className={`flex items-center gap-3 rounded-2xl border p-3.5 transition hover:brightness-95 ${t.box}`}>
                  <Icon className="size-5 shrink-0" aria-hidden />
                  <span className="min-w-0 flex-1 text-sm font-semibold text-foreground">{it.title}</span>
                  <span className="hidden shrink-0 text-sm font-bold sm:inline">{it.action}</span>
                  <ChevronRight className="size-4 shrink-0" aria-hidden />
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
