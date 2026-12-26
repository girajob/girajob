/**
 * Datas comemorativas: o Início do profissional e o Painel da empresa mudam sozinhos no período de cada data
 * (horário de Brasília) e voltam ao normal depois. Sem banco: a lista fica aqui.
 */
export type SeasonDecor = "neve" | "fogos" | "confete" | "bandeirinhas" | "estrelas";
export type Season = {
  key: string; title: string; decor: SeasonDecor;
  /** inclusive day range "MM-DD"; a range that passes 31/12 wraps to January */
  from: string; to: string;
  /** only in these years (dates that move, like Carnaval) */
  years?: number[];
  pro: string; company: string;
};

export const SEASONS: Season[] = [
  { key: "natal", title: "Feliz Natal!", decor: "neve", from: "12-24", to: "12-25",
    pro: "Obrigado por fazer parte do GiraJob. Que seu Natal seja de paz e alegria.",
    company: "Obrigado por contar com o GiraJob nos seus eventos. Um Natal de paz e alegria para toda a sua equipe." },
  { key: "reveillon", title: "Feliz Ano Novo!", decor: "fogos", from: "12-30", to: "01-01",
    pro: "Que o novo ano traga muitos eventos e oportunidades para você.",
    company: "Que o novo ano seja de casa cheia e equipes completas em todos os seus eventos." },
  { key: "carnaval", title: "Bom Carnaval!", decor: "confete", from: "02-06", to: "02-10", years: [2027],
    pro: "Temporada de festas: confira as vagas da sua cidade e garanta seus dias de trabalho.",
    company: "Temporada de festas: publique suas vagas com antecedência e monte sua equipe com tranquilidade." },
  { key: "carnaval", title: "Bom Carnaval!", decor: "confete", from: "02-26", to: "03-01", years: [2028],
    pro: "Temporada de festas: confira as vagas da sua cidade e garanta seus dias de trabalho.",
    company: "Temporada de festas: publique suas vagas com antecedência e monte sua equipe com tranquilidade." },
  { key: "trabalhador", title: "Feliz Dia do Trabalhador!", decor: "estrelas", from: "05-01", to: "05-01",
    pro: "Uma homenagem a quem faz cada evento acontecer. Obrigado pelo seu trabalho.",
    company: "Uma homenagem a todos que fazem os eventos acontecerem. Que tal agradecer a sua equipe hoje?" },
  { key: "saojoao", title: "Bom São João!", decor: "bandeirinhas", from: "06-23", to: "06-24",
    pro: "Temporada de festas juninas: confira as vagas da sua cidade.",
    company: "Temporada de festas juninas: publique suas vagas e monte sua equipe com antecedência." },
  { key: "garcom", title: "Feliz Dia do Garçom!", decor: "estrelas", from: "08-11", to: "08-11",
    pro: "Obrigado a quem faz o atendimento acontecer em cada evento.",
    company: "Hoje é Dia do Garçom: uma boa oportunidade para agradecer a sua equipe." },
];

const TZ = "America/Sao_Paulo";
function localDay(now: Date) {
  const [y, m, d] = now.toLocaleDateString("en-CA", { timeZone: TZ }).split("-");
  return { year: Number(y), md: `${m}-${d}` };
}

/** The season in effect now (Brasília time), with the year it belongs to (Réveillon on 01/01 belongs to the year before). */
export function currentSeason(now = new Date(), list = SEASONS): (Season & { year: number }) | null {
  const { year, md } = localDay(now);
  for (const s of list) {
    const wraps = s.from > s.to;
    const inRange = wraps ? md >= s.from || md <= s.to : md >= s.from && md <= s.to;
    if (!inRange) continue;
    const seasonYear = wraps && md <= s.to ? year - 1 : year;
    if (s.years && !s.years.includes(year)) continue;
    return { ...s, year: seasonYear };
  }
  return null;
}

export const seasonDismissKey = (s: { key: string; year: number }) => `gj-season-${s.key}-${s.year}`;
