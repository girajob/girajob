import { MascotPose } from "@/components/mascot-pose";
import { Mascot } from "@/components/mascot";
import { Link } from "@tanstack/react-router";
import { useState } from "react";
import {
  BadgeCheck, BarChart3, Bell, Building2, CircleCheck, DoorOpen, GraduationCap, Lightbulb, LogOut, Map, Megaphone, QrCode,
  Receipt, Search, Send, ShieldCheck, Siren, Sparkles, Star, UserRound, UsersRound, Wallet, X, type LucideIcon,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { companyGuide, guideCardMode, markGuideSeen, workerGuide, type Guide, type GuideIcon } from "@/lib/how-it-works";

const ICONS: Record<GuideIcon, LucideIcon> = {
  user: UserRound, search: Search, send: Send, badge: BadgeCheck, bell: Bell, qr: QrCode, logout: LogOut, wallet: Wallet,
  star: Star, building: Building2, megaphone: Megaphone, users: UsersRound, door: DoorOpen, receipt: Receipt, chart: BarChart3, shield: ShieldCheck, map: Map, siren: Siren, learn: GraduationCap,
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
        <div className="relative flex items-start gap-4">
          <div className="min-w-0 flex-1">
            <p className="flex items-center gap-2 text-sm font-bold uppercase tracking-wide text-cta"><Sparkles className="size-4" /> Passo a passo</p>
            <h1 className="mt-2 text-2xl font-extrabold md:text-3xl">{guide.title}</h1>
            <p className="mt-2 max-w-xl text-sm opacity-90 md:text-base">{guide.intro}</p>
          </div>
          <Mascot entrance="como-funciona" className="w-24 shrink-0 drop-shadow-lg sm:w-36 md:w-44" />
        </div>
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

      {!!guide.news.length && (
        <section aria-labelledby="novidades" className="rounded-2xl border-2 border-cta/40 bg-cta-soft p-4 text-cta-ink">
          <h2 id="novidades" className="flex items-center gap-2 font-extrabold"><Sparkles className="size-4" aria-hidden /> Novidades</h2>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-sm">{guide.news.map((n) => <li key={n}>{n}</li>)}</ul>
        </section>
      )}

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

/** First visit on this device: a short card that leads to the guide. When the guide gains news, it shows again with them. */
export function HowItWorksCard({ audience }: { audience: "pro" | "company" }) {
  const [mode, setMode] = useState(() => guideCardMode(audience));
  if (!mode) return null;
  const to = audience === "pro" ? "/profissional/como-funciona" : "/contratante/como-funciona";
  const close = () => { markGuideSeen(audience); setMode(null); };
  const news = (audience === "pro" ? proGuide() : contractorGuide()).news;
  return (
    <section className="relative rounded-2xl border border-primary/30 bg-primary/5 p-4 pr-10">
      <div className="flex items-center gap-3">
      <MascotPose pose="ideia" className="w-14 shrink-0 self-center sm:w-16" />
      <div className="flex min-w-0 flex-1 flex-col gap-3 sm:flex-row sm:items-center">
        <div className="min-w-0 flex-1">
          {mode === "novo" ? <>
            <p className="flex items-center gap-2 font-extrabold"><Sparkles className="size-5 shrink-0 text-primary" aria-hidden /> Novo por aqui? Veja como funciona</p>
            <p className="text-sm text-muted-foreground">{audience === "pro" ? "Da candidatura ao pagamento, em poucos passos." : "Da vaga publicada à equipe paga, em poucos passos."}</p>
          </> : <>
            <p className="flex items-center gap-2 font-extrabold"><Sparkles className="size-5 shrink-0 text-primary" aria-hidden /> Novidades na GiraJob</p>
            <ul className="mt-1 list-disc space-y-0.5 pl-5 text-sm text-muted-foreground">{news.map((n) => <li key={n}>{n}</li>)}</ul>
          </>}
        </div>
        <Button asChild size="sm" variant="cta" className="self-start sm:self-center" onClick={() => markGuideSeen(audience)}><Link to={to}>{mode === "novo" ? "Ver o passo a passo" : "Ver como funciona"}</Link></Button>
      </div>
      </div>
      <button type="button" onClick={close} className="absolute right-2 top-2 rounded-full p-1.5 text-muted-foreground hover:bg-muted" aria-label="Fechar"><X className="size-4" /></button>
    </section>
  );
}
