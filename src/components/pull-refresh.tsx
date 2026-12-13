import { useEffect, useRef, useState } from "react";
import { RefreshCw } from "lucide-react";
import { isInstalledApp, pullState } from "@/lib/pull-refresh";
import { cn } from "@/lib/utils";

/** Pull down from the top to reload, only in the installed app. Ignored inside dialogs and scrolling lists. */
export function PullToRefresh() {
  const [dy, setDy] = useState(0);
  const [reloading, setReloading] = useState(false);
  const start = useRef<number | null>(null);
  const last = useRef(0);
  useEffect(() => {
    if (!isInstalledApp()) return;
    const inside = (t: EventTarget | null) => {
      for (let el = t as HTMLElement | null; el && el !== document.body; el = el.parentElement) {
        if (el.getAttribute("role") === "dialog") return true;
        if (el.scrollTop > 0) return true;  // a list scrolled inside the page
      }
      return false;
    };
    const down = (e: TouchEvent) => {
      start.current = window.scrollY <= 0 && e.touches.length === 1 && !inside(e.target) ? e.touches[0]!.clientY : null;
    };
    const move = (e: TouchEvent) => {
      if (start.current == null) return;
      if (window.scrollY > 0) { start.current = null; last.current = 0; setDy(0); return; }
      last.current = e.touches[0]!.clientY - start.current;
      setDy(last.current);
    };
    const up = () => {
      if (start.current == null) return;
      start.current = null;
      const ready = pullState(last.current).ready;
      last.current = 0;
      setDy(0);
      if (ready) { setReloading(true); setTimeout(() => window.location.reload(), 150); }
    };
    window.addEventListener("touchstart", down, { passive: true });
    window.addEventListener("touchmove", move, { passive: true });
    window.addEventListener("touchend", up);
    window.addEventListener("touchcancel", up);
    return () => {
      window.removeEventListener("touchstart", down);
      window.removeEventListener("touchmove", move);
      window.removeEventListener("touchend", up);
      window.removeEventListener("touchcancel", up);
    };
  }, []);
  const s = pullState(dy);
  if (!reloading && s.offset < 8) return null;
  return (
    <div aria-live="polite" className="pointer-events-none fixed inset-x-0 top-0 z-[60] flex justify-center" style={{ transform: `translateY(${reloading ? 56 : s.offset}px)`, transition: dy ? "none" : "transform .2s" }}>
      <span className="mt-2 flex items-center gap-2 rounded-full border bg-card px-3 py-1.5 text-xs font-bold shadow-card">
        <RefreshCw className={cn("size-4 text-primary", reloading && "animate-spin")} style={reloading ? undefined : { transform: `rotate(${s.progress * 270}deg)` }} />
        {reloading ? "Atualizando…" : s.ready ? "Solte para atualizar" : "Puxe para atualizar"}
      </span>
    </div>
  );
}
