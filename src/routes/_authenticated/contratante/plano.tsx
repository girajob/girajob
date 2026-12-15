import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { PageHeader, Spinner } from "@/components/gj";
import { Button } from "@/components/ui/button";
import { PlanOptions, planStatusQuery } from "@/components/company-plan";
import { useMe } from "@/lib/session";

/** "Escolha seu plano": right after the sign-up and from the home nudge. In review, the choice starts on approval. */
export const Route = createFileRoute("/_authenticated/contratante/plano")({
  head: () => ({ meta: [{ title: "Escolha seu plano — GiraJob" }] }),
  component: ChoosePlan,
});

function ChoosePlan() {
  const { data: me } = useMe();
  const cid = me?.company?.id ?? "";
  const q = useQuery({ ...planStatusQuery(cid), enabled: !!cid });
  const pending = me?.company?.approval !== "aprovada";
  return (
    <div className="mx-auto max-w-2xl space-y-5">
      <PageHeader title="Escolha o seu plano"
        subtitle={pending
          ? "Você paga pelas pessoas que trabalharem nos seus eventos. O plano começa quando a GiraJob aprovar o seu cadastro: nada é cobrado antes disso."
          : "Você paga pelas pessoas que trabalharem nos seus eventos. O plano começa hoje e a mensalidade vence todo mês neste mesmo dia."} />
      {!me?.isOwner ? <p className="text-sm text-muted-foreground">Só o responsável pela empresa escolhe o plano.</p>
        : q.isLoading || !q.data ? <Spinner /> : <PlanOptions s={q.data} companyId={cid} />}
      <p className="text-sm text-muted-foreground">Precisa de mais de 2.000 pessoas por mês? Fale com a GiraJob em Ajuda.</p>
      <Button asChild variant="ghost"><Link to="/contratante">Decidir depois</Link></Button>
    </div>
  );
}
