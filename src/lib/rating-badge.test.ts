import { describe, expect, it } from "vitest";
import { badgeText } from "./rating-badge";

describe("selo de avaliação", () => {
  it("mostra só o selo sem liberação", () => {
    expect(badgeText({ badge: "bem_avaliado", rating: null, reviews: null })).toBe("Bem avaliado");
    expect(badgeText({ badge: "novo", rating: null, reviews: null })).toBe("Poucas avaliações");
  });
  it("mostra a nota quando a empresa foi liberada", () => {
    expect(badgeText({ badge: "bem_avaliado", rating: 4.7, reviews: 3 })).toBe("Bem avaliado · nota 4,7 em 3 avaliações");
    expect(badgeText({ badge: "novo", rating: 5, reviews: 1 })).toBe("Poucas avaliações · nota 5,0 em 1 avaliação");
  });
});
