export type CandidateFilter = "all" | "new" | "reliable";

export function rolesForProfile<T extends { category_id: string | null }>(roles: T[], categories: string[]) {
  return {
    recommended: roles.filter((role) => role.category_id !== null && categories.includes(role.category_id)),
    others: roles.filter((role) => role.category_id === null || !categories.includes(role.category_id)),
  };
}

export function filterCandidates<T extends { status: string; recent_no_show: boolean | null }>(candidates: T[], filter: CandidateFilter) {
  return candidates.filter((candidate) => filter === "new" ? candidate.status === "applied" : filter === "reliable" ? candidate.recent_no_show === false : true);
}

export function roleIsFull(filled: number, positions: number) {
  return filled >= positions;
}

export async function hireApplicant(
  id: string,
  status: string,
  approve: (id: string) => Promise<void>,
  hire: (id: string) => Promise<void>,
) {
  if (status !== "approved") await approve(id);
  await hire(id);
}