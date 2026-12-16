import { describe, expect, it } from "vitest";
import { dayTime, fmtShift } from "./format";

describe("dayTime", () => {
  const now = new Date("2026-12-16T09:30:00Z"); // 06:30 em São Paulo
  it("só a hora quando é hoje", () => expect(dayTime("2026-12-16T16:00:00Z", now)).toBe("13:00"));
  it("com o dia quando não é hoje", () => expect(dayTime("2026-12-15T15:00:00Z", now)).toBe("15/12 12:00"));
});

describe("fmtShift", () => {
  it("mesmo dia", () => expect(fmtShift("2026-12-15T15:00:00", "2026-12-15T21:00:00")).not.toContain(" – "));
  it("termina em outro dia mostra o dia do fim", () => expect(fmtShift("2026-12-15T15:00:00", "2026-12-16T10:00:00")).toContain(" – "));
});
