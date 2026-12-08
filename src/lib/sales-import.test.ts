import { describe, expect, it } from "vitest";
import { buildLines, findHeader, guessMapping, parseCsv, parseHour, parseMoney, pdfItemsToRows, suggestPerson } from "./sales-import";

describe("valores do relatório", () => {
  it("entende os formatos de dinheiro", () => {
    expect(parseMoney("R$ 1.234,56")).toBe(1234.56);
    expect(parseMoney("1234.56")).toBe(1234.56);
    expect(parseMoney("1,234.56")).toBe(1234.56);
    expect(parseMoney("1.234.567")).toBe(1234567);
    expect(parseMoney("(12,00)")).toBe(-12);
    expect(parseMoney("-")).toBe(0);
    expect(parseMoney(980)).toBe(980);
  });
  it("tira a hora de vários formatos", () => {
    expect(parseHour("23:15")).toBe(23);
    expect(parseHour("20/12/2026 00h40")).toBe(0);
    expect(parseHour(0.5)).toBe(12);
    expect(parseHour("sem hora")).toBeNull();
  });
});

describe("relatório por pessoa", () => {
  const csv = "Relatório de vendas\nOperador;CPF;Débito;Crédito;Dinheiro;Pix;Total\nANA LIMA;529.982.247-25;3.120,00;4.860,00;1.210,00;2.400,00;11.590,00\nCX 03;;2.210,00;3.350,00;1.430,00;1.720,00;8.710,00\nTOTAL;;5.330,00;8.210,00;2.640,00;4.120,00;20.300,00";
  const rows = parseCsv(csv);
  const header = findHeader(rows);
  const map = guessMapping(rows[header]!);
  it("acha o cabeçalho e as colunas", () => {
    expect(header).toBe(1);
    expect(map).toMatchObject({ person: 0, cpf: 1, debit: 2, credit: 3, cash: 4, pix: 5, total: 6 });
  });
  it("monta uma linha por pessoa e pula a linha de total", () => {
    const { lines } = buildLines(rows, header, map);
    expect(lines).toHaveLength(2);
    expect(lines[0]).toMatchObject({ label: "ANA LIMA", cpf: "52998224725", credit: 4860, total: 11590 });
    expect(lines[1]).toMatchObject({ label: "CX 03", cpf: null, total: 8710 });
  });
});

describe("relatório por venda", () => {
  const rows = parseCsv("Hora,Vendedor,Forma de pagamento,Valor\n23:10,Ana,Crédito,50.00\n23:40,Ana,Pix,30.00\n00:05,Diego,Débito,20.00");
  it("soma por pessoa, por forma de pagamento e por hora", () => {
    const map = guessMapping(rows[0]!);
    const { lines, hours } = buildLines(rows, 0, map);
    expect(lines.find((l) => l.label === "Ana")).toMatchObject({ credit: 50, pix: 30, total: 80 });
    expect(hours).toEqual([{ hour: 0, amount: 20 }, { hour: 23, amount: 80 }]);
  });
});

describe("PDF e nomes", () => {
  it("separa as colunas de uma linha do PDF pelo espaço entre elas", () => {
    const rows = pdfItemsToRows([
      { str: "Operador", x: 10, y: 700, w: 40 }, { str: "Total", x: 300, y: 700, w: 25 },
      { str: "ANA", x: 10, y: 680, w: 20 }, { str: "LIMA", x: 32, y: 680, w: 22 }, { str: "11.590,00", x: 300, y: 681, w: 40 },
    ]);
    expect(rows).toEqual([["Operador", "Total"], ["ANA LIMA", "11.590,00"]]);
  });
  it("sugere a pessoa da equipe pelo nome", () => {
    const team = [{ name: "Ana Lima" }, { name: "Diego Moura" }, { name: "Paulo Vieira" }];
    expect(suggestPerson("ANA LIMA SOUZA", team)?.name).toBe("Ana Lima");
    expect(suggestPerson("P VIEIRA", team)).toBeNull();
    expect(suggestPerson("PAULO V.", team)?.name).toBe("Paulo Vieira");
    expect(suggestPerson("CX 03", team)).toBeNull();
  });
});
