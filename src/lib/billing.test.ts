import { describe, expect, it } from "vitest";
import { lockNote, nextEventNote, planSummary, type PlanStatus } from "./billing";

const st = (x: Partial<PlanStatus>): PlanStatus => ({
  plan_id: null, plan_name: "Sem plano", kind: "nenhum", price: 0, events: null, extra_price: null, due_day: null, period_start: null,
  period_end: "2027-01-09", used: 0, credits: 0, locked_until: null, billing_blocked: false, avulsa_price: 49.9, pix_key: null, open: [], plans: [], ...x,
});

describe("billing texts", () => {
  it("explains what the next event costs", () => {
    expect(nextEventNote(st({ kind: "cortesia" })).ok).toBe(true);
    expect(nextEventNote(st({ kind: "mensal", events: 10, used: 3 })).text).toMatch(/usa 1 das 10 vagas do seu plano \(sobram 7/);
    expect(nextEventNote(st({ kind: "mensal", events: 10, used: 10, extra_price: 35 })).text).toMatch(/entra como extra: R\$\s?35,00/);
    expect(nextEventNote(st({ credits: 2 })).text).toBe("Este evento usa 1 vaga avulsa (você tem 2).");
    expect(nextEventNote(st({})).ok).toBe(false);
    expect(nextEventNote(st({ avulsa_price: null })).text).toMatch(/fale com a GiraJob/);
  });
  it("summarises plans and the minimum period", () => {
    expect(planSummary({ kind: "mensal", price: 299, events: 10, extra_price: 35 })).toMatch(/^R\$\s?299,00\/mês · 10 eventos por mês · extra R\$\s?35,00$/);
    expect(planSummary({ kind: "avulsa", price: 49.9, events: null, extra_price: null })).toMatch(/49,90 por evento$/);
    expect(lockNote("2027-03-09T12:00:00Z", new Date("2026-12-09"))).toMatch(/^Fidelidade até/);
    expect(lockNote("2026-01-01T00:00:00Z", new Date("2026-12-09"))).toBeNull();
  });
});
