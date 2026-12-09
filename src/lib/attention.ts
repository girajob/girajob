import { brl } from "@/lib/format";

/** One line of company_attention. */
export type AttentionRow = { key: string; total: number; jobs: number; job_id: string | null; amount: number | null };
export type AttentionTone = "urgent" | "todo" | "info";
export type AttentionLink =
  | { to: "/contratante/vagas/$id"; params: { id: string } }
  | { to: "/contratante/vagas/$id/checkin"; params: { id: string } }
  | { to: "/contratante/vagas" | "/contratante/pagamentos" | "/contratante/financeiro" | "/contratante/ocorrencias" };

const n = (v: number, one: string, many: string) => `${v} ${v === 1 ? one : many}`;
const inJobs = (r: AttentionRow) => (r.jobs > 1 ? ` em ${r.jobs} eventos` : "");

type Spec = { order: number; tone: AttentionTone; title: (r: AttentionRow) => string; action: string; link: (r: AttentionRow) => AttentionLink };
const one = (r: AttentionRow) => r.jobs === 1 && !!r.job_id;
const jobOr = (r: AttentionRow, fallback: AttentionLink): AttentionLink => (one(r) ? { to: "/contratante/vagas/$id", params: { id: r.job_id! } } : fallback);

const SPECS: Record<string, Spec> = {
  atrasados: { order: 1, tone: "urgent", action: "Ver check-in",
    title: (r) => `${n(r.total, "pessoa confirmada ainda não entrou", "pessoas confirmadas ainda não entraram")}${inJobs(r)}`,
    link: (r) => (one(r) ? { to: "/contratante/vagas/$id/checkin", params: { id: r.job_id! } } : { to: "/contratante/vagas" }) },
  nao_recebi: { order: 2, tone: "urgent", action: "Responder",
    title: (r) => `${n(r.total, "pessoa diz", "pessoas dizem")} que não ${r.total === 1 ? "recebeu" : "receberam"} o pagamento`,
    link: () => ({ to: "/contratante/pagamentos" }) },
  ocorrencias: { order: 3, tone: "urgent", action: "Responder",
    title: (r) => `${n(r.total, "ocorrência aberta", "ocorrências abertas")} contra a empresa esperando sua resposta`,
    link: () => ({ to: "/contratante/ocorrencias" }) },
  sem_confirmar: { order: 4, tone: "todo", action: "Pedir confirmação",
    title: (r) => `${n(r.total, "contratado ainda não confirmou", "contratados ainda não confirmaram")} presença para as próximas 48 h${inJobs(r)}`,
    link: (r) => jobOr(r, { to: "/contratante/vagas" }) },
  vagas_sobrando: { order: 5, tone: "todo", action: "Ver vaga",
    title: (r) => `${n(Number(r.amount ?? 0), "posição ainda aberta", "posições ainda abertas")} em ${n(r.total, "evento", "eventos")} dos próximos 3 dias`,
    link: (r) => jobOr(r, { to: "/contratante/vagas" }) },
  candidatos_novos: { order: 6, tone: "todo", action: "Analisar",
    title: (r) => `${n(r.total, "candidato novo", "candidatos novos")} para analisar${inJobs(r)}`,
    link: (r) => jobOr(r, { to: "/contratante/vagas" }) },
  a_pagar: { order: 7, tone: "todo", action: "Pagar",
    title: (r) => `${n(r.total, "pessoa", "pessoas")} de eventos encerrados sem pagamento marcado${r.amount ? ` · ${brl(r.amount)}` : ""}`,
    link: () => ({ to: "/contratante/pagamentos" }) },
  cobranca_girajob: { order: 8, tone: "todo", action: "Pagar",
    title: (r) => `${n(r.total, "cobrança da GiraJob", "cobranças da GiraJob")} para pagar${r.amount ? ` · ${brl(r.amount)}` : ""}`,
    link: () => ({ to: "/contratante/financeiro" }) },
  deposito_girajob: { order: 8, tone: "todo", action: "Ver como pagar",
    title: (r) => `${n(r.total, "depósito", "depósitos")} para a GiraJob pagar a equipe${r.amount ? ` · ${brl(r.amount)}` : ""}`,
    link: () => ({ to: "/contratante/financeiro" }) },
  recusadas: { order: 9, tone: "todo", action: "Ver motivo",
    title: (r) => `${n(r.total, "vaga não foi aprovada", "vagas não foram aprovadas")}: ajuste e envie de novo`,
    link: (r) => jobOr(r, { to: "/contratante/vagas" }) },
  em_analise: { order: 10, tone: "info", action: "Ver",
    title: (r) => `${n(r.total, "vaga em análise", "vagas em análise")} pela GiraJob (até 12 h)`,
    link: (r) => jobOr(r, { to: "/contratante/vagas" }) },
};

/** Known items, most urgent first, with their text and where to go. */
export function attentionItems(rows: AttentionRow[]) {
  return rows
    .map((r) => ({ r: { ...r, total: Number(r.total), jobs: Number(r.jobs), amount: r.amount == null ? null : Number(r.amount) }, s: SPECS[r.key] }))
    .filter((x): x is { r: AttentionRow; s: Spec } => !!x.s && x.r.total > 0)
    .sort((a, b) => a.s.order - b.s.order)
    .map(({ r, s }) => ({ key: r.key, tone: s.tone, title: s.title(r), action: s.action, link: s.link(r) }));
}
