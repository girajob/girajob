import { cn } from "@/lib/utils";

/** GiraJob's mascot (the G with the arrow). Decorative: always alt="". */
export function Mascot({ className }: { className?: string }) {
  return <img src="/mascote-240.webp" srcSet="/mascote-240.webp 1x, /mascote-480.webp 2x" alt="" aria-hidden="true" loading="lazy" decoding="async" className={cn("pointer-events-none select-none object-contain", className)} />;
}
