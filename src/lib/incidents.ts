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

/** One line saying whose turn it is on an open incident (praise and decided ones need none). */
export function incidentNext(
  r: { kind: string; status: string; mine: boolean; other_name: string | null; reply: string | null; reply_deadline: string | null },
  now = new Date(),
): string | null {
  if (r.kind === "elogio" || r.status === "resolvida") return null;
  const who = r.other_name || "a pessoa";
  if (r.mine) {
    if (r.reply || r.status === "aberta") return `${who} respondeu. Agora a equipe GiraJob analisa e decide.`;
    if (!r.reply_deadline) return `Aguardando a resposta de ${who}. Depois a equipe GiraJob decide.`;
    const d = new Date(r.reply_deadline);
    if (d <= now) return `O prazo de resposta de ${who} acabou. A equipe GiraJob vai decidir.`;
    const when = d.toLocaleString("pt-BR", { weekday: "short", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", timeZone: "America/Sao_Paulo" });
    return `Aguardando a resposta de ${who}, até ${when}. Depois a equipe GiraJob decide.`;
  }
  if (r.reply) return "Sua resposta foi enviada. A equipe GiraJob analisa e decide.";
  return null;  // the reply form already says what to do
}
