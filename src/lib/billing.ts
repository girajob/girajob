import { brl, fmtDate } from "@/lib/format";

/** Company plan status as company_plan_status returns it, and the texts shown about it. Pure, tested. */
export type OpenCharge = { id: string; kind: string; description: string | null; amount: number; due_date: string | null; reported_at: string | null; reference: string };
export type Unit = "eventos" | "contratacoes";
export type PlanOption = { id: string; name: string; kind: string; price: number; events: number | null; extra_price: number | null; min_months: number; description: string | null; unit?: Unit | string };
export type PlanStatus = {
  plan_id: string | null; plan_name: string; kind: "mensal" | "avulsa" | "cortesia" | "nenhum"; price: number; events: number | null;
  extra_price: number | null; due_day: number | null; period_start: string | null; period_end: string | null; used: number; credits: number;
  locked_until: string | null; billing_blocked: boolean; avulsa_price: number | null; pix_key: string | null; open: OpenCharge[]; plans: PlanOption[];
  /** "contratacoes": the plan counts people who entered (0162); "eventos": events published. */
  unit?: Unit | string;
};

export const CHARGE_LABEL: Record<string, string> = {
  plano_mensal: "Mensalidade", vaga_avulsa: "Publicações avulsas", excedente: "Publicação extra", deposito: "Depósito para a GiraJob pagar a equipe", taxa: "Taxa GiraJob", pacote_pessoas: "Pacote de pessoas", pessoas_extras: "Pessoas além do saldo",
};

const n = (v: unknown) => Number(v ?? 0) || 0;

/** Label of a charge: an 'excedente' of a plan by people ("3 pessoas além do plano · Show") is "Pessoas além do plano", not "Publicação extra". */
export function chargeLabel(kind: string, description?: string | null): string | undefined {
  if (kind === "excedente" && /pessoas? além do plano/i.test(description ?? "")) return "Pessoas além do plano";
  return CHARGE_LABEL[kind];
}

/** What publishing the next event means for this company. */
export function nextEventNote(s: PlanStatus): { ok: boolean; text: string } {
  if (s.kind === "cortesia") return { ok: true, text: "Seu plano é cortesia: publicar não tem custo." };
  if (s.kind === "mensal" && s.unit === "contratacoes") {
    const inc = n(s.events), used = n(s.used);
    const extra = s.extra_price ? ` Cada pessoa além disso custa ${brl(n(s.extra_price))}, cobrada no fim de cada evento (vence em 5 dias).` : "";
    if (inc === 0) return { ok: true, text: `Publicar não tem custo: você paga ${brl(n(s.extra_price))} por pessoa que entrar no evento.` };
    return { ok: true, text: `Publicar não tem custo: você paga por quem entrar. Já entraram ${used} de ${inc} pessoas do plano até ${fmtDate(s.period_end!)}.${extra}` };
  }
  if (s.kind === "mensal") {
    const left = n(s.events) - n(s.used);
    if (left > 0) return { ok: true, text: `Este evento usa 1 das ${n(s.events)} vagas do seu plano (sobram ${left} até ${fmtDate(s.period_end!)}, contando esta).` };
    return { ok: true, text: `Você já usou as ${n(s.events)} vagas do plano neste mês. Este evento entra como extra: ${brl(n(s.extra_price))} na próxima cobrança.` };
  }
  if (n(s.credits) > 0) return { ok: true, text: `Este evento usa 1 vaga avulsa (você tem ${n(s.credits)}).` };
  return { ok: false, text: s.avulsa_price ? `Para publicar, compre uma vaga avulsa (${brl(n(s.avulsa_price))}) ou escolha um plano em Financeiro.` : "Para publicar, escolha um plano em Financeiro ou fale com a GiraJob." };
}

export function planSummary(p: { kind: string; price: number; events: number | null; extra_price: number | null; unit?: string | null | undefined }) {
  if (p.kind === "cortesia") return "Sem cobrança";
  if (p.kind === "mensal" && p.unit === "contratacoes") {
    if (n(p.events) === 0) return `Sem mensalidade · ${brl(n(p.extra_price))} por pessoa que entrar`;
    return `${brl(n(p.price))}/mês · até ${n(p.events).toLocaleString("pt-BR")} ${n(p.events) === 1 ? "pessoa" : "pessoas"} por mês${p.extra_price ? ` · extra ${brl(n(p.extra_price))} por pessoa` : ""}`;
  }
  if (p.kind === "mensal") return `${brl(n(p.price))}/mês · ${n(p.events)} ${n(p.events) === 1 ? "evento" : "eventos"} por mês${p.extra_price ? ` · extra ${brl(n(p.extra_price))}` : ""}`;
  if (p.kind === "avulsa") return `${brl(n(p.price))} por evento`;
  return "Sem plano";
}

/** "Pode descer de plano a partir de 09/03" while the minimum period runs. */
export function lockNote(lockedUntil: string | null, now = new Date()) {
  if (!lockedUntil || new Date(lockedUntil) <= now) return null;
  return `Fidelidade até ${fmtDate(lockedUntil)}: até lá você pode subir de plano, mas não descer.`;
}

/** Price per person inside the plan (monthly fee ÷ people included); null when nothing is included. */
export function perPerson(p: { price: number; events: number | null }) {
  return n(p.events) > 0 ? Math.round((n(p.price) / n(p.events)) * 100) / 100 : null;
}

/** Charge description without the kind repeated, in today's words: "Evento além do plano: Feira" → "Feira"; "5 vagas avulsas" → "5 publicações avulsas". */
export function chargeText(description: string | null | undefined): string | null {
  if (!description) return null;
  return description
    .replace(/^Evento além do plano:\s*/i, "")
    .replace(/\b(\d+) vagas avulsas\b/i, "$1 publicações avulsas")
    .replace(/\b1 vaga avulsa\b/i, "1 publicação avulsa");
}
