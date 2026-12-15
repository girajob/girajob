import { createFileRoute } from "@tanstack/react-router";
import { moneyNumber, moneyText } from "@/lib/masks";
import { MoneyInput } from "@/components/money-input";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Eye, EyeOff, Pencil, Plus, Save, Tags, Trash2, X } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { RoleIcon } from "@/components/role-icon";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { EmptyState, Field, PageHeader, Spinner, StatusPill } from "@/components/gj";
import { useMe } from "@/lib/session";
import { brl, errMsg } from "@/lib/format";
import { priceCatalogQuery } from "@/lib/price-catalog";

const TILE_COLORS = [
  { main: "#5b12e0", soft: "#efe7ff" }, { main: "#d9531e", soft: "#fde9dc" }, { main: "#1f8a55", soft: "#dcf3e5" },
  { main: "#1f4fa3", soft: "#e0eafb" }, { main: "#b06a12", soft: "#fdf0cc" }, { main: "#b0236b", soft: "#fbe2ef" },
];

export const Route = createFileRoute("/_authenticated/contratante/precos")({
  head: () => ({ meta: [{ title: "Cargos e meus preços — GiraJob" }, { name: "description", content: "Cadastre e edite cargos e valores para montar o quadro de funcionários dos seus eventos." }, { property: "og:title", content: "Cargos e meus preços — GiraJob" }, { property: "og:description", content: "Seu catálogo de cargos e valores para eventos." }, { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" }] }),
  component: Precos,
});

function Precos() {
  const { data: me } = useMe();
  const qc = useQueryClient();
  const companyId = me?.company?.id;
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [amount, setAmount] = useState("");
  const [busy, setBusy] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const items = useQuery(priceCatalogQuery(companyId));

  function reset() {
    setEditingId(null); setName(""); setDescription(""); setAmount("");
  }

  async function add(e: React.FormEvent) {
    e.preventDefault();
    if (!companyId) { toast.error("Cadastre sua empresa primeiro"); return; }
    const value = moneyNumber(amount);
    if (!name.trim()) { toast.error("Informe o nome do item"); return; }
    if (!Number.isFinite(value) || value < 0) { toast.error("Informe um valor válido"); return; }
    setBusy(true);
    const row = {
      company_id: companyId,
      name: name.trim(),
      description: description.trim() || null,
      amount: value,
    };
    const { error } = editingId
      ? await supabase.from("price_catalog").update(row).eq("id", editingId).eq("company_id", companyId)
      : await supabase.from("price_catalog").insert(row);
    setBusy(false);
    if (error) { toast.error(errMsg(error)); return; }
    toast.success(editingId ? "Preço atualizado" : "Item adicionado ao catálogo");
    reset();
    qc.invalidateQueries({ queryKey: ["price-catalog", companyId] });
  }

  async function toggle(id: string, active: boolean) {
    const { error } = await supabase.from("price_catalog").update({ active: !active }).eq("id", id);
    if (error) { toast.error(errMsg(error)); return; }
    qc.invalidateQueries({ queryKey: ["price-catalog", companyId] });
  }

  async function remove(id: string) {
    const { error } = await supabase.from("price_catalog").delete().eq("id", id);
    if (error) { toast.error(errMsg(error)); return; }
    toast.success("Item removido");
    qc.invalidateQueries({ queryKey: ["price-catalog", companyId] });
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Meus preços"
        subtitle="Cargos e valores por pessoa"
      />
      <form onSubmit={add} className="space-y-4 rounded-2xl border bg-card p-5 shadow-card">
        <div className="grid gap-4 sm:grid-cols-[1fr_160px]">
          <Field label="Cargo ou serviço *"><Input aria-label="Cargo ou serviço" value={name} onChange={(e) => setName(e.target.value)} maxLength={120} placeholder="Ex.: Garçom, Caixa, Faxineiro" /></Field>
          <Field label="Valor (R$) *"><MoneyInput value={amount} onValueChange={setAmount} /></Field>
        </div>
        <Field label="Descrição"><Textarea value={description} onChange={(e) => setDescription(e.target.value)} maxLength={500} rows={2} placeholder="Detalhes do que está incluído, condições negociadas…" /></Field>
        <div className="flex flex-wrap gap-2">
          <Button variant="cta" disabled={busy}>{editingId ? <Save /> : <Plus />} {busy ? "Salvando…" : editingId ? "Salvar alterações" : "Adicionar ao catálogo"}</Button>
          {editingId && <Button type="button" variant="outline" onClick={reset} disabled={busy}><X /> Cancelar edição</Button>}
        </div>
      </form>
      {items.isLoading ? <Spinner /> : !items.data?.length ? (
        <EmptyState icon={Tags} title="Catálogo vazio" text="Cadastre acima os serviços e valores que sua empresa cobra." />
      ) : (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
          {items.data.map((it, i) => {
            const c = TILE_COLORS[i % TILE_COLORS.length]!;
            return (
              <div key={it.id} className={`animate-rise flex flex-col rounded-2xl border bg-card p-4 shadow-card ${it.active ? "" : "opacity-60"}`}>
                <div className="flex items-start justify-between gap-2">
                  <span className="grid size-12 place-items-center rounded-2xl" style={{ background: c.soft, color: c.main }}><RoleIcon name={it.name} className="size-6" /></span>
                  {!it.active && <StatusPill status="closed" label="Inativo" />}
                </div>
                <p className="mt-3 line-clamp-2 font-bold leading-tight">{it.name}</p>
                <p className="mt-1 font-display text-xl font-extrabold" style={{ color: c.main }}>{brl(it.amount)}<span className="ml-1 text-xs font-semibold text-muted-foreground">/ diária</span></p>
                {it.description && <p className="mt-1 line-clamp-3 text-xs text-muted-foreground">{it.description}</p>}
                <div className="mt-auto flex items-center gap-1 pt-3">
                  <Button variant="outline" size="sm" className="flex-1" aria-label={`Editar ${it.name}`} onClick={() => { setEditingId(it.id); setName(it.name); setDescription(it.description ?? ""); setAmount(moneyText(it.amount)); window.scrollTo({ top: 0, behavior: "smooth" }); }}><Pencil className="size-4" /> Editar</Button>
                  <Button variant="ghost" size="icon" className="size-8" aria-label={it.active ? `Desativar ${it.name}` : `Ativar ${it.name}`} title={it.active ? "Desativar" : "Ativar"} onClick={() => toggle(it.id, it.active)}>{it.active ? <EyeOff className="size-4" /> : <Eye className="size-4" />}</Button>
                  <Button variant="ghost" size="icon" className="size-8" aria-label={`Excluir ${it.name}`} title="Excluir" onClick={() => remove(it.id)}><Trash2 className="size-4 text-destructive" /></Button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
