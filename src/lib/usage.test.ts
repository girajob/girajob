import { describe, expect, it } from "vitest";
import { FEATURES, groupRows, hoursText, pct, usageLevel } from "./usage";

describe("usage", () => {
  it("classifica o uso", () => {
    expect(usageLevel({ feature: "kit", companies: 0, uses: 0, last_at: null }, 10)).toBe("sem_uso");
    expect(usageLevel({ feature: "kit", companies: 2, uses: 5, last_at: null }, 10)).toBe("pouco");
    expect(usageLevel({ feature: "kit", companies: 5, uses: 9, last_at: null }, 10)).toBe("bom");
  });
  it("ordena por empresas e ignora chaves desconhecidas", () => {
    const rows = [
      { feature: "kit", companies: 1, uses: 3, last_at: null },
      { feature: "caixa", companies: 3, uses: 1, last_at: null },
      { feature: "xyz", companies: 9, uses: 9, last_at: null },
    ];
    expect(groupRows(rows, "No dia do evento").map((r) => r.feature)).toEqual(["caixa", "kit"]);
  });
  it("formata", () => {
    expect(pct(1, 4)).toBe("25%");
    expect(pct(1, 0)).toBe("—");
    expect(hoursText(5.4)).toBe("5 h");
    expect(hoursText(36)).toBe("1,5 dias");
    expect(hoursText(null)).toBe("—");
  });
  it("tem rótulo para todas as funções medidas", () => {
    expect(Object.keys(FEATURES)).toHaveLength(26);
  });
});
