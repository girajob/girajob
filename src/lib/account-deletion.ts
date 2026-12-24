/** Reasons offered on "Excluir minha conta" (0260), in the order shown. Codes are checked in the database. */
export const DELETE_REASONS = [
  { code: "sem_vagas_cidade", label: "Não encontrei vagas na minha cidade" },
  { code: "nao_chamado", label: "Me candidatei e não fui chamado" },
  { code: "valores", label: "Os valores pagos não compensam" },
  { code: "problema_empresa", label: "Tive problema com uma empresa ou um pagamento" },
  { code: "dificil_usar", label: "O app é difícil de usar" },
  { code: "outra_conta", label: "Estou usando outra conta" },
  { code: "so_conhecer", label: "Só queria conhecer" },
  { code: "outro", label: "Outro motivo" },
] as const;
export type DeleteReason = (typeof DELETE_REASONS)[number]["code"];

const LABEL: Record<string, string> = {
  ...Object.fromEntries(DELETE_REASONS.map((r) => [r.code, r.label])),
  texto: "Só escreveu (sem escolher motivo)",
  sem_motivo: "Não informou",
};
export const reasonLabel = (code: string | null | undefined) => LABEL[code ?? "sem_motivo"] ?? "Outro motivo";

export type DeletionReport = {
  total: number; previous: number; all_time: number; with_reason: number;
  by_reason: { code: string; n: number }[];
  by_city: { city: string; n: number }[];
  profile: { never_applied: number; applied_not_hired: number; hired_not_worked: number; worked: number; pending: number; approved: number; contractors: number; unknown: number };
  tenure: { d7: number; d30: number; d90: number; more: number };
  recent: { at: string; code: string | null; text: string | null; city: string | null; days: number | null; worked: number | null }[];
};

export const share = (n: number, total: number) => (total > 0 ? Math.round((n / total) * 100) : 0);

/** One sentence that says where to act, from the profile of who left. */
export function deletionConclusion(r: DeletionReport): string | null {
  const known = r.total - r.profile.unknown;
  if (known < 3) return null;
  const notHired = r.profile.never_applied + r.profile.applied_not_hired;
  if (share(notHired, known) >= 50) {
    const city = r.by_city.find((c) => c.city !== "Sem cidade");
    return `${share(notHired, known)}% saíram sem nunca terem sido contratados${city ? `, a maior parte de ${city.city}` : ""}: falta vaga onde essas pessoas estão.`;
  }
  if (share(r.profile.worked, known) >= 50) return `${share(r.profile.worked, known)}% saíram depois de trabalhar: vale olhar pagamentos e a experiência nos eventos.`;
  if (share(r.profile.pending, known) >= 50) return `${share(r.profile.pending, known)}% saíram com o cadastro ainda pendente: vale aprovar mais rápido.`;
  return null;
}
