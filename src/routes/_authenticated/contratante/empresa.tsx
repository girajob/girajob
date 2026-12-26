import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { WelcomeCelebration } from "@/components/welcome-celebration";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { CompanyLogo, Field, PageHeader, Spinner } from "@/components/gj";
import { uploadMedia } from "@/lib/media";
import { NoticeSettings } from "@/components/notices";
import { useMe } from "@/lib/session";
import { fetchCep, fetchCnpj } from "@/lib/br-lookup";
import { maskCep, maskPhone, onlyDigits } from "@/lib/masks";
import { isValidCpf } from "@/lib/cpf";
import { DocumentField } from "@/components/document-field";
import { errMsg } from "@/lib/format";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/contratante/empresa")({
  head: () => ({ meta: [{ title: "Minha empresa — GiraJob" }] }),
  component: Company,
});

const empty = { name: "", document: "", phone: "", city: "", state: "", description: "", postal_code: "", address_line: "", address_number: "", address_complement: "", address_district: "" };

function Company() {
  const { data: me, isLoading } = useMe();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [welcome, setWelcome] = useState(false);
  const [f, setF] = useState(empty);
  const [busy, setBusy] = useState(false);
  const [looking, setLooking] = useState(false);
  useEffect(() => {
    const c = me?.company;
    if (c) setF({
      name: c.name, document: c.document ?? "", phone: c.phone ?? "", city: c.city ?? "", state: c.state ?? "", description: c.description ?? "",
      postal_code: c.postal_code ?? "", address_line: c.address_line ?? "", address_number: c.address_number ?? "",
      address_complement: c.address_complement ?? "", address_district: c.address_district ?? "",
    });
  }, [me?.company]);
  if (isLoading || !me) return <Spinner />;
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setF({ ...f, [k]: e.target.value });

  async function lookupCnpj(value = f.document) {
    const digits = value.replace(/\D/g, "");
    if (digits.length !== 14) return;
    setLooking(true);
    const info = await fetchCnpj(digits);
    setLooking(false);
    if (!info) { toast.error("CNPJ não encontrado"); return; }
    setF((p) => ({
      ...p,
      name: p.name.trim() || info.nome_fantasia || info.razao_social,
      phone: p.phone || maskPhone(info.telefone),
      postal_code: p.postal_code || maskCep(info.cep),
      address_line: p.address_line || info.logradouro,
      address_number: p.address_number || info.numero,
      address_complement: p.address_complement || info.complemento,
      address_district: p.address_district || info.bairro,
      city: p.city || info.municipio,
      state: p.state || info.uf,
    }));
    toast.success("Dados da empresa preenchidos pelo CNPJ");
  }

  async function lookupCep(value = f.postal_code) {
    const digits = value.replace(/\D/g, "");
    if (digits.length !== 8) return;
    setLooking(true);
    const info = await fetchCep(digits);
    setLooking(false);
    if (!info) { toast.error("CEP não encontrado"); return; }
    setF((p) => ({ ...p, address_line: info.logradouro || p.address_line, address_district: info.bairro || p.address_district, city: info.localidade || p.city, state: info.uf || p.state }));
    toast.success("Endereço preenchido — falta só o número");
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (f.name.trim().length < 2) { toast.error("Informe o nome da empresa"); return; }
    const d = f.document.replace(/\D/g, "");
    if (d && d.length !== 11 && d.length !== 14) { toast.error("Complete o CNPJ ou o CPF"); return; }
    if (d.length === 11 && !isValidCpf(d)) { toast.error("CPF inválido"); return; }
    if (f.state && !/^[A-Za-z]{2}$/.test(f.state)) { toast.error("Use a sigla do estado (ex.: SP)"); return; }
    setBusy(true);
    const row = {
      ...f, name: f.name.trim(), state: f.state.toUpperCase() || null,
      postal_code: f.postal_code || null, address_line: f.address_line || null, address_number: f.address_number || null,
      address_complement: f.address_complement || null, address_district: f.address_district || null,
    };
    const { error } = me!.company
      ? await supabase.from("companies").update(row).eq("id", me!.company.id)
      : await supabase.from("companies").insert({ ...row, owner_id: me!.user.id });
    setBusy(false);
    if (error) { toast.error(errMsg(error)); return; }
    const first = !me!.company;
    if (!first) toast.success("Empresa salva!");
    await qc.invalidateQueries({ queryKey: ["me"] });
    if (first) setWelcome(true);
  }

  return (
    <div className="max-w-2xl">
      {welcome && (
        <WelcomeCelebration title="Empresa cadastrada! 🎉" text="A GiraJob vai conferir o cadastro. Enquanto isso, escolha o seu plano e prepare a primeira vaga." onClose={() => navigate({ to: "/contratante" })}>
          <Button variant="cta" size="lg" onClick={() => navigate({ to: "/contratante/plano" })}>Escolher meu plano</Button>
          <Button variant="outline" onClick={() => navigate({ to: "/contratante/vagas/nova" })}>Publicar vaga</Button>
          <Button variant="ghost" onClick={() => navigate({ to: "/contratante" })}>Depois</Button>
        </WelcomeCelebration>
      )}
      <PageHeader title={me.company ? "Minha empresa" : "Cadastre sua empresa"} subtitle="Essas informações aparecem nas suas vagas." />
      {me.company && <LogoBlock company={me.company} userId={me.user.id} />}
      <form onSubmit={save} className="space-y-4 rounded-2xl border bg-card p-5 shadow-card">
        <DocumentField value={f.document} onChange={(v) => setF((p) => ({ ...p, document: v }))} onCnpjComplete={(v) => void lookupCnpj(v)} />
        <Field label="Nome da empresa *"><Input value={f.name} onChange={set("name")} maxLength={120} /></Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Telefone"><Input value={f.phone} onChange={(e) => setF((p) => ({ ...p, phone: maskPhone(e.target.value) }))} inputMode="tel" placeholder="(11) 99999-9999" maxLength={15} /></Field>
          <Field label="CEP" hint="Preenche rua, bairro e cidade sozinho.">
            <Input value={f.postal_code} onChange={(e) => { const v = maskCep(e.target.value); setF((p) => ({ ...p, postal_code: v })); if (onlyDigits(v).length === 8 && onlyDigits(v) !== onlyDigits(f.postal_code)) void lookupCep(v); }} maxLength={9} inputMode="numeric" placeholder="00000-000" />
          </Field>
          <Field label="Rua"><Input value={f.address_line} onChange={set("address_line")} maxLength={120} /></Field>
          <Field label="Bairro"><Input value={f.address_district} onChange={set("address_district")} maxLength={80} /></Field>
          <Field label="Número"><Input value={f.address_number} onChange={set("address_number")} maxLength={10} /></Field>
          <Field label="Complemento"><Input value={f.address_complement} onChange={set("address_complement")} maxLength={60} placeholder="Opcional" /></Field>
          <Field label="Cidade"><Input value={f.city} onChange={set("city")} maxLength={80} /></Field>
          <Field label="Estado (UF)"><Input value={f.state} onChange={set("state")} maxLength={2} /></Field>
        </div>
        <Field label="Sobre"><Textarea value={f.description} onChange={set("description")} maxLength={1000} /></Field>
        <Button variant="cta" disabled={busy || looking}>{busy ? "Salvando…" : looking ? "Consultando…" : "Salvar"}</Button>
      </form>
      {me.company && <PayRuleBlock companyId={me.company.id} />}
      {me.company && <div className="mt-6"><NoticeSettings audience="company" /></div>}
    </div>
  );
}

