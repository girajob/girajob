// Pagamento das equipes (0158): how a finished event stands for GiraJob. 7+ days with someone unpaid is late.
export const PAY_LATE_DAYS = 7;
export type FollowupState = "nao_recebi" | "atrasado" | "aberto" | "quitado";

export function followupState(r: {
  to_pay: number;
  days_after: number;
  not_received: number;
}): FollowupState {
  if (r.not_received > 0) return "nao_recebi";
  if (r.to_pay > 0) return r.days_after >= PAY_LATE_DAYS ? "atrasado" : "aberto";
  return "quitado";
}

export const FOLLOWUP_LABEL: Record<FollowupState, string> = {
  nao_recebi: "Alguém disse “Não recebi”",
  atrasado: "Atrasado",
  aberto: "Em aberto",
  quitado: "Tudo pago",
};

const METHOD: Record<string, string> = {
  pix: "Pix",
  dinheiro: "dinheiro",
  outro: "outro meio",
  girajob: "pela GiraJob",
};

/** "2 por Pix · 1 em dinheiro". */
export function methodsText(methods: Record<string, number> | null | undefined): string {
  const parts = Object.entries(methods ?? {})
    .filter(([, n]) => n > 0)
    .sort((a, b) => b[1] - a[1])
    .map(([k, n]) =>
      `${n} ${k === "dinheiro" ? "em" : k === "girajob" ? "" : "por"} ${METHOD[k] ?? k}`.replace(
        /\s+/g,
        " ",
      ),
    );
  return parts.join(" · ");
}

export const methodLabel = (m: string | null | undefined) => (m ? (METHOD[m] ?? m) : "");

/** "há 8 dias", "ontem", "hoje". */
export function daysAfterText(days: number): string {
  if (days <= 0) return "terminou hoje";
  if (days === 1) return "terminou ontem";
  return `terminou há ${days} dias`;
}
