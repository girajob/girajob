/** Optional tools of the company job page. In simple mode the ones an event does not use stay folded under "Mais recursos". */
export type ExtraKey = "training" | "kit" | "register";

export const EXTRAS: { key: ExtraKey; label: string; hint: string }[] = [
  { key: "training", label: "Treinamento", hint: "PDF, vídeo ou link para a equipe ler antes do evento; você vê quem abriu." },
  { key: "kit", label: "Kit de entrega", hint: "Uniforme, maquininha, troco: a portaria entrega e recebe de volta." },
  { key: "register", label: "Fechamento de caixa", hint: "Quem vende presta contas na saída e a comissão sai sozinha." },
];

export function extrasSplit(used: Record<ExtraKey, boolean>) {
  return { inUse: EXTRAS.filter((e) => used[e.key]), more: EXTRAS.filter((e) => !used[e.key]) };
}
