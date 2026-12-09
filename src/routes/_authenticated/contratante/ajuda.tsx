import { createFileRoute } from "@tanstack/react-router";
import { PageHeader } from "@/components/gj";
import { SupportCenter } from "@/components/support";
import { useMe } from "@/lib/session";

export const Route = createFileRoute("/_authenticated/contratante/ajuda")({
  head: () => ({ meta: [{ title: "Fale com a GiraJob" }] }),
  component: () => {
    const { data: me } = useMe();
    return <div className="max-w-2xl"><PageHeader title="Fale com a GiraJob" subtitle="Dúvidas sobre vagas, pagamentos, plano ou cadastro." /><SupportCenter audience="company" companyId={me?.company?.id} name={me?.profile?.full_name} /></div>;
  },
});
