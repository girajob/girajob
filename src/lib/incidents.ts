// Labels and small rules shared by incident screens (pure, tested).
export const INCIDENT_STATUS_LABEL: Record<string, string> = {
  aguarda_resposta: "Aguarda resposta",
  aberta: "Em análise",
  resolvida: "Decidida",
};

export const DECISION_LABEL: Record<string, string> = {
  arquivar: "Arquivada",
  advertir: "Advertência",
  suspender: "Suspensão",
  bloquear: "Conta bloqueada",
  elogio: "Elogio",
};

/** "faltam 5 h" while the 48 h answer window is open; "prazo encerrado" after it (a late answer is still accepted). */
export function replyLeft(deadline: string | null, now = new Date()): string | null {
  if (!deadline) return null;
  const ms = new Date(deadline).getTime() - now.getTime();
  if (ms <= 0) return "prazo encerrado, mas ainda dá para responder";
  const h = Math.floor(ms / 3_600_000);
  return h >= 1 ? `faltam ${h} h` : `faltam ${Math.max(1, Math.round(ms / 60_000))} min`;
}

export type LiveEvent = {
  hired: number; checked_in: number; late: number; open_incidents: number; starts_at: string;
};

/** The seal on each live event row. */
export function liveSeal(e: LiveEvent, now = new Date()): { label: string; tone: "ok" | "warn" | "bad" | "soon" } {
  if (new Date(e.starts_at) > now) {
    const d = new Date(e.starts_at);
    return { label: `Começa às ${d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit", timeZone: "America/Sao_Paulo" }).replace(":00", "h")}`, tone: "soon" };
  }
  if (e.open_incidents > 0) return { label: e.open_incidents === 1 ? "Ocorrência" : `${e.open_incidents} ocorrências`, tone: "bad" };
  if (e.late > 0) return { label: e.late === 1 ? "1 atrasado" : `${e.late} atrasados`, tone: "warn" };
  return { label: "Normal", tone: "ok" };
}
