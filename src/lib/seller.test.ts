import { describe, expect, it } from "vitest";
import { ownerInviteWhatsapp, sellerStatus, type SellerCompany } from "./seller";

const co = (x: Partial<SellerCompany>): SellerCompany => ({
  company_id: "c", name: "Bar", document: null, city: null, state: null, owner_name: null, invited_name: null, invited_contact: null,
  claimed: true, invite_valid: false, blocked: false, created_at: "2026-11-01T00:00:00Z", jobs_30d: 0, jobs_total: 0, last_event: null, hires_30d: 0, ...x,
});

describe("seller area", () => {
  it("builds the WhatsApp link", () => {
    expect(ownerInviteWhatsapp("https://g/ativar-empresa/t", "Bar do Zé", "José Silva", "(11) 98877-1234")).toMatch(/^https:\/\/wa\.me\/5511988771234\?text=Oi%2C%20Jos%C3%A9!/);
    expect(ownerInviteWhatsapp("https://g/x", "Bar", null, "jose@x.com")).toMatch(/^https:\/\/wa\.me\/\?text=Oi!/);
  });
  it("tells where each client stands", () => {
    const now = new Date("2026-12-09T12:00:00Z");
    expect(sellerStatus(co({ claimed: false, invite_valid: true }), now).label).toBe("Aguardando o cliente ativar");
    expect(sellerStatus(co({ claimed: false, invite_valid: false }), now).tone).toBe("bad");
    expect(sellerStatus(co({}), now).label).toBe("Ativa, ainda sem eventos");
    expect(sellerStatus(co({ jobs_total: 3, last_event: "2026-10-01T00:00:00Z" }), now).label).toBe("Parada há 69 dias");
    expect(sellerStatus(co({ jobs_total: 3, last_event: "2026-12-01T00:00:00Z" }), now).tone).toBe("ok");
    expect(sellerStatus(co({ blocked: true }), now).label).toBe("Bloqueada");
  });
});

import { termsText } from "./seller";
describe("seller terms", () => {
  it("reads the terms", () => {
    expect(termsText(25, 12, "da taxa dos trabalhadores")).toBe("25% da taxa dos trabalhadores por 12 meses a partir do cadastro");
    expect(termsText(12.5, null, "da mensalidade")).toBe("12,5% da mensalidade sem prazo");
    expect(termsText(10, 1, "da taxa")).toBe("10% da taxa por 1 mês a partir do cadastro");
  });
});
