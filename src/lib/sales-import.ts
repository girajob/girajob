// Reading a sales report exported by another system (Excel, CSV or PDF) and turning it into
// one line per person: debit, credit, cash, Pix, other and total. Pure helpers, tested in sales-import.test.ts.

export type SalesField = "person" | "code" | "cpf" | "debit" | "credit" | "cash" | "pix" | "other" | "total" | "method" | "amount" | "time";
export type Mapping = Partial<Record<SalesField, number>>;
export type SalesLine = { label: string; code: string | null; cpf: string | null; debit: number; credit: number; cash: number; pix: number; other: number; total: number };
export type HourTotal = { hour: number; amount: number };

export const FIELD_LABEL: Record<SalesField, string> = {
  person: "Pessoa (nome)", code: "Código do caixa", cpf: "CPF", debit: "Débito", credit: "Crédito", cash: "Dinheiro",
  pix: "Pix", other: "Outros", total: "Total", method: "Forma de pagamento", amount: "Valor da venda", time: "Horário",
};

const norm = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/\s+/g, " ").trim();

/** "R$ 1.234,56", "1234.56", "1,234.56", "(12,00)", "-" → number (0 when empty). */
export function parseMoney(raw: unknown): number {
  if (typeof raw === "number") return Number.isFinite(raw) ? raw : 0;
  let s = String(raw ?? "").replace(/R\$|\s/gi, "").trim();
  if (!s || s === "-") return 0;
  const negative = /^\(.*\)$/.test(s) || s.startsWith("-");
  s = s.replace(/[()\-+]/g, "");
  const lastComma = s.lastIndexOf(","), lastDot = s.lastIndexOf(".");
  if (lastComma > lastDot) s = s.replace(/\./g, "").replace(",", ".");
  else if (lastDot > lastComma && lastComma >= 0) s = s.replace(/,/g, "");
  else if (lastComma === -1 && (s.match(/\./g) ?? []).length > 1) s = s.replace(/\./g, "");
  const n = Number(s);
  return Number.isFinite(n) ? (negative ? -n : n) : 0;
}

/** Whether a cell looks like an amount of money. */
export const looksMoney = (raw: unknown) => typeof raw === "number" || /^\(?-?\s*(R\$)?\s*\d[\d.,]*\)?$/i.test(String(raw ?? "").trim());

/** Hour of the day (0–23) from "23:15", "2026-12-20 23:15:00", a Date or an Excel time fraction. */
export function parseHour(raw: unknown): number | null {
  if (raw instanceof Date) return raw.getHours();
  if (typeof raw === "number" && raw >= 0 && raw < 1) return Math.floor(raw * 24);
  const m = String(raw ?? "").match(/(?:^|\D)([01]?\d|2[0-3])[:h]([0-5]\d)/);
  return m ? Number(m[1]) : null;
}

/** CSV with ; , or tab, and quoted cells. */
export function parseCsv(text: string): string[][] {
  const first = text.split(/\r?\n/).slice(0, 5).join("\n");
  const sep = [";", "\t", ","].map((c) => ({ c, n: first.split(c).length })).sort((a, b) => b.n - a.n)[0]!.c;
  const rows: string[][] = []; let row: string[] = []; let cell = ""; let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === sep) { row.push(cell); cell = ""; }
    else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(cell); cell = "";
      if (row.some((c) => c.trim())) rows.push(row);
      row = [];
    } else cell += ch;
  }
  row.push(cell);
  if (row.some((c) => c.trim())) rows.push(row);
  return rows;
}

const KEYWORDS: [SalesField, RegExp][] = [
  ["cpf", /\bcpf\b/],
  ["code", /\b(cod|codigo|matricula|id|terminal|pdv|maquina|serial)\b/],
  ["debit", /\bdeb/],
  ["credit", /\bcred/],
  ["cash", /\b(dinheiro|especie)\b/],
  ["pix", /\bpix\b/],
  ["method", /\b(forma|meio|modalidade|tipo de pagamento|bandeira)\b/],
  ["time", /\b(hora|horario|data)\b/],
  ["total", /\b(total|faturamento|vendido|vendas)\b/],
  ["amount", /\b(valor|amount)\b/],
  ["other", /\b(outros|voucher|vale)\b/],
  ["person", /\b(nome|operador|vendedor|atendente|caixa|funcionario|usuario|colaborador)\b/],
];

/** The first row that reads like a header (two or more known column names). */
export function findHeader(rows: unknown[][]): number {
  for (let i = 0; i < Math.min(rows.length, 15); i++) {
    const hits = (rows[i] ?? []).filter((c) => KEYWORDS.some(([, re]) => re.test(norm(String(c ?? ""))))).length;
    if (hits >= 2) return i;
  }
  return 0;
}

/** Best guess of which column is what, from the header words. */
export function guessMapping(header: unknown[]): Mapping {
  const map: Mapping = {};
  header.forEach((h, col) => {
    const text = norm(String(h ?? ""));
    if (!text) return;
    for (const [field, re] of KEYWORDS) {
      if (map[field] === undefined && re.test(text)) { map[field] = col; return; }
    }
  });
  // "Valor" alone, with no method column, is the total of a per-person report.
  if (map.amount !== undefined && map.method === undefined && map.total === undefined) { map.total = map.amount; delete map.amount; }
  return map;
}

function methodOf(raw: unknown): "debit" | "credit" | "cash" | "pix" | "other" {
  const t = norm(String(raw ?? ""));
  if (/deb/.test(t)) return "debit";
  if (/cred/.test(t)) return "credit";
  if (/pix/.test(t)) return "pix";
  if (/dinheiro|especie|cash/.test(t)) return "cash";
  return "other";
}

