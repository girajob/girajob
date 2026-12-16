import { describe, expect, it } from "vitest";
import { monthRange, toCsv } from "./csv";

describe("relatório CSV", () => {
  it("separa por ponto e vírgula e protege fórmulas", () => {
    expect(toCsv([["Empresa", "Valor"], ["A; B", "=1+1"]])).toBe('﻿Empresa;Valor\r\n"A; B";\'=1+1\r\n');
  });
  it("mês em horário de São Paulo", () => {
    expect(monthRange("2026-12")).toEqual(["2026-12-01T03:00:00.000Z", "2027-01-01T03:00:00.000Z"]);
  });
});
