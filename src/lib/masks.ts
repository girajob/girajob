/** Input masks for Brazilian numbers: they format while typing and keep only what fits. */
const digits = (v: string, max: number) => v.replace(/\D/g, "").slice(0, max);

export function maskCnpj(v: string) {
  const d = digits(v, 14);
  return d.replace(/^(\d{2})(\d)/, "$1.$2").replace(/^(\d{2})\.(\d{3})(\d)/, "$1.$2.$3")
    .replace(/\.(\d{3})(\d)/, ".$1/$2").replace(/(\d{4})(\d)/, "$1-$2");
}

export function maskCep(v: string) {
  const d = digits(v, 8);
  return d.length > 5 ? `${d.slice(0, 5)}-${d.slice(5)}` : d;
}

/** (11) 98877-1234 for mobiles, (11) 3333-4444 for landlines. */
export function maskPhone(v: string) {
  let all = v.replace(/\D/g, "");
  if (all.length > 11 && all.startsWith("55")) all = all.slice(2);
  const d = all.slice(0, 11);
  if (d.length <= 2) return d.length ? `(${d}` : "";
  const ddd = d.slice(0, 2), rest = d.slice(2);
  if (rest.length <= 4) return `(${ddd}) ${rest}`;
  const head = rest.length === 9 ? 5 : 4;
  return `(${ddd}) ${rest.slice(0, head)}-${rest.slice(head)}`;
}

export const onlyDigits = (v: string) => v.replace(/\D/g, "");

export type DocKind = "cnpj" | "cpf";
/** CPF for a person without company (11 digits), CNPJ otherwise. */
export const docKindOf = (v: string | null | undefined): DocKind => (onlyDigits(v ?? "").length === 11 ? "cpf" : "cnpj");
export function maskCpf(v: string) {
  const d = v.replace(/\D/g, "").slice(0, 11);
  return [d.slice(0, 3), d.slice(3, 6), d.slice(6, 9)].filter(Boolean).join(".") + (d.length > 9 ? `-${d.slice(9)}` : "");
}
export const maskDocument = (v: string, kind: DocKind) => (kind === "cpf" ? maskCpf(v) : maskCnpj(v));
/** One field for both: up to 11 digits it is a CPF, past that a CNPJ. */
export const maskCpfOrCnpj = (v: string) => (onlyDigits(v).length <= 11 ? maskCpf(v) : maskCnpj(v));
/** "CPF 123.456.789-09" or "CNPJ 12.345.678/0001-90" for lists. */
export const docLabel = (v: string | null | undefined) => (!v ? "Documento não informado" : `${docKindOf(v) === "cpf" ? "CPF" : "CNPJ"} ${v}`);

/** Money typed from the cents, as cash registers do: "1" → "0,01", "100000" → "1.000,00". */
export function maskMoney(v: string): string {
  const d = v.replace(/\D/g, "").replace(/^0+/, "").slice(0, 11);
  if (!d) return "";
  const p = d.padStart(3, "0");
  const int = p.slice(0, -2).replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  return `${int},${p.slice(-2)}`;
}

/** A stored value shown in a money field: 179.9 → "179,90"; null/empty → "". */
export function moneyText(n: number | string | null | undefined): string {
  if (n == null || n === "") return "";
  const v = Number(n);
  return Number.isFinite(v) ? v.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : "";
}

/** "1.000,00" / "1000,5" / "179.9" → number; empty → NaN. */
export function moneyNumber(v: string): number {
  const t = v.trim().replace(/[^\d,.-]/g, "");
  if (!t) return NaN;
  return Math.round((t.includes(",") ? Number(t.replace(/\./g, "").replace(",", ".")) : Number(t)) * 100) / 100;
}
