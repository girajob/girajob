import { describe, expect, it, vi } from "vitest";
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
import { supportFilePath, supportWhatsapp } from "./support";

describe("support", () => {
  it("opens WhatsApp with the subject written", () => {
    expect(supportWhatsapp("31993367286", "Pagar taxa em aberto", "Ana Lima")).toBe(`https://wa.me/5531993367286?text=${encodeURIComponent("Olá, GiraJob! Sou Ana. Assunto: Pagar taxa em aberto.")}`);
    expect(supportWhatsapp("5531993367286", "Outro")).toMatch(/^https:\/\/wa\.me\/5531993367286\?/);
    expect(supportWhatsapp("", "Outro")).toBeNull();
  });
  it("keeps files in the person's folder", () => {
    expect(supportFilePath("u1", "r1", "Comprovante.PNG", 5)).toBe("u1/suporte/r1/5.png");
  });
});
