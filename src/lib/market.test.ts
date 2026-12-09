import { describe, expect, it } from "vitest";
import { campaignText, fillTime, mapStep, monthlyConclusion, payAdvice, periodRange, UF_GRID, variation } from "./market";

describe("market helpers", () => {
  it("compares with the previous period", () => {
    expect(variation(118, 100)).toEqual({ text: "↑ 18%", good: true });
    expect(variation(30, 40, false)).toEqual({ text: "↓ 25%", good: true });
    expect(variation(5, 0)).toBeNull();
  });
  it("covers all 27 states once", () => {
    expect(Object.keys(UF_GRID)).toHaveLength(27);
    expect(new Set(Object.values(UF_GRID).map((p) => p.join(","))).size).toBe(27);
  });
  it("steps the map colour", () => {
    expect(mapStep(0, 10)).toBe(-1);
    expect(mapStep(10, 10)).toBe(4);
    expect(mapStep(1, 10)).toBe(0);
  });
  it("writes fill time", () => {
    expect(fillTime(20)).toBe("20 h");
    expect(fillTime(60)).toBe("2,5 dias");
    expect(fillTime(72)).toBe("3 dias");
  });
  it("starts this year in São Paulo", () => {
    expect(periodRange("ano", new Date("2026-12-08T12:00:00Z")).from.toISOString()).toBe("2026-01-01T03:00:00.000Z");
  });
  it("says what the lines show", () => {
    expect(monthlyConclusion([{ published: 0, filled: 0 }, { published: 5, filled: 5 }, { published: 10, filled: 8 }])).toBe("As vagas cresceram 100% no período, e 87% delas foram preenchidas.");
    expect(monthlyConclusion([{ published: 3, filled: 1 }])).toBeNull();
  });
  it("suggests campaigns in plain words", () => {
    expect(campaignText({ kind: "falta_vaga", city: "Recife", state: "PE", jobs: 0, applicants_per_job: null, professionals: 15, growth_pct: null }).tag).toBe("FALTA VAGA");
  });
  it("advises on daily pay", () => {
    const m = { category_id: "x", scope: "cidade", low: 180, mid: 220, high: 250, sample: 12 };
    expect(payAdvice(150, m)).toEqual({ level: "below", mid: 220 });
    expect(payAdvice(200, m).level).toBe("ok");
    expect(payAdvice(0, m).level).toBe("ok");
    expect(payAdvice(200, undefined).level).toBe("none");
  });
});
