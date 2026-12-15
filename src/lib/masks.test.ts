import { describe, expect, it } from "vitest";
import { maskCep, maskCnpj, maskPhone } from "./masks";

describe("masks", () => {
  it("formats CNPJ while typing", () => {
    expect(maskCnpj("12")).toBe("12");
    expect(maskCnpj("12345")).toBe("12.345");
    expect(maskCnpj("12345678")).toBe("12.345.678");
    expect(maskCnpj("123456780001")).toBe("12.345.678/0001");
    expect(maskCnpj("12345678000190")).toBe("12.345.678/0001-90");
    expect(maskCnpj("12.345.678/0001-9099")).toBe("12.345.678/0001-90");
  });
  it("formats CEP", () => {
    expect(maskCep("01310")).toBe("01310");
    expect(maskCep("01310100")).toBe("01310-100");
  });
  it("formats mobile and landline phones", () => {
    expect(maskPhone("1")).toBe("(1");
    expect(maskPhone("11")).toBe("(11");
    expect(maskPhone("1198")).toBe("(11) 98");
    expect(maskPhone("1133334444")).toBe("(11) 3333-4444");
    expect(maskPhone("11988771234")).toBe("(11) 98877-1234");
    expect(maskPhone("+55 (11) 98877-1234")).toBe("(11) 98877-1234");
  });
});

import { docKindOf, docLabel, maskCpfOrCnpj, maskDocument } from "./masks";
describe("CPF or CNPJ", () => {
  it("masks and labels by kind", () => {
    expect(maskDocument("12345678909", "cpf")).toBe("123.456.789-09");
    expect(maskDocument("12345678000190", "cnpj")).toBe("12.345.678/0001-90");
    expect(docKindOf("123.456.789-09")).toBe("cpf");
    expect(docKindOf("12.345.678/0001-90")).toBe("cnpj");
    expect(docLabel("123.456.789-09")).toBe("CPF 123.456.789-09");
    expect(docLabel(null)).toBe("Documento não informado");
  });
});

describe("maskCpfOrCnpj", () => {
  it("formats as CPF up to 11 digits and as CNPJ past that", () => {
    expect(maskCpfOrCnpj("1234")).toBe("123.4");
    expect(maskCpfOrCnpj("12345678909")).toBe("123.456.789-09");
    expect(maskCpfOrCnpj("123.456.789-091")).toBe("12.345.678/9091");
    expect(maskCpfOrCnpj("12345678000190")).toBe("12.345.678/0001-90");
    expect(maskCpfOrCnpj("123456780001909")).toBe("12.345.678/0001-90");
  });
});

import { maskMoney, moneyNumber, moneyText } from "./masks";
describe("money", () => {
  it("formata enquanto digita", () => {
    expect(maskMoney("1")).toBe("0,01");
    expect(maskMoney("100000")).toBe("1.000,00");
    expect(maskMoney("1.000,005")).toBe("10.000,05");
    expect(maskMoney("")).toBe("");
    expect(maskMoney("000")).toBe("");
  });
  it("mostra números guardados", () => {
    expect(moneyText(179.9)).toBe("179,90");
    expect(moneyText("2990")).toBe("2.990,00");
    expect(moneyText(1234567.5)).toBe("1.234.567,50");
    expect(moneyText(null)).toBe("");
    expect(maskMoney(moneyText(179.9) + "5")).toBe("1.799,05");
  });
  it("lê de volta", () => {
    expect(moneyNumber("1.000,00")).toBe(1000);
    expect(moneyNumber("12,5")).toBe(12.5);
    expect(moneyNumber("179.9")).toBe(179.9);
    expect(Number.isNaN(moneyNumber(""))).toBe(true);
  });
});
