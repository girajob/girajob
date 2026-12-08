import { describe, expect, it } from "vitest";
import { canExpand, clampExtra, expandDoneMessage, expansionPreview, parseExpandResult } from "./expand";

describe("ampliar vagas", () => {
  it("aceita de 1 a 50 vagas a mais", () => {
    expect(clampExtra(0)).toBe(1);
    expect(clampExtra(-3)).toBe(1);
    expect(clampExtra(7)).toBe(7);
    expect(clampExtra(51)).toBe(50);
    expect(clampExtra(Number.NaN)).toBe(1);
  });

  it("mostra o novo total e o custo extra (vagas a mais × diária do cargo)", () => {
    expect(expansionPreview({ positions: 6, pay_amount: 150 }, 4)).toEqual({ extra: 4, newTotal: 10, extraCost: 600 });
    expect(expansionPreview({ positions: 10, pay_amount: "180.50" }, 2)).toEqual({ extra: 2, newTotal: 12, extraCost: 361 });
  });

  it("só permite ampliar vaga publicada ou preenchida que ainda não começou", () => {
    const now = new Date("2026-12-08T12:00:00Z");
    const future = "2026-12-10T12:00:00Z";
    expect(canExpand({ status: "published", starts_at: future }, now)).toBe(true);
    expect(canExpand({ status: "filled", starts_at: future }, now)).toBe(true);
    expect(canExpand({ status: "draft", starts_at: future }, now)).toBe(false);
    expect(canExpand({ status: "paused", starts_at: future }, now)).toBe(false);
    expect(canExpand({ status: "closed", starts_at: future }, now)).toBe(false);
    expect(canExpand({ status: "filled", starts_at: "2026-12-08T11:00:00Z" }, now)).toBe(false);
  });

  it("resume o resultado como pedido", () => {
    expect(expandDoneMessage(parseExpandResult({ called: 2, notified: 38 }))).toBe("Pronto: 2 chamados da reserva e 38 profissionais avisados.");
    expect(expandDoneMessage({ called: 1, notified: 1 })).toBe("Pronto: 1 chamado da reserva e 1 profissional avisado.");
    expect(parseExpandResult(null)).toEqual({ called: 0, notified: 0, referrals: 0, open: 0, positions: 0 });
  });
});
