/** Worker rating as companies see it (0131): a badge by default, the exact average only for companies the admin allows. */
export type RatingBadge = { badge: string; rating: number | null; reviews: number | null };

export const BADGE: Record<string, { label: string; tone: "good" | "mixed" | "new" }> = {
  bem_avaliado: { label: "Bem avaliado", tone: "good" },
  misto: { label: "Avaliações mistas", tone: "mixed" },
  novo: { label: "Novo na GiraJob", tone: "new" },
};

/** "Bem avaliado · 4,7 (3)" when the exact numbers are allowed, otherwise just the badge. */
export function badgeText(b: RatingBadge | null | undefined) {
  if (!b) return "";
  const base = BADGE[b.badge]?.label ?? "Sem avaliações";
  if (b.rating == null) return base;
  return `${base} · ${String(b.rating).replace(".", ",")}${b.reviews != null ? ` (${b.reviews})` : ""}`;
}
