import { describe, expect, it } from "vitest";
import { daysAfterText, followupState, methodsText } from "./pay-followup";

describe("pagamento das equipes", () => {
  it("classifica o evento", () => {
    expect(followupState({ to_pay: 2, days_after: 3, not_received: 0 })).toBe("aberto");
    expect(followupState({ to_pay: 2, days_after: 7, not_received: 0 })).toBe("atrasado");
    expect(followupState({ to_pay: 0, days_after: 9, not_received: 0 })).toBe("quitado");
    expect(followupState({ to_pay: 0, days_after: 1, not_received: 1 })).toBe("nao_recebi");
  });
  it("resume as formas de pagamento", () => {
    expect(methodsText({ dinheiro: 1, pix: 3 })).toBe("3 por Pix · 1 em dinheiro");
    expect(methodsText({})).toBe("");
  });
  it("conta os dias", () => {
    expect(daysAfterText(1)).toBe("terminou ontem");
    expect(daysAfterText(8)).toBe("terminou há 8 dias");
  });
});
