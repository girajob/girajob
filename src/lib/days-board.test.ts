import { describe, expect, it } from "vitest";
import { byPerson, eventSummary, type DayRow } from "./days-board";

const row = (b: string, day: number, state: string, extra: Partial<DayRow> = {}): DayRow => ({
  booking_id: b,
  name: b,
  role_label: "Caixa",
  pay_amount: 150,
  day_no: day,
  starts_at: "",
  checked_in_at: null,
  late_minutes: null,
  exit_outcome: null,
  state,
  ...extra,
});

describe("presença por dia", () => {
  it("soma dias, atrasos, faltas e o valor a pagar", () => {
    const people = byPerson([
      row("ana", 2, "falta"),
      row("ana", 1, "no_horario"),
      row("ana", 3, "atrasou"),
      row("joao", 1, "no_horario", { exit_outcome: "liberado_sem_pagamento" }),
      row("joao", 2, "futuro"),
    ]);
    const ana = people.find((p) => p.booking_id === "ana")!;
    expect(ana.days.map((d) => d.day_no)).toEqual([1, 2, 3]);
    expect([ana.worked, ana.late, ana.absent, ana.toPay]).toEqual([2, 1, 1, 300]);
    const joao = people.find((p) => p.booking_id === "joao")!;
    expect([joao.worked, joao.toPay]).toEqual([1, 0]);
    const s = eventSummary(people);
    expect(s).toMatchObject({
      worked: 3,
      late: 1,
      absent: 1,
      onTimePct: 67,
      presencePct: 75,
      toPay: 300,
    });
  });
});
