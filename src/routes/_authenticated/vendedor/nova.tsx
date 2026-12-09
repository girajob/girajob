import { createFileRoute, Link } from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { CheckCircle2, Copy, MessageCircle } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Field, PageHeader } from "@/components/gj";
import { fetchCep, fetchCnpj } from "@/lib/br-lookup";
import { maskCep, maskPhone, onlyDigits } from "@/lib/masks";
import { isValidCpf } from "@/lib/cpf";
import { DocumentField } from "@/components/document-field";
import { errMsg } from "@/lib/format";
import { ownerInviteUrl, ownerInviteWhatsapp } from "@/lib/seller";

export const Route = createFileRoute("/_authenticated/vendedor/nova")({
  head: () => ({ meta: [{ title: "Cadastrar empresa — GiraJob" }] }),
  component: NewClient,
});

const empty = { name: "", document: "", phone: "", postal_code: "", address_line: "", address_number: "", address_complement: "", address_district: "", city: "", state: "", description: "", owner_name: "", owner_contact: "" };

function NewClient() {
  const qc = useQueryClient();
  const [f, setF] = useState(empty);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<{ url: string; name: string; owner: string; contact: string } | null>(null);
  const set = (k: keyof typeof empty) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setF((p) => ({ ...p, [k]: e.target.value }));

  async function byCnpj(value = f.document) {
    const digits = value.replace(/\D/g, "");
    if (digits.length !== 14) return;
    const info = await fetchCnpj(digits);
    if (!info) { toast.error("CNPJ não encontrado"); return; }
    setF((p) => ({ ...p, name: p.name.trim() || info.nome_fantasia || info.razao_social, postal_code: p.postal_code || maskCep(info.cep),
      phone: p.phone || maskPhone(info.telefone), address_number: p.address_number || info.numero, address_complement: p.address_complement || info.complemento,
      address_line: p.address_line || info.logradouro, address_district: p.address_district || info.bairro, city: p.city || info.municipio, state: p.state || info.uf }));
    toast.success("Dados preenchidos pelo CNPJ");
  }
  async function byCep(value = f.postal_code) {
    const digits = value.replace(/\D/g, "");
    if (digits.length !== 8) return;
    const info = await fetchCep(digits);
    if (info) setF((p) => ({ ...p, address_line: p.address_line || info.logradouro, address_district: p.address_district || info.bairro, city: p.city || info.localidade, state: p.state || info.uf }));
  }

  async function save() {
    if (f.name.trim().length < 2) { toast.error("Informe o nome da empresa"); return; }
    const d = f.document.replace(/\D/g, "");
    if (d && d.length !== 11 && d.length !== 14) { toast.error("Complete o CNPJ ou o CPF"); return; }
    if (d.length === 11 && !isValidCpf(d)) { toast.error("CPF inválido"); return; }
    setBusy(true);
    const { data, error } = await supabase.rpc("seller_create_company", { _data: f });
    setBusy(false);
    if (error) { toast.error(errMsg(error)); return; }
    const token = (data as { token: string }).token;
    setDone({ url: ownerInviteUrl(window.location.origin, token), name: f.name.trim(), owner: f.owner_name, contact: f.owner_contact });
    void qc.invalidateQueries({ queryKey: ["seller-companies"] });
  }

  if (done) {
    return (
      <div className="mx-auto max-w-lg space-y-5 rounded-2xl border bg-card p-6 text-center shadow-card">
        <CheckCircle2 className="mx-auto size-12 text-success" />
        <h1 className="font-display text-2xl font-extrabold">{done.name} está pronta</h1>
        <p className="text-muted-foreground">Agora mande o link para o responsável. Ele entra com o e-mail ou Google, vira o dono da empresa e já pode publicar (as vagas passam pela análise da GiraJob). O link vale 30 dias e só funciona uma vez.</p>
        <div className="grid gap-2">
          <Button asChild variant="cta" size="lg"><a href={ownerInviteWhatsapp(done.url, done.name, done.owner || null, done.contact || null)} target="_blank" rel="noopener noreferrer"><MessageCircle /> Mandar no WhatsApp</a></Button>
          <Button variant="outline" onClick={async () => { try { await navigator.clipboard.writeText(done.url); toast.success("Link copiado"); } catch { toast.info(done.url); } }}><Copy /> Copiar link</Button>
          <Button asChild variant="ghost"><Link to="/vendedor">Ver minhas empresas</Link></Button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader title="Cadastrar empresa" subtitle="Preencha os dados do cliente. A empresa já entra aprovada; o responsável ativa pelo link que você mandar." />
      <section className="space-y-4 rounded-2xl border bg-card p-5 shadow-card">
        <h2 className="font-extrabold">Empresa</h2>
        <div className="grid gap-4 sm:grid-cols-2">
          <DocumentField value={f.document} onChange={(v) => setF((p) => ({ ...p, document: v }))} onCnpjComplete={(v) => void byCnpj(v)} />
          <Field label="Nome da empresa ou do responsável"><Input value={f.name} onChange={set("name")} /></Field>
          <Field label="Telefone da empresa"><Input value={f.phone} onChange={(e) => setF((p) => ({ ...p, phone: maskPhone(e.target.value) }))} inputMode="tel" placeholder="(11) 99999-9999" maxLength={15} /></Field>
          <Field label="CEP"><Input value={f.postal_code} onChange={(e) => { const v = maskCep(e.target.value); setF((p) => ({ ...p, postal_code: v })); if (onlyDigits(v).length === 8 && onlyDigits(v) !== onlyDigits(f.postal_code)) void byCep(v); }} maxLength={9} inputMode="numeric" /></Field>
          <Field label="Endereço"><Input value={f.address_line} onChange={set("address_line")} /></Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Número"><Input value={f.address_number} onChange={set("address_number")} /></Field>
            <Field label="Complemento"><Input value={f.address_complement} onChange={set("address_complement")} /></Field>
          </div>
          <Field label="Bairro"><Input value={f.address_district} onChange={set("address_district")} /></Field>
          <div className="grid grid-cols-[1fr_5rem] gap-3">
            <Field label="Cidade"><Input value={f.city} onChange={set("city")} /></Field>
            <Field label="UF"><Input value={f.state} onChange={set("state")} maxLength={2} /></Field>
          </div>
        </div>
        <Field label="Sobre a empresa (opcional)"><Textarea value={f.description} onChange={set("description")} rows={2} /></Field>
      </section>
      <section className="space-y-4 rounded-2xl border bg-card p-5 shadow-card">
        <h2 className="font-extrabold">Responsável</h2>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Nome"><Input value={f.owner_name} onChange={set("owner_name")} /></Field>
          <Field label="WhatsApp" hint="Para abrir a conversa com o link pronto"><Input value={f.owner_contact} onChange={(e) => setF((p) => ({ ...p, owner_contact: maskPhone(e.target.value) }))} maxLength={15} inputMode="tel" placeholder="(11) 90000-0000" /></Field>
        </div>
      </section>
      <Button variant="cta" size="lg" disabled={busy} onClick={() => void save()}>{busy ? "Salvando…" : "Cadastrar e gerar link"}</Button>
    </div>
  );
}
