// CSV for Excel in Portuguese (";" separated, BOM, formula-safe cells), and the browser download (tested).

export function csvCell(value: string) {
  const safe = /^[=+\-@\t\r]/.test(value) && value !== "—" ? `'${value}` : value;
  return /[";\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

export function toCsv(rows: string[][]) {
  return "﻿" + rows.map((l) => l.map(csvCell).join(";")).join("\r\n") + "\r\n";
}

export function downloadText(text: string, filename: string, type = "text/csv;charset=utf-8") {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement("a");
  a.href = url; a.download = filename;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** First and next month of "YYYY-MM", as ISO dates, in São Paulo time (UTC-3). */
export function monthRange(month: string): [string, string] {
  const [y, m] = month.split("-").map(Number);
  const start = new Date(Date.UTC(y!, m! - 1, 1, 3));
  const end = new Date(Date.UTC(y!, m!, 1, 3));
  return [start.toISOString(), end.toISOString()];
}
