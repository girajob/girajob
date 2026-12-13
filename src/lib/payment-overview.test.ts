import { describe, expect, it } from "vitest";
import { firstEvent, groupEvents, payGroup, payLine, type EventPay } from "./payment-overview";

const now = new Date("2026-12-10T15:00:00Z");
const ev = (o: Partial<EventPay>): EventPay => ({
  job_id: "j", title: "Show", starts_at: "2026-12-05T21:00:00Z", ends_at: "2026-12-06T03:00:00Z", payer: "company",
  hired: 4, entered: 4, paid: 4, to_pay: 0, to_pay_amount: 0, open_disputes: 0, deposit_open: false, ...o,
});

describe("payments overview", () => {
  it("puts anything open on top", () => {
    expect(payGroup(ev({ to_pay: 2 }), now)).toBe("pendente");
    expect(payGroup(ev({ open_disputes: 1 }), now)).toBe("pendente");
    expect(payGroup(ev({ deposit_open: true, payer: "girajob" }), now)).toBe("pendente");
  });
  it("separates upcoming from finished", () => {
    expect(payGroup(ev({ ends_at: "2026-12-20T03:00:00Z", paid: 0, entered: 0 }), now)).toBe("proximo");
    expect(payGroup(ev({}), now)).toBe("concluido");
  });
  it("describes each event in one line", () => {
    expect(payLine(ev({ to_pay: 2, open_disputes: 1 }), "pendente")).toBe('2 a pagar · 1 "não recebi"');
    expect(payLine(ev({}), "concluido")).toBe("4 pagos · tudo certo");
    expect(payLine(ev({ entered: 0, hired: 3 }), "proximo")).toBe("3 contratados");
  });
  it("opens on the oldest pending event", () => {
    const g = groupEvents([
      ev({ job_id: "done" }),
      ev({ job_id: "late", to_pay: 1, starts_at: "2026-11-01T21:00:00Z" }),
      ev({ job_id: "recent", to_pay: 1, starts_at: "2026-12-08T21:00:00Z" }),
    ], now);
    expect(g.pendente.map((e) => e.job_id)).toEqual(["late", "recent"]);
    expect(firstEvent(g)).toBe("late");
    expect(firstEvent(groupEvents([ev({ job_id: "done" })], now))).toBe("done");
  });
});

describe("vaga encerrada", () => {
  it("encerrada e paga vai para Concluídos mesmo com a data no futuro", () => {
    const e = { job_id: "j", title: "X", starts_at: "2026-12-31T21:00:00Z", ends_at: "2027-01-01T02:00:00Z", payer: "company",
      hired: 1, entered: 1, paid: 1, to_pay: 0, to_pay_amount: 0, open_disputes: 0, deposit_open: false };
    const now = new Date("2026-12-13T22:00:00Z");
    expect(payGroup(e, now)).toBe("proximo");
    expect(payGroup({ ...e, closed: true }, now)).toBe("concluido");
    expect(payGroup({ ...e, closed: true, to_pay: 1 }, now)).toBe("pendente");
  });
});
