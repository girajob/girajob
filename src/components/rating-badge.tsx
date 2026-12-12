import { useQuery } from "@tanstack/react-query";
import { Star } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useMe } from "@/lib/session";
import { BADGE, badgeText, type RatingBadge } from "@/lib/rating-badge";
import { cn } from "@/lib/utils";

/** Badges of many workers in one call, for the company the user acts for. */
export function useRatingBadges(ids: string[]) {
  const { data: me } = useMe();
  const company = (me?.company as { id?: string } | null)?.id ?? null;
  const key = [...new Set(ids)].sort();
  return useQuery({
    queryKey: ["rating-badges", company, key],
    enabled: !!company && key.length > 0,
    staleTime: 5 * 60_000,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("rating_badges", { _company: company!, _pros: key.slice(0, 300) });
      if (error) throw error;
      return new Map((data ?? []).map((b) => [b.professional_id, b as RatingBadge]));
    },
  });
}

const TONE = { good: "bg-success-soft text-success", mixed: "bg-cta-soft text-cta-ink", new: "bg-muted text-muted-foreground" } as const;

export function RatingBadgeView({ b, className }: { b: RatingBadge | null | undefined; className?: string }) {
  if (!b) return null;
  const tone = BADGE[b.badge]?.tone ?? "new";
  return (
    <span className={cn("inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-xs font-bold", TONE[tone], className)}>
      <Star className="size-3.5" aria-hidden /> {badgeText(b)}
    </span>
  );
}
