import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { MessageSquareWarning } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { brl } from "@/lib/format";
import { ago } from "@/lib/admin-home";
import { DISPUTE_LABEL, PaymentThreadDialog } from "@/components/payment-thread";
import { cn } from "@/lib/utils";

type Row = { payment_id: string; status: string; job: string; worker: string; company: string; amount: number; opened_at: string; last_at: string; messages: number };

/** Financeiro → payments the worker says they did not receive. Ones sent to GiraJob come first. */
export function AdminPaymentDisputes() {
  const [open, setOpen] = useState<string | null>(null);
  const q = useQuery({
    queryKey: ["admin-payment-disputes"],
    queryFn: async () => {
      const { data, error } = await supabase.rpc("admin_payment_disputes");
      if (error) throw error;
      return data as Row[];
    },
  });
  const rows = q.data ?? [];
  if (q.isLoading || !rows.length) return null;
  return (
    <section className="space-y-3">
      <div>
        <h2 className="flex items-center gap-2 text-lg font-extrabold"><MessageSquareWarning className="size-5" /> Pagamentos em disputa</h2>
        <p className="text-sm text-muted-foreground">O profissional diz que não recebeu. Os que chegaram até a GiraJob esperam a sua decisão.</p>
      </div>
      <ul className="divide-y rounded-2xl border bg-card shadow-card">
        {rows.map((r) => (
          <li key={r.payment_id} className="flex flex-wrap items-center gap-3 p-3">
            <div className="min-w-0 flex-1">
              <div className="font-semibold">{r.worker} × {r.company}</div>
              <div className="text-sm text-muted-foreground">{r.job} · {brl(r.amount)} · aberta {ago(r.opened_at)} · {r.messages} mensagens</div>
            </div>
            <span className={cn("rounded-md px-2 py-0.5 text-xs font-bold", r.status === "com_girajob" ? "bg-destructive-soft text-destructive" : "bg-warning-soft text-cta-ink")}>{DISPUTE_LABEL[r.status]}</span>
            <Button size="sm" variant={r.status === "com_girajob" ? "cta" : "outline"} onClick={() => setOpen(r.payment_id)}>{r.status === "com_girajob" ? "Decidir" : "Ver conversa"}</Button>
          </li>
        ))}
      </ul>
      {open && <PaymentThreadDialog paymentId={open} onClose={() => setOpen(null)} />}
    </section>
  );
}
