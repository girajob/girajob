import { fmtDate, fmtTime } from "@/lib/format";

/** Stage of one person in a job, as job_pipeline returns it. */
export type Stage =
  | "candidatou" | "aprovado" | "contratado" | "aguardando_confirmacao" | "confirmado" | "entrou" | "saiu" | "pago"
  | "recusado" | "desistiu" | "cancelado" | "faltou";

export type PipelineRow = {
  application_id: string; booking_id: string | null; professional_id: string; full_name: string | null;
  avatar_url: string | null; role_label: string | null; stage: string; applied_at: string; starts_at: string;
  confirm_deadline: string | null; confirmed_at: string | null; reminded_at: string | null;
  checked_in_at: string | null; checked_out_at: string | null; paid_at: string | null; cancel_reason: string | null;
  /** From job_exit_outcomes when the person left before the end (0126); unpaid ones never "falta pagar". */
  exit_outcome?: string | null;
  /** From job_cancel_info (0177): when a hire was cancelled and whether it was under 24 h before the start. */
  cancelled_at?: string | null;
  late_cancellation?: boolean | null;
};

/** The worker gave up after being hired (not the company, not a role change inside the same event). */
export const isDropout = (r: PipelineRow) =>
  r.stage === "cancelado" && (r.cancel_reason == null || ["desistiu", "recusou", "sem_resposta", "nao_pode_chamado"].includes(r.cancel_reason));

export type Tone = "ok" | "wait" | "alert" | "off";

/** Funnel steps, in order; each counts everyone who reached at least that step. */
export const FUNNEL: { id: string; label: string; stages: Stage[] }[] = [
  { id: "candidatos", label: "Candidatos", stages: ["candidatou", "aprovado", "contratado", "aguardando_confirmacao", "confirmado", "entrou", "saiu", "pago", "recusado", "faltou", "cancelado"] },
  { id: "contratados", label: "Contratados", stages: ["contratado", "aguardando_confirmacao", "confirmado", "entrou", "saiu", "pago", "faltou"] },
  { id: "confirmados", label: "Confirmaram", stages: ["confirmado", "entrou", "saiu", "pago"] },
  { id: "entraram", label: "Entraram", stages: ["entrou", "saiu", "pago"] },
  { id: "sairam", label: "Saíram", stages: ["saiu", "pago"] },
  { id: "pagos", label: "Pagos", stages: ["pago"] },
];

/** Stages of people who were hired (the "Equipe contratada" block). */
export const HIRED_STAGES: string[] = ["contratado", "aguardando_confirmacao", "confirmado", "entrou", "saiu", "pago", "faltou"];

/** Filters of the list: one per current stage group. */
export const FILTERS: { id: string; label: string; stages: Stage[] | null; match?: (r: PipelineRow) => boolean }[] = [
  { id: "todos", label: "Todos", stages: null },
  { id: "analise", label: "Para analisar", stages: ["candidatou", "aprovado"] },
  { id: "sem_confirmar", label: "Sem confirmar", stages: ["contratado", "aguardando_confirmacao"] },
  { id: "confirmado", label: "Confirmados", stages: ["confirmado"] },
  { id: "entrou", label: "No evento", stages: ["entrou"] },
  { id: "saiu", label: "Saíram", stages: ["saiu"] },
  { id: "pago", label: "Pagos", stages: ["pago"] },
  { id: "desistiram", label: "Desistiram", stages: ["cancelado"], match: isDropout },
  { id: "fora", label: "Fora", stages: ["recusado", "desistiu", "cancelado", "faltou"] },
];

export const LATE_AFTER_MIN = 15;
export const REMIND_EVERY_H = 2;

const OUT_STAGES = ["recusado", "desistiu", "cancelado", "faltou"];

/**
 * One line per person: the same worker may apply, give up and apply again to one job (each try is a row of job_pipeline).
 * Keeps the current try (the newest one still active, else the newest) and summarizes the earlier ones in history,
 * e.g. ["Desistiu da vaga 1×", "Recusou a presença 1×"].
 */
export function onePerPerson<T extends PipelineRow>(rows: T[], now = new Date()): (T & { history: string[] })[] {
  const byPro = new Map<string, T[]>();
  for (const r of rows) byPro.set(r.professional_id, [...(byPro.get(r.professional_id) ?? []), r]);
  const out: (T & { history: string[] })[] = [];
  for (const tries of byPro.values()) {
    const newest = [...tries].sort((a, b) => b.applied_at.localeCompare(a.applied_at));
    const current = newest.find((r) => !OUT_STAGES.includes(r.stage)) ?? newest[0]!;
    const counts = new Map<string, number>();
    for (const r of newest) if (r !== current) { const t = pendency(r, now).text; counts.set(t, (counts.get(t) ?? 0) + 1); }
    out.push({ ...current, history: [...counts].map(([t, n]) => (n > 1 ? `${t} ${n}×` : t)) });
  }
  return out.sort((a, b) => a.applied_at.localeCompare(b.applied_at));
}

export function funnelCounts(rows: PipelineRow[]) {
  return FUNNEL.map((f) => ({ ...f, count: rows.filter((r) => (f.stages as string[]).includes(r.stage)).length }));
}

