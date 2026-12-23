// Pure rules for the day-before confirmation and the reserve list, shared by screens and tests.

export type PresenceState = "confirmed" | "awaiting" | "expired" | "not_asked" | "inactive";
type BookingLike = { status: string; confirmed_at: string | null; confirm_deadline: string | null };

/** Where a hired job stands: only "awaiting" asks the professional to answer. */
export function presenceState(b: BookingLike, now: Date = new Date()): PresenceState {
  if (b.status !== "confirmed") return "inactive";
  if (b.confirmed_at) return "confirmed";
  if (!b.confirm_deadline) return "not_asked";
  return new Date(b.confirm_deadline).getTime() > now.getTime() ? "awaiting" : "expired";
}

/** Hired, not confirmed, event not started: the worker can confirm now (before the automatic request too). */
export function canConfirmNow(b: BookingLike & { starts_at: string; checked_in_at?: string | null }, now: Date = new Date()) {
  const st = presenceState(b, now);
  return (st === "awaiting" || st === "not_asked") && !b.checked_in_at && new Date(b.starts_at).getTime() > now.getTime();
}

/** "CONFIRME ATÉ 07:00" (with the day when the deadline is not today). */
export function confirmBadge(deadline: string, now: Date = new Date()) {
  const d = new Date(deadline);
  const time = d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
  const sameDay = d.toDateString() === now.toDateString();
  return sameDay ? `CONFIRME ATÉ ${time}` : `CONFIRME ATÉ ${d.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" })} ${time}`;
}

/** Time left to accept a reserve call, as mm:ss. */
export function countdown(expiresAt: string | null, now: number) {
  const left = expiresAt ? Math.max(0, Math.floor((new Date(expiresAt).getTime() - now) / 1000)) : 0;
  const mm = String(Math.floor(left / 60)).padStart(2, "0");
  const ss = String(left % 60).padStart(2, "0");
  return { seconds: left, expired: left <= 0, label: `${mm}:${ss}` };
}

export type QueueRow = { id: string; application_id: string; position: number; status: string; called_at: string | null; expires_at: string | null; created_at: string };

/** The live queue of a role, in order, with the place each person sees (1, 2, 3…). */
export function queueOrder<T extends QueueRow>(rows: T[]) {
  return rows
    .filter((r) => r.status === "aguardando" || r.status === "chamado")
    .sort((a, b) => a.position - b.position || a.created_at.localeCompare(b.created_at))
    .map((r, i) => ({ ...r, place: i + 1 }));
}

export const WAITLIST_STATUS_LABEL: Record<string, string> = {
  aguardando: "Aguardando", chamado: "Chamado", aceitou: "Aceitou", expirou: "Não respondeu", saiu: "Saiu da fila",
};

/** Admin deadlines: whole numbers inside sane limits. */
export function validDeadline(key: "confirmacao_horas_antes" | "reserva_minutos" | "entrada_horas_antes" | "recado_sem_resposta_min" | "whatsapp_recado_normal_min" | "whatsapp_recado_urgente_min", raw: string): number | null {
  const n = Number(raw.replace(",", "."));
  if (!Number.isInteger(n)) return null;
  if (key === "recado_sem_resposta_min" || key === "whatsapp_recado_urgente_min") return n >= 1 && n <= 60 ? n : null;
  if (key === "whatsapp_recado_normal_min") return n >= 5 && n <= 720 ? n : null;
  if (key === "confirmacao_horas_antes") return n >= 1 && n <= 23 ? n : null;
  if (key === "entrada_horas_antes") return n >= 1 && n <= 24 ? n : null;
  return n >= 5 && n <= 240 ? n : null;
}
