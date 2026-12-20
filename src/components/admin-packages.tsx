import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Archive, Crown, Gift, Plus, RotateCcw, Save, Trash2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { MoneyInput } from "@/components/money-input";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { brl, errMsg, fmtDate } from "@/lib/format";
import { moneyNumber, moneyText } from "@/lib/masks";
import { unitPrice } from "@/lib/packages";

type Pkg = { id: string; name: string; people: number; price: number; active: boolean; founders_only: boolean; archived_at: string | null; used: boolean };
type Row = { id: string | null; name: string; people: string; price: string; active: boolean; founders_only: boolean };
type Founder = { company_id: string; name: string; until: string; note: string | null; active: boolean };

/** Admin → Planos: turn package billing on, edit the packages and the price per person without package. */
export function AdminPackages() {
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ["admin-person-packages"],
    queryFn: async () => {
      const { data, error } = await supabase.rpc("admin_person_packages");
      if (error) throw error;
      return data as unknown as { on: boolean; extra_price: number; packages: Pkg[]; founders: Founder[] };
    },
  });
  const [edit, setEdit] = useState<Row | null>(null);
  const [extra, setExtra] = useState<string | null>(null);
  const [removing, setRemoving] = useState<Pkg | null>(null);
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
    const { error } = await supabase.rpc("admin_save_person_package", { _id: edit.id as string, _name: edit.name, _people: people, _price: price, _active: edit.active, _founders_only: edit.founders_only });
    if (error) { toast.error(errMsg(error)); return; }
    setEdit(null);
    refresh();
  }
  async function remove(p: Pkg, archive: boolean | null) {
    // SQL takes NULL to restore; generated RPC types omit nullability.
    const { data, error } = await supabase.rpc("admin_remove_person_package", { _id: p.id, _archive: archive as boolean });
    if (error) { toast.error(errMsg(error)); return; }
    toast.success(data === "excluido" ? "Pacote excluído" : data === "arquivado" ? "Pacote arquivado" : "Pacote restaurado");
    setRemoving(null);
    refresh();
  }
  if (!q.data) return null;
  const d = q.data;
  const live = d.packages.filter((p) => !p.archived_at);
  const archived = d.packages.filter((p) => p.archived_at);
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
        {live.map((p) => (
          <li key={p.id} className="flex flex-wrap items-center gap-2 p-3 text-sm">
            <span className="min-w-0 flex-1"><strong>{p.name}</strong> · {p.people.toLocaleString("pt-BR")} pessoas · {brl(p.price)} ({brl(unitPrice(p))} por pessoa)
              {p.founders_only && <span className="ml-2 inline-flex items-center gap-1 rounded-full bg-cta-soft px-2 py-0.5 text-xs font-bold text-cta-ink"><Crown className="size-3" /> Só fundadores</span>}
              {!p.active && <span className="ml-2 text-muted-foreground">(oculto)</span>}</span>
            <Button size="sm" variant="ghost" onClick={() => setEdit({ id: p.id, name: p.name, people: String(p.people), price: moneyText(p.price), active: p.active, founders_only: p.founders_only })}>Editar</Button>
            <Button size="sm" variant="ghost" className="text-destructive" onClick={() => setRemoving(p)}>{p.used ? <><Archive /> Arquivar</> : <><Trash2 /> Excluir</>}</Button>
          </li>
        ))}
      </ul>
      <Button size="sm" variant="outline" onClick={() => setEdit({ id: null, name: "", people: "", price: "", active: true, founders_only: false })}><Plus /> Novo pacote</Button>
      {archived.length > 0 && (
        <details className="rounded-xl border p-3 text-sm">
          <summary className="cursor-pointer font-semibold text-muted-foreground">Arquivados ({archived.length})</summary>
          <ul className="mt-2 divide-y">
            {archived.map((p) => (
              <li key={p.id} className="flex flex-wrap items-center gap-2 py-2">
                <span className="min-w-0 flex-1 text-muted-foreground">{p.name} · {p.people.toLocaleString("pt-BR")} pessoas · {brl(p.price)}</span>
                <Button size="sm" variant="ghost" onClick={() => void remove(p, null)}><RotateCcw /> Restaurar</Button>
              </li>
            ))}
          </ul>
        </details>
      )}
      <Founders founders={d.founders} hasFounderPackage={live.some((p) => p.founders_only && p.active)} />
      {removing && (
        <Dialog open onOpenChange={(o) => { if (!o) setRemoving(null); }}>
          <DialogContent className="max-w-sm">
            <DialogHeader><DialogTitle>{removing.used ? "Arquivar pacote" : "Excluir pacote"}</DialogTitle>
              <DialogDescription>{removing.used
                ? `${removing.name} já foi comprado ou usado. Ele sai da lista e das ofertas, mas o saldo e o histórico de quem comprou continuam. Dá para restaurar em Arquivados.`
                : `${removing.name} nunca foi comprado. Ele será apagado de vez.`}</DialogDescription></DialogHeader>
            <DialogFooter><Button variant="ghost" onClick={() => setRemoving(null)}>Cancelar</Button>
              <Button variant="destructive" onClick={() => void remove(removing, removing.used)}>{removing.used ? "Arquivar" : "Excluir"}</Button></DialogFooter>
          </DialogContent>
        </Dialog>
      )}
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
              <label className="flex items-start gap-2 font-semibold"><Switch className="mt-0.5" checked={edit.founders_only} onCheckedChange={(v) => setEdit({ ...edit, founders_only: v })} />
                <span>Só para empresas fundadoras<span className="block text-xs font-normal text-muted-foreground">Só as empresas marcadas como Fundadoras veem, compram e são cobradas por este pacote. As demais nunca pagam esse preço.</span></span></label>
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

