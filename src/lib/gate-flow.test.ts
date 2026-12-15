import { describe, expect, it } from "vitest";
import { exitPending, flowSteps, nextAction } from "./gate-flow";
import type { KitLine } from "./kit";

const row = (o: Partial<{ status: string; arrived_at: string | null; checked_in_at: string | null; checked_out_at: string | null }> = {}) =>
  ({ status: "falta", arrived_at: null, checked_in_at: null, checked_out_at: null, ...o });
const line = (o: Partial<KitLine> = {}): KitLine => ({
  booking_id: "b", item_id: "i", label: "Troco", kind: "valor", delivered_at: null, amount: 200, note: null,
  received_at: null, returned_at: null, returned_amount: null, return_note: null, ...o,
});

describe("gate flow", () => {
  it("mostra os passos com kit e caixa", () => {
    const s = flowSteps(row({ arrived_at: "a", checked_in_at: "b" }), [line({ delivered_at: "c", received_at: "d" })], "none");
    expect(s.map((x) => `${x.key}:${x.state}`)).toEqual(["chegou:feito", "entrou:feito", "kit:feito", "caixa:pendente", "saida:pendente"]);
    expect(flowSteps(row(), undefined, null).map((x) => x.key)).toEqual(["chegou", "entrou", "saida"]);
    expect(flowSteps(row({ status: "atrasado" }), undefined, null)[0]!.state).toBe("alerta");
    expect(flowSteps(row({ checked_in_at: "b" }), undefined, "contestado").find((x) => x.key === "caixa")!.label).toBe("Caixa contestado");
  });
  it("escolhe o próximo passo", () => {
    expect(nextAction(row(), undefined)).toBe("entrada");
    expect(nextAction(row({ checked_in_at: "b" }), [line()])).toBe("kit_entregar");
    expect(nextAction(row({ checked_in_at: "b" }), [line({ delivered_at: "c" })])).toBe("saida");
    expect(nextAction(row({ checked_in_at: "b", checked_out_at: "x" }), [line({ delivered_at: "c" })])).toBe("kit_devolver");
    expect(nextAction(row({ checked_in_at: "b", checked_out_at: "x" }), undefined)).toBeNull();
  });
  it("lembra o que falta antes da saída", () => {
    expect(exitPending([line({ delivered_at: "c" })], "none")).toEqual(["caixa", "kit"]);
    expect(exitPending([line({ delivered_at: "c", returned_at: "z", returned_amount: 200 })], "aceito")).toEqual([]);
  });
});
