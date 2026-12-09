/** Review of a company's job by GiraJob before it goes live (jobs.approval). */
export type ApprovalJob = { status: string; approval?: string | null; submitted_at?: string | null; approval_note?: string | null };

export const REVIEW_HOURS = 12;

export const inReview = (j: ApprovalJob) => j.status === "draft" && j.approval === "pendente" && !!j.submitted_at;
export const rejected = (j: ApprovalJob) => j.status === "draft" && j.approval === "recusada";

/** Status pill for the company: "Em análise" and "Recusada" instead of "Rascunho". */
export function jobPill(j: ApprovalJob): { status: string; label?: string } {
  if (inReview(j)) return { status: "paused", label: "Em análise" };
  if (rejected(j)) return { status: "blocked", label: "Recusada" };
  return { status: j.status };
}

/** Admin queue flags: event in less than 24 h, or waiting longer than the promised 12 h. */
export function reviewFlags(startsAt: string, submittedAt: string, now = new Date()) {
  const urgent = new Date(startsAt).getTime() - now.getTime() < 24 * 3600_000;
  const waitedH = Math.floor((now.getTime() - new Date(submittedAt).getTime()) / 3600_000);
  return { urgent, late: waitedH >= REVIEW_HOURS, waited: waitedH < 1 ? "há menos de 1 h" : `há ${waitedH} h` };
}