function Founders({ founders, hasFounderPackage }: { founders: Founder[]; hasFounderPackage: boolean }) {
  return (
    <div className="space-y-2 rounded-xl border p-3 text-sm">
      <p className="flex items-center gap-1.5 font-bold"><Crown className="size-4 text-cta" /> Empresas fundadoras</p>
      <p className="text-muted-foreground">Marque a empresa em Auditoria › Fundadora, com a data em que o preço de fundador termina.{!hasFounderPackage && " Crie um pacote com “Só para empresas fundadoras” ligado para elas terem o preço especial."}</p>
      {founders.length ? (
        <ul className="divide-y">
          {founders.map((f) => (
            <li key={f.company_id} className="flex flex-wrap items-center justify-between gap-2 py-1.5">
              <span><strong>{f.name}</strong>{f.note ? ` · ${f.note}` : ""}</span>
              <span className={f.active ? "font-semibold text-success" : "text-muted-foreground"}>{f.active ? "até" : "terminou em"} {fmtDate(f.until + "T12:00:00")}</span>
            </li>
          ))}
        </ul>
      ) : <p className="text-muted-foreground">Nenhuma empresa fundadora ainda.</p>}
    </div>
  );
}

/** Admin → Auditoria: mark a company as Fundadora until a date (founder-only packages), or remove it. */
export function FounderButton({ companyId, name }: { companyId: string; name: string }) {
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [until, setUntil] = useState("");
  const [note, setNote] = useState("");
  async function save(remove: boolean) {
    // SQL takes NULL to remove; generated RPC types omit nullability.
    const { error } = await supabase.rpc("admin_set_founder", { _company: companyId, _until: (remove ? null : until) as string, _note: note });
    if (error) { toast.error(errMsg(error)); return; }
    toast.success(remove ? `${name} deixou de ser fundadora` : `${name} é fundadora até ${fmtDate(until + "T12:00:00")}`);
    void qc.invalidateQueries({ queryKey: ["admin-person-packages"] });
    setOpen(false);
  }
  return (
    <>
      <Button size="sm" variant="ghost" onClick={() => setOpen(true)}><Crown /> Fundadora</Button>
      {open && (
        <Dialog open onOpenChange={(o) => { if (!o) setOpen(false); }}>
          <DialogContent className="max-w-sm">
            <DialogHeader><DialogTitle>Empresa fundadora</DialogTitle>
              <DialogDescription>{name} passa a ver e comprar os pacotes “Só para fundadores” até a data escolhida, e as pessoas extras saem pelo preço de fundador. Depois disso, valem os pacotes normais. O dono recebe um aviso.</DialogDescription></DialogHeader>
            <div className="space-y-3 text-sm">
              <label className="block font-semibold">Preço de fundador até<Input type="date" className="mt-1" value={until} onChange={(e) => setUntil(e.target.value)} /></label>
              <label className="block font-semibold">Observação<Input className="mt-1" value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} placeholder="Ex.: fundadores BH, 12 meses" /></label>
            </div>
            <DialogFooter className="gap-2">
              <Button variant="ghost" className="text-destructive" onClick={() => void save(true)}>Tirar fundadora</Button>
              <Button disabled={!until} onClick={() => void save(false)}>Salvar</Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </>
  );
}
