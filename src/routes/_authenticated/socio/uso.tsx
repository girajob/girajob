import { createFileRoute } from "@tanstack/react-router";
import { PageHeader } from "@/components/gj";
import { UsageReport } from "@/components/usage-report";

export const Route = createFileRoute("/_authenticated/socio/uso")({
  head: () => ({ meta: [{ title: "Uso das funções — GiraJob" }] }),
  component: () => (
    <div className="space-y-6">
      <PageHeader title="Uso das funções" subtitle="Quantas empresas usam cada parte do GiraJob e como os eventos estão rodando." />
      <UsageReport />
    </div>
  ),
});
