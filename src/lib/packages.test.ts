import { describe, expect, it } from "vitest";
import { balanceBar, cheapestFor, nextExpiry, purchaseNote, unitPrice, type CreditLot } from "./packages";

const P = [{ id: "a", name: "30", people: 30, price: 179 }, { id: "b", name: "100", people: 100, price: 449 }];

describe("pacotes", () => {
  it("mostra usou X de Y", () => {
    expect(balanceBar({ balance: 5, total: 15, pending_extras: 0 })).toMatchObject({ used: 10, total: 15, left: 5, pct: 67 });
    expect(balanceBar({ balance: 0, total: 0, pending_extras: 3 })).toMatchObject({ used: 0, pct: 0, extras: 3 });
  });
  it("acha o pacote mais barato", () => {
    expect(cheapestFor(25, P, 7.9)?.id).toBe("a");
    expect(cheapestFor(3, P, 5.97)).toBeNull();
    expect(unitPrice(P[1]!)).toBe(4.49);
  });
  it("próximo vencimento", () => {
    const l = (id: string, exp: string, rem: number): CreditLot => ({ id, people: 10, remaining: rem, absorbed: 0, source: "pacote", status: "ativo", activated_at: null, expires_at: exp, payment_id: null });
    expect(nextExpiry([l("1", "2027-05-01", 3), l("2", "2027-02-01", 0), l("3", "2027-03-01", 4)])).toEqual({ date: "2027-03-01", people: 4 });
  });
  it("explica a compra", () => {
    expect(purchaseNote(P[1]!, 3)).toBe("Quita as 3 pessoas em aberto e 97 entram no seu saldo quando o Pix for pago.");
  });
});
