import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Gift, Plus, Save } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { MoneyInput } from "@/components/money-input";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { brl, errMsg } from "@/lib/format";
import { moneyNumber, moneyText } from "@/lib/masks";
import { unitPrice } from "@/lib/packages";

type Pkg = { id: string; name: string; people: number; price: number; active: boolean };
type Row = { id: string | null; name: string; people: string; price: string; active: boolean };

/** Admin → Planos: turn package billing on, edit the packages and the price per person without package. */
export function AdminPackages() {
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ["admin-person-packages"],
    queryFn: async () => {
      const { data, error } = await supabase.rpc("admin_person_packages");
      if (error) throw error;
      return data as unknown as { on: boolean; extra_price: number; packages: Pkg[] };
    },
  });
  const [edit, setEdit] = useState<Row | null>(null);
  const [extra, setExtra] = useState<string | null>(null);
  const refresh = () => void qc.invalidateQueries({ queryKey: ["admin-person-packages"] });

  async function setting(key: string, value: unknown, ok: string) {
    const { error } = await supabase.rpc("set_platform_setting", { _key: key, _value: value as never });
    if (error) { toast.error(errMsg(error)); return; }
    toast.success(ok);
    refresh();
  }
  async function save() {
    if (!edit) return;
    const people = Number(edit.people), price = moneyNumber(edit.price);
    if (!edit.name.trim() || !(people > 0) || !(price > 0)) { toast.error("Preencha nome, pessoas e preço"); return; }
    // SQL accepts NULL to create a package; generated RPC types omit nullability.
    const { error } = await supabase.rpc("admin_save_person_package", { _id: edit.id as string, _name: edit.name, _people: people, _price: price, _active: edit.active });
    if (error) { toast.error(errMsg(error)); return; }
    setEdit(null);
    refresh();
  }
  if (!q.data) return null;
  const d = q.data;
  return (
    <section className="space-y-3 rounded-2xl border bg-card p-4 shadow-card">
      <label className="flex cursor-pointer items-start gap-3 text-sm">
        <Switch className="mt-0.5" checked={d.on} onCheckedChange={(v) => void setting("cobranca_pacotes", v, v ? "Cobrança por pacotes de pessoas ligada" : "Cobrança por pacotes desligada")} />
        <span><strong className="block">Cobrar por pacotes de pessoas</strong>
          <span className="text-muted-foreground">Ligado: empresas sem plano mensal compram saldo de pessoas (ou pagam por pessoa depois do evento). Quem já tem plano mensal ou cortesia continua como está.</span></span>
      </label>
      <div className="flex flex-wrap items-end gap-2 text-sm">
        <label className="font-semibold">Preço por pessoa sem pacote
          <MoneyInput className="mt-1 w-36" value={extra ?? moneyText(d.extra_price)} onValueChange={setExtra} />
        </label>
        {extra !== null && <Button size="sm" onClick={() => { void setting("pessoa_sem_pacote_preco", moneyNumber(extra), "Preço salvo"); setExtra(null); }}><Save /> Salvar</Button>}
      </div>
      <ul className="divide-y rounded-xl border">
        {d.packages.map((p) => (
          <li key={p.id} className="flex flex-wrap items-center gap-3 p-3 text-sm">
            <span className="min-w-0 flex-1"><strong>{p.name}</strong> · {p.people.toLocaleString("pt-BR")} pessoas · {brl(p.price)} ({brl(unitPrice(p))} por pessoa){!p.active && <span className="ml-2 text-muted-foreground">(oculto)</span>}</span>
            <Button size="sm" variant="ghost" onClick={() => setEdit({ id: p.id, name: p.name, people: String(p.people), price: moneyText(p.price), active: p.active })}>Editar</Button>
          </li>
        ))}
      </ul>
      <Button size="sm" variant="outline" onClick={() => setEdit({ id: null, name: "", people: "", price: "", active: true })}><Plus /> Novo pacote</Button>
      {edit && (
        <Dialog open onOpenChange={(o) => { if (!o) setEdit(null); }}>
          <DialogContent className="max-w-sm">
            <DialogHeader><DialogTitle>{edit.id ? "Editar pacote" : "Novo pacote"}</DialogTitle>
              <DialogDescription>Mudar o preço vale para as próximas compras. Quem já comprou mantém o que pagou.</DialogDescription></DialogHeader>
            <div className="space-y-3 text-sm">
              <label className="block font-semibold">Nome<Input className="mt-1" value={edit.name} maxLength={60} onChange={(e) => setEdit({ ...edit, name: e.target.value })} placeholder="Ex.: 1.000 pessoas" /></label>
              <label className="block font-semibold">Pessoas<Input className="mt-1" inputMode="numeric" value={edit.people} onChange={(e) => setEdit({ ...edit, people: e.target.value.replace(/\D/g, "") })} /></label>
              <label className="block font-semibold">Preço<MoneyInput className="mt-1" value={edit.price} onValueChange={(v) => setEdit({ ...edit, price: v })} /></label>
              <label className="flex items-center gap-2 font-semibold"><Switch checked={edit.active} onCheckedChange={(v) => setEdit({ ...edit, active: v })} /> Aparece para as empresas</label>
            </div>
            <DialogFooter><Button variant="ghost" onClick={() => setEdit(null)}>Cancelar</Button><Button onClick={() => void save()}>Salvar</Button></DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </section>
  );
}

/** Admin → Auditoria: give people to a company's balance (courtesy, test or negotiation). */
export function GrantPeopleButton({ companyId, name }: { companyId: string; name: string }) {
  const [open, setOpen] = useState(false);
  const [people, setPeople] = useState("");
  const [note, setNote] = useState("");
  async function grant() {
    const { error } = await supabase.rpc("admin_grant_people", { _company: companyId, _people: Number(people), _note: note });
    if (error) { toast.error(errMsg(error)); return; }
    toast.success(`${people} pessoas adicionadas ao saldo de ${name}`);
    setOpen(false); setPeople(""); setNote("");
  }
  return (
    <>
      <Button size="sm" variant="ghost" onClick={() => setOpen(true)}><Gift /> Dar saldo</Button>
      {open && (
        <Dialog open onOpenChange={(o) => { if (!o) setOpen(false); }}>
          <DialogContent className="max-w-sm">
            <DialogHeader><DialogTitle>Dar saldo de pessoas</DialogTitle>
              <DialogDescription>{name} ganha pessoas no saldo, sem cobrança. Vale 12 meses e fica na auditoria.</DialogDescription></DialogHeader>
            <div className="space-y-3 text-sm">
              <label className="block font-semibold">Pessoas<Input className="mt-1" inputMode="numeric" value={people} onChange={(e) => setPeople(e.target.value.replace(/\D/g, ""))} /></label>
              <label className="block font-semibold">Motivo<Input className="mt-1" value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} placeholder="Ex.: cortesia de lançamento" /></label>
            </div>
            <DialogFooter><Button variant="ghost" onClick={() => setOpen(false)}>Cancelar</Button><Button disabled={!Number(people)} onClick={() => void grant()}>Dar saldo</Button></DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </>
  );
}
