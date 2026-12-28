import { useEffect, useState } from "react";
import { Moon, Sun } from "lucide-react";
import { cn } from "@/lib/utils";
import { applyColorMode, currentMode, saveColorMode, type ColorMode } from "@/lib/color-mode";

/** One tap switches between light and dark: the moon shows in light mode, the sun in dark mode.
 *  Until the person taps it, the page follows the phone (also when the phone switches at night). */
export function ColorModeToggle({ className }: { className?: string }) {
  const [mode, setMode] = useState<ColorMode>("light");
  useEffect(() => {
    const sync = () => setMode(currentMode());
    const onSystem = () => { applyColorMode(); sync(); };
    sync();
    window.addEventListener("gj-color-mode", sync);
    let mq: MediaQueryList | null = null;
    try {
      mq = window.matchMedia("(prefers-color-scheme: dark)");
      mq.addEventListener("change", onSystem);
    } catch {
      mq = null;
    }
    return () => {
      window.removeEventListener("gj-color-mode", sync);
      mq?.removeEventListener("change", onSystem);
    };
  }, []);
  const dark = mode === "dark";
  const label = dark ? "Ativar modo claro" : "Ativar modo escuro";
  return (
    <button
      type="button"
      onClick={() => saveColorMode(dark ? "light" : "dark")}
      aria-label={label}
      title={label}
      className={cn("grid size-10 shrink-0 place-items-center rounded-xl", className)}
    >
      {dark ? <Sun className="size-5" aria-hidden="true" /> : <Moon className="size-5" aria-hidden="true" />}
    </button>
  );
}
