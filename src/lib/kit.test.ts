import { describe, expect, it } from "vitest";
import { kitShortfall, kitState, parseMoney, type KitLine } from "./kit";

const line = (o: Partial<KitLine>): KitLine => ({
  booking_id: "b",
  item_id: "i",
  label: "Crachá",
  kind: "item",
  delivered_at: null,
  amount: null,
  note: null,
  received_at: null,
  returned_at: null,
  returned_amount: null,
  return_note: null,
  ...o,
});

describe("kit de entrega", () => {
  it("segue entrega, confirmação e devolução", () => {
    expect(kitState([])).toBe("sem_kit");
    expect(kitState([line({})])).toBe("a_entregar");
    expect(kitState([line({ delivered_at: "x" })])).toBe("aguardando_confirmacao");
    expect(kitState([line({ delivered_at: "x", received_at: "y" })])).toBe("com_a_pessoa");
    expect(kitState([line({ delivered_at: "x", received_at: "y", returned_at: "z" })])).toBe(
      "devolvido",
    );
  });
  it("aponta a falta de troco", () => {
    const troco = line({
      label: "Troco",
      kind: "valor",
      amount: 200,
      delivered_at: "x",
      received_at: "y",
      returned_at: "z",
      returned_amount: 150,
    });
    expect(kitShortfall([troco])).toEqual([{ label: "Troco", missing: 50 }]);
    expect(kitState([troco])).toBe("devolvido_com_falta");
    expect(kitShortfall([{ ...troco, returned_amount: 200 }])).toEqual([]);
  });
  it("lê o valor digitado", () => {
    expect(parseMoney("200")).toBe(200);
    expect(parseMoney("200,50")).toBe(200.5);
    expect(parseMoney("R$ 1.200,00")).toBe(1200);
    expect(parseMoney("")).toBeNull();
    expect(parseMoney("abc")).toBeNull();
  });
});
