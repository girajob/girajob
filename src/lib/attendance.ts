import { whereLabel } from "./checkin";

export type AttendanceRow = {
  booking_id: string; name: string; job_role_id: string | null; role_label: string | null; cpf: string;
  entry_at: string | null; exit_at: string | null; entry_method: string | null; entry_document: string | null; entry_distance_m: number | null;
};
export type SheetOptions = { columns: "cpf" | "cargo"; times: boolean; method: boolean; signature: boolean };
export type Sheet = { sector: string; rows: AttendanceRow[] };
export type Column = { key: "n" | "name" | "cpf" | "role" | "entry" | "exit" | "method" | "signature"; label: string };

export const NO_ROLE = "Sem cargo";

/** One sheet per sector, or a single sheet with everyone; names in alphabetical order. */
export function attendanceSheets(rows: AttendanceRow[], perSector: boolean, singleLabel: string): Sheet[] {
  const sorted = [...rows].sort((a, b) => a.name.localeCompare(b.name, "pt-BR"));
  if (!perSector) return sorted.length ? [{ sector: singleLabel, rows: sorted }] : [];
  const bySector = new Map<string, AttendanceRow[]>();
  for (const r of sorted) {
    const label = r.role_label ?? NO_ROLE;
    bySector.set(label, [...(bySector.get(label) ?? []), r]);
  }
  return [...bySector.entries()].sort(([a], [b]) => a.localeCompare(b, "pt-BR")).map(([sector, list]) => ({ sector, rows: list }));
}

export function attendanceColumns(o: SheetOptions): Column[] {
  return [
    { key: "n", label: "Nº" },
    { key: "name", label: "Nome" },
    o.columns === "cpf" ? { key: "cpf", label: "CPF" } : { key: "role", label: "Cargo" },
    ...(o.times ? ([{ key: "entry", label: "Entrada" }, { key: "exit", label: "Saída" }] as Column[]) : []),
    ...(o.method ? ([{ key: "method", label: "Como entrou" }] as Column[]) : []),
    ...(o.signature ? ([{ key: "signature", label: "Assinatura" }] as Column[]) : []),
  ];
}

export function attendanceCell(r: AttendanceRow, key: Column["key"], index: number, time: (at: string) => string): string {
  switch (key) {
    case "n": return String(index + 1);
    case "name": return r.name;
    case "cpf": return r.cpf;
    case "role": return r.role_label ?? NO_ROLE;
    case "entry": return r.entry_at ? time(r.entry_at) : "—";
    case "exit": return r.exit_at ? time(r.exit_at) : "—";
    case "method": return whereLabel({ in_method: r.entry_method, in_distance_m: r.entry_distance_m, in_document: r.entry_document });
    case "signature": return "";
  }
}

/** A name starting with = + - @ would run as a formula when the sheet opens. */
function csvCell(value: string) {
  const safe = /^[=+\-@\t\r]/.test(value) && value !== "—" ? `'${value}` : value;
  return /[";\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

/** Same columns as the printed sheet (plus "Setor" when there is more than one), ";" separated for Excel in Portuguese. */
export function attendanceCsv(sheets: Sheet[], o: SheetOptions, time: (at: string) => string): string {
  const cols = attendanceColumns(o);
  const withSector = sheets.length > 1;
  const lines = [[...(withSector ? ["Setor"] : []), ...cols.map((c) => c.label)]];
  for (const s of sheets) s.rows.forEach((r, i) => lines.push([...(withSector ? [s.sector] : []), ...cols.map((c) => attendanceCell(r, c.key, i, time))]));
  return "\uFEFF" + lines.map((l) => l.map(csvCell).join(";")).join("\r\n") + "\r\n";
}
