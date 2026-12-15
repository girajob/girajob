import { describe, expect, it } from "vitest";
import { dayLines, daysSummary, payPerDayText } from "./event-days";
import { multiDayShifts } from "./jobs";

const D = [
  { day_no: 1, starts_at: "2026-12-18T20:00:00Z", ends_at: "2026-12-19T07:00:00Z" },
  { day_no: 2, starts_at: "2026-12-19T17:00:00Z", ends_at: "2026-12-20T02:00:00Z" },
];

describe("vários dias", () => {
  it("resume os dias", () => {
    expect(daysSummary(D)).toBe("2 dias · sex 18/12 a sáb 19/12");
    expect(daysSummary(D.slice(0, 1))).toBeNull();
  });
  it("mostra o horário do cargo quando ele tem", () => {
    const lines = dayLines(D, [{ job_role_id: "r", day_no: 2, starts_at: "2026-12-19T18:00:00Z", ends_at: "2026-12-20T01:00:00Z" }], "r");
    expect(lines[0]!.text).toBe("Dia 1 · sex 18/12 · 17:00–04:00 · 11 h");
    expect(lines[1]).toMatchObject({ text: "Dia 2 · sáb 19/12 · 15:00–22:00 · 7 h", own: true });
  });
  it("diária por dia e total", () => {
    const brl = (v: number) => `R$ ${v.toFixed(2).replace(".", ",")}`;
    expect(payPerDayText(150, 2, brl)).toBe("R$ 150,00 por dia · R$ 300,00 nos 2 dias");
    expect(payPerDayText(150, 1, brl)).toBe("R$ 150,00");
  });
  it("cada dia pode ter o seu horário no formulário", () => {
    const r = multiDayShifts("2027-01-10", "17:00", "04:00", "2027-01-11", [undefined, { start: "14:00", end: "22:00" }]);
    expect(r.days).toHaveLength(2);
    expect(new Date(r.days[1]!.ends_at).getTime() - new Date(r.days[1]!.starts_at).getTime()).toBe(8 * 3600_000);
    expect(new Date(r.days[0]!.ends_at).getTime() - new Date(r.days[0]!.starts_at).getTime()).toBe(11 * 3600_000);
  });
});

import { timeInDay } from "@/components/event-days";
describe("horário do cargo dentro do dia", () => {
  const day = { day_no: 1, starts_at: "2026-12-18T20:00:00Z", ends_at: "2026-12-19T07:00:00Z" }; // 17:00–04:00
  it("depois da meia-noite cai no dia seguinte", () => {
    expect(timeInDay(day, "18:00")).toBe("2026-12-18T21:00:00.000Z");
    expect(timeInDay(day, "02:00")).toBe("2026-12-19T05:00:00.000Z");
  });
});

import { hoursText } from "./event-days";
describe("carga horária", () => {
  it("horas do dia", () => {
    expect(hoursText("2026-12-18T20:00:00Z", "2026-12-19T07:00:00Z")).toBe("11 h");
    expect(hoursText("2026-12-18T20:00:00Z", "2026-12-19T04:30:00Z")).toBe("8 h 30");
  });
});
