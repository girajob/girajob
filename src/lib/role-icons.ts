/** Which picture goes with a job function, from its name (accents and case don't matter). Pure, tested. */
export type RoleIconKey =
  | "garcom" | "caixa" | "seguranca" | "bar" | "cozinha" | "limpeza" | "recepcao" | "manobrista" | "promotor"
  | "montagem" | "som" | "saude" | "foto" | "cafe" | "bilheteria" | "outro";

const RULES: [RoleIconKey, RegExp][] = [
  ["seguranca", /segur|vigia|vigilan|porteir|controlador de acesso|apoio de acesso/],
  ["caixa", /caixa|operador de pdv|tesour|cobran/],
  ["bar", /bartender|barm|drink|coquetel|bar\b/],
  ["cafe", /barista|cafe|copeir/],
  ["cozinha", /cozinh|chef|churrasq|pizza|confeit|salgad/],
  ["garcom", /garc|garçon|cumim|commis|maitre|atendente de mesa|servic de mesa/],
  ["limpeza", /limpez|faxin|servicos gerais|zelad|camare/],
  ["recepcao", /recep|hostess|host|credenc|atendente/],
  ["manobrista", /manobr|valet|estacion|motorist/],
  ["promotor", /promot|panflet|divulg|modelo/],
  ["montagem", /montag|carreg|ajudante|estoqu|logist|roadie/],
  ["som", /\bdj\b|som\b|tecnico de|iluminac|audio|video/],
  ["saude", /brigad|socorr|enferm|bombeir/],
  ["foto", /fotog|filmag|cinegraf/],
  ["bilheteria", /bilhet|ingress|ticket/],
];

export function roleIconKey(name: string | null | undefined): RoleIconKey {
  const n = (name ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
  for (const [key, re] of RULES) if (re.test(n)) return key;
  return "outro";
}
