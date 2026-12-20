import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowRight, CalendarCheck, Check, DoorOpen, MapPin, MessageCircleOff, Star, UserPlus, Users, Wallet, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Logo } from "@/components/gj";
import hero from "@/assets/hero.jpg";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "GiraJob — equipe para eventos, bares e restaurantes" },
      { name: "description", content: "Empresas montam a equipe do evento sem furo. Profissionais encontram vagas perto de casa, com a diária à vista." },
      { property: "og:title", content: "GiraJob — equipe para eventos, bares e restaurantes" },
      { property: "og:description", content: "Garçom, bartender, caixa, recepção e mais. Contrate sem furo ou trabalhe quando quiser." },
    ],
  }),
  component: Landing,
});

const COMPANY = [
  { i: MessageCircleOff, t: "Chega de correr atrás de equipe no WhatsApp", d: "Publique a vaga uma vez. Quem tem a função e está perto do evento recebe o aviso no celular e se candidata." },
  { i: Star, t: "Contrate quem já provou", d: "Veja avaliações de outros eventos e chame de novo quem trabalhou bem com você." },
  { i: UserPlus, t: "Faltou alguém? Substituto na hora", d: "Chame a reserva, quem já trabalhou com você ou quem está perto. Quem aceitar primeiro já entra contratado." },
  { i: DoorOpen, t: "Controle no dia do evento", d: "A portaria confere quem é quem e registra entrada e saída. Você sabe quem chegou e quanto pagar." },
];

const PRO = [
  { i: MapPin, t: "Vagas perto de você", d: "Você escolhe a distância, as funções e os dias livres. Só aparece o que faz sentido para você." },
  { i: Wallet, t: "A diária à vista", d: "Valor, horário e local aparecem antes de você se candidatar. Sem surpresa no fim da noite." },
  { i: CalendarCheck, t: "Tudo organizado no celular", d: "Contratou, aparece na agenda com horário de chegada, endereço e treinamento. Nunca dois trabalhos no mesmo horário." },
  { i: Star, t: "Sua reputação abre portas", d: "Cada evento bem feito vira avaliação e coloca você na frente para as próximas vagas." },
];

const STEPS = [
  { t: "Publique a vaga", d: "Função, dia, horário e diária. Leva poucos minutos." },
  { t: "Escolha a equipe", d: "Veja os candidatos, as avaliações e contrate com um toque." },
  { t: "Receba a equipe no dia", d: "Cada pessoa confirma presença e passa pela portaria." },
];

function Landing() {
  return (
    <div className="min-h-screen">
      <header className="mx-auto flex max-w-6xl items-center justify-between px-5 py-4">
        <Logo />
        <Button asChild variant="ghost"><Link to="/auth">Entrar</Link></Button>
      </header>

      <section className="mx-auto grid max-w-6xl items-center gap-10 px-5 pb-16 pt-6 md:grid-cols-2">
        <div className="animate-rise">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-cta-soft px-3 py-1 text-xs font-bold text-cta-ink">
            <Sparkles className="size-3.5" /> Eventos, bares e restaurantes
          </span>
          <h1 className="mt-4 text-4xl font-extrabold leading-[1.05] md:text-6xl">
            Equipe completa no seu evento. <span className="text-cta-ink">Renda extra no seu ritmo.</span>
          </h1>
          <p className="mt-4 max-w-md text-lg text-muted-foreground">
            Empresas encontram garçons, bartenders, caixas e recepcionistas sem furo. Profissionais pegam as vagas que cabem na agenda, perto de casa.
          </p>
          <div className="mt-7 flex flex-wrap gap-3">
            <Button asChild size="lg" variant="cta"><Link to="/contratar">Quero contratar <ArrowRight /></Link></Button>
            <Button asChild size="lg" variant="outline"><Link to="/trabalhar">Quero trabalhar</Link></Button>
          </div>
        </div>
        <div className="relative">
          <img src={hero} alt="Bartender e garçonete sorrindo em um evento" width={1280} height={960} className="aspect-[4/3] w-full rounded-3xl object-cover shadow-card" />
        </div>
      </section>

      <section className="bg-hero py-14">
        <div className="mx-auto max-w-6xl px-5">
          <p className="text-sm font-bold uppercase tracking-wide text-white/70">Para empresas</p>
          <h2 className="mt-1 max-w-2xl text-3xl font-extrabold text-white md:text-4xl">Sua equipe confirmada antes de abrir as portas.</h2>
          <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {COMPANY.map(({ i: I, t, d }) => <Benefit key={t} I={I} t={t} d={d} />)}
          </div>
          <Button asChild size="lg" variant="cta" className="mt-8"><Link to="/contratar">Ver planos e cadastrar minha empresa <ArrowRight /></Link></Button>
        </div>
      </section>

      <section className="mx-auto max-w-6xl px-5 py-14">
        <h2 className="text-2xl font-extrabold md:text-3xl">Como funciona para a empresa</h2>
        <ol className="mt-6 grid gap-4 md:grid-cols-3">
          {STEPS.map((s, n) => (
            <li key={s.t} className="rounded-2xl border bg-card p-5 shadow-card">
              <span className="grid size-9 place-items-center rounded-full bg-cta text-sm font-extrabold text-white">{n + 1}</span>
              <h3 className="mt-3 text-lg font-bold">{s.t}</h3>
              <p className="mt-1 text-sm text-muted-foreground">{s.d}</p>
            </li>
          ))}
        </ol>
        <ul className="mt-6 flex flex-wrap gap-x-6 gap-y-2 text-sm font-semibold">
          {["Reserva chamada se alguém desistir", "Lista de presença de cada evento", "Pagamentos da equipe organizados"].map((x) => (
            <li key={x} className="flex items-center gap-1.5"><Check className="size-4 text-success" /> {x}</li>
          ))}
        </ul>
      </section>

      <section className="bg-muted/60 py-14">
        <div className="mx-auto max-w-6xl px-5">
          <p className="text-sm font-bold uppercase tracking-wide text-muted-foreground">Para profissionais</p>
          <h2 className="mt-1 max-w-2xl text-3xl font-extrabold md:text-4xl">Trabalhe quando quiser, <span className="text-cta-ink">perto de você</span>.</h2>
          <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {PRO.map(({ i: I, t, d }) => <Benefit key={t} I={I} t={t} d={d} />)}
          </div>
          <Button asChild size="lg" variant="cta" className="mt-8"><Link to="/trabalhar">Quero trabalhar <ArrowRight /></Link></Button>
        </div>
      </section>

      <section className="mx-auto max-w-6xl px-5 py-14 text-center">
        <Users className="mx-auto size-8 text-cta" />
        <h2 className="mt-3 text-2xl font-extrabold md:text-3xl">O próximo evento já tem gente esperando para trabalhar.</h2>
        <div className="mt-6 flex flex-wrap justify-center gap-3">
          <Button asChild size="lg" variant="cta"><Link to="/contratar">Quero contratar <ArrowRight /></Link></Button>
          <Button asChild size="lg" variant="outline"><Link to="/trabalhar">Quero trabalhar</Link></Button>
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

function Benefit({ I, t, d }: { I: typeof Star; t: string; d: string }) {
  return (
    <div className="rounded-2xl bg-card/95 p-5 shadow-card">
      <I className="size-6 text-cta" />
      <h3 className="mt-3 text-lg font-bold">{t}</h3>
      <p className="mt-1 text-sm text-muted-foreground">{d}</p>
    </div>
  );
}
