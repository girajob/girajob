import { describe, expect, it } from "vitest";
import { citiesWithJobs, cityMatches } from "./city-search";

describe("busca por cidade", () => {
  it("sem acento, maiúscula ou erro pequeno", () => {
    expect(cityMatches("Natal", "natal")).toBe(true);
    expect(cityMatches("Natal", "nattal")).toBe(true);
    expect(cityMatches("Belém", "belem")).toBe(true);
    expect(cityMatches("São Paulo", "sao pualo")).toBe(true);
    expect(cityMatches("São Miguel do Gostoso", "gostozo")).toBe(true);
    expect(cityMatches("Natal", "belem")).toBe(false);
    expect(cityMatches("Natal", "na")).toBe(true);
  });
  it("lista as cidades com vagas", () => {
    expect(citiesWithJobs([{ city: "natal", state: "rn" }, { city: "Natal", state: "RN" }, { city: "Belém", state: "PA" }]))
      .toEqual([{ city: "Natal", state: "RN", count: 2 }, { city: "Belém", state: "PA", count: 1 }]);
  });
});
