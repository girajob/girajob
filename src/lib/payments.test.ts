import { describe, expect, it } from "vitest";
import { isWorking, matchesPayFilter, paidStamp, payTotals, proPayLabel, workedHours, type PayRow } from "./payments";

const row = (over: Partial<PayRow>): PayRow => ({
  booking_id: "b", name: "Ana", role_label: "Garçom", entry_at: "2026-12-06T21:30:00Z", exit_at: "2026-12-07T05:00:00Z", gross: 180,
  payment_id: "p", status: "pending", paid_at: null, paid_method: null, can_undo: null, not_received_at: null, not_received_note: null,
  pix_key: null, pix_key_type: null, city: null, ...over,
});

describe("tela Pagamentos", () => {
  const rows = [row({ gross: 220 }), row({ gross: 180, status: "paid" }), row({ gross: 150, entry_at: null, exit_at: null, payment_id: null })];

  it("total da equipe, já pago e falta pagar", () => {
    expect(payTotals(rows)).toEqual({ total: 400, paid: 180, due: 220 });  // who never entered is not owed
  });

  it("filtros A pagar, Pagos e Sem entrada", () => {
    expect(rows.filter((r) => matchesPayFilter(r, "a_pagar")).map((r) => r.gross)).toEqual([220]);
    expect(rows.filter((r) => matchesPayFilter(r, "pagos")).map((r) => r.gross)).toEqual([180]);
    expect(rows.filter((r) => matchesPayFilter(r, "sem_entrada")).map((r) => r.gross)).toEqual([150]);
    expect(rows.filter((r) => matchesPayFilter(r, "todos"))).toHaveLength(3);
  });

  it("horas trabalhadas e carimbo do pagamento", () => {
    expect(workedHours("2026-12-06T21:52:00Z", "2026-12-07T05:05:00Z")).toBe("7h13");
    expect(workedHours("2026-12-06T21:52:00Z", null)).toBeNull();
    expect(paidStamp(new Date(2026, 11, 20, 22, 10))).toBe("20/12 22H10");
  });

  it("o que o profissional lê", () => {
    expect(proPayLabel({ status: "pending", paid_method: null, paid_at: null })).toBe("A receber");
    expect(proPayLabel({ status: "paid", paid_method: "pix", paid_at: new Date(2026, 11, 20, 22, 10).toISOString() })).toBe("Pago pela empresa · Pix · 20/12");
    expect(proPayLabel({ status: "paid", paid_method: "girajob", paid_at: null })).toBe("Pago pela GiraJob");
  });
});

describe("saída sem pagamento", () => {
  it("fica fora do total e da aba A pagar", () => {
    const base = { booking_id: "x", name: "A", role_label: null, entry_at: "2026-12-13T17:50:00Z", exit_at: "2026-12-13T18:48:00Z", payment_id: null,
      status: "pending", paid_at: null, paid_method: null, can_undo: null, not_received_at: null, not_received_note: null, pix_key: null, pix_key_type: null, city: null };
    const rows = [{ ...base, gross: 1500, no_pay: true, exit_outcome: "liberado_sem_pagamento" }, { ...base, booking_id: "y", gross: 100 }];
    expect(payTotals(rows)).toEqual({ total: 100, paid: 0, due: 100 });
    expect(rows.filter((r) => matchesPayFilter(r, "a_pagar")).map((r) => r.booking_id)).toEqual(["y"]);
  });
});

describe("quem não entrou", () => {
  it("não conta no Falta pagar nem na aba A pagar, mas aparece em Sem entrada", () => {
    const base = { booking_id: "x", name: "A", role_label: null, exit_at: null, payment_id: null, status: "pending", paid_at: null, paid_method: null,
      can_undo: null, not_received_at: null, not_received_note: null, pix_key: null, pix_key_type: null, city: null };
    const rows = [{ ...base, entry_at: null, gross: 150 }, { ...base, booking_id: "y", entry_at: "2026-12-13T20:00:00Z", gross: 100 }];
    expect(payTotals(rows)).toEqual({ total: 100, paid: 0, due: 100 });
    expect(rows.filter((r) => matchesPayFilter(r, "a_pagar")).map((r) => r.booking_id)).toEqual(["y"]);
    expect(rows.filter((r) => matchesPayFilter(r, "sem_entrada")).map((r) => r.booking_id)).toEqual(["x"]);
  });
});

import { proPayLabel as label2 } from "./payments";
describe("situação em Meus ganhos", () => {
  it("não chama de a receber o que não tem pagamento", () => {
    expect(label2({ status: "sem_pagamento", paid_method: null, paid_at: null })).toBe("Sem pagamento (saiu antes do fim)");
    expect(label2({ status: "faltou", paid_method: null, paid_at: null })).toBe("Não entrou no trabalho");
    expect(label2({ status: "pending", paid_method: null, paid_at: null })).toBe("A receber");
  });
});

describe("isWorking (0263)", () => {
  const base = { entry_at: "2026-12-25T17:32:00Z", exit_at: null, payment_id: null, status: "pending" };
  it("someone inside before the end is not payable yet", () => {
    expect(isWorking(base, false)).toBe(true);
    expect(isWorking({ ...base, exit_at: "2026-12-25T20:00:00Z" }, false)).toBe(false);
    expect(isWorking(base, true)).toBe(false);
    expect(isWorking({ ...base, payment_id: "p" }, false)).toBe(false);
  });
});

describe("exit_pending (0270)", () => {
  const base = { entry_at: "2026-12-25T17:32:00Z", exit_at: null, payment_id: null, status: "pending" };
  it("follows the server when it says the exit is missing", () => {
    expect(isWorking({ ...base, exit_pending: true }, true)).toBe(true);
    expect(isWorking({ ...base, exit_pending: false }, false)).toBe(false);
  });
});
