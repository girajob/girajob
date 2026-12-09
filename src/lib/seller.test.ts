import { describe, expect, it } from "vitest";
import { invoicePath, ownerInviteWhatsapp, sellerProfileProblem, sellerStatus, type SellerCompany } from "./seller";
import { isValidCpf } from "./cpf";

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

describe("sellerProfileProblem", () => {
  const ok = { full_name: "Vera Souza", document: "529.982.247-25", phone: "(31) 99999-8888", pix_key: "vera@pix" };
  it("accepts complete data, with CPF or CNPJ", () => {
    expect(sellerProfileProblem(ok, isValidCpf)).toBeNull();
    expect(sellerProfileProblem({ ...ok, document: "12.345.678/0001-90" }, isValidCpf)).toBeNull();
  });
  it("names the first missing piece", () => {
    expect(sellerProfileProblem({ ...ok, full_name: "Vera" }, isValidCpf)).toBe("Informe o seu nome completo");
    expect(sellerProfileProblem({ ...ok, document: "123" }, isValidCpf)).toBe("Informe o seu CPF ou o CNPJ");
    expect(sellerProfileProblem({ ...ok, document: "111.111.111-11" }, isValidCpf)).toBe("CPF inválido");
    expect(sellerProfileProblem({ ...ok, phone: "9999" }, isValidCpf)).toBe("Informe o seu telefone com DDD");
    expect(sellerProfileProblem({ ...ok, pix_key: " " }, isValidCpf)).toBe("Informe a sua chave Pix");
  });
});

describe("invoicePath", () => {
  it("lands in the seller's own notas folder", () => {
    expect(invoicePath("u1", "Nota Março.PDF", 5)).toBe("u1/notas/5.pdf");
    expect(invoicePath("u1", "semextensao", 5)).toBe("u1/notas/5.semex");
  });
});
