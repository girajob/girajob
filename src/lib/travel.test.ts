import { describe, expect, it } from "vitest";
import { inRadius, kmBetween, needsTravel, radiusOf, travelBadge } from "./travel";

const bh = { approx_lat: -19.92, approx_lng: -43.94, city: "Belo Horizonte", state: "MG" };
const belem = { approx_lat: -1.46, approx_lng: -48.49, city: "Belém", state: "PA" };
const contagem = { approx_lat: -19.93, approx_lng: -44.05, city: "Contagem", state: "MG" };

describe("travel", () => {
  it("uses 50 km when the worker chose no radius", () => {
    expect(radiusOf(null)).toBe(50);
    expect(radiusOf(20)).toBe(20);
  });
  it("keeps nearby jobs and hides far ones", () => {
    expect(inRadius(bh, contagem, 50)).toBe(true);
    expect(inRadius(bh, belem, 50)).toBe(false);
    expect(kmBetween(bh, belem)!).toBeGreaterThan(2000);
  });
  it("falls back to the city when a position is missing", () => {
    expect(inRadius({ approx_lat: null, approx_lng: null, city: "Belo Horizonte", state: "MG" }, { ...belem, approx_lat: null }, 50)).toBe(false);
    expect(inRadius({ approx_lat: null, approx_lng: null, city: "belo horizonte", state: "MG" }, { ...bh, approx_lat: null }, 50)).toBe(true);
    expect(inRadius(null, belem, 50)).toBe(true);
  });
  it("asks for the commitment only beyond the radius", () => {
    expect(needsTravel(null, 50)).toBe(false);
    expect(needsTravel(30, 50)).toBe(false);
    expect(needsTravel(2100, 50)).toBe(true);
  });
  it("tells the company the distance and the commitment", () => {
    expect(travelBadge(2104.4, "Belém")).toBe("2104 km · fora da cidade, vai estar em Belém no dia");
    expect(travelBadge(8.25, null)).toBe("8,3 km do evento");
    expect(travelBadge(0.4, null)).toBeNull();
  });
});

import { parseOutsideRadius } from "./travel";
describe("parseOutsideRadius", () => {
  it("reads the refusal detail", () => {
    expect(parseOutsideRadius({ details: '{"code":"fora_do_raio","km":2111.4,"radius":50,"city":"Belém"}' })).toEqual({ km: 2111.4, radius: 50, city: "Belém" });
    expect(parseOutsideRadius({ details: '{"code":"outro"}' })).toBeNull();
    expect(parseOutsideRadius(null)).toBeNull();
  });
});
