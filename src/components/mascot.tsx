import { cn } from "@/lib/utils";

/** GiraJob's mascot (the G with the arrow). Decorative: always alt="". Hops in, then sways (.mascot-anim in styles.css; off with reduced motion). */
export function Mascot({ className }: { className?: string }) {
  return <img src="/mascote-240.webp" srcSet="/mascote-240.webp 1x, /mascote-480.webp 2x" alt="" aria-hidden="true" loading="lazy" decoding="async" className={cn("mascot-anim pointer-events-none select-none object-contain", className)} />;
}
