import { describe, expect, it } from "vitest";
import { conversionText, upcomingStats } from "./dashboard";

const now = new Date("2026-12-15T12:00:00Z");
describe("painel da empresa", () => {
  it("conta só os próximos eventos", () => {
    const s = upcomingStats([
      { status: "published", starts_at: "2026-12-18T20:00:00Z", ends_at: "2026-12-19T07:00:00Z", positions: 3, bookings: [{ status: "confirmed", confirmed_at: "x" }, { status: "confirmed" }, { status: "cancelled", confirmed_at: "x" }] },
      { status: "published", starts_at: "2026-12-01T20:00:00Z", ends_at: "2026-12-02T02:00:00Z", positions: 10, bookings: [{ status: "confirmed", confirmed_at: "x" }] },
      { status: "draft", starts_at: "2026-12-20T20:00:00Z", ends_at: "2026-12-21T02:00:00Z", positions: 5, bookings: [] },
    ], now);
    expect(s).toEqual({ events: 1, goal: 3, hired: 2, confirmed: 1 });
  });
  it("taxa de candidatura", () => {
    expect(conversionText(23, 140)).toBe("23 candidaturas · 16% das visualizações");
    expect(conversionText(0, 0)).toBe("Ainda sem visualizações contadas");
  });
});
