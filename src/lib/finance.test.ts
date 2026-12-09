import { describe, expect, it } from "vitest";
import { eventSituation, monthName, monthParam, monthSummary, type FinanceEvent } from "./finance";

const ev = (x: Partial<FinanceEvent>): FinanceEvent => ({
  job_id: "j", title: "T", starts_at: "2026-12-08T20:00:00Z", payer: "company", finished: true, people: 2,
  cost: 300, paid: 0, fee: 0, deposit_id: null, deposit_status: null, deposit_total: null, ...x,
});

describe("company finance", () => {
  it("sums the month", () => {
    const s = monthSummary({
      events: [ev({ cost: 300, paid: 300 }), ev({ cost: 130, paid: 0, people: 1 })],
      charges: [{ id: "c", kind: "plano_mensal", job_id: null, title: "T", date: null, amount: 120, status: "pending", paid_at: null },
        { id: "d", kind: "excedente", job_id: "k", title: "U", date: null, amount: 80, status: "paid", paid_at: "2026-12-01" },
        { id: "e", kind: "deposito", job_id: "j", title: "V", date: null, amount: 500, status: "pending", paid_at: null },
        { id: "f", kind: "taxa", job_id: "j", title: "V", date: null, amount: 9, status: "pending", paid_at: null }],
      plans: [],
    });
    expect(s).toEqual({ team: 430, paid: 300, open: 130, people: 3, events: 2, girajobOpen: 120, girajobPaid: 80 });
  });
  it("says what is left on each event", () => {
    expect(eventSituation(ev({ paid: 300 })).label).toBe("Equipe paga");
    expect(eventSituation(ev({})).label).toBe("Falta pagar");
    expect(eventSituation(ev({ finished: false })).label).toBe("Evento ainda não acabou");
    expect(eventSituation(ev({ payer: "girajob" })).label).toBe("Falta pedir o depósito");
    expect(eventSituation(ev({ payer: "girajob", deposit_id: "d", deposit_status: "paid" })).tone).toBe("ok");
    expect(eventSituation(ev({ people: 0 })).label).toBe("Sem equipe");
  });
  it("writes months", () => {
    expect(monthParam(2026, 11)).toBe("2026-12-01");
    expect(monthName(2026, 0)).toMatch(/^Janeiro de 2026$/);
  });
});
