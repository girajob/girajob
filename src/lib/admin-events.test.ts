import { describe, expect, it } from "vitest";
import { dayLabel, groupByDay, pct, seal, startsIn, type BoardEvent } from "./admin-events";

const now = new Date("2026-12-24T11:00:00Z"); // 08:00 em São Paulo
const ev = (starts: string, positions = 35, hired = 28): BoardEvent => ({
  id: starts, title: "Evento", city: "BH", venue: null, starts_at: starts, ends_at: starts, status: "published",
  company: "A", logo_url: null, positions, hired, confirmed: 0, worked: 0, no_show: 0, pay_open: 0,
});

describe("admin events board", () => {
  it("labels days in São Paulo time", () => {
    expect(dayLabel("2026-12-24T22:00:00Z", now)).toBe("Hoje");
    expect(dayLabel("2026-12-25T02:30:00Z", now)).toBe("Hoje"); // 23:30 do dia 24
    expect(dayLabel("2026-12-25T21:00:00Z", now)).toBe("Amanhã");
    expect(dayLabel("2026-12-26T21:00:00Z", now)).toBe("Sábado, 26/12");
  });
  it("groups consecutive events by day", () => {
    const g = groupByDay([ev("2026-12-26T21:00:00Z"), ev("2026-12-26T23:00:00Z"), ev("2026-12-27T21:00:00Z")], now);
    expect(g.map((x) => [x.label, x.events.length])).toEqual([["Sábado, 26/12", 2], ["Domingo, 27/12", 1]]);
  });
  it("seals by fill and urgency", () => {
    expect(seal(ev("2026-12-25T21:00:00Z"), "upcoming", now)).toEqual({ label: "Faltam 7", tone: "bad" });
    expect(seal(ev("2026-12-30T21:00:00Z"), "upcoming", now)).toEqual({ label: "Faltam 7", tone: "warn" });
    expect(seal(ev("2026-12-30T21:00:00Z", 20, 20), "upcoming", now).label).toBe("Completo");
    expect(seal(ev("2026-12-20T21:00:00Z"), "done", now).label).toBe("Realizado");
  });
  it("writes the time to start", () => {
    expect(startsIn("2026-12-24T11:40:00Z", now)).toBe("começa em 40 min");
    expect(startsIn("2026-12-25T21:00:00Z", now)).toBe("começa em 34 h");
    expect(startsIn("2026-12-28T11:00:00Z", now)).toBe("começa em 4 dias");
    expect(pct(28, 35)).toBe(80);
  });
});
