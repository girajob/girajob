import { createFileRoute } from "@tanstack/react-router";
import { PageHeader } from "@/components/gj";
import { UsageReport } from "@/components/usage-report";

/** Admin: which features companies use, and how events are running. To decide what to keep, simplify or highlight. */
export const Route = createFileRoute("/_authenticated/admin/uso")({
  head: () => ({ meta: [{ title: "Uso das funções — GiraJob" }] }),
  component: () => (
    <div className="space-y-6">
      <PageHeader title="Uso das funções" subtitle="Quantas empresas usaram cada função e como os eventos estão rodando. O que ficar sem uso por 60 dias é candidato a sair ou ir para opções avançadas." />
      <UsageReport />
    </div>
  ),
});
