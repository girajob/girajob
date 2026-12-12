import { describe, expect, it } from "vitest";
import { badgeText } from "./rating-badge";

describe("selo de avaliação", () => {
  it("mostra só o selo sem liberação", () => {
    expect(badgeText({ badge: "bem_avaliado", rating: null, reviews: null })).toBe("Bem avaliado");
    expect(badgeText({ badge: "novo", rating: null, reviews: null })).toBe("Novo na GiraJob");
  });
  it("mostra a nota quando a empresa foi liberada", () => {
    expect(badgeText({ badge: "bem_avaliado", rating: 4.7, reviews: 3 })).toBe("Bem avaliado · 4,7 (3)");
  });
});
