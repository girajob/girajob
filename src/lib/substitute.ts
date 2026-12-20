/** "Chamar substituto" opens this many hours before the start (mirrors call_substitutes) and closes at the end. */
export const SUBSTITUTE_OPENS_HOURS = 3;

export function canCallSubstitute(startsAt: string, endsAt: string, now = Date.now()) {
  return now >= new Date(startsAt).getTime() - SUBSTITUTE_OPENS_HOURS * 3600_000 && now < new Date(endsAt).getTime() - 30 * 60_000;
}

/** Default "chegar até": one hour from now, rounded up to the next 15 minutes, never later than 30 min before the end. */
export function defaultArriveBy(endsAt: string, now = Date.now()) {
  const q = 15 * 60_000;
  const t = Math.ceil((now + 3600_000) / q) * q;
  return new Date(Math.min(t, new Date(endsAt).getTime() - 30 * 60_000));
}

export const SOURCE_LABEL: Record<string, string> = {
  perdeu_confirmacao: "Perdeu a vaga por não confirmar",
  reserva: "Na reserva deste evento",
  candidatou: "Candidatou-se a este evento",
  favorito: "Favorito",
  equipe: "Sua equipe",
  ja_trabalhou: "Já trabalhou com você",
};

export function answerText(answer: string | null) {
  if (answer === "aceitou") return "Você aceitou: a vaga é sua e já está confirmada na sua agenda.";
  if (answer === "tarde") return "Outra pessoa aceitou antes. Obrigado pela atenção!";
  if (answer === "recusou") return "Você disse que não pode desta vez.";
  if (answer === "nao_pode") return "Você avisou que não pode ir. A empresa já foi avisada, sem problema para você.";
  if (answer === "contratado_direto") return "Você estava na reserva e a empresa já contratou você. Se não puder ir, avise agora.";
  return null;
}
