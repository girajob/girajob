import { describe, expect, it } from "vitest";
import { cleanMethods, closingTotals, differenceText, isCash, parseMoney, totalsByMethod, type Closing } from "./register";

const M = ["Débito", "Crédito", "Dinheiro", "Pix"];

describe("register", () => {
  it("reconhece dinheiro", () => {
    expect(isCash("Dinheiro")).toBe(true);
    expect(isCash(" espécie ")).toBe(true);
    expect(isCash("Pix")).toBe(false);
  });
  it("lê valores digitados", () => {
    expect(parseMoney("1.234,56")).toBe(1234.56);
    expect(parseMoney("480")).toBe(480);
    expect(parseMoney("R$ 12,5")).toBe(12.5);
    expect(parseMoney("")).toBe(0);
  });
  it("soma e confere o dinheiro com o troco", () => {
    const t = closingTotals(M, { Débito: "1200", Crédito: "2300", Dinheiro: "480", Pix: "900" }, 200, "650");
    expect(t.total).toBe(4880);
    expect(t.expected).toBe(680);
    expect(t.difference).toBe(-30);
    expect(differenceText(t.difference)?.text).toBe("Faltou R$ 30,00 no dinheiro");
    expect(closingTotals(M, { Dinheiro: "100" }, 0, "").difference).toBeNull();
    expect(differenceText(0)?.tone).toBe("ok");
  });
  it("soma por forma sem os contestados", () => {
    const c = (status: Closing["status"], pix: number) =>
      ({ status, amounts: [{ method: "Pix", amount: pix }, { method: "Débito", amount: 10 }] }) as Closing;
    expect(totalsByMethod(M, [c("aceito", 5), c("contestado", 100), c("aguardando", 1)])).toEqual([
      { method: "Débito", amount: 20 }, { method: "Crédito", amount: 0 }, { method: "Dinheiro", amount: 0 }, { method: "Pix", amount: 6 },
    ]);
  });
  it("limpa as formas", () => {
    expect(cleanMethods([" Pix", "pix", "", "Vale"])).toEqual(["Pix", "Vale"]);
  });
});
