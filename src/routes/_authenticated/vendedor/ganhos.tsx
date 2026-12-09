import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { Copy, Share2, Users, Wallet } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Field, PageHeader, Spinner, StatCard, StatusPill } from "@/components/gj";
import { brl, errMsg, fmtDate } from "@/lib/format";
import { termsText, type SellerStatement } from "@/lib/seller";
import { inviteUrl, shareLink } from "@/lib/share";

export const Route = createFileRoute("/_authenticated/vendedor/ganhos")({
  head: () => ({ meta: [{ title: "Meus ganhos — GiraJob" }] }),
  component: SellerEarnings,
});

const WORKER_TEXT = "Estou chamando gente para trabalhar em eventos, bares e restaurantes pela GiraJob: as vagas chegam no celular e o pagamento é combinado antes. Cadastre-se pelo meu link:";

function SellerEarnings() {
  const qc = useQueryClient();
  const st = useQuery({
    queryKey: ["seller-statement"],
    queryFn: async () => {
      const { data, error } = await supabase.rpc("seller_statement");
      if (error) throw error;
      return data as unknown as SellerStatement;
    },
  });
  const code = useQuery({
    queryKey: ["my-referral-code"], staleTime: Infinity,
    queryFn: async () => { const { data, error } = await supabase.rpc("my_referral_code"); if (error) throw error; return data as string; },
  });
  const [pix, setPix] = useState("");
  useEffect(() => { if (st.data) setPix(st.data.terms.pix_key ?? ""); }, [st.data]);

  async function savePix() {
    const { error } = await supabase.rpc("set_my_seller_pix", { _pix: pix });
    if (error) { toast.error(errMsg(error)); return; }
    toast.success("Chave Pix salva");
    void qc.invalidateQueries({ queryKey: ["seller-statement"] });
  }

  if (st.isLoading) return <Spinner />;
  if (st.isError || !st.data) return <p role="alert" className="text-destructive">Não foi possível carregar seus ganhos.</p>;
  const s = st.data;
  const link = code.data ? inviteUrl(window.location.origin, code.data) : "";
  return (
    <div className="space-y-6">
      <PageHeader title="Meus ganhos" subtitle={termsText(s.terms.pro_fee_pct, s.terms.months, "da taxa dos trabalhadores que você trouxe")} />
      {!s.terms.active && <p role="alert" className="rounded-2xl bg-destructive-soft p-4 text-sm font-semibold text-destructive">Sua comissão está pausada. Fale com a GiraJob.</p>}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="A receber" value={brl(s.unpaid)} icon={Wallet} />
        <StatCard label="Ganho neste mês" value={brl(s.earned_month)} icon={Wallet} />
        <StatCard label="Já recebido" value={brl(s.paid)} icon={Wallet} />
        <StatCard label="Trabalhadores" value={s.workers} icon={Users} hint={`${s.workers_worked} já trabalharam`} />
      </div>

      <section className="rounded-2xl border bg-card p-5 shadow-card">
        <h2 className="text-lg font-extrabold">Seu link para trabalhadores</h2>
        <p className="text-sm text-muted-foreground">Quem se cadastrar por ele fica ligado a você. Você ganha quando a pessoa trabalha e a GiraJob recebe a taxa.</p>
        <div className="mt-3 flex flex-wrap gap-2">
          <Button variant="cta" disabled={!link} onClick={() => void shareLink(WORKER_TEXT, link)}><Share2 /> Mandar no WhatsApp</Button>
          <Button variant="outline" disabled={!link} onClick={async () => { try { await navigator.clipboard.writeText(link); toast.success("Link copiado"); } catch { toast.info(link); } }}><Copy /> Copiar link</Button>
        </div>
        {code.data && <p className="mt-2 text-xs text-muted-foreground">Seu código: <strong className="tracking-widest text-foreground">{code.data}</strong></p>}
      </section>

      <section className="rounded-2xl border bg-card p-5 shadow-card">
        <h2 className="mb-2 text-lg font-extrabold">Comissões</h2>
        {!s.recent.length ? <p className="text-sm text-muted-foreground">Ainda não há comissões. Elas aparecem quando alguém que você trouxe trabalha e a GiraJob recebe a taxa.</p> : (
          <ul className="divide-y">
            {s.recent.map((c, i) => (
              <li key={i} className="flex flex-wrap items-center gap-3 py-2.5 text-sm">
                <span className="min-w-0 flex-1"><strong>{c.who}</strong> · {Number(c.pct).toLocaleString("pt-BR")}% de {brl(c.base)}<span className="block text-xs text-muted-foreground">{fmtDate(c.at)}</span></span>
                <strong>{brl(c.amount)}</strong>
                <StatusPill status={c.paid ? "published" : "paused"} label={c.paid ? "Pago" : "A receber"} />
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="grid gap-4 lg:grid-cols-2">
        <div className="rounded-2xl border bg-card p-5 shadow-card">
          <h2 className="mb-2 text-lg font-extrabold">Pagamentos recebidos</h2>
          {!s.payouts.length ? <p className="text-sm text-muted-foreground">Nenhum ainda.</p> : (
            <ul className="divide-y text-sm">{s.payouts.map((p, i) => <li key={i} className="flex justify-between py-2"><span>{fmtDate(p.at)}{p.note ? ` · ${p.note}` : ""}</span><strong>{brl(p.amount)}</strong></li>)}</ul>
          )}
        </div>
        <div className="space-y-3 rounded-2xl border bg-card p-5 shadow-card">
          <h2 className="text-lg font-extrabold">Onde receber</h2>
          <Field label="Sua chave Pix"><Input value={pix} onChange={(e) => setPix(e.target.value)} maxLength={140} placeholder="CPF, e-mail, telefone ou chave aleatória" /></Field>
          <Button variant="outline" onClick={() => void savePix()}>Salvar chave</Button>
        </div>
      </section>
    </div>
  );
}
