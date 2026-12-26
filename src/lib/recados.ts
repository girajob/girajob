// Recados (company → hired person): labels and states shown on both sides. Pure helpers (tested).

export type RecadoResponse = "indo" | "nao_consigo" | "ok" | "texto";
export type RecadoRow = {
  priority: string; created_at: string; read_at: string | null; response: string | null; response_note: string | null; responded_at: string | null;
};

export const RESPONSE_LABEL: Record<RecadoResponse, string> = {
  indo: "Estou indo",
  nao_consigo: "Não consigo agora",
  ok: "Ok, entendi",
  texto: "Respondeu",
};

/** Quick reasons offered after "Não consigo agora". */
export const QUICK_REASONS = ["Vou em 10 min", "Estou no caixa com fila", "Estou atendendo agora"];

/** Places offered in "Onde a pessoa deve ir"; the company can also type one. */
export const PLACES = ["Portaria", "Escritório da produção", "Camarim", "Bar", "Caixa", "Cozinha", "Entrada"];

export type RecadoState = { label: string; tone: "ok" | "bad" | "read" | "wait" | "alert" };

/** The status pill on the company side. */
export function recadoState(r: RecadoRow, now: Date = new Date(), silentAfterMin = 5): RecadoState {
  if (r.response === "indo") return { label: "A CAMINHO", tone: "ok" };
  if (r.response === "ok") return { label: "CIENTE", tone: "ok" };
  if (r.response === "nao_consigo") return { label: "NÃO CONSEGUE", tone: "bad" };
  if (r.response === "texto") return { label: "RESPONDEU", tone: "read" };
  const silent = silentMinutes(r, now, silentAfterMin);
  if (silent != null) return { label: `SEM RESPOSTA HÁ ${silent} MIN`, tone: "alert" };
  return r.read_at ? { label: "LIDO", tone: "read" } : { label: "NÃO LIDO", tone: "wait" };
}

/** Minutes an URGENT recado has gone without an answer, once past the limit; else null. */
export function silentMinutes(r: RecadoRow, now: Date, afterMin: number): number | null {
  if (r.priority !== "urgente" || r.response) return null;
  const min = Math.floor((now.getTime() - new Date(r.created_at).getTime()) / 60_000);
  return min >= afterMin ? min : null;
}

/** Counters on top of the panel. */
export function recadoCounts(rows: RecadoRow[]) {
  return {
    sent: rows.length,
    read: rows.filter((r) => r.read_at).length,
    going: rows.filter((r) => r.response === "indo" || r.response === "ok").length,
    cant: rows.filter((r) => r.response === "nao_consigo").length,
  };
}

/**
 * The Recados shortcut on Início and Agenda shows only when it matters: a recado not read yet, or while the worker
 * has a hired event going on (from 3 h before the start to 24 h after the end). Perfil › Recados lists them until 24 h after the event ends (my_messages, 0268).
 */
export function recadosLinkVisible(
  unread: number,
  bookings: { status: string; starts_at: string; ends_at: string }[],
  now = new Date(),
) {
  if (unread > 0) return true;
  const t = now.getTime();
  return bookings.some((b) => (b.status === "confirmed" || b.status === "completed")
    && t >= new Date(b.starts_at).getTime() - 3 * 3_600_000
    && t <= new Date(b.ends_at).getTime() + 24 * 3_600_000);
}
