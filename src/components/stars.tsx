import { Star } from "lucide-react";
import { cn } from "@/lib/utils";

/** Five stars; read-only when there is no onChange. */
export function Stars({ value, onChange, label, size = "md" }: { value: number; onChange?: (v: number) => void; label: string; size?: "sm" | "md" | "lg" }) {
  const px = size === "lg" ? "size-9" : size === "sm" ? "size-4" : "size-6";
  if (!onChange) {
    return <span role="img" aria-label={`${label}: ${value} de 5 estrelas`} className="inline-flex gap-0.5">{[1, 2, 3, 4, 5].map((n) => <Star key={n} className={cn(px, n <= value ? "fill-cta text-cta" : "text-muted-foreground/40")} />)}</span>;
  }
  return (
    <div role="radiogroup" aria-label={label} className="inline-flex gap-1">
      {[1, 2, 3, 4, 5].map((n) => (
        <button key={n} type="button" role="radio" aria-checked={value === n} aria-label={`${n} ${n === 1 ? "estrela" : "estrelas"}`}
          onClick={() => onChange(n)} className="rounded-md p-1 outline-hidden focus-visible:ring-3 focus-visible:ring-ring">
          <Star className={cn(px, "transition-colors", n <= value ? "fill-cta text-cta" : "text-muted-foreground/40")} />
        </button>
      ))}
    </div>
  );
}