export function filterRows<T extends PipelineRow>(rows: T[], filter: string): T[] {
  const f = FILTERS.find((x) => x.id === filter);
  if (!f?.stages) return rows.filter((r) => r.stage !== "desistiu");
  return rows.filter((r) => (f.stages as string[]).includes(r.stage) && (!f.match || f.match(r)));
}

export function filterCount(rows: PipelineRow[], filter: string) {
  return filterRows(rows, filter).length;
}

/** True when this person can get a manual "confirme sua presença" now. */
export function canRemind(r: PipelineRow, now = new Date()) {
  if (r.stage !== "aguardando_confirmacao" || !r.booking_id) return false;
  if (new Date(r.starts_at) <= now) return false;
  return !r.reminded_at || now.getTime() - new Date(r.reminded_at).getTime() >= REMIND_EVERY_H * 3600_000;
}

const at = (d: string) => `${fmtDate(d)} às ${fmtTime(d)}`;

/** What this person is at and what is still missing, in plain words. */
export function pendency(r: PipelineRow, now = new Date()): { text: string; tone: Tone } {
  switch (r.stage as Stage) {
    case "candidatou": return { text: "Candidatou-se, aguardando sua análise", tone: "wait" };
    case "aprovado": return { text: "Aprovado, falta confirmar a contratação", tone: "wait" };
    case "contratado": return { text: "Contratado", tone: "ok" };
    case "aguardando_confirmacao": {
      const parts = ["Contratado, ainda não confirmou presença"];
      parts.push(r.confirm_deadline ? `prazo até ${at(r.confirm_deadline)}` : `o sistema pede a confirmação em ${at(new Date(new Date(r.starts_at).getTime() - 24 * 3_600_000).toISOString())}`);
      if (r.reminded_at) parts.push(`lembrete enviado ${at(r.reminded_at)}`);
      return { text: parts.join(" · "), tone: r.confirm_deadline ? "alert" : "wait" };
    }
    case "confirmado": {
      const late = Math.floor((now.getTime() - new Date(r.starts_at).getTime()) / 60_000);
      if (late >= LATE_AFTER_MIN) return { text: `Confirmou, mas ainda não entrou · atrasado ${late >= 120 ? `${Math.floor(late / 60)} h` : `${late} min`}`, tone: "alert" };
      return { text: "Confirmou presença, aguardando check-in", tone: "ok" };
    }
    case "entrou": return { text: r.checked_in_at ? `Entrou às ${fmtTime(r.checked_in_at)}` : "No evento", tone: "ok" };
    case "saiu": {
      const left = r.checked_out_at ? `Saiu às ${fmtTime(r.checked_out_at)}` : "Trabalho concluído";
      if (r.exit_outcome === "liberado_sem_pagamento" || r.exit_outcome === "dispensado_sem_pagamento") return { text: `${left} · sem pagamento`, tone: "off" };
      return { text: `${left} · falta pagar`, tone: "wait" };
    }
    case "pago": return { text: r.paid_at ? `Pago em ${fmtDate(r.paid_at)}` : "Pago", tone: "ok" };
    case "recusado": return { text: "Candidatura recusada", tone: "off" };
    case "desistiu": return { text: "Retirou a candidatura", tone: "off" };
    case "faltou": return { text: "Não compareceu", tone: "alert" };
    case "cancelado": {
      const when = r.cancelled_at ? `${new Date(r.cancelled_at).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit", timeZone: "America/Sao_Paulo" })} às ${fmtTime(r.cancelled_at)}` : null;
      switch (r.cancel_reason) {
        case "trocou_cargo": return { text: `Trocou de cargo neste evento (saiu de ${r.role_label ?? "outro cargo"})`, tone: "off" };
        case "sem_resposta": return { text: "Perdeu a vaga por não confirmar a tempo", tone: "off" };
        case "dispensado": return { text: "Dispensado pela empresa", tone: "off" };
        case "evento_cancelado": return { text: "Evento cancelado pela empresa", tone: "off" };
        case "nao_pode_chamado": return { text: "Não pôde atender ao chamado", tone: "off" };
        default: {
          const what = r.cancel_reason === "recusou" ? "Avisou que não vai" : "Desistiu";
          if (r.late_cancellation) return { text: `${what} em cima da hora${when ? ` · ${when}` : ""}`, tone: "alert" };
          return { text: when ? `${what} · ${when}` : r.cancel_reason === "recusou" ? "Recusou a presença" : "Desistiu da vaga", tone: "wait" };
        }
      }
    }
    default: return { text: r.stage, tone: "off" };
  }
}

export function remindResult(sent: number, recent: number) {
  if (!sent && !recent) return "Ninguém para lembrar: todos já confirmaram. Quem é contratado a menos de 12 h do início já conta como confirmado. Para avisar a equipe, use Mensagem para a equipe.";
  const a = sent ? `Pedido enviado para ${sent} ${sent === 1 ? "pessoa" : "pessoas"}.` : "";
  const b = recent ? ` ${recent} já ${recent === 1 ? "recebeu" : "receberam"} um lembrete há menos de ${REMIND_EVERY_H} horas.` : "";
  return (a + b).trim();
}

/** Hired people the company can still dismiss: not in the event yet. */
export const canDismiss = (r: PipelineRow) => !!r.booking_id && (r.stage === "aguardando_confirmacao" || r.stage === "confirmado" || r.stage === "contratado");
