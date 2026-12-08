import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { FileX } from "lucide-react";
import { EmptyState, PageHeader, Spinner } from "@/components/gj";
import { jobQuery } from "@/lib/pro-queries";
import { JobForm } from "@/components/job-form";

export const Route = createFileRoute("/_authenticated/contratante/vagas/nova")({
  // "de": the job being duplicated.
  validateSearch: (search: Record<string, unknown>): { de?: string } => {
    const de = search["de"];
    return typeof de === "string" && /^[0-9a-f-]{36}$/i.test(de) ? { de } : {};
  },
  head: () => ({ meta: [{ title: "Montar evento e publicar vaga — GiraJob" }, { name: "description", content: "Monte o quadro de funcionários do evento com seus cargos, preços, quantidades e horários." }, { property: "og:title", content: "Montar evento e publicar vaga — GiraJob" }, { property: "og:description", content: "Organize os cargos do evento e publique suas vagas." }, { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" }] }),
  component: NewJob,
});

function NewJob() {
  const { de } = Route.useSearch();
  const source = useQuery({ ...jobQuery(de ?? ""), enabled: !!de });
  if (de && source.isLoading) return <Spinner />;
  if (de && !source.data) return <EmptyState icon={FileX} title="Não encontramos a vaga para duplicar" />;
  return (
    <div className="max-w-3xl">
      {de
        ? <PageHeader title="Duplicar vaga" subtitle="Tudo foi copiado, menos a data, a foto e os contratados. Informe a nova data." />
        : <PageHeader title="Publicar vaga" subtitle="Campos com * são obrigatórios para publicar." />}
      <JobForm key={de ?? "nova"} copyFrom={source.data ?? null} />
    </div>
  );
}
