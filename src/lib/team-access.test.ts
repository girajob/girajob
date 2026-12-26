import { describe, expect, it } from "vitest";
import { presetOf, profileLabel, readGateInput, whatsappInvite } from "./team-access";

describe("team access", () => {
  it("recognises presets in any order", () => {
    expect(presetOf(["saida", "portaria"])).toBe("portaria");
    expect(presetOf(["portaria"])).toBe("entrada");
    expect(presetOf(["saida"])).toBe("saida");
    expect(presetOf(["financeiro", "listas"])).toBe("financeiro");
    expect(profileLabel(["portaria", "listas"])).toBe("Personalizado");
  });
  it("tells a typed code from a QR token", () => {
    expect(readGateInput(" 482 915 ")).toEqual({ code: "482915" });
    expect(readGateInput("3f9c0a1b2c")).toEqual({ qr: "3f9c0a1b2c" });
    expect(readGateInput("  ")).toEqual({});
  });
  it("builds a WhatsApp link with the Brazilian number when given", () => {
    expect(whatsappInvite("https://x/convite/t", "Bar do Zé", "Paulo Souza", "(11) 98877-1234")).toMatch(/^https:\/\/wa\.me\/5511988771234\?text=Oi%2C%20Paulo/);
    expect(whatsappInvite("https://x/convite/t", "Bar", "Ana", "ana@x.com")).toMatch(/^https:\/\/wa\.me\/\?text=/);
  });
});
