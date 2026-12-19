import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Lightbulb, Pencil } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { brl, errMsg } from "@/lib/format";
import type { PlanOption } from "@/lib/billing";
import { adviceReason, advisePlan, BUSINESS_CHOICES, EVENT_CHOICES, PEOPLE_CHOICES, type Advice } from "@/lib/plan-advice";

type Size = { events: number; people: number; business: string | null } | null;

export function useCompanySize(companyId: string) {
  return useQuery({
    queryKey: ["company-size", companyId],
    enabled: !!companyId,
    queryFn: async (): Promise<Size> => {
      const { data, error } = await supabase.rpc("my_company_size", { _company: companyId });
      if (error) throw error;
      return (data as unknown as Size) ?? null;
    },
  });
}

/** Three quick questions, then the suggested plan. The company stays free to pick any plan below. */
/** The suggestion for the company's answers (null until it answers). */
export function usePlanAdvice(companyId: string, plans: PlanOption[]): { size: ReturnType<typeof useCompanySize>; advice: Advice | null } {
  const size = useCompanySize(companyId);
  const s = size.data;
  return { size, advice: s ? advisePlan(plans, s.events, s.people) : null };
}

export function PlanAdvisor({ companyId, plans, owner, size, advice }: {
  companyId: string; plans: PlanOption[]; owner: boolean; size: ReturnType<typeof useCompanySize>; advice: Advice | null;
}) {
  const [editing, setEditing] = useState(false);
  if (size.isLoading) return null;
  const s = size.data ?? null;
  if (!s || !advice || editing) {
    if (!owner) return null;
    return <SizeForm companyId={companyId} initial={s} onDone={() => setEditing(false)} />;
  }
  const best = plans.find((p) => p.id === advice.best);
  return (
    <div className="rounded-2xl border-2 border-primary/30 bg-primary-soft/40 p-4">
      <div className="flex items-start gap-3">
        <Lightbulb className="mt-0.5 size-5 shrink-0 text-primary" />
        <div className="min-w-0 flex-1">
          <p className="font-extrabold">{best ? `Recomendado para você: ${best.name}` : "Vamos te ajudar a escolher"}</p>
          {best && <p className="text-sm">{adviceReason(s.events, s.people, best, advice.costs.get(best.id), brl)}</p>}
          {advice.big && <p className="mt-1 text-sm font-semibold">Pelo tamanho dos seus eventos, vale falar com a GiraJob em Ajuda: montamos uma proposta sob medida.</p>}
          <p className="mt-1 text-xs text-muted-foreground">É uma sugestão pelas suas respostas. Você pode escolher qualquer plano abaixo, sem fidelidade.</p>
        </div>
        {owner && (
          <Button size="sm" variant="ghost" onClick={() => setEditing(true)} aria-label="Mudar respostas"><Pencil /> Mudar</Button>
        )}
      </div>
    </div>
  );
}

function SizeForm({ companyId, initial, onDone }: { companyId: string; initial: Size; onDone: () => void }) {
  const qc = useQueryClient();
  const [events, setEvents] = useState<number | null>(initial?.events ?? null);
  const [people, setPeople] = useState<number | null>(initial?.people ?? null);
  const [business, setBusiness] = useState<string | null>(initial?.business ?? null);
  const [busy, setBusy] = useState(false);
  async function save() {
    if (events == null || people == null) return;
    setBusy(true);
    const { error } = await supabase.rpc("set_company_size", { _company: companyId, _events: events, _people: people, ...(business ? { _business: business } : {}) });
    setBusy(false);
    if (error) { toast.error(errMsg(error)); return; }
    await qc.invalidateQueries({ queryKey: ["company-size", companyId] });
    onDone();
  }
  return (
    <div className="space-y-4 rounded-2xl border-2 border-primary/30 bg-card p-4 shadow-card">
      <div>
        <p className="font-extrabold">Conte rapidinho como são seus eventos</p>
        <p className="text-sm text-muted-foreground">Com isso mostramos o plano que sai mais em conta para você.</p>
      </div>
      <Choice label="Quantos eventos você faz por mês?" options={EVENT_CHOICES} value={events} onChange={setEvents} />
      <Choice label="Em média, quantas pessoas você contrata por evento?" options={PEOPLE_CHOICES} value={people} onChange={setPeople} />
      <Choice label="Qual o seu tipo de negócio?" options={BUSINESS_CHOICES} value={business} onChange={setBusiness} />
      <div className="flex flex-wrap gap-2">
        <Button variant="cta" disabled={busy || events == null || people == null} onClick={() => void save()}>{busy ? "Salvando…" : "Ver o plano para mim"}</Button>
        {initial && <Button variant="ghost" onClick={onDone}>Cancelar</Button>}
      </div>
    </div>
  );
}

function Choice<T extends string | number>({ label, options, value, onChange }: { label: string; options: { label: string; value: T }[]; value: T | null; onChange: (v: T) => void }) {
  return (
    <fieldset>
      <legend className="mb-2 text-sm font-bold">{label}</legend>
      <div className="flex flex-wrap gap-2">
        {options.map((o) => (
          <button key={String(o.value)} type="button" aria-pressed={value === o.value} onClick={() => onChange(o.value)}
            className={`rounded-full border px-3 py-1.5 text-sm font-semibold ${value === o.value ? "border-transparent bg-primary text-primary-foreground" : "bg-card hover:bg-muted"}`}>
            {o.label}
          </button>
        ))}
      </div>
    </fieldset>
  );
}
