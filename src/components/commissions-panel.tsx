import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Percent } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { brl, errMsg } from "@/lib/format";
import { parseMoney } from "@/lib/kit";

const pctText = (p: number) => `${String(Number(p)).replace(".", ",")}%`;

/** Payments: commission by role (e.g. waiters 10% of sales). Sales come from the import or are typed here. */
export function CommissionsPanel({ jobId }: { jobId: string }) {
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ["job-commissions", jobId],
    queryFn: async () => {
      const { data, error } = await supabase.rpc("job_commissions", { _job: jobId });
      if (error) return [];
      return data ?? [];
    },
  });
  const [typed, setTyped] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);
  if (!q.data?.length) return null;
  const total = q.data.reduce((s, r) => s + Number(r.commission ?? 0), 0);
  async function save(booking: string) {
    const v = parseMoney(typed[booking] ?? "");
    if (v == null) { toast.error("Digite o valor vendido, ex.: 3.200,00"); return; }
    setBusy(booking);
    const { data, error } = await supabase.rpc("set_booking_sales", { _booking: booking, _amount: v });
    setBusy(null);
    if (error) { toast.error(errMsg(error)); return; }
    toast.success(Number(data) > 0 ? `Comissão: ${brl(Number(data))}` : "Vendas apagadas");
    setTyped((t) => ({ ...t, [booking]: "" }));
    void qc.invalidateQueries({ queryKey: ["job-commissions", jobId] });
    void qc.invalidateQueries({ queryKey: ["payment-board"] });
  }
  return (
    <section className="rounded-2xl border bg-card p-4 shadow-card">
      <h2 className="flex items-center gap-2 font-extrabold"><Percent className="size-5 text-primary" /> Comissões sobre vendas</h2>
      <p className="text-sm text-muted-foreground">
        Calculadas pelas vendas importadas em Vendas do evento, ou digitadas aqui. Entram no pagamento de cada pessoa, junto com a diária. Total: <strong className="text-foreground">{brl(total)}</strong>
      </p>
      <ul className="mt-3 divide-y">
        {q.data.map((r) => (
          <li key={r.booking_id} className="flex flex-wrap items-center gap-x-3 gap-y-2 py-2.5 text-sm">
            <span className="min-w-0 flex-1">
              <strong className="block truncate">{r.name ?? "Profissional"}</strong>
              <span className="text-muted-foreground">{r.role_label ?? "Equipe"} · {pctText(r.commission_pct)} das vendas</span>
            </span>
            <span className="text-right tabular-nums">
              <span className="block text-muted-foreground">vendeu {brl(Number(r.sales))}</span>
              <strong className="block">{r.manual ? `bônus definido à mão ${brl(Number(r.commission ?? 0))}` : `comissão ${brl(Number(r.commission ?? 0))}`}</strong>
            </span>
            <span className="flex w-full items-center gap-2 sm:w-auto">
              <Input className="h-9 sm:w-36" inputMode="decimal" placeholder={r.typed ? brl(Number(r.typed)) : "Vendas (R$)"} aria-label={`Vendas de ${r.name ?? "profissional"}`}
                value={typed[r.booking_id] ?? ""} onChange={(e) => setTyped((t) => ({ ...t, [r.booking_id]: e.target.value }))} />
              <Button size="sm" variant="outline" disabled={busy === r.booking_id || !(typed[r.booking_id] ?? "").trim()} onClick={() => void save(r.booking_id)}>Salvar</Button>
            </span>
          </li>
        ))}
      </ul>
      <p className="mt-2 text-xs text-muted-foreground">A taxa da GiraJob não incide sobre a comissão. Se a sua casa trata os 10% como taxa de serviço (gorjeta), confirme a forma de pagar com o seu contador.</p>
    </section>
  );
}