/** Rows below the header → one line per person (summing per-sale reports) and the totals per hour. */
export function buildLines(rows: unknown[][], headerRow: number, map: Mapping): { lines: SalesLine[]; hours: HourTotal[] } {
  const byKey = new Map<string, SalesLine>();
  const hours = new Map<number, number>();
  const cell = (r: unknown[], f: SalesField) => (map[f] === undefined ? undefined : r[map[f]!]);
  for (const r of rows.slice(headerRow + 1)) {
    const person = String(cell(r, "person") ?? "").trim();
    const code = String(cell(r, "code") ?? "").trim() || null;
    const cpfDigits = String(cell(r, "cpf") ?? "").replace(/\D/g, "");
    const cpf = cpfDigits.length === 11 ? cpfDigits : null;
    if (!person && !code && !cpf) continue;
    if (/^(total|subtotal|soma)\b/.test(norm(person))) continue;
    const key = cpf ?? norm(code ?? person);
    const line = byKey.get(key) ?? { label: person || code || "Sem nome", code, cpf, debit: 0, credit: 0, cash: 0, pix: 0, other: 0, total: 0 };
    let saleAmount = 0;
    if (map.method !== undefined && map.amount !== undefined) {
      saleAmount = parseMoney(cell(r, "amount"));
      line[methodOf(cell(r, "method"))] += saleAmount;
      line.total += saleAmount;
    } else {
      const parts = (["debit", "credit", "cash", "pix", "other"] as const).map((f) => { const v = parseMoney(cell(r, f)); line[f] += v; return v; });
      const sum = parts.reduce((s, v) => s + v, 0);
      saleAmount = map.total !== undefined ? parseMoney(cell(r, "total")) : sum;
      line.total += saleAmount || sum;
    }
    const hour = map.time !== undefined ? parseHour(cell(r, "time")) : null;
    if (hour !== null && saleAmount) hours.set(hour, (hours.get(hour) ?? 0) + saleAmount);
    byKey.set(key, line);
  }
  const round = (n: number) => Math.round(n * 100) / 100;
  const lines = [...byKey.values()].filter((l) => l.total !== 0)
    .map((l) => ({ ...l, debit: round(l.debit), credit: round(l.credit), cash: round(l.cash), pix: round(l.pix), other: round(l.other), total: round(l.total) }));
  return { lines, hours: [...hours.entries()].map(([hour, amount]) => ({ hour, amount: round(amount) })).sort((a, b) => a.hour - b.hour) };
}

/** Text lines of a PDF page (items grouped by height) split into cells where the gap is wide. */
export function pdfItemsToRows(items: { str: string; x: number; y: number; w: number }[]): string[][] {
  const lines = new Map<number, typeof items>();
  for (const it of items) {
    if (!it.str.trim()) continue;
    const y = Math.round(it.y / 3) * 3;
    lines.set(y, [...(lines.get(y) ?? []), it]);
  }
  return [...lines.entries()].sort((a, b) => b[0] - a[0]).map(([, its]) => {
    const sorted = its.sort((a, b) => a.x - b.x);
    const cells: string[] = []; let end = -Infinity;
    for (const it of sorted) {
      if (it.x - end > 8 || !cells.length) cells.push(it.str.trim());
      else cells[cells.length - 1] += " " + it.str.trim();
      end = it.x + it.w;
    }
    return cells;
  });
}

/** Lines of the team that look like a report line, by name: "Ana L. Souza" → "Ana Lima". */
export function suggestPerson<T extends { name: string }>(label: string, team: T[]): T | null {
  const words = norm(label).split(" ").filter((w) => w.length > 1 && !/^\d+$/.test(w));
  if (!words.length) return null;
  let best: T | null = null; let bestScore = 0;
  for (const t of team) {
    const tw = norm(t.name).split(" ");
    const score = words.filter((w) => tw.some((x) => x === w || (w.length >= 3 && x.startsWith(w)))).length;
    const firstMatches = tw[0] === words[0];
    const total = score + (firstMatches ? 1 : 0);
    if (firstMatches && total > bestScore) { best = t; bestScore = total; }
  }
  return best;
}

/** Reads a file into rows of cells. Excel and PDF readers load only when needed. */
export async function readSalesFile(file: File): Promise<{ format: "xlsx" | "csv" | "pdf"; rows: unknown[][] }> {
  const name = file.name.toLowerCase();
  if (name.endsWith(".csv") || name.endsWith(".txt")) return { format: "csv", rows: parseCsv(await file.text()) };
  if (name.endsWith(".xlsx")) {
    const { default: readXlsx } = await import("read-excel-file");
    return { format: "xlsx", rows: (await readXlsx(file)) as unknown[][] };
  }
  if (name.endsWith(".pdf")) {
    const pdfjs = await import("pdfjs-dist");
    const { default: workerUrl } = await import("pdfjs-dist/build/pdf.worker.min.mjs?url");
    pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;
    const doc = await pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise;
    const rows: string[][] = [];
    for (let p = 1; p <= Math.min(doc.numPages, 30); p++) {
      const content = await (await doc.getPage(p)).getTextContent();
      const items = content.items.flatMap((it) => ("str" in it ? [{ str: it.str, x: it.transform[4] as number, y: it.transform[5] as number, w: it.width }] : []));
      rows.push(...pdfItemsToRows(items));
    }
    return { format: "pdf", rows };
  }
  throw new Error("Use um arquivo Excel (.xlsx), CSV ou PDF");
}
