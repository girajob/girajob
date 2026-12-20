import { describe, expect, it } from "vitest";
import { ladderIssues, scenarioWinners, unitPriceAtLimit } from "./plan-simulator";
import type { PlanOption } from "./billing";

const plan = (o: Partial<PlanOption>): PlanOption => ({ id: o.name ?? "x", name: "X", kind: "mensal", price: 0, events: 0, extra_price: 0, min_months: 0, description: null, unit: "eventos", ...o });

describe("plan simulator", () => {
  it("preço por evento no limite", () => {
    expect(unitPriceAtLimit(plan({ price: 200, events: 4 }))).toBe(50);
  });
  it("escada certa não acusa nada", () => {
    const ok = [plan({ name: "A", price: 180, events: 2, extra_price: 100 }), plan({ name: "B", price: 350, events: 5, extra_price: 80 })];
    expect(ladderIssues(ok, "eventos")).toEqual([]);
  });
  it("plano maior mais caro por evento e extra barato demais", () => {
    const bad = [plan({ name: "A", price: 100, events: 2, extra_price: 30 }), plan({ name: "B", price: 300, events: 5, extra_price: 60 })];
    const issues = ladderIssues(bad, "eventos");
    expect(issues.some((i) => i.level === "erro" && i.text.startsWith("B sai a R$ 60.00"))).toBe(true);
    expect(issues.some((i) => i.text.startsWith("A: o extra"))).toBe(true);
    expect(issues.some((i) => i.text.includes("A com extras sai R$ 190.00"))).toBe(true);
  });
  it("quem ganha em cada tamanho", () => {
    const plans = [plan({ name: "A", price: 180, events: 2, extra_price: 100 }), plan({ name: "B", price: 350, events: 5, extra_price: 80 })];
    const w = scenarioWinners(plans);
    expect(w[0]?.plan).toBe("A");
    expect(w[2]?.plan).toBe("B");
  });
});