const LOGO_TYPES = ["image/png", "image/jpeg", "image/webp"];

/** Lets the owner upload, replace or remove the company logo (companies.logo_url, private media bucket). */
function LogoBlock({ company, userId }: { company: { id: string; name: string; logo_url: string | null }; userId: string }) {
  const qc = useQueryClient();
  const [busy, setBusy] = useState(false);

  async function setLogo(path: string | null) {
    const { error } = await supabase.from("companies").update({ logo_url: path }).eq("id", company.id);
    if (error) throw error;
    await qc.invalidateQueries({ queryKey: ["me"] });
  }

  async function onFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (!LOGO_TYPES.includes(file.type)) { toast.error("Use uma imagem PNG, JPG ou WebP."); return; }
    if (file.size > 2 * 1024 * 1024) { toast.error("A logo pode ter até 2 MB."); return; }
    setBusy(true);
    try {
      await setLogo(await uploadMedia(userId, file, "logo"));
      toast.success("Logo atualizada!");
    } catch (err) {
      toast.error(errMsg(err));
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    setBusy(true);
    try { await setLogo(null); toast.success("Logo removida"); }
    catch (err) { toast.error(errMsg(err)); }
    finally { setBusy(false); }
  }

  return (
    <section className="mb-4 flex flex-wrap items-center gap-5 rounded-2xl border-2 border-dashed bg-card p-5">
      <CompanyLogo name={company.name} path={company.logo_url} size="lg" />
      <div className="min-w-0 flex-1 space-y-3">
        <div>
          <h2 className="font-bold">Logo da empresa</h2>
          <p className="text-sm text-muted-foreground">Aparece no seu portal e nas suas vagas. PNG, JPG ou WebP, até 2 MB, de preferência quadrada.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button asChild disabled={busy}>
            <label className="cursor-pointer">
              {busy ? "Enviando…" : company.logo_url ? "Trocar logo" : "Enviar logo"}
              <input type="file" accept={LOGO_TYPES.join(",")} className="sr-only" onChange={onFile} disabled={busy} />
            </label>
          </Button>
          {company.logo_url && <Button type="button" variant="ghost" disabled={busy} onClick={remove}>Remover</Button>}
        </div>
      </div>
    </section>
  );
}

