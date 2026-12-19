import { describe, expect, it } from "vitest";
import { changeText, monthLabel, periodRange, revenueCsv, sumSources, type RevenueCompany } from "./revenue";

describe("revenue helpers", () => {
  it("variação contra o período anterior", () => {
    expect(changeText(120, 100)).toBe("+20%");
    expect(changeText(50, 100)).toBe("-50%");
    expect(changeText(10, 0)).toBe("novo");
    expect(changeText(0, 0)).toBe("—");
  });
  it("períodos", () => {
    const d = new Date(2026, 11, 19);
    expect(periodRange("mes", d)).toEqual({ from: "2026-12-01", to: "2026-12-19" });
    expect(periodRange("mes_passado", d)).toEqual({ from: "2026-11-01", to: "2026-11-30" });
    expect(periodRange("ano", d).from).toBe("2026-01-01");
    expect(monthLabel("2026-07")).toBe("jul/26");
  });
  it("soma e planilha", () => {
    expect(sumSources({ a: 10, b: 5.5 })).toBe(15.5);
    const r = { company_id: "1", name: "Bar; do Zé", plan_name: "Standard", kind: "mensal", mrr: 199, started_at: "2026-12-01T10:00:00Z", seller: null,
      paid_company: 199, pro_fees: 30.5, prev_total: 0, open_amount: 0, overdue_amount: 0, events: 2, people: 8, last_event: null, upgrade_hint: false, churn_risk: false } as RevenueCompany;
    const csv = revenueCsv([r]).split("\n");
    expect(csv[1]).toBe('"Bar; do Zé";Standard;199,00;199,00;30,50;229,50;0,00;0,00;0,00;2;8;;2026-12-01');
  });
});
