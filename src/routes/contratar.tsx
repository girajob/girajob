import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { BarChart3, DoorOpen, MessageCircle, ShieldCheck, Users } from "lucide-react";
import { AudiencePage } from "@/components/audience-page";
import { CompanyDemo } from "@/components/audience-demos";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { supportWhatsapp } from "@/lib/support";
import { PublicPlans } from "@/components/public-plans";

export const Route = createFileRoute("/contratar")({
  head: () => ({
    meta: [
      { title: "Quero contratar — GiraJob" },
      { name: "description", content: "Monte a equipe do seu evento sem furo: equipe confirmada, reserva pronta, portaria com controle de chegada e entrada." },
      { property: "og:title", content: "Monte a equipe do seu evento sem furo — GiraJob" },
      { property: "og:description", content: "Contrate garçons, bartenders, caixas e mais para eventos, bares e restaurantes." },
    ],
  }),
  component: Contratar,
});

function Contratar() {
  // The support number is public (the same one shown on the help pages); without it the button just hides.
  const wa = useQuery({
    queryKey: ["public-support-whatsapp"],
    staleTime: 3600_000,
    queryFn: async () => {
      const { data } = await supabase.from("platform_settings").select("value").eq("key", "support_whatsapp").maybeSingle();
      return supportWhatsapp(typeof data?.value === "string" ? data.value : null, "Quero contratar pela GiraJob");
    },
  });
  const sales = useQuery({
    queryKey: ["public-support-whatsapp-sales"],
    staleTime: 3600_000,
    queryFn: async () => {
      const { data } = await supabase.from("platform_settings").select("value").eq("key", "support_whatsapp").maybeSingle();
      return supportWhatsapp(typeof data?.value === "string" ? data.value : null, "Quero um plano sob medida na GiraJob (mais de 2.000 pessoas por mês)");
    },
  });
  return (
    <AudiencePage
      intent="contratar"
      kicker="Para quem contrata"
      title={<>Monte a equipe do seu evento <span className="text-cta-ink">sem furo</span>.</>}
      lead="Encontre gente boa para o seu evento, bar ou restaurante, acompanhe quem chegou e chame de novo quem trabalhou bem."
      benefits={[
        { icon: ShieldCheck, title: "Equipe confirmada", text: "Cada pessoa confirma presença. Se alguém desistir, a lista de reserva é chamada." },
        { icon: Users, title: "Quem já provou", text: "Veja o histórico e as avaliações e monte o seu time de confiança." },
        { icon: DoorOpen, title: "Portaria no controle", text: "Você sabe quem chegou e a portaria confere que é a pessoa certa." },
        { icon: BarChart3, title: "Tudo num lugar", text: "Pagamentos, lista de presença e relatórios de cada evento." },
      ]}
      steps={["Publique a vaga com dia, horário e diária", "Escolha a equipe entre os candidatos", "Acompanhe a chegada e a entrada no dia"]}
      cta="Cadastrar minha empresa"
      demo={<CompanyDemo />}
      extra={<>
      <PublicPlans salesLink={sales.data ?? null} />
      {wa.data ? (
        <div className="mt-8 flex flex-col items-center gap-2 text-center">
          <p className="text-sm text-muted-foreground">Prefere conversar antes?</p>
          <Button asChild variant="outline"><a href={wa.data} target="_blank" rel="noreferrer"><MessageCircle /> Falar com a GiraJob no WhatsApp</a></Button>
        </div>
      ) : null}
      </>}
    />
  );
}
