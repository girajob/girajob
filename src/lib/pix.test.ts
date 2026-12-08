import { describe, expect, it } from "vitest";
import { crc16, normalizePixKey, pixCopyPaste } from "./pix";

/** Reads the top-level fields of a BR Code. */
function fields(code: string) {
  const out: Record<string, string> = {};
  for (let i = 0; i < code.length; ) {
    const id = code.slice(i, i + 2);
    const len = Number(code.slice(i + 2, i + 4));
    out[id] = code.slice(i + 4, i + 4 + len);
    i += 4 + len;
  }
  return out;
}

describe("Pix copia e cola", () => {
  it("CRC16 segue o padrão do BR Code (CCITT-FALSE)", () => {
    expect(crc16("123456789")).toBe("29B1");
    // Published example from the Banco Central BR Code manual.
    const sample = "00020126580014br.gov.bcb.pix0136123e4567-e12b-12d1-a456-4266554400005204000053039865802BR5913Fulano de Tal6008BRASILIA62070503***6304";
    expect(crc16(sample)).toBe("1D3D");
  });

  it("leva a chave, o nome, a cidade e o valor da diária, com o CRC certo", () => {
    const code = pixCopyPaste({ key: "(11) 98765-4321", keyType: "phone", name: "Ana Lima Conceição", city: "São Paulo", amount: 180 });
    const f = fields(code);
    expect(f["00"]).toBe("01");
    expect(f["26"]).toBe("0014br.gov.bcb.pix0114+5511987654321");
    expect(f["53"]).toBe("986");
    expect(f["54"]).toBe("180.00");
    expect(f["58"]).toBe("BR");
    expect(f["59"]).toBe("ANA LIMA CONCEICAO");
    expect(f["60"]).toBe("SAO PAULO");
    expect(f["63"]).toBe(crc16(code.slice(0, -4)));
    expect(code.slice(-8, -4)).toBe("6304");
  });

  it("centavos e nomes longos cabem nos limites", () => {
    const f = fields(pixCopyPaste({ key: "Diego.Moura@Email.com", keyType: "email", name: "Diego Moura de Albuquerque Vasconcelos", city: null, amount: 220.5, txid: "GIRAJOB-8F3A21" }));
    expect(f["54"]).toBe("220.50");
    expect(f["59"]!.length).toBeLessThanOrEqual(25);
    expect(f["60"]).toBe("BRASIL");
    expect(f["26"]).toContain("diego.moura@email.com");
    expect(f["62"]).toBe("0513GIRAJOB8F3A21");
  });

  it("normaliza cada tipo de chave", () => {
    expect(normalizePixKey("123.456.789-09", "cpf")).toBe("12345678909");
    expect(normalizePixKey("12.345.678/0001-90", "cnpj")).toBe("12345678000190");
    expect(normalizePixKey("5511987654321", "phone")).toBe("+5511987654321");
    expect(normalizePixKey("7F3A9C2E-1B4D-4E8A-9C21-5D0E6F7A8B90", "random")).toBe("7f3a9c2e-1b4d-4e8a-9c21-5d0e6f7a8b90");
    // Without a type (GiraJob's own key in the settings) the format is inferred.
    expect(normalizePixKey("Financeiro@GiraJob.com.br")).toBe("financeiro@girajob.com.br");
    expect(normalizePixKey("12.345.678/0001-90")).toBe("12345678000190");
  });
});
