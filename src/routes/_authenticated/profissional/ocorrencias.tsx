import { createFileRoute } from "@tanstack/react-router";
import { PageHeader } from "@/components/gj";
import { IncidentList } from "@/components/incidents";

export const Route = createFileRoute("/_authenticated/profissional/ocorrencias")({
  head: () => ({ meta: [{ title: "Ocorrências — GiraJob" }] }),
  component: () => (
    <div className="space-y-4">
      <PageHeader title="Ocorrências e elogios" subtitle="Se algo deu errado num evento (ex.: hora extra não paga), registre pela sua agenda. Você tem 48 h para responder o que registrarem sobre você." />
      <IncidentList />
    </div>
  ),
});
