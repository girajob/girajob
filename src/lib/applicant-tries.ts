/** One line per person in an applicant list: the current try plus a short history of the earlier ones. */
export type Try = { id: string; pro?: string | null; status: string; applied_at: string; hired: boolean; reserve: boolean };

const TRY_LABEL: Record<string, string> = { withdrawn: "desistiu", rejected: "não escolhido", cancelled: "cancelado" };

export function tryLabel(t: Try): string {
  if (t.hired) return "contratado";
  return TRY_LABEL[t.status] ?? "candidatou";
}

/** Current try = hired, else the newest still open, else the newest. History counts the others ("Desistiu 1×"). */
export function onePerApplicant<T extends Try>(rows: T[]): (T & { earlier: T[]; historyText: string | null })[] {
  const byPro = new Map<string, T[]>();
  for (const r of rows) {
    const key = r.pro ?? r.id;
    byPro.set(key, [...(byPro.get(key) ?? []), r]);
  }
  const out: (T & { earlier: T[]; historyText: string | null })[] = [];
  for (const tries of byPro.values()) {
    const newest = [...tries].sort((a, b) => b.applied_at.localeCompare(a.applied_at));
    const current = newest.find((r) => r.hired) ?? newest.find((r) => r.status !== "withdrawn" && r.status !== "rejected") ?? newest[0]!;
    const earlier = newest.filter((r) => r !== current).reverse();
    const counts = new Map<string, number>();
    for (const r of earlier) { const l = tryLabel(r); counts.set(l, (counts.get(l) ?? 0) + 1); }
    const parts = [...counts].map(([l, n]) => `${l[0]!.toUpperCase()}${l.slice(1)} ${n}×`);
    out.push({ ...current, earlier, historyText: parts.length ? `${parts.join(" · ")} antes` : null });
  }
  return out.sort((a, b) => a.applied_at.localeCompare(b.applied_at));
}
