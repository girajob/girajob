import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { DoorOpen } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Switch } from "@/components/ui/switch";
import { brl, errMsg, fmtDate } from "@/lib/format";
import { EXIT_LABEL } from "@/lib/early-exit";
import { cn } from "@/lib/utils";

/** Admin: people who left before the end in the last 30 days. Without pay there is no GiraJob fee;
 *  when the company paid, the admin decides whether GiraJob charges its fee on that day. */
export function AdminEarlyExits() {
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ["admin-early-exits"],
    queryFn: async () => {
      const { data, error } = await supabase.rpc("admin_early_exits", { _days: 30 });
      if (error) throw error;
      return data ?? [];
    },
  });
  async function setCharge(booking: string, charge: boolean) {
    const { error } = await supabase.rpc("admin_set_exit_fee", { _booking: booking, _charge: charge });
    if (error) { toast.error(errMsg(error)); return; }
    toast.success(charge ? "A taxa da GiraJob será cobrada" : "Sem taxa da GiraJob nesta diária");
    void qc.invalidateQueries({ queryKey: ["admin-early-exits"] });
  }
  return (
    <section aria-labelledby="saidas-titulo" className="rounded-2xl border bg-card p-4 shadow-card">
      <h2 id="saidas-titulo" className="flex items-center gap-2 text-lg font-extrabold"><DoorOpen className="size-5 text-primary" /> Saídas antes do fim</h2>
      <p className="mb-3 text-sm text-muted-foreground">Últimos 30 dias. Sem pagamento não há taxa da GiraJob. Quando a empresa dispensou e pagou, você escolhe se cobra a taxa.</p>
      {q.isLoading ? <p className="text-sm text-muted-foreground">Carregando…</p> : !q.data?.length ? <p className="rounded-xl bg-muted p-3 text-sm">Nenhuma saída antes do fim.</p> : (
        <ul className="space-y-2">
          {q.data.map((x) => {
            const paid = x.exit_outcome === "dispensado_pago";
            const locked = !!x.fee_settled;
            return (
              <li key={x.booking_id} className="flex flex-wrap items-center gap-3 rounded-xl border p-3 text-sm">
                <span className="min-w-0 flex-1">
                  <strong>{x.worker_name}</strong> · {x.job_title} · {x.company_name}
                  <span className="block text-xs text-muted-foreground">{fmtDate(x.exit_set_at)}{x.exit_note ? ` · “${x.exit_note}”` : ""}</span>
                </span>
                <span className={cn("rounded-md px-1.5 py-0.5 text-xs font-bold", paid ? "bg-muted text-foreground" : "bg-destructive/10 text-destructive")}>{EXIT_LABEL[x.exit_outcome] ?? x.exit_outcome}</span>
                {paid ? (
                  <label className="flex items-center gap-2 text-xs font-semibold">
                    <Switch checked={!x.fee_waived} disabled={locked} onCheckedChange={(v) => void setCharge(x.booking_id, v)} aria-label={`Cobrar taxa da GiraJob de ${x.worker_name}`} />
                    {x.fee_waived ? "Sem taxa" : `Cobrar taxa${x.pro_fee != null ? ` (${brl(x.pro_fee)})` : ""}`}{locked ? " · já acertada" : ""}
                  </label>
                ) : <span className="text-xs text-muted-foreground">Sem diária ({brl(x.pay)}) e sem taxa</span>}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
