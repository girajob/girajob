/** Admin "Simulador de preços": checks a plan ladder (one unit: eventos or contratações) and which plan wins for
 * typical company sizes. Uses the same cost rule as the suggestion the companies see (src/lib/plan-advice.ts). */
import { advisePlan } from "@/lib/plan-advice";
import type { PlanOption } from "@/lib/billing";

const n = (v: number | null | undefined) => Number(v ?? 0);

/** Price per event (or per person) when the plan is used up to its limit. */
export function unitPriceAtLimit(p: PlanOption): number | null {
  return p.kind === "mensal" && n(p.events) > 0 ? n(p.price) / n(p.events) : null;
}

export type LadderIssue = { level: "erro" | "aviso"; text: string };

export function ladderIssues(plans: PlanOption[], unit: string): LadderIssue[] {
  const unitWord = unit === "contratacoes" ? "pessoa" : "evento";
  const ladder = plans.filter((p) => p.kind === "mensal" && (p.unit ?? "eventos") === unit && n(p.events) > 0 && n(p.price) > 0)
    .sort((a, b) => n(a.events) - n(b.events));
  const out: LadderIssue[] = [];
  for (const p of ladder) {
    const u = unitPriceAtLimit(p)!;
    if (n(p.extra_price) > 0 && n(p.extra_price) < u) {
      out.push({ level: "aviso", text: `${p.name}: o extra (R$ ${n(p.extra_price).toFixed(2)} por ${unitWord}) sai mais barato que o próprio plano (R$ ${u.toFixed(2)} por ${unitWord}). Compensa ficar num plano menor e pagar extras.` });
    }
  }
  for (let i = 1; i < ladder.length; i++) {
    const small = ladder[i - 1]!, big = ladder[i]!;
    const us = unitPriceAtLimit(small)!, ub = unitPriceAtLimit(big)!;
    if (ub >= us) {
      out.push({ level: "erro", text: `${big.name} sai a R$ ${ub.toFixed(2)} por ${unitWord}, igual ou mais caro que o ${small.name} (R$ ${us.toFixed(2)}). O plano maior precisa sair mais barato por ${unitWord}.` });
    }
    // Small plan plus extras, used up to the big plan's limit.
    const viaSmall = n(small.price) + Math.max(0, n(big.events) - n(small.events)) * n(small.extra_price);
    if (n(small.extra_price) > 0 && viaSmall < n(big.price)) {
      out.push({ level: "aviso", text: `Com ${n(big.events)} ${unitWord}s no mês, o ${small.name} com extras sai R$ ${viaSmall.toFixed(2)}, mais barato que o ${big.name} (R$ ${n(big.price).toFixed(2)}). Ninguém teria motivo para subir.` });
    }
  }
  return out;
}

export const SCENARIOS: { label: string; events: number; people: number }[] = [
  { label: "1 evento · 10 pessoas", events: 1, people: 10 },
  { label: "3 eventos · 15 pessoas", events: 3, people: 15 },
  { label: "5 eventos · 25 pessoas", events: 5, people: 25 },
  { label: "10 eventos · 40 pessoas", events: 10, people: 40 },
  { label: "15 eventos · 80 pessoas", events: 15, people: 80 },
  { label: "8 eventos · 200 pessoas", events: 8, people: 200 },
];

/** For each typical size, the plan that comes out cheapest and its estimated month. */
export function scenarioWinners(plans: PlanOption[]) {
  return SCENARIOS.map((s) => {
    const a = advisePlan(plans, s.events, s.people);
    const best = plans.find((p) => p.id === a.best);
    const cost = best ? a.costs.get(best.id) : undefined;
    return { ...s, plan: best?.name ?? null, month: cost?.month ?? null, perEvent: cost?.perEvent ?? null, perPerson: cost ? cost.month / (s.events * s.people) : null };
  });
}
