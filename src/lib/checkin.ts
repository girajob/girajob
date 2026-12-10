// Pure rules and texts for check-in by location, by QR and by the gate ("portaria"),
// shared by the professional's agenda, the company's check-in screen and tests.
import { saoPauloDay } from "@/lib/day-conflict";
import { fmtTime, whenText } from "@/lib/format";

export const CHECKIN_RADII = [100, 200, 500] as const;
export const DEFAULT_CHECKIN_RADIUS = 200;
/** Mirrors platform_settings 'entrada_horas_antes' (default 3 h): arrival and entry open this long before the start. */
export const CHECKIN_OPENS_MINUTES = 180;
export const GATE_REASONS = ["Sem bateria", "Sem internet", "Celular sem localização", "Outro"] as const;
export const GATE_DOCUMENTS = ["RG", "CNH"] as const;
export type GateDocument = (typeof GATE_DOCUMENTS)[number];

export const NO_LOCATION_MESSAGE = "Ative a localização ou mostre seu RG ou CNH ao responsável na entrada";
export const NO_POINT_MESSAGE = "Esta vaga não tem ponto no mapa. Mostre seu RG ou CNH ao responsável na entrada para fazer o check-in pela portaria.";

/** "150 m" below one kilometre, "1,2 km" from there on. */
export function fmtMeters(m: number) {
  return m < 1000 ? `${Math.round(m)} m` : `${(m / 1000).toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 })} km`;
}
export const farMessage = (distanceM: number, radiusM: number) => `Você está a ${fmtMeters(distanceM)}. Chegue a menos de ${fmtMeters(radiusM)}.`;

type BookingLike = { status: string; starts_at: string; ends_at: string; checked_in_at: string | null; checked_out_at: string | null; arrived_at?: string | null };
/** "arrived" = "Cheguei" done, waiting for the gate to validate the entry. */
export type ProCheckinState = "hidden" | "soon" | "open" | "arrived" | "inside" | "left";

/** What the professional sees on the event day: "Cheguei" opens 3 hours before the arrival time. */
export function proCheckinState(b: BookingLike, now: Date = new Date()): ProCheckinState {
  if (b.checked_out_at) return "left";
  if (b.checked_in_at) return "inside";
  if (b.status !== "confirmed" || now.getTime() > new Date(b.ends_at).getTime()) return "hidden";
  if (b.arrived_at) return "arrived";
  if (now.getTime() >= checkinOpensAt(b.starts_at).getTime()) return "open";
  return saoPauloDay(b.starts_at) === saoPauloDay(now) ? "soon" : "hidden";
}
export const checkinOpensAt = (startsAt: string) => new Date(new Date(startsAt).getTime() - CHECKIN_OPENS_MINUTES * 60_000);

/** "6 h 10 min", "45 min" or "6 h". */
export function workedLabel(checkedInAt: string, checkedOutAt: string) {
  const minutes = Math.max(0, Math.round((new Date(checkedOutAt).getTime() - new Date(checkedInAt).getTime()) / 60_000));
  const h = Math.floor(minutes / 60), m = minutes % 60;
  if (!h) return `${m} min`;
  return m ? `${h} h ${m} min` : `${h} h`;
}

export type CheckinProblem =
  | { code: "fora_da_area"; distance_m: number; radius_m: number }
  | { code: "cedo_demais"; opens_at: string | null }
  | { code: "sem_ponto" }
  | { code: "outro"; message: string };

/** Reads the refusal the database sends (message plus JSON detail). */
export function readCheckinProblem(error: { message?: string; details?: string | null }): CheckinProblem {
  let detail: Record<string, unknown> = {};
  try { detail = error.details ? (JSON.parse(error.details) as Record<string, unknown>) : {}; } catch { /* no detail */ }
  if (error.message === "fora_da_area") return { code: "fora_da_area", distance_m: Number(detail["distance_m"] ?? 0), radius_m: Number(detail["radius_m"] ?? DEFAULT_CHECKIN_RADIUS) };
  if (error.message === "cedo_demais") return { code: "cedo_demais", opens_at: typeof detail["opens_at"] === "string" ? detail["opens_at"] : null };
  if (error.message === "sem_ponto") return { code: "sem_ponto" };
  if (error.message === "evento_encerrado") return { code: "outro", message: "Este trabalho já terminou." };
  return { code: "outro", message: error.message || "Algo deu errado. Tente novamente." };
}
export function problemText(p: CheckinProblem) {
  if (p.code === "fora_da_area") return farMessage(p.distance_m, p.radius_m);
  if (p.code === "cedo_demais") return p.opens_at ? `O check-in abre ${whenText(p.opens_at)}.` : "Ainda é cedo para o check-in.";
  if (p.code === "sem_ponto") return NO_POINT_MESSAGE;
  return p.message;
}

