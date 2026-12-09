import { describe, expect, it } from "vitest";
import { liveSeal, replyLeft } from "./incidents";

const now = new Date("2026-12-08T23:00:00Z");
describe("replyLeft", () => {
  it("counts hours and minutes", () => {
    expect(replyLeft("2026-12-09T04:30:00Z", now)).toBe("faltam 5 h");
    expect(replyLeft("2026-12-08T23:20:00Z", now)).toBe("faltam 20 min");
  });
  it("still lets a late answer in", () => {
    expect(replyLeft("2026-12-08T22:00:00Z", now)).toMatch(/ainda dá/);
    expect(replyLeft(null, now)).toBeNull();
  });
});
describe("liveSeal", () => {
  const base = { hired: 4, checked_in: 4, late: 0, open_incidents: 0, starts_at: "2026-12-08T21:00:00Z" };
  it("prefers incident over lateness", () => {
    expect(liveSeal({ ...base, late: 2, open_incidents: 1 }, now)).toEqual({ label: "Ocorrência", tone: "bad" });
    expect(liveSeal({ ...base, late: 2 }, now)).toEqual({ label: "2 atrasados", tone: "warn" });
    expect(liveSeal(base, now).label).toBe("Normal");
  });
  it("shows the start time in São Paulo for events not started", () => {
    expect(liveSeal({ ...base, starts_at: "2026-12-09T00:00:00Z" }, now)).toEqual({ label: "Começa às 21h", tone: "soon" });
  });
});
