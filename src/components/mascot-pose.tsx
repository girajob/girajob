import { useState } from "react";
import { cn } from "@/lib/utils";

/** The mascot's other poses (one picture each, from the founder's sheet), each with its own small motion. Decorative. */
export type MascotPoseName = "pular" | "celular" | "ideia" | "pensando" | "concluido";
const RATIO: Record<MascotPoseName, string> = { pular: "369 / 412", celular: "295 / 394", ideia: "304 / 443", pensando: "242 / 389", concluido: "351 / 394" };

export function MascotPose({ pose, className }: { pose: MascotPoseName; className?: string }) {
  const [tapped, setTapped] = useState(0);
  return (
    <span aria-hidden="true" onClick={() => setTapped((n) => n + 1)} style={{ aspectRatio: RATIO[pose] }}
      className={cn("relative inline-block shrink-0 cursor-pointer select-none [-webkit-tap-highlight-color:transparent]", className)}>
      <span key={tapped} className={cn("absolute inset-0", tapped > 0 && "mascot-tap-once")}>
        <img src={`/mascote/${pose}.webp`} alt="" decoding="async" className={cn("absolute inset-0 size-full object-contain", `pose-${pose}`)} />
      </span>
    </span>
  );
}
