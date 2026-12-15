import { useQuery } from "@tanstack/react-query";
import { MessageCircle } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { brl } from "@/lib/format";
import { perPerson } from "@/lib/billing";

/** Public price table (plans by people who entered the event). Hidden until the admin marks plans public. */
export function PublicPlans({ salesLink }: { salesLink: string | null }) {
  const pk = useQuery({
    queryKey: ["public-packages"],
    staleTime: 600_000,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("public_packages");
      if (error) return null;
      return data as unknown as { extra_price: number; packages: { name: string; people: number; price: number }[] } | null;
    },
  });
  const q = useQuery({
    queryKey: ["public-plans"],
    staleTime: 600_000,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("public_plans");
      if (error) return [];
      return data ?? [];
    },
  });
  if (pk.data?.packages?.length) return <PublicPackages data={pk.data} salesLink={salesLink} />;
  if (!q.data?.length) return null;
  return (
    <section id="planos" className="mx-auto max-w-6xl px-5 py-14">
      <h2 className="text-center text-3xl font-extrabold">Planos</h2>
      <p className="mx-auto mt-2 max-w-xl text-center text-muted-foreground">
        Você só paga por quem apareceu para trabalhar: quem faltou ou foi cancelado não conta.
      </p>
      <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {q.data.map((p) => {
          const each = perPerson({ price: Number(p.price), events: p.included });
          const payPerUse = !p.included;
          return (
            <div key={p.id} className="flex flex-col rounded-2xl border bg-card p-5 shadow-card">
              <h3 className="text-lg font-extrabold">{p.name}</h3>
              <p className="mt-2 text-3xl font-extrabold">
                {payPerUse ? brl(Number(p.extra_price)) : brl(Number(p.price))}
                <span className="text-base font-semibold text-muted-foreground">{payPerUse ? " por pessoa" : "/mês"}</span>
              </p>
              <ul className="mt-3 space-y-1 text-sm">
                {payPerUse ? <li>Sem mensalidade</li> : <li>Até <strong>{Number(p.included).toLocaleString("pt-BR")}</strong> pessoas por mês</li>}
                {each !== null && <li>{brl(each)} por pessoa dentro do plano</li>}
                {!payPerUse && p.extra_price ? <li>Pessoa a mais: {brl(Number(p.extra_price))}</li> : null}
                {p.min_months > 0 && <li>Fidelidade de {p.min_months} {p.min_months === 1 ? "mês" : "meses"}</li>}
              </ul>
              {p.description && <p className="mt-3 text-sm text-muted-foreground">{p.description}</p>}
            </div>
          );
        })}
        <div className="flex flex-col rounded-2xl border-2 border-dashed p-5">
          <h3 className="text-lg font-extrabold">Sob medida</h3>
          <p className="mt-2 text-sm text-muted-foreground">
            Mais de 2.000 pessoas por mês, várias unidades ou contrato próprio: nosso comercial analisa e monta a proposta com você.
          </p>
          {salesLink && (
            <Button asChild variant="outline" className="mt-auto">
              <a href={salesLink} target="_blank" rel="noreferrer"><MessageCircle /> Falar com o comercial</a>
            </Button>
          )}
        </div>
      </div>
      <p className="mt-4 text-center text-xs text-muted-foreground">Valores por período de 30 dias. Você escolhe ou troca de plano em Financeiro depois do cadastro.</p>
    </section>
  );
}

/** Packages of people (0183): no monthly fee; pay only for who entered. */
function PublicPackages({ data, salesLink }: { data: { extra_price: number; packages: { name: string; people: number; price: number }[] }; salesLink: string | null }) {
  return (
    <section id="planos" className="mx-auto max-w-6xl px-5 py-14">
      <h2 className="text-center text-3xl font-extrabold">Preços</h2>
      <p className="mx-auto mt-2 max-w-xl text-center text-muted-foreground">
        Sem mensalidade. Você paga só por quem entrou para trabalhar: quem faltou não conta, e quem trabalha vários dias no mesmo evento conta uma vez.
      </p>
      <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <div className="flex flex-col rounded-2xl border bg-card p-5 shadow-card">
          <h3 className="text-lg font-extrabold">Sem pacote</h3>
          <p className="mt-2 text-3xl font-extrabold">{brl(Number(data.extra_price))}<span className="text-base font-semibold text-muted-foreground"> por pessoa</span></p>
          <p className="mt-3 text-sm">Cobrado depois de cada evento. Nada para pagar antes.</p>
        </div>
        {data.packages.map((p) => (
          <div key={p.name} className="flex flex-col rounded-2xl border bg-card p-5 shadow-card">
            <h3 className="text-lg font-extrabold">Pacote {p.name}</h3>
            <p className="mt-2 text-3xl font-extrabold">{brl(Number(p.price))}</p>
            <ul className="mt-3 space-y-1 text-sm">
              <li>{brl(Number(p.price) / p.people)} por pessoa</li>
              <li>Vale 12 meses</li>
              <li>Passou do pacote? O evento não para: você paga o que passou depois.</li>
            </ul>
          </div>
        ))}
      </div>
      {salesLink && (
        <div className="mt-6 text-center">
          <Button asChild variant="outline"><a href={salesLink} target="_blank" rel="noreferrer"><MessageCircle /> Mais de 2.000 pessoas? Falar com o comercial</a></Button>
        </div>
      )}
    </section>
  );
}
