import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Field, PageHeader, Spinner } from "@/components/gj";
import { DocumentField } from "@/components/document-field";
import { errMsg } from "@/lib/format";
import { isValidCpf } from "@/lib/cpf";
import { maskPhone } from "@/lib/masks";
import { sellerProfileProblem } from "@/lib/seller";
import { sellerProfileQuery } from "@/lib/seller-queries";

export const Route = createFileRoute("/_authenticated/vendedor/dados")({
  head: () => ({ meta: [{ title: "Meus dados — GiraJob" }] }),
  component: SellerData,
});

function SellerData() {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const q = useQuery(sellerProfileQuery);
  const [f, setF] = useState({ full_name: "", document: "", phone: "", pix_key: "" });
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const p = q.data;
    if (p) setF({ full_name: p.full_name ?? "", document: p.document ?? "", phone: p.phone ? maskPhone(p.phone) : "", pix_key: p.pix_key ?? "" });
  }, [q.data]);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    const problem = sellerProfileProblem(f, isValidCpf);
    if (problem) { toast.error(problem); return; }
    const first = !q.data?.done;
    setBusy(true);
    const { error } = await supabase.rpc("set_my_seller_profile", { _data: { ...f, full_name: f.full_name.trim(), pix_key: f.pix_key.trim() } });
    setBusy(false);
    if (error) { toast.error(errMsg(error)); return; }
    await qc.invalidateQueries({ queryKey: sellerProfileQuery.queryKey });
    void qc.invalidateQueries({ queryKey: ["seller-statement"] });
    toast.success(first ? "Tudo pronto! Bem-vindo à área do vendedor." : "Dados salvos");
    if (first) navigate({ to: "/vendedor" });
  }

  if (q.isLoading) return <Spinner />;
  if (q.isError || !q.data) return <p role="alert" className="text-destructive">Não foi possível carregar os seus dados.</p>;
  const first = !q.data.done;
  return (
    <div className="mx-auto max-w-xl space-y-6">
      <PageHeader title={first ? "Seus dados" : "Meus dados"}
        subtitle={first ? "Antes de começar, precisamos saber quem é você e para onde mandar as suas comissões." : "Para onde a GiraJob paga as suas comissões. Mudou algo? Atualize aqui."} />
      <form onSubmit={(e) => void save(e)} className="space-y-4 rounded-2xl border bg-card p-5 shadow-card">
        <Field label="Nome completo"><Input value={f.full_name} onChange={(e) => setF({ ...f, full_name: e.target.value })} maxLength={120} autoComplete="name" /></Field>
        <DocumentField value={f.document} onChange={(v) => setF((p) => ({ ...p, document: v }))}
          emptyHint="Seu CPF ou, se você emite nota por uma empresa, o CNPJ dela." />
        <Field label="Telefone (WhatsApp)">
          <Input value={f.phone} onChange={(e) => setF({ ...f, phone: maskPhone(e.target.value) })} inputMode="tel" autoComplete="tel" placeholder="(31) 99999-9999" />
        </Field>
        <Field label="Chave Pix" hint="Os saques vão para esta chave. Use uma chave no seu nome ou da sua empresa.">
          <Input value={f.pix_key} onChange={(e) => setF({ ...f, pix_key: e.target.value })} maxLength={140} placeholder="CPF, e-mail, telefone ou chave aleatória" />
        </Field>
        <Button type="submit" variant="cta" className="w-full" disabled={busy}>{first ? "Salvar e começar" : "Salvar"}</Button>
      </form>
    </div>
  );
}
