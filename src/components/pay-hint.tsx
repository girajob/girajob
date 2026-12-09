import { TrendingUp } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { brl } from "@/lib/format";
import { payAdvice, type MarketPay } from "@/lib/market";
import { cn } from "@/lib/utils";

/** What each function pays where the event is (only filled jobs, last 90 days, at least 5 jobs). */
export const marketPayQuery = (city: string, state: string) => ({
  queryKey: ["market-pay", city.trim().toLowerCase(), state.trim().toUpperCase()],
  enabled: city.trim().length >= 2 && /^[A-Za-z]{2}$/.test(state.trim()),
  staleTime: 5 * 60_000,
  queryFn: async () => {
    const { data, error } = await supabase.rpc("market_pay", { _city: city.trim(), _state: state.trim().toUpperCase() });
    if (error) throw error;
    return data as MarketPay[];
  },
});

/** Line under a role in the job form. Says nothing until a function is chosen and the address has a city. */
export function PayHint({ name, pay, market, ready, onUse }: { name: string; pay: number; market: MarketPay | undefined; ready: boolean; onUse: (v: number) => void }) {
  if (!ready) return null;
  if (!market) {
    return <p className="flex items-start gap-2 border-t px-4 py-2 text-xs text-muted-foreground"><TrendingUp className="mt-0.5 size-3.5 shrink-0" />Ainda não temos vagas suficientes de {name} na sua cidade para sugerir um valor.</p>;
  }
  const a = payAdvice(pay, market);
  const where = market.scope === "cidade" ? "Na sua cidade" : "No seu estado";
  return (
    <div className={cn("flex flex-wrap items-center gap-x-3 gap-y-1 border-t px-4 py-2 text-xs", a.level === "below" ? "bg-destructive-soft text-destructive" : "text-muted-foreground")}>
      <TrendingUp className="size-3.5 shrink-0" />
      <span className="min-w-0 flex-1">
        {where}, {name} recebe de <strong>{brl(market.low)}</strong> a <strong>{brl(market.high)}</strong>. O valor do meio é <strong>{brl(market.mid)}</strong>.
        {a.level === "below" && <> <strong>Abaixo do que a região paga.</strong> Vagas assim demoram cerca de 2 vezes mais para encher.</>}
        <span className="opacity-70"> ({market.sample} vagas preenchidas em 90 dias)</span>
      </span>
      {a.level === "below" && <Button type="button" size="sm" variant="outline" className="h-7 bg-card" onClick={() => onUse(Number(market.mid))}>Usar {brl(market.mid)}</Button>}
    </div>
  );
}
