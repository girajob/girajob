import { describe, expect, it } from "vitest";
import { attendanceColumns, attendanceCsv, attendanceSheets, type AttendanceRow } from "./attendance";

const row = (over: Partial<AttendanceRow>): AttendanceRow => ({
  booking_id: over.name ?? "b", name: "Ana", job_role_id: "r1", role_label: "Garçom", cpf: "***.982.247-**",
  entry_at: "2026-12-06T21:30:00Z", exit_at: null, entry_method: "celular", entry_document: null, entry_distance_m: 45, ...over,
});
const rows = [
  row({ name: "Diego", role_label: "Segurança", job_role_id: "r2", entry_method: "portaria", entry_document: "CNH", entry_distance_m: null }),
  row({ name: "Ana" }),
  row({ name: "Bia", cpf: "não informado", entry_at: null, entry_method: null, entry_distance_m: null }),
];
const time = (at: string) => at.slice(11, 16);

describe("lista de presença", () => {
  it("uma folha por setor, com os nomes em ordem", () => {
    const sheets = attendanceSheets(rows, true, "Todos");
    expect(sheets.map((s) => [s.sector, s.rows.map((r) => r.name)])).toEqual([["Garçom", ["Ana", "Bia"]], ["Segurança", ["Diego"]]]);
    expect(attendanceSheets(rows, false, "Todos os setores").map((s) => [s.sector, s.rows.length])).toEqual([["Todos os setores", 3]]);
    expect(attendanceSheets([], true, "Todos")).toEqual([]);
  });

  it("colunas seguem as opções", () => {
    expect(attendanceColumns({ columns: "cpf", times: true, method: true, signature: true }).map((c) => c.label))
      .toEqual(["Nº", "Nome", "CPF", "Entrada", "Saída", "Como entrou", "Assinatura"]);
    expect(attendanceColumns({ columns: "cargo", times: false, method: false, signature: false }).map((c) => c.label)).toEqual(["Nº", "Nome", "Cargo"]);
  });

  it("a planilha leva as mesmas colunas e o CPF como veio", () => {
    const csv = attendanceCsv(attendanceSheets(rows, true, "Todos"), { columns: "cpf", times: true, method: true, signature: false }, time);
    expect(csv.replace("\uFEFF", "").trim().split("\r\n")).toEqual([
      "Setor;Nº;Nome;CPF;Entrada;Saída;Como entrou",
      "Garçom;1;Ana;***.982.247-**;21:30;—;Celular · 45 m",
      "Garçom;2;Bia;não informado;—;—;—",
      "Segurança;1;Diego;***.982.247-**;21:30;—;Portaria · CNH conferida",
    ]);
  });

  it("nome com ponto e vírgula ou começo de fórmula não quebra a planilha", () => {
    const csv = attendanceCsv([{ sector: "Todos", rows: [row({ name: "=SOMA(A1)" }), row({ name: 'Zé; "o Bom"' })] }], { columns: "cargo", times: false, method: false, signature: false }, time);
    expect(csv).toContain("1;'=SOMA(A1);Garçom");
    expect(csv).toContain('2;"Zé; ""o Bom""";Garçom');
  });
});
