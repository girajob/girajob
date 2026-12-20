import { describe, expect, it } from "vitest";
import { busyText, isFreeOn, sortByAvailability, spDay } from "./availability";

describe("availability on job lists", () => {
  // 2026-12-19 is a Saturday; 21:00 in São Paulo is still Saturday (00:00 UTC Sunday)
  it("dia em São Paulo", () => {
    expect(spDay("2026-12-20T00:00:00Z")).toEqual({ day: "2026-12-19", weekday: 6 });
  });
  it("regra da semana e exceção do dia", () => {
    const rows = [{ weekday: 4, day: null, available: false }, { weekday: null, day: "2026-12-24", available: true }];
    expect(isFreeOn(rows, "2026-12-17T20:00:00Z")).toBe(false); // quinta
    expect(isFreeOn(rows, "2026-12-24T20:00:00Z")).toBe(true);  // quinta liberada no dia
    expect(isFreeOn([], "2026-12-17T20:00:00Z")).toBe(true);
  });
  it("ordena sem esconder", () => {
    const rows = [{ weekday: 4, day: null, available: false }];
    const jobs = [{ id: "qui", s: "2026-12-17T20:00:00Z" }, { id: "sex", s: "2026-12-18T20:00:00Z" }, { id: "sab", s: "2026-12-19T20:00:00Z" }];
    const out = sortByAvailability(jobs, (j) => j.s, rows);
    expect(out.map((o) => o.item.id)).toEqual(["sex", "sab", "qui"]);
    expect(out[2]?.free).toBe(false);
    expect(busyText("2026-12-17T20:00:00Z")).toBe("Você marcou quinta como indisponível");
  });
});
