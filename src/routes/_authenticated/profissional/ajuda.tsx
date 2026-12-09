import { createFileRoute } from "@tanstack/react-router";
import { PageHeader } from "@/components/gj";
import { SupportCenter } from "@/components/support";
import { useMe } from "@/lib/session";

export const Route = createFileRoute("/_authenticated/profissional/ajuda")({
  head: () => ({ meta: [{ title: "Fale com a GiraJob" }] }),
  component: () => {
    const { data: me } = useMe();
    return <div className="max-w-2xl"><PageHeader title="Fale com a GiraJob" subtitle="Tire dúvidas, pague uma pendência ou peça para ser vendedor." /><SupportCenter audience="pro" name={me?.profile?.full_name} /></div>;
  },
});