/** When the payment line appears: at the end of the event (default) or only after the exit is registered (0270). */
function PayRuleBlock({ companyId }: { companyId: string }) {
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ["pay-requires-exit", companyId],
    queryFn: async () => {
      const { data, error } = await supabase.from("companies").select("pay_requires_exit").eq("id", companyId).maybeSingle();
      if (error) throw error;
      return !!data?.pay_requires_exit;
    },
  });
  const [busy, setBusy] = useState(false);
  async function set(on: boolean) {
    setBusy(true);
    const { error } = await supabase.rpc("set_company_pay_requires_exit", { _company: companyId, _on: on });
    setBusy(false);
    if (error) { toast.error(errMsg(error)); return; }
    toast.success(on ? "Pagamento só depois da saída registrada" : "Pagamento liberado no fim do evento");
    void qc.invalidateQueries({ queryKey: ["pay-requires-exit", companyId] });
  }
  const on = q.data ?? false;
  const options = [
    { v: false, t: "No fim do evento", d: "Quem entrou vai para a lista de pagamento quando a saída é registrada ou quando o evento termina, mesmo sem saída." },
    { v: true, t: "Só depois da saída registrada", d: "A pessoa só vai para a lista de pagamento depois que a portaria registra a saída. Se ninguém registrar, a saída automática do sistema precisa ser confirmada em Pagamentos." },
  ];
  return (
    <section className="mt-6 space-y-3 rounded-2xl border bg-card p-5 shadow-card">
      <div>
        <h2 className="font-bold">Quando liberar o pagamento</h2>
        <p className="text-sm text-muted-foreground">Vale para todos os eventos da empresa. Quem saiu sem pagamento nunca entra na lista.</p>
      </div>
      <div className="grid gap-2">
        {options.map((o) => (
          <button key={String(o.v)} type="button" aria-pressed={on === o.v} disabled={busy || q.isLoading} onClick={() => on !== o.v && void set(o.v)}
            className={cn("rounded-xl border-2 p-3 text-left", on === o.v ? "border-primary bg-primary-soft/50" : "border-border")}>
            <span className="block font-bold">{o.t}</span>
            <span className="block text-sm text-muted-foreground">{o.d}</span>
          </button>
        ))}
      </div>
    </section>
  );
}
