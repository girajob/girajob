import { describe, expect, it } from "vitest";
import { payLine, payRange, rolePay } from "./pay-label";

describe("pay label", () => {
  it("commission-only role never shows R$ 0", () => {
    expect(rolePay(0, 8)).toMatchObject({ main: "8% das vendas", sub: "sem diária fixa", commissionOnly: true });
    expect(rolePay(0, null).main).toBe("Por comissão");
    expect(payLine(0, 7.5)).toBe("7,5% das vendas (sem diária fixa)");
  });
  it("daily pay plus commission stays as before", () => {
    const r = rolePay(50, 8);
    expect(r.sub).toBe("a diária");
    expect(r.extra).toBe("+ 8% das suas vendas");
    expect(payLine(50, 8)).toMatch(/50,00 \+ 8% das vendas$/);
    expect(payLine(200, null)).toMatch(/200,00$/);
  });
  it("range ignores commission-only roles", () => {
    expect(payRange([{ pay_amount: 200 }, { pay_amount: 0, commission_pct: 8 }], 200)).toMatch(/200,00 ou comissão$/);
    expect(payRange([{ pay_amount: 0, commission_pct: 8 }], 0)).toBe("Por comissão");
    expect(payRange([{ pay_amount: 150 }, { pay_amount: 200 }], 150)).toMatch(/150,00 a R\$\s200,00$/);
  });
});
