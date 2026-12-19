/** Plan suggestion from the company's answers: the public plan with the lowest estimated monthly cost. */
import type { PlanOption } from "@/lib/billing";

export const EVENT_CHOICES = [
  { label: "1", value: 1 }, { label: "2 a 3", value: 3 }, { label: "4 a 6", value: 5 }, { label: "7 a 12", value: 10 }, { label: "Mais de 12", value: 15 },
];
export const PEOPLE_CHOICES = [
  { label: "Até 10", value: 10 }, { label: "11 a 30", value: 25 }, { label: "31 a 80", value: 60 }, { label: "81 a 200", value: 150 }, { label: "Mais de 200", value: 300 },
];
export const BUSINESS_CHOICES = [
  { label: "Bar ou restaurante", value: "bar_restaurante" }, { label: "Buffet ou casa de eventos", value: "buffet_casa" },
  { label: "Produtora de eventos", value: "produtora" }, { label: "Outro", value: "outro" },
];
/** Above this many people per month the plans may not fit: talk to GiraJob. */
export const BIG_PEOPLE_MONTH = 2000;

const n = (v: number | null | undefined) => Number(v ?? 0);

/** Estimated cost of a plan for a month with `events` events of `people` people (extras included). Null = plan does not apply. */
export function monthlyCost(p: PlanOption, events: number, people: number): number | null {
  if (events <= 0) return null;
  if (p.kind === "avulsa") return n(p.price) * events;
  if (p.kind !== "mensal") return null;
  const need = p.unit === "contratacoes" ? events * people : events;
  const over = Math.max(0, need - n(p.events));
  return n(p.price) + over * n(p.extra_price);
}

export type Advice = { best: string | null; costs: Map<string, { month: number; perEvent: number }>; big: boolean };

export function advisePlan(plans: PlanOption[], events: number, people: number): Advice {
  const costs = new Map<string, { month: number; perEvent: number }>();
  let best: { id: string; month: number; price: number } | null = null;
  for (const p of plans) {
    const m = monthlyCost(p, events, people);
    if (m == null) continue;
    costs.set(p.id, { month: m, perEvent: m / events });
    // Cheapest estimate wins; on a tie, the plan with the lower fixed price.
    if (!best || m < best.month - 0.005 || (Math.abs(m - best.month) < 0.005 && n(p.price) < best.price)) best = { id: p.id, month: m, price: n(p.price) };
  }
  return { best: best?.id ?? null, costs, big: events * people > BIG_PEOPLE_MONTH };
}

export function adviceReason(events: number, people: number, plan: PlanOption | undefined, cost: { month: number; perEvent: number } | undefined, brl: (v: number) => string): string {
  if (!plan || !cost) return "";
  const ev = EVENT_CHOICES.find((c) => c.value === events)?.label ?? String(events);
  const pp = PEOPLE_CHOICES.find((c) => c.value === people)?.label.toLowerCase() ?? String(people);
  return `Para ${ev} ${events === 1 ? "evento" : "eventos"} por mês com ${pp} pessoas, o ${plan.name} sai por cerca de ${brl(cost.month)} no mês (${brl(cost.perEvent)} por evento).`;
}
