import { useEffect, useState } from "react";
import { cn } from "@/lib/utils";

const set = (layer: string) => ({ src: `/mascote-${layer}-240.webp`, srcSet: `/mascote-${layer}-240.webp 1x, /mascote-${layer}-480.webp 2x` });
// Eye boxes in % of the picture (1295 × 1195), slightly larger than the white of each eye.
const EYES = [
  { left: 30, top: 9, width: 12.8, height: 14.6 },
  { left: 45.2, top: 6.8, width: 13.2, height: 14.4 },
];

/**
 * GiraJob's mascot. Decorative (alt=""). Layers: each leg (behind the body, swinging from the hip hidden under it),
 * the body with the waving arm behind it, the thumbs-up hand in front (pumps) and blinking lids, and a floor shadow. He marches in place, stops, then hops.
 * Motion in styles.css (.mascot-*), off with reduced motion.
 */
const WALK = ["/mascote/andar-1.webp", "/mascote/andar-2.webp", "/mascote/andar-3.webp", "/mascote/andar-2.webp"];

/** Walks in from the left (walking frames), once per session for each `entrance` key, then stands and waves. */
function useWalkIn(key: string | undefined) {
  const [walking, setWalking] = useState(false);
  const [frame, setFrame] = useState(0);
  useEffect(() => {
    if (!key) return;
    try {
      if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
      const k = `gj-giro-andou:${key}`;
      if (sessionStorage.getItem(k)) return;
      sessionStorage.setItem(k, "1");
    } catch { return; }
    for (const src of WALK) { const i = new Image(); i.src = src; }
    setWalking(true);
    const tick = setInterval(() => setFrame((f) => (f + 1) % WALK.length), 150);
    const stop = setTimeout(() => { clearInterval(tick); setWalking(false); }, 1500);
    return () => { clearInterval(tick); clearTimeout(stop); };
  }, [key]);
  return { walking, src: WALK[frame]! };
}

export function Mascot({ className, entrance }: { className?: string; entrance?: string }) {
  // Tap: he jumps, spins and waves faster for a moment (decorative fun, not an action).
  const [tapped, setTapped] = useState(0);
  const walk = useWalkIn(entrance);
  if (walk.walking) {
    return (
      <span aria-hidden="true" className={cn("relative inline-block shrink-0 select-none", className)} style={{ aspectRatio: "1295 / 1195" }}>
        <img src={walk.src} alt="" className="mascot-walk-in absolute inset-x-[6%] bottom-0 h-[96%] w-[88%] object-contain object-bottom" />
      </span>
    );
  }
  return (
    <span aria-hidden="true" onClick={() => setTapped((n) => n + 1)}
      className={cn("relative inline-block shrink-0 cursor-pointer select-none [-webkit-tap-highlight-color:transparent]", className)} style={{ aspectRatio: "1295 / 1195" }}>
      <span className="mascot-shadow absolute bottom-[-3%] left-[14%] h-[7%] w-[66%] rounded-[50%]" style={{ background: "radial-gradient(closest-side, rgba(40,10,60,.28), transparent)" }} />
      <span key={tapped} className={cn("mascot-anim absolute inset-0", tapped > 0 && "mascot-tap")}>
        <img {...set("leg-l")} alt="" decoding="async" className="mascot-leg-l absolute inset-0 size-full" />
        <img {...set("leg-r")} alt="" decoding="async" className="mascot-leg-r absolute inset-0 size-full" />
        <span className="absolute inset-0">
          <img {...set("arm")} alt="" decoding="async" className="mascot-wave absolute inset-0 size-full" />
          <img {...set("body")} alt="" decoding="async" className="absolute inset-0 size-full" />
          <img {...set("hand-l")} alt="" decoding="async" className="mascot-thumb absolute inset-0 size-full" />
          {EYES.map((e, i) => (
            <span key={i} className="mascot-blink absolute rounded-[50%]"
              style={{ left: `${e.left}%`, top: `${e.top}%`, width: `${e.width}%`, height: `${e.height}%`, background: "radial-gradient(circle at 50% 35%, #ad42e3, #7d1bb6 80%)", borderBottom: "2px solid #3b0d52" }} />
          ))}
        </span>
      </span>
    </span>
  );
}
