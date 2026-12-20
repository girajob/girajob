import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowRight, CalendarCheck, DoorOpen, MapPin, Star, UserPlus, Users, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Logo } from "@/components/gj";
import hero from "@/assets/hero.jpg";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "GiraJob — trabalho em eventos, bares e restaurantes" },
      { name: "description", content: "Profissionais encontram vagas em eventos e contratantes montam equipes com rapidez e segurança." },
      { property: "og:title", content: "GiraJob — trabalho em eventos, bares e restaurantes" },
      { property: "og:description", content: "Vagas de garçom, bartender, caixa, recepção e mais. Candidate-se ou contrate em minutos." },
    ],
  }),
  component: Landing,
});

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
            <Sparkles className="size-3.5" /> Renda extra no seu ritmo
          </span>
          <h1 className="mt-4 text-4xl font-extrabold leading-[1.05] md:text-6xl">
            O trabalho certo para <span className="text-cta-ink">cada evento</span>.
          </h1>
          <p className="mt-4 max-w-md text-lg text-muted-foreground">
            Profissionais encontram vagas em festas, bares e restaurantes. Contratantes montam equipes confiáveis em minutos.
          </p>
          <div className="mt-7 flex flex-wrap gap-3">
            <Button asChild size="lg" variant="cta"><Link to="/trabalhar">Quero trabalhar <ArrowRight /></Link></Button>
            <Button asChild size="lg" variant="outline"><Link to="/contratar">Quero contratar</Link></Button>
          </div>
        </div>
        <div className="relative">
          <img src={hero} alt="Bartender e garçonete sorrindo em um evento" width={1280} height={960} className="aspect-[4/3] w-full rounded-3xl object-cover shadow-card" />
        </div>
      </section>
      <section className="bg-hero py-14">
        <div className="mx-auto max-w-6xl space-y-10 px-5">
          {[
            { k: "Para quem trabalha", items: [
              { i: MapPin, t: "Vagas perto de você", d: "Você escolhe a distância, as funções e os dias livres. O valor da diária aparece antes de se candidatar." },
              { i: CalendarCheck, t: "Tudo na sua agenda", d: "Contratou, aparece na agenda com horário de chegada, endereço e treinamento. Nada de dois trabalhos no mesmo horário." },
              { i: Star, t: "Sua reputação cresce", d: "Cada evento bem feito vira avaliação e coloca você na frente das empresas para as próximas vagas." },
            ] },
            { k: "Para a empresa", items: [
              { i: Users, t: "Equipe montada em minutos", d: "Publique a vaga, veja quem se candidatou com avaliações e contrate com um toque." },
              { i: UserPlus, t: "Faltou alguém? Substituto na hora", d: "Chame a reserva, quem já trabalhou com você ou quem está perto do evento. Quem aceitar primeiro já entra contratado." },
              { i: DoorOpen, t: "Controle no dia do evento", d: "A portaria registra entrada e saída de cada pessoa. Você sabe quem chegou, quem saiu e o que pagar." },
            ] },
          ].map(({ k, items }) => (
            <div key={k}>
              <h2 className="mb-4 text-xl font-extrabold text-white">{k}</h2>
              <div className="grid gap-4 md:grid-cols-3">
                {items.map(({ i: I, t, d }) => (
                  <div key={t} className="rounded-2xl bg-card/95 p-5 shadow-card">
                    <I className="size-6 text-cta" />
                    <h3 className="mt-3 text-lg font-bold">{t}</h3>
                    <p className="mt-1 text-sm text-muted-foreground">{d}</p>
                  </div>
                ))}
              </div>
            </div>
          ))}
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