/** Board statuses from job_checkin_board: "na_porta" = arrived, entry not validated yet; "chegou" = entered (validated). */
export type BoardStatus = "na_porta" | "chegou" | "a_caminho" | "atrasado" | "saiu";
export const BOARD_STATUS_LABEL: Record<BoardStatus, string> = { na_porta: "Na porta", chegou: "Entrou", a_caminho: "A caminho", atrasado: "Atrasado", saiu: "Saiu" };
export const BOARD_COUNT_LABEL: Record<BoardStatus, string> = { na_porta: "Na porta", chegou: "Entraram", a_caminho: "A caminho", atrasado: "Atrasados", saiu: "Saíram" };
export const BOARD_ORDER: BoardStatus[] = ["na_porta", "chegou", "a_caminho", "atrasado", "saiu"];

/** Minutes after the start that still count as on time. */
export const LATE_TOLERANCE_MIN = 15;
type BoardRow = { status: string; starts_at?: string | null; checked_in_at?: string | null; checked_out_at?: string | null; arrived_at?: string | null };

/** Minutes late of someone who arrived after the tolerance (arrival, or entry when there was no separate arrival), or null. */
export function arrivedLateBy(r: BoardRow): number | null {
  const at = r.arrived_at ?? r.checked_in_at;
  if (!at || !r.starts_at) return null;
  const min = Math.floor((new Date(at).getTime() - new Date(r.starts_at).getTime()) / 60_000);
  return min > LATE_TOLERANCE_MIN ? min : null;
}

/** The cards are not exclusive: "Chegaram" keeps everyone who entered (also after leaving), so at the end it equals "Saíram";
 * "Atrasados" holds who is still missing after the tolerance and who entered late. */
export function boardMatches(r: BoardRow, s: BoardStatus): boolean {
  if (s === "chegou") return !!r.checked_in_at || r.status === "chegou" || r.status === "saiu";
  if (s === "na_porta") return r.status === "na_porta";
  if (s === "saiu") return !!r.checked_out_at || r.status === "saiu";
  if (s === "atrasado") return r.status === "atrasado" || arrivedLateBy(r) !== null;
  return r.status === "a_caminho";
}

export function boardCounts(rows: BoardRow[]): Record<BoardStatus, number> & { inside: number; missingLate: number; arrivedLate: number } {
  const c = { na_porta: 0, chegou: 0, a_caminho: 0, atrasado: 0, saiu: 0, inside: 0, missingLate: 0, arrivedLate: 0 };
  for (const r of rows) {
    for (const s of BOARD_ORDER) if (boardMatches(r, s)) c[s] += 1;
    if (r.status === "atrasado") c.missingLate += 1;
    if (arrivedLateBy(r) !== null) c.arrivedLate += 1;
  }
  c.inside = c.chegou - c.saiu;
  return c;
}

/** Small line under each card. */
export function boardHint(s: BoardStatus, c: ReturnType<typeof boardCounts>): string | null {
  if (s === "chegou") return c.chegou ? (c.inside ? `${c.inside} no evento agora` : "todos já saíram") : null;
  if (s === "na_porta" && c.na_porta) return "chegaram, falta a portaria validar";
  if (s === "atrasado" && c.atrasado) return [c.missingLate ? `${c.missingLate} sem chegar` : null, c.arrivedLate ? `${c.arrivedLate} chegaram atrasados` : null].filter(Boolean).join(" · ");
  if (s === "saiu" && c.chegou) return c.inside ? `faltam ${c.inside} sair` : "todos que entraram saíram";
  return null;
}

/** Column "Onde": "Celular · 45 m", "QR" or "Portaria · CNH conferida". */
export function whereLabel(r: { in_method: string | null; in_distance_m: number | null; in_document: string | null }) {
  if (r.in_method === "celular") return r.in_distance_m == null ? "Celular" : `Celular · ${fmtMeters(r.in_distance_m)}`;
  if (r.in_method === "qr") return "QR";
  if (r.in_method === "codigo") return "Código";
  if (r.in_method === "rosto") return "Rosto";
  if (r.in_method === "portaria") return r.in_document ? `Portaria · ${r.in_document} ${r.in_document === "RG" ? "conferido" : "conferida"}` : "Portaria";
  return "—";
}
