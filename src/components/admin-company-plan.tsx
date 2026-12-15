import { useQuery, useQueryClient } from "@tanstack/react-query";
import { moneyNumber, moneyText } from "@/lib/masks";
import { MoneyInput } from "@/components/money-input";
import { useState } from "react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field } from "@/components/gj";
import { errMsg } from "@/lib/format";
import { planSummary } from "@/lib/billing";

const sel = "h-10 w-full rounded-md border bg-background px-3 text-sm";
const num = (v: string) => (v.trim() ? Number(v.replace(",", ".")) : undefined);
const money = (v: string) => (v.trim() ? moneyNumber(v) : undefined);

export function useCompanyPlans() {
  return useQuery({
    queryKey: ["admin-company-plans"],
    queryFn: async () => { const { data, error } = await supabase.rpc("admin_company_plans"); if (error) throw error; return new Map((data ?? []).map((r) => [r.company_id, r])); },
  });
}

/** Admin, or the company's seller: choose a company's plan with negotiated price, events, extra price, due day and minimum period.
 * A seller cannot give Cortesia and always charges the month at once (the database enforces the first). */
export function CompanyPlanDialog({ companyId, companyName, onClose, seller = false }: { companyId: string; companyName: string; onClose: () => void; seller?: boolean }) {
  const qc = useQueryClient();
  const plans = useQuery({ queryKey: ["admin-plans"], queryFn: async () => { const { data, error } = await supabase.rpc("admin_plans"); if (error) throw error; return data ?? []; } });
  const current = useCompanyPlans().data?.get(companyId);
  const [planId, setPlanId] = useState<string>("");
  const [price, setPrice] = useState("");
  const [events, setEvents] = useState("");
  const [extra, setExtra] = useState("");
  const [day, setDay] = useState("");
  const [months, setMonths] = useState("");
  const [charge, setCharge] = useState(true);
  const [busy, setBusy] = useState(false);
  const chosen = plans.data?.find((p) => p.id === (planId || current?.plan_id));
  async function save() {
    if (!chosen) return;
    setBusy(true);
    const { error } = await supabase.rpc("admin_set_company_plan", {
      _company: companyId, _plan: chosen.id, _charge_now: charge,
      ...(money(price) !== undefined ? { _custom_price: money(price)! } : {}), ...(num(events) !== undefined ? { _custom_events: num(events)! } : {}),
      ...(money(extra) !== undefined ? { _custom_extra: money(extra)! } : {}), ...(num(day) !== undefined ? { _due_day: num(day)! } : {}),
      ...(num(months) !== undefined ? { _min_months: num(months)! } : {}),
    });
    setBusy(false);
    if (error) { toast.error(errMsg(error)); return; }
    toast.success("Plano aplicado");
    void qc.invalidateQueries({ queryKey: ["admin-company-plans"] });
    onClose();
  }
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Plano de {companyName}</DialogTitle>
          <DialogDescription>{current ? `Hoje: ${current.plan_name} · ${planSummary({ kind: current.kind, price: current.price, events: current.events, extra_price: current.extra_price, unit: current.unit })}${current.custom ? " (negociado)" : ""}` : "Hoje: sem plano"}</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <Field label="Plano">
            <select className={sel} value={planId || current?.plan_id || ""} onChange={(e) => setPlanId(e.target.value)}>
              <option value="" disabled>Escolha</option>
              {plans.data?.filter((p) => p.active && !(seller && p.kind === "cortesia")).map((p) => <option key={p.id} value={p.id}>{p.name} · {planSummary({ kind: p.kind, price: p.price, events: p.events_per_month, extra_price: p.extra_event_price, unit: p.unit })}</option>)}
            </select>
          </Field>
          {seller && <p className="text-xs text-muted-foreground">O cliente vê o plano e as cobranças em Financeiro. Com fidelidade, ele só pode trocar por um plano maior até o fim do prazo.</p>}
          {chosen && chosen.kind !== "cortesia" && (
            <>
              <p className="text-xs text-muted-foreground">Deixe em branco para usar o valor do plano.</p>
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label={chosen.kind === "avulsa" ? "Preço por evento negociado (R$)" : "Mensalidade negociada (R$)"}><MoneyInput value={price} onValueChange={setPrice} placeholder={moneyText(chosen.price)} /></Field>
                {chosen.kind === "mensal" && <Field label={chosen.unit === "contratacoes" ? "Pessoas por mês" : "Eventos por mês"}><Input value={events} onChange={(e) => setEvents(e.target.value.replace(/\D/g, ""))} inputMode="numeric" placeholder={String(chosen.events_per_month ?? "")} /></Field>}
                {chosen.kind === "mensal" && <Field label={chosen.unit === "contratacoes" ? "Preço da pessoa extra (R$)" : "Preço do evento extra (R$)"}><MoneyInput value={extra} onValueChange={setExtra} placeholder={moneyText(chosen.extra_event_price)} /></Field>}
                {chosen.kind === "mensal" && <Field label="Dia do vencimento (1 a 28)"><Input value={day} onChange={(e) => setDay(e.target.value.replace(/\D/g, "").slice(0, 2))} inputMode="numeric" placeholder={String(current?.due_day ?? new Date().getDate())} /></Field>}
                {chosen.kind === "mensal" && <Field label="Fidelidade (meses)"><Input value={months} onChange={(e) => setMonths(e.target.value.replace(/\D/g, ""))} inputMode="numeric" placeholder={String(chosen.min_months)} /></Field>}
              </div>
              {chosen.kind === "mensal" && !seller && <label className="flex items-center gap-2 text-sm font-semibold"><Switch checked={charge} onCheckedChange={setCharge} /> Gerar já a mensalidade deste mês</label>}
            </>
          )}
        </div>
        <DialogFooter><Button variant="ghost" onClick={onClose}>Cancelar</Button><Button variant="cta" disabled={busy || !chosen} onClick={() => void save()}>Aplicar plano</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
