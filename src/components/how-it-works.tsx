import { Link } from "@tanstack/react-router";
import { useState } from "react";
import {
  BadgeCheck, BarChart3, Bell, Building2, CircleCheck, DoorOpen, Lightbulb, LogOut, Megaphone, QrCode,
  Receipt, Search, Send, ShieldCheck, Sparkles, Star, UserRound, UsersRound, Wallet, X, type LucideIcon,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { companyGuide, guideSeen, markGuideSeen, workerGuide, type Guide, type GuideIcon } from "@/lib/how-it-works";

const ICONS: Record<GuideIcon, LucideIcon> = {
  user: UserRound, search: Search, send: Send, badge: BadgeCheck, bell: Bell, qr: QrCode, logout: LogOut, wallet: Wallet,
  star: Star, building: Building2, megaphone: Megaphone, users: UsersRound, door: DoorOpen, receipt: Receipt, chart: BarChart3, shield: ShieldCheck,
};
/** Hours before the start when entries open (platform default; admin can change it). */
export const ENTRY_HOURS = 3;

/** The illustrated step-by-step guide: numbered timeline, one card per step, tips under each. */
export function HowItWorks({ guide }: { guide: Guide }) {
  return (
    <div className="space-y-6">
      <section className="relative overflow-hidden rounded-3xl bg-sidebar p-6 text-sidebar-foreground shadow-card md:p-8">
        <div aria-hidden className="pointer-events-none absolute -right-10 -top-10 size-44 rounded-full bg-cta/30 blur-2xl" />
        <div aria-hidden className="pointer-events-none absolute -bottom-12 left-1/3 size-40 rounded-full bg-primary/40 blur-2xl" />
        <p className="relative flex items-center gap-2 text-sm font-bold uppercase tracking-wide text-cta"><Sparkles className="size-4" /> Passo a passo</p>
        <h1 className="relative mt-2 text-2xl font-extrabold md:text-3xl">{guide.title}</h1>
        <p className="relative mt-2 max-w-xl text-sm opacity-90 md:text-base">{guide.intro}</p>
        <ol className="relative mt-5 flex flex-wrap gap-2" aria-label="Resumo dos passos">
          {guide.steps.map((s, i) => {
            const Icon = ICONS[s.icon];
            return (
              <li key={s.title}>
                <a href={`#passo-${i + 1}`} className="flex items-center gap-1.5 rounded-full bg-white/10 px-3 py-1 text-xs font-semibold hover:bg-white/20">
                  <Icon className="size-3.5" aria-hidden /> {i + 1}. {s.title.split(":")[0]}
                </a>
              </li>
            );
          })}
        </ol>
      </section>

      <ol className="relative space-y-4 before:absolute before:bottom-6 before:left-6 before:top-6 before:w-0.5 before:bg-border md:before:left-7">
        {guide.steps.map((s, i) => {
          const Icon = ICONS[s.icon];
          return (
            <li key={s.title} id={`passo-${i + 1}`} className="relative flex scroll-mt-24 gap-3 md:gap-4">
              <div className="relative z-10 flex size-12 shrink-0 flex-col items-center justify-center rounded-2xl bg-primary text-primary-foreground shadow-card md:size-14">
                <Icon className="size-5 md:size-6" aria-hidden />
                <span className="text-[10px] font-extrabold leading-none">{i + 1}</span>
              </div>
              <div className="min-w-0 flex-1 rounded-2xl border bg-card p-4 shadow-card">
                <h2 className="font-extrabold">{s.title}</h2>
                <p className="mt-1 text-sm text-muted-foreground">{s.text}</p>
                {!!s.tips?.length && (
                  <ul className="mt-3 space-y-1.5">
                    {s.tips.map((t) => (
                      <li key={t} className="flex gap-2 rounded-xl bg-cta-soft px-3 py-2 text-sm text-cta-ink">
                        <Lightbulb className="mt-0.5 size-4 shrink-0" aria-hidden /> <span>{t}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </li>
          );
        })}
      </ol>

      <section className="rounded-2xl border bg-card p-5 shadow-card">
        <h2 className="font-extrabold">Para dar tudo certo</h2>
        <ul className="mt-3 grid gap-2 sm:grid-cols-2">
          {guide.good.map((g) => <li key={g} className="flex items-center gap-2 text-sm"><CircleCheck className="size-4 shrink-0 text-success" aria-hidden /> {g}</li>)}
        </ul>
      </section>
    </div>
  );
}

export const proGuide = () => workerGuide(ENTRY_HOURS);
export const contractorGuide = () => companyGuide(ENTRY_HOURS);

/** First visit on this device: a short card that leads to the guide. */
export function HowItWorksCard({ audience }: { audience: "pro" | "company" }) {
  const [hidden, setHidden] = useState(() => guideSeen(audience));
  if (hidden) return null;
  const to = audience === "pro" ? "/profissional/como-funciona" : "/contratante/como-funciona";
  const close = () => { markGuideSeen(audience); setHidden(true); };
  return (
    <section className="relative flex flex-wrap items-center gap-3 rounded-2xl border border-primary/30 bg-primary/5 p-4 pr-10">
      <Sparkles className="size-6 shrink-0 text-primary" aria-hidden />
      <div className="min-w-0 flex-1">
        <p className="font-extrabold">Novo por aqui? Veja como funciona</p>
        <p className="text-sm text-muted-foreground">{audience === "pro" ? "Da candidatura ao pagamento, em poucos passos." : "Da vaga publicada à equipe paga, em poucos passos."}</p>
      </div>
      <Button asChild size="sm" variant="cta" onClick={() => markGuideSeen(audience)}><Link to={to}>Ver o passo a passo</Link></Button>
      <button type="button" onClick={close} className="absolute right-2 top-2 rounded-full p-1.5 text-muted-foreground hover:bg-muted" aria-label="Fechar"><X className="size-4" /></button>
    </section>
  );
}
