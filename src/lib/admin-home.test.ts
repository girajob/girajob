import { describe, expect, it } from "vitest";
import { ago, deltaText, eventSeal, homeRange, weeksConclusion } from "./admin-home";

const now = new Date("2026-12-09T02:00:00Z"); // 8 Dec, 23h in São Paulo

describe("admin home rules", () => {
  it("starts today and the year in São Paulo", () => {
    expect(homeRange("hoje", now).from.toISOString()).toBe("2026-12-08T03:00:00.000Z");
    expect(homeRange("ano", now).from.toISOString()).toBe("2026-01-01T03:00:00.000Z");
  });
  it("compares with the previous period", () => {
    expect(deltaText(86, 56, "30 dias antes")).toBe("↑ 54% vs. 30 dias antes");
    expect(deltaText(3, 0, "ontem")).toBe("3 a mais que ontem");
    expect(deltaText(0, 0, "ontem")).toBeNull();
  });
  it("says how long ago", () => {
    expect(ago("2026-12-09T00:00:00Z", now)).toBe("há 2 h");
    expect(ago("2026-12-08T00:00:00Z", now)).toBe("ontem");
    expect(ago("2026-12-05T00:00:00Z", now)).toBe("há 4 dias");
  });
  it("seals event cards", () => {
    expect(eventSeal({ positions: 10, hired: 10, starts_at: "2026-12-20T20:00:00Z" }, now).label).toBe("Completo");
    expect(eventSeal({ positions: 40, hired: 10, starts_at: "2026-12-11T18:00:00Z" }, now).label).toBe("Falta gente");
    expect(eventSeal({ positions: 40, hired: 10, starts_at: "2026-12-20T18:00:00Z" }, now).label).toBe("Contratando");
    expect(eventSeal({ positions: 4, hired: 1, starts_at: "2026-12-01T18:00:00Z" }, now).label).toBe("Realizado");
  });
  it("sums up the weeks, leaving out the current one", () => {
    expect(weeksConclusion([12, 14, 13, 17, 18, 21, 25, 3])).toBe("Mais que dobraram: de 12 para 25 por semana.");
    expect(weeksConclusion([0, 0, 0, 0, 0, 0, 4, 1])).toBeNull();
  });
});
