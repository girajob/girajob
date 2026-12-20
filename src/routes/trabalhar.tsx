import { createFileRoute } from "@tanstack/react-router";
import { CalendarCheck, Eye, ScanFace, Star } from "lucide-react";
import { AudiencePage } from "@/components/audience-page";
import { WorkerDemo } from "@/components/audience-demos";

export const Route = createFileRoute("/trabalhar")({
  head: () => ({
    meta: [
      { title: "Quero trabalhar — GiraJob" },
      { name: "description", content: "Trabalhos por diária em eventos, bares e restaurantes perto de você, com dia, horário e valor claros antes de se candidatar." },
      { property: "og:title", content: "Trabalhe em eventos perto de você — GiraJob" },
      { property: "og:description", content: "Escolha onde e quando trabalhar e receba no Pix." },
    ],
  }),
  component: () => (
    <AudiencePage
      intent="trabalhar"
      kicker="Para quem quer trabalhar"
      title={<>Trabalhe em eventos perto de você e <span className="text-cta-ink">faça um extra</span>.</>}
      lead="As melhores oportunidades de trabalho por diária em eventos, bares e restaurantes, com dia, horário e valor claros antes de você se candidatar."
      benefits={[
        { icon: Eye, title: "Tudo claro antes", text: "Função, data, horário de chegada e diária aparecem na vaga. Sem surpresa." },
        { icon: CalendarCheck, title: "Você escolhe", text: "Pegue as vagas que cabem na sua agenda. Sem mínimo e sem exclusividade." },
        { icon: ScanFace, title: "Entrada rápida", text: "Na portaria, o seu rosto, QR ou código libera a entrada em segundos." },
        { icon: Star, title: "Seu histórico conta", text: "Quem trabalha bem é chamado de novo pelas empresas." },
      ]}
      steps={["Faça o cadastro em 4 passos rápidos", "Candidate-se às vagas que combinam com você", "Trabalhe e receba a diária no Pix"]}
      cta="Criar minha conta"
      demo={<WorkerDemo />}
    />
  ),
});
