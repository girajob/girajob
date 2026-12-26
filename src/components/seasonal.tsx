import { useState } from "react";
import { X } from "lucide-react";
import { currentSeason, seasonDismissKey, type SeasonDecor } from "@/lib/seasonal";

/** Festive layer drawn over the purple hero (behind the text). Decorative only. */
export function SeasonHeroDecor() {
  const s = currentSeason();
  if (!s) return null;
  return <SeasonDecorArt kind={s.decor} />;
}

/** Short festive line under the hero title. */
export function SeasonHeroTag() {
  const s = currentSeason();
  if (!s) return null;
  return <p className="relative mt-2 inline-flex rounded-full bg-card/15 px-3 py-1 text-xs font-bold tracking-wide">{s.title}</p>;
}

/** Card with the date's message, closable (remembered in this browser for that date and year). */
export function SeasonBanner({ audience }: { audience: "pro" | "company" }) {
  const s = currentSeason();
  const key = s ? seasonDismissKey(s) : "";
  const [hidden, setHidden] = useState(() => {
    try { return !!key && localStorage.getItem(key) === "1"; } catch { return false; }
  });
  if (!s || hidden) return null;
  const close = () => {
    try { localStorage.setItem(key, "1"); } catch { /* browser storage may be blocked */ }
    setHidden(true);
  };
  return (
    <section className="relative overflow-hidden rounded-3xl bg-hero p-5 pr-12 text-primary-foreground">
      <SeasonDecorArt kind={s.decor} />
      <div className="relative">
        <p className="font-display text-2xl font-extrabold">{s.title}</p>
        <p className="mt-1 text-sm opacity-90">{audience === "pro" ? s.pro : s.company}</p>
        <p className="mt-2 text-xs font-bold opacity-70">Equipe GiraJob</p>
      </div>
      <button type="button" aria-label="Fechar" onClick={close} className="absolute right-3 top-3 grid size-8 place-items-center rounded-full bg-card/15">
        <X className="size-4" />
      </button>
    </section>
  );
}

export function SeasonDecorArt({ kind }: { kind: SeasonDecor }) {
  return (
    <svg aria-hidden="true" className="pointer-events-none absolute inset-0 size-full" viewBox="0 0 400 220" preserveAspectRatio="xMidYMid slice">
      {kind === "neve" && DOTS.map(([x, y, r], i) => <circle key={i} cx={x} cy={y} r={r} fill="#fff" opacity={0.25 + (i % 4) * 0.12} />)}
      {kind === "estrelas" && STARS.map(([x, y, r], i) => <path key={i} d={star(x, y, r)} fill="#ffd36b" opacity={0.45 + (i % 3) * 0.15} />)}
      {kind === "fogos" && BURSTS.map(([x, y, r, c], i) => (
        <g key={i} stroke={c} strokeWidth="2" strokeLinecap="round" opacity="0.55">
          {Array.from({ length: 12 }, (_, k) => {
            const a = (k / 12) * Math.PI * 2;
            return <line key={k} x1={x + Math.cos(a) * r * 0.35} y1={y + Math.sin(a) * r * 0.35} x2={x + Math.cos(a) * r} y2={y + Math.sin(a) * r} />;
          })}
          <circle cx={x} cy={y} r="2.5" fill={c} stroke="none" />
        </g>
      ))}
      {kind === "confete" && CONFETTI.map(([x, y, rot, c], i) => <rect key={i} x={x} y={y} width="10" height="5" rx="1.5" fill={c} transform={`rotate(${rot} ${x} ${y})`} opacity="0.85" />)}
      {kind === "bandeirinhas" && (
        <g opacity="0.9">
          <path d={`M-5 ${garland(-5)} ` + FLAGS.map(([x]) => `L${x} ${garland(x)}`).join(" ") + ` L405 ${garland(405)}`} fill="none" stroke="#ffffff" strokeOpacity="0.55" strokeWidth="1.5" />
          {FLAGS.map(([x, c], i) => { const y = garland(x); return <path key={i} d={`M${x - 9} ${y} L${x + 9} ${y} L${x + 9} ${y + 18} L${x} ${y + 11} L${x - 9} ${y + 18} Z`} fill={c} />; })}
        </g>
      )}
    </svg>
  );
}

const star = (x: number, y: number, r: number) =>
  `M${x} ${y - r} Q ${x} ${y} ${x + r} ${y} Q ${x} ${y} ${x} ${y + r} Q ${x} ${y} ${x - r} ${y} Q ${x} ${y} ${x} ${y - r} Z`;
const DOTS: [number, number, number][] = [[20, 30, 2], [60, 90, 3], [110, 20, 2], [150, 160, 2.5], [190, 60, 2], [230, 190, 3], [260, 35, 2.5], [300, 120, 2], [340, 70, 3], [380, 170, 2], [30, 180, 2.5], [90, 140, 2], [170, 110, 1.5], [320, 200, 2], [390, 25, 2], [250, 140, 1.5]];
const STARS: [number, number, number][] = [[230, 30, 9], [300, 160, 11], [370, 60, 8], [150, 190, 8], [385, 200, 6], [40, 195, 7], [260, 100, 5]];
const BURSTS: [number, number, number, string][] = [[230, 40, 26, "#ffd36b"], [300, 150, 30, "#ff8fb1"], [370, 60, 20, "#f07a2e"], [150, 185, 22, "#7fe0c4"], [380, 195, 16, "#ffd36b"], [40, 200, 14, "#f07a2e"]];
const CONFETTI: [number, number, number, string][] = [[20, 20, 20, "#ffd36b"], [70, 60, -30, "#f07a2e"], [120, 15, 45, "#7fe0c4"], [160, 90, 10, "#ff8fb1"], [210, 30, -20, "#ffd36b"], [250, 150, 60, "#f07a2e"], [290, 40, 15, "#7fe0c4"], [330, 110, -45, "#ff8fb1"], [370, 20, 30, "#ffd36b"], [40, 160, -10, "#7fe0c4"], [100, 190, 35, "#ff8fb1"], [190, 200, -25, "#f07a2e"], [350, 190, 20, "#ffd36b"]];
const FLAGS: [number, string][] = [[20, "#f07a2e"], [58, "#ffd36b"], [96, "#7fe0c4"], [134, "#ff8fb1"], [172, "#f07a2e"], [210, "#ffd36b"], [248, "#7fe0c4"], [286, "#ff8fb1"], [324, "#f07a2e"], [362, "#ffd36b"], [398, "#7fe0c4"]];
/** garland sags in two arcs across the card */
const garland = (x: number) => 2 + 12 * Math.abs(Math.sin((Math.max(0, Math.min(400, x)) / 200) * Math.PI));
