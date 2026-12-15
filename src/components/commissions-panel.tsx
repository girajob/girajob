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
  const [pick, setPick] = useState("");
  const [pct, setPct] = useState("10");
  if (!q.data?.length) return null;
  const withPct = q.data.filter((r) => r.commission_pct != null);
  const others = q.data.filter((r) => r.commission_pct == null);
  const total = withPct.reduce((s, r) => s + Number(r.commission ?? 0), 0);
  async function setCommission(booking: string, value: number) {
    setBusy(booking);
    const { error } = await supabase.rpc("set_booking_commission", {
      _booking: booking,
      _pct: value,
    });
    setBusy(null);
    if (error) {
      toast.error(errMsg(error));
      return;
    }
    toast.success(value > 0 ? "Comissionado marcado. A pessoa foi avisada." : "Comissão retirada");
    setPick("");
    void qc.invalidateQueries({ queryKey: ["job-commissions", jobId] });
    void qc.invalidateQueries({ queryKey: ["payment-board"] });
  }
  async function save(booking: string) {
    const v = parseMoney(typed[booking] ?? "");
    if (v == null) {
      toast.error("Digite o valor vendido, ex.: 3.200,00");
      return;
    }
    setBusy(booking);
    const { data, error } = await supabase.rpc("set_booking_sales", {
      _booking: booking,
      _amount: v,
    });
    setBusy(null);
    if (error) {
      toast.error(errMsg(error));
      return;
    }
    toast.success(Number(data) > 0 ? `Comissão: ${brl(Number(data))}` : "Vendas apagadas");
    setTyped((t) => ({ ...t, [booking]: "" }));
    void qc.invalidateQueries({ queryKey: ["job-commissions", jobId] });
    void qc.invalidateQueries({ queryKey: ["payment-board"] });
  }
  return (
    <section className="rounded-2xl border bg-card p-4 shadow-card">
      <h2 className="flex items-center gap-2 font-extrabold">
        <Percent className="size-5 text-primary" /> Comissões sobre vendas
      </h2>
      <p className="text-sm text-muted-foreground">
        Calculadas pelas vendas importadas em Vendas do evento, ou digitadas aqui. Entram no
        pagamento de cada pessoa, junto com a diária. Total:{" "}
        <strong className="text-foreground">{brl(total)}</strong>
      </p>
      {!withPct.length && <p className="mt-2 text-sm">Ninguém comissionado neste evento.</p>}
      <ul className="mt-3 divide-y">
        {withPct.map((r) => (
          <li
            key={r.booking_id}
            className="flex flex-wrap items-center gap-x-3 gap-y-2 py-2.5 text-sm"
          >
            <span className="min-w-0 flex-1">
              <strong className="block truncate">{r.name ?? "Profissional"}</strong>
              <span className="text-muted-foreground">
                {r.role_label ?? "Equipe"} · {pctText(Number(r.commission_pct))} das vendas
              </span>
              {!r.from_role && (
                <span className="ml-2 rounded-md bg-primary-soft px-1.5 py-0.5 text-xs font-bold text-primary">
                  Comissionado
                </span>
              )}
            </span>
            <span className="text-right tabular-nums">
              <span className="block text-muted-foreground">vendeu {brl(Number(r.sales))}</span>
              <strong className="block">
                {r.manual
                  ? `bônus definido à mão ${brl(Number(r.commission ?? 0))}`
                  : `comissão ${brl(Number(r.commission ?? 0))}`}
              </strong>
            </span>
            <span className="flex w-full items-center gap-2 sm:w-auto">
              <Input
                className="h-9 sm:w-36"
                inputMode="decimal"
                placeholder={r.typed ? brl(Number(r.typed)) : "Vendas (R$)"}
                aria-label={`Vendas de ${r.name ?? "profissional"}`}
                value={typed[r.booking_id] ?? ""}
                onChange={(e) => setTyped((t) => ({ ...t, [r.booking_id]: e.target.value }))}
              />
              <Button
                size="sm"
                variant="outline"
                disabled={busy === r.booking_id || !(typed[r.booking_id] ?? "").trim()}
                onClick={() => void save(r.booking_id)}
              >
                Salvar
              </Button>
              {!r.from_role && (
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={busy === r.booking_id}
                  onClick={() => void setCommission(r.booking_id, 0)}
                >
                  Tirar
                </Button>
              )}
            </span>
          </li>
        ))}
      </ul>
      {others.length > 0 && (
        <div className="mt-3 flex flex-wrap items-end gap-2 rounded-xl bg-muted p-3">
          <label className="min-w-0 flex-1 text-sm font-semibold">
            Comissionado
            <select
              className="mt-1 h-9 w-full rounded-md border bg-background px-2 text-sm font-normal"
              value={pick}
              onChange={(e) => setPick(e.target.value)}
              aria-label="Pessoa comissionada"
            >
              <option value="">Quem vai ganhar comissão? (ex.: caixa atendendo mesas)</option>
              {others.map((r) => (
                <option key={r.booking_id} value={r.booking_id}>
                  {r.name ?? "Profissional"} · {r.role_label ?? "Equipe"}
                </option>
              ))}
            </select>
          </label>
          <label className="text-sm font-semibold">
            %
            <Input
              className="mt-1 h-9 w-20"
              inputMode="decimal"
              value={pct}
              onChange={(e) => setPct(e.target.value)}
              aria-label="Porcentagem da comissão"
            />
          </label>
          <Button
            size="sm"
            disabled={!pick || busy === pick}
            onClick={() => {
              const v = Number(pct.replace(",", "."));
              if (!(v > 0 && v <= 50)) {
                toast.error("Comissão de 0,5% a 50%");
                return;
              }
              void setCommission(pick, v);
            }}
          >
            Marcar comissionado
          </Button>
        </div>
      )}
      <p className="mt-2 text-xs text-muted-foreground">
        A taxa da GiraJob não incide sobre a comissão. Se a sua casa trata os 10% como taxa de
        serviço (gorjeta), confirme a forma de pagar com o seu contador.
      </p>
    </section>
  );
}
