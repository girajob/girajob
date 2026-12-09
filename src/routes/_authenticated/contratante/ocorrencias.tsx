import { createFileRoute } from "@tanstack/react-router";
import { PageHeader } from "@/components/gj";
import { IncidentList } from "@/components/incidents";

export const Route = createFileRoute("/_authenticated/contratante/ocorrencias")({
  head: () => ({ meta: [{ title: "Ocorrências — GiraJob" }] }),
  component: () => (
    <div className="space-y-4">
      <PageHeader title="Ocorrências e elogios" subtitle="Registre pela tela de check-in de cada vaga. Quando a pessoa responder, a equipe GiraJob decide." />
      <IncidentList />
    </div>
  ),
});
