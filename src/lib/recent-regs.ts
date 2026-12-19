/** "Chegaram recentemente" (admin/cadastros): filters, search and grouping by day. */
export type RecentReg = { kind: string; id: string; name: string | null; account_type: string | null; city: string | null; state: string | null; created_at: string };
export type RegFilter = "todos" | "profissionais" | "empresas" | "sem_tipo";

export const REG_FILTERS: { key: RegFilter; label: string }[] = [
  { key: "todos", label: "Todos" },
  { key: "profissionais", label: "Profissionais" },
  { key: "empresas", label: "Empresas" },
  { key: "sem_tipo", label: "Sem tipo" },
];

const plain = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();

export function regType(r: RecentReg): Exclude<RegFilter, "todos"> | "outros" {
  if (r.kind === "company" || r.account_type === "contractor") return "empresas";
  if (r.account_type === "professional") return "profissionais";
  if (!r.account_type) return "sem_tipo";
  return "outros";
}

export function regLabel(r: RecentReg): string {
  if (r.kind === "company") return "Empresa";
  return ({ professional: "Profissional", contractor: "Contratante", admin: "Administrador", seller: "Vendedor" } as Record<string, string>)[r.account_type ?? ""] ?? "Sem tipo";
}

export function filterRegs(rows: RecentReg[], filter: RegFilter, q: string): RecentReg[] {
  const words = plain(q).split(/\s+/).filter(Boolean);
  return rows.filter((r) => {
    if (filter !== "todos" && regType(r) !== filter) return false;
    if (!words.length) return true;
    const hay = plain(`${r.name ?? ""} ${r.city ?? ""} ${r.state ?? ""}`);
    return words.every((w) => hay.includes(w));
  });
}

export function countByFilter(rows: RecentReg[]): Record<RegFilter, number> {
  const c: Record<RegFilter, number> = { todos: rows.length, profissionais: 0, empresas: 0, sem_tipo: 0 };
  for (const r of rows) { const t = regType(r); if (t !== "outros") c[t] += 1; }
  return c;
}

/** Day key and label in America/Sao_Paulo: "Hoje", "Ontem" or "sex., 18/12". */
export function dayGroups(rows: RecentReg[], now = new Date()): { label: string; rows: RecentReg[] }[] {
  const key = (d: Date) => d.toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });
  const today = key(now);
  const yesterday = key(new Date(now.getTime() - 86_400_000));
  const out: { label: string; rows: RecentReg[] }[] = [];
  let last = "";
  for (const r of [...rows].sort((a, b) => b.created_at.localeCompare(a.created_at))) {
    const d = new Date(r.created_at);
    const k = key(d);
    if (k !== last) {
      const label = k === today ? "Hoje" : k === yesterday ? "Ontem"
        : d.toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo", weekday: "short", day: "2-digit", month: "2-digit" });
      out.push({ label, rows: [] });
      last = k;
    }
    out[out.length - 1]?.rows.push(r);
  }
  return out;
}
