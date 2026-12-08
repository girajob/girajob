// Pure rules for "Ampliar vagas" (adding spots to a role of a live event), shared by the dialog and tests.

export const EXTRA_MIN = 1;
export const EXTRA_MAX = 50;

/** Keeps the number of extra spots a whole number between 1 and 50. */
export function clampExtra(value: number) {
  if (!Number.isFinite(value)) return EXTRA_MIN;
  return Math.min(EXTRA_MAX, Math.max(EXTRA_MIN, Math.round(value)));
}

/** New total of the role and the estimated extra cost (extra spots × the role's daily rate). */
export function expansionPreview(role: { positions: number; pay_amount: number | string }, extra: number) {
  const more = clampExtra(extra);
  return { extra: more, newTotal: role.positions + more, extraCost: more * Number(role.pay_amount) };
}

/** Only live events that have not started can grow. */
export function canExpand(job: { status: string; starts_at: string }, now: Date = new Date()) {
  return (job.status === "published" || job.status === "filled") && new Date(job.starts_at).getTime() > now.getTime();
}

export type ExpandResult = { called: number; notified: number; referrals: number; open: number; positions: number };

export function parseExpandResult(data: unknown): ExpandResult {
  const o = (data && typeof data === "object" ? data : {}) as Record<string, unknown>;
  const n = (k: string) => Number(o[k] ?? 0) || 0;
  return { called: n("called"), notified: n("notified"), referrals: n("referrals"), open: n("open"), positions: n("positions") };
}

/** "Pronto: 2 chamados da reserva e 38 profissionais avisados." */
export function expandDoneMessage(r: Pick<ExpandResult, "called" | "notified">) {
  const called = `${r.called} ${r.called === 1 ? "chamado" : "chamados"} da reserva`;
  const notified = `${r.notified} ${r.notified === 1 ? "profissional avisado" : "profissionais avisados"}`;
  return `Pronto: ${called} e ${notified}.`;
}
