import { Mascot } from "@/components/mascot";
import { Link } from "@tanstack/react-router";
import { useEffect, useState, type ReactNode } from "react";
import { ArrowRight, Check, type LucideIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Logo } from "@/components/gj";
import { saveIntent, type Intent } from "@/lib/audience";
import { cn } from "@/lib/utils";

type Props = {
  intent: Intent;
  kicker: string;
  title: ReactNode;
  lead: string;
  benefits: { icon: LucideIcon; title: string; text: string }[];
  steps: string[];
  cta: string;
  demo: ReactNode;
  extra?: ReactNode;
};

/** Public page for one side (worker or company) before the sign-up. */
export function AudiencePage({ intent, kicker, title, lead, benefits, steps, cta, demo, extra }: Props) {
  const other = intent === "trabalhar" ? { to: "/contratar", label: "Quero contratar" } : { to: "/trabalhar", label: "Quero trabalhar" };
  return (
    <div className="min-h-screen">
      <header className="mx-auto flex max-w-6xl items-center justify-between px-5 py-4">
        <Link to="/" aria-label="GiraJob, início"><Logo /></Link>
        <div className="flex items-center gap-1">
          <Button asChild variant="ghost" className="hidden sm:inline-flex"><Link to={other.to as never}>{other.label}</Link></Button>
          <Button asChild variant="ghost"><Link to="/auth">Entrar</Link></Button>
        </div>
      </header>

      <section className="mx-auto grid max-w-6xl items-center gap-10 px-5 pb-14 pt-4 md:grid-cols-[1.1fr_1fr]">
        <div className="animate-rise">
          <span className="inline-flex rounded-full bg-cta-soft px-3 py-1 text-xs font-bold text-cta-ink">{kicker}</span>
          <h1 className="mt-4 text-4xl font-extrabold leading-[1.05] md:text-5xl">{title}</h1>
          <p className="mt-4 max-w-lg text-lg text-muted-foreground">{lead}</p>
          <div className="mt-7 flex flex-wrap items-center gap-3">
            <Button asChild size="lg" variant="cta">
              <Link to="/auth" search={{ mode: "signup", para: intent }} onClick={() => saveIntent(intent)}>{cta} <ArrowRight /></Link>
            </Button>
            <Link to="/auth" search={{ para: intent }} onClick={() => saveIntent(intent)} className="text-sm font-semibold text-muted-foreground underline-offset-4 hover:underline">Já tenho conta: entrar</Link>
          </div>
        </div>
        <div className="relative mx-auto w-full max-w-sm">{demo}<Mascot className="absolute -bottom-6 -left-8 z-10 w-24 md:-left-16 md:w-36" /></div>
      </section>

      <section className="bg-hero py-14">
        <div className="mx-auto grid max-w-6xl gap-4 px-5 sm:grid-cols-2 lg:grid-cols-4">
          {benefits.map(({ icon: I, title: t, text }, i) => (
            <div key={t} className="animate-rise rounded-2xl bg-card/95 p-5 shadow-card" style={{ animationDelay: `${i * 80}ms` }}>
              <I className="size-6 text-cta" />
              <h2 className="mt-3 text-lg font-bold">{t}</h2>
              <p className="mt-1 text-sm text-muted-foreground">{text}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="mx-auto max-w-4xl px-5 py-14">
        <h2 className="text-center text-2xl font-extrabold md:text-3xl">Como funciona</h2>
        <ol className="mt-8 grid gap-4 md:grid-cols-3">
          {steps.map((s, i) => (
            <li key={s} className="flex items-start gap-3 rounded-2xl border bg-card p-4 shadow-card">
              <span className="grid size-9 shrink-0 place-items-center rounded-full bg-primary font-display font-extrabold text-primary-foreground">{i + 1}</span>
              <span className="pt-1.5 font-semibold">{s}</span>
            </li>
          ))}
        </ol>
        {extra}
        <div className="mt-10 flex justify-center">
          <Button asChild size="lg" variant="cta">
            <Link to="/auth" search={{ mode: "signup", para: intent }} onClick={() => saveIntent(intent)}>{cta} <ArrowRight /></Link>
          </Button>
        </div>
      </section>
      <footer className="flex flex-wrap justify-center gap-4 py-8 text-xs text-muted-foreground">
        <span>© {new Date().getFullYear()} GiraJob</span>
        <Link to="/termos" className="hover:underline">Termos de uso</Link>
        <Link to="/privacidade" className="hover:underline">Privacidade</Link>
      </footer>
    </div>
  );
}

/** A tick every `ms` that stops for people who asked the system for less motion. */
export function useTick(ms: number) {
  const [tick, setTick] = useState(0);
  const [still, setStill] = useState(false);
  useEffect(() => {
    const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    if (reduce) { setStill(true); return; }
    const t = setInterval(() => setTick((v) => v + 1), ms);
    return () => clearInterval(t);
  }, [ms]);
  return { tick, still };
}

/** Phone frame for the demos. */
export function PhoneFrame({ children, label }: { children: ReactNode; label: string }) {
  return (
    <figure aria-label={label} className="relative mx-auto w-full max-w-[300px] rounded-[2.2rem] border-[10px] border-sidebar bg-background p-3 shadow-card">
      <div aria-hidden="true" className="mx-auto mb-3 h-1.5 w-16 rounded-full bg-sidebar/30" />
      <div className="min-h-[360px] space-y-2.5">{children}</div>
    </figure>
  );
}

export function Pill({ children, tone }: { children: ReactNode; tone: "ok" | "wait" | "info" | "muted" }) {
  const c = { ok: "bg-success-soft text-success", wait: "bg-warning-soft text-warning", info: "bg-primary-soft text-primary", muted: "bg-muted text-muted-foreground" }[tone];
  return <span className={cn("inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-bold transition-colors duration-500", c)}>{tone === "ok" && <Check className="size-3" />}{children}</span>;
}
