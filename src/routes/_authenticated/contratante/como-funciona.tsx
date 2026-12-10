import { createFileRoute, Link } from "@tanstack/react-router";
import { LifeBuoy } from "lucide-react";
import { Button } from "@/components/ui/button";
import { contractorGuide, HowItWorks } from "@/components/how-it-works";

export const Route = createFileRoute("/_authenticated/contratante/como-funciona")({
  head: () => ({ meta: [{ title: "Como funciona — GiraJob" }] }),
  component: () => (
    <div className="mx-auto max-w-3xl space-y-6">
      <HowItWorks guide={contractorGuide()} />
      <div className="flex flex-wrap gap-2">
        <Button asChild variant="cta"><Link to="/contratante/vagas/nova">Publicar uma vaga</Link></Button>
        <Button asChild variant="outline"><Link to="/contratante/ajuda"><LifeBuoy /> Fale com a GiraJob</Link></Button>
      </div>
    </div>
  ),
});
