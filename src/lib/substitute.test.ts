import { describe, expect, it } from "vitest";
import { answerText, canCallSubstitute, defaultArriveBy } from "./substitute";

const start = "2026-12-12T21:00:00Z", end = "2026-12-13T03:00:00Z";
const at = (iso: string) => new Date(iso).getTime();

describe("substitute", () => {
  it("opens 3 h before the start and closes 30 min before the end", () => {
    expect(canCallSubstitute(start, end, at("2026-12-12T17:59:00Z"))).toBe(false);
    expect(canCallSubstitute(start, end, at("2026-12-12T18:00:00Z"))).toBe(true);
    expect(canCallSubstitute(start, end, at("2026-12-13T02:31:00Z"))).toBe(false);
  });
  it("suggests one hour ahead on a quarter hour, capped before the end", () => {
    expect(defaultArriveBy(end, at("2026-12-12T21:07:00Z")).toISOString()).toBe("2026-12-12T22:15:00.000Z");
    expect(defaultArriveBy(end, at("2026-12-13T02:10:00Z")).toISOString()).toBe("2026-12-13T02:30:00.000Z");
  });
  it("explains the answer", () => {
    expect(answerText("tarde")).toMatch(/antes/);
    expect(answerText(null)).toBeNull();
    expect(answerText("contratado_direto")).toMatch(/reserva/);
  });
});
