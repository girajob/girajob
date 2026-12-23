/** "Mensagem para a equipe": who receives, computed the same way as send_team_message (0256). */

export type Recipient = {
  booking_id: string; professional_id: string; full_name: string | null; avatar_url: string | null;
  role_id: string | null; role_label: string | null;
  arrived_at: string | null; checked_in_at: string | null; checked_out_at: string | null;
};

export type Status = "todos" | "nao_entraram" | "no_evento" | "trabalhou";
export type Mode = "todos" | "situacao" | "setor" | "pessoas";

export const STATUS_LABEL: Record<Status, string> = {
  todos: "Todos os contratados",
  nao_entraram: "Quem ainda não chegou",
  no_evento: "Quem está no evento",
  trabalhou: "Quem trabalhou",
};

export const TARGET_LABEL: Record<string, string> = { ...STATUS_LABEL, pessoas: "Pessoas escolhidas" };

export const matchesStatus = (r: Recipient, s: Status) =>
  s === "todos" ? true
    : s === "nao_entraram" ? !r.checked_in_at
    : s === "no_evento" ? !!r.checked_in_at && !r.checked_out_at
    : !!r.checked_in_at;

/** Short state shown next to each person in the picker. */
export function personState(r: Recipient): { text: string; tone: "ok" | "wait" | "off" } {
  if (r.checked_out_at) return { text: "Saiu", tone: "off" };
  if (r.checked_in_at) return { text: "No evento", tone: "ok" };
  if (r.arrived_at) return { text: "Na porta", tone: "wait" };
  return { text: "Não chegou", tone: "wait" };
}

/** Sectors (functions) of the event with how many hired people each has. */
export function sectors(rows: Recipient[]): { id: string; label: string; count: number }[] {
  const m = new Map<string, { id: string; label: string; count: number }>();
  for (const r of rows) {
    if (!r.role_id) continue;
    const s = m.get(r.role_id) ?? { id: r.role_id, label: r.role_label ?? "Função", count: 0 };
    s.count += 1;
    m.set(r.role_id, s);
  }
  return [...m.values()].sort((a, b) => a.label.localeCompare(b.label, "pt-BR"));
}

const fold = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

/** People listed in the picker: by sector chips and by name (accents ignored). */
export function pickerList(rows: Recipient[], roles: string[], search: string): Recipient[] {
  const q = fold(search.trim());
  return rows.filter((r) => (!roles.length || (r.role_id != null && roles.includes(r.role_id)))
    && (!q || fold(r.full_name ?? "").includes(q) || fold(r.role_label ?? "").includes(q)));
}

export type Choice = { mode: Mode; status: Status; roles: string[]; picked: string[] };

/** Who will receive with this choice; the server applies the same rules (and the area of the sender). */
export function audience(rows: Recipient[], c: Choice): Recipient[] {
  if (c.mode === "pessoas") return rows.filter((r) => c.picked.includes(r.booking_id));
  const status: Status = c.mode === "situacao" ? c.status : "todos";
  const roles = c.mode === "setor" ? c.roles : [];
  return rows.filter((r) => matchesStatus(r, status) && (!roles.length || (r.role_id != null && roles.includes(r.role_id))));
}

/** RPC arguments for send_team_message. */
export function rpcTarget(c: Choice): { _target: string; _roles?: string[]; _bookings?: string[] } {
  if (c.mode === "pessoas") return { _target: "pessoas", _bookings: c.picked };
  if (c.mode === "setor") return { _target: "todos", _roles: c.roles };
  if (c.mode === "situacao") return { _target: c.status };
  return { _target: "todos" };
}

/** "Vai para 3 pessoas · Bar" */
export function summary(rows: Recipient[], c: Choice): string {
  const n = audience(rows, c).length;
  if (!n) return "Ninguém recebe com essa escolha";
  const who = `${n} ${n === 1 ? "pessoa" : "pessoas"}`;
  if (c.mode === "setor") return `Vai para ${who} · ${sectors(rows).filter((s) => c.roles.includes(s.id)).map((s) => s.label).join(", ")}`;
  if (c.mode === "situacao") return `Vai para ${who} · ${STATUS_LABEL[c.status].toLowerCase()}`;
  if (c.mode === "pessoas" && n === 1) return `Vai para ${audience(rows, c)[0]!.full_name ?? "1 pessoa"}`;
  return `Vai para ${who}`;
}

/** "5 de 8 leram · 2 vão · 1 não consegue" */
export function readLine(m: { seen: number; read: number; going: number; cant: number; answered: number }): string {
  const parts = [`${m.read} de ${m.seen} ${m.read === 1 && m.seen === 1 ? "leu" : "leram"}`];
  if (m.going) parts.push(`${m.going} ${m.going === 1 ? "vai / ciente" : "vão / cientes"}`);
  if (m.cant) parts.push(`${m.cant} ${m.cant === 1 ? "não consegue" : "não conseguem"}`);
  if (m.answered) parts.push(`${m.answered} ${m.answered === 1 ? "respondeu" : "responderam"}`);
  return parts.join(" · ");
}
