import { describe, expect, it } from "vitest";
import { currentSeason, seasonDismissKey } from "./seasonal";

const at = (iso: string) => new Date(iso);

describe("datas comemorativas", () => {
  it("Réveillon passes the new year in Brasília time", () => {
    expect(currentSeason(at("2026-12-30T12:00:00-03:00"))?.key).toBe("reveillon");
    expect(currentSeason(at("2027-01-01T23:00:00-03:00"))).toMatchObject({ key: "reveillon", year: 2026 });
    expect(currentSeason(at("2027-01-02T00:30:00-03:00"))).toBeNull();
    expect(currentSeason(at("2026-12-29T23:59:00-03:00"))).toBeNull();
  });
  it("uses Brasília and not UTC", () => {
    expect(currentSeason(at("2026-12-26T02:00:00Z"))?.key).toBe("natal"); // 25/12 23:00 em Brasília
  });
  it("Carnaval only in the listed year", () => {
    expect(currentSeason(at("2027-02-09T12:00:00-03:00"))?.key).toBe("carnaval");
    expect(currentSeason(at("2029-02-09T12:00:00-03:00"))).toBeNull();
  });
  it("dismiss key per year", () => {
    expect(seasonDismissKey({ key: "reveillon", year: 2026 })).toBe("gj-season-reveillon-2026");
  });
});
