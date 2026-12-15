import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { PageHeader, Spinner } from "@/components/gj";
import { Button } from "@/components/ui/button";
import { CompanyPlanCard, PlanOptions, planStatusQuery } from "@/components/company-plan";
import { BuyPackageDialog, PackagesSummary, usePackages } from "@/components/person-packages";
import { brl } from "@/lib/format";
import { unitPrice } from "@/lib/packages";
import { useState } from "react";
import { useMe } from "@/lib/session";

/** "Escolha seu plano": right after the sign-up and from the home nudge. In review, the choice starts on approval. */
export const Route = createFileRoute("/_authenticated/contratante/plano")({
  head: () => ({ meta: [{ title: "Meu plano — GiraJob" }] }),
  component: ChoosePlan,
});

function ChoosePlan() {
  const { data: me } = useMe();
  const cid = me?.company?.id ?? "";
  const q = useQuery({ ...planStatusQuery(cid), enabled: !!cid });
  const pending = me?.company?.approval !== "aprovada";
  const pk = usePackages(cid);
  const [buy, setBuy] = useState(false);
  if (pk.data?.on) {
    const s = pk.data;
    return (
      <div className="mx-auto max-w-2xl space-y-5">
        <PageHeader title="Pacotes de pessoas" subtitle="Você paga só por quem entrar nos seus eventos. Quem faltou não conta, e quem trabalha vários dias no mesmo evento conta uma vez." />
        <PackagesSummary companyId={cid} />
        <ul className="grid gap-3 sm:grid-cols-2">
          <li className="rounded-2xl border bg-card p-4">
            <p className="font-extrabold">Sem pacote</p>
            <p className="text-2xl font-extrabold">{brl(s.extra_price)}<span className="text-sm font-semibold text-muted-foreground"> por pessoa</span></p>
            <p className="text-sm text-muted-foreground">Cobrado depois de cada evento. Nada para pagar antes.</p>
          </li>
          {s.packages.map((p) => (
            <li key={p.id} className="rounded-2xl border bg-card p-4">
              <p className="font-extrabold">{p.name}</p>
              <p className="text-2xl font-extrabold">{brl(p.price)}</p>
              <p className="text-sm text-muted-foreground">{brl(unitPrice(p))} por pessoa · vale 12 meses</p>
            </li>
          ))}
        </ul>
        {pending
          ? <p className="rounded-xl bg-muted p-3 text-sm">Você poderá comprar pacotes depois que a GiraJob aprovar o seu cadastro. Se começar antes disso, paga por pessoa depois do evento.</p>
          : me?.isOwner || me?.perms.includes("financeiro") ? <Button variant="cta" size="lg" onClick={() => setBuy(true)}>Comprar pacote</Button> : null}
        <p className="text-sm text-muted-foreground">Passou do saldo? O evento não para: quem passar é cobrado depois, pelo menor valor (se um pacote sair mais barato, cobramos como pacote e o que sobrar vira saldo).</p>
        <Button asChild variant="ghost"><Link to="/contratante">Decidir depois</Link></Button>
        {buy && <BuyPackageDialog companyId={cid} s={s} onClose={() => setBuy(false)} />}
      </div>
    );
  }
  const hasPlan = !!q.data && q.data.kind !== "nenhum";
  if (hasPlan) {
    // Company already on a plan: show it (usage, charges, Pix) and offer the public plans only as a change.
    return (
      <div className="mx-auto max-w-2xl space-y-5">
        <PageHeader title="Meu plano" subtitle="O seu plano com a GiraJob, o uso do período e as cobranças." />
        <CompanyPlanCard companyId={cid} />
        {me?.isOwner && !!q.data!.plans.length && (
          <section className="space-y-3">
            <h2 className="text-lg font-extrabold">Trocar de plano</h2>
            <PlanOptions s={q.data!} companyId={cid} />
          </section>
        )}
        <p className="text-sm text-muted-foreground">Precisa de outro plano ou de mais de 2.000 pessoas por mês? Fale com a GiraJob em Ajuda.</p>
      </div>
    );
  }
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
