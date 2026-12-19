import { describe, expect, it } from "vitest";
import { advisePlan, monthlyCost } from "./plan-advice";
import type { PlanOption } from "./billing";

const plan = (o: Partial<PlanOption>): PlanOption => ({ id: "x", name: "X", kind: "mensal", price: 0, events: 0, extra_price: 0, min_months: 0, description: null, unit: "eventos", ...o });
const avulso = plan({ id: "av", name: "Avulso", kind: "avulsa", price: 129 });
const essencial = plan({ id: "es", name: "Essencial", price: 179, events: 2, extra_price: 120 });
const pro = plan({ id: "pr", name: "Profissional", price: 349, events: 5, extra_price: 90 });
const pessoas = plan({ id: "pe", name: "1.000 pessoas", price: 1500, events: 1000, extra_price: 3, unit: "contratacoes" });

describe("plan advice", () => {
  it("custo com extras e por pessoa", () => {
    expect(monthlyCost(essencial, 3, 20)).toBe(299);
    expect(monthlyCost(pessoas, 10, 120)).toBe(1500 + 200 * 3);
    expect(monthlyCost(avulso, 2, 10)).toBe(258);
  });
  it("1 evento: avulso; 5 eventos: profissional", () => {
    expect(advisePlan([avulso, essencial, pro], 1, 10).best).toBe("av");
    expect(advisePlan([avulso, essencial, pro], 5, 25).best).toBe("pr");
  });
  it("muita gente por mês avisa para falar com a GiraJob", () => {
    expect(advisePlan([pessoas], 15, 300).big).toBe(true);
    expect(advisePlan([], 1, 10).best).toBeNull();
  });
});
