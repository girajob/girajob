import { AdminPackages } from "@/components/admin-packages";
import { PlanSimulator } from "@/components/plan-simulator";
import { createFileRoute } from "@tanstack/react-router";
import { moneyNumber, moneyText } from "@/lib/masks";
import { MoneyInput } from "@/components/money-input";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Archive, Pencil, Plus, RotateCcw, Tag, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { EmptyState, Field, PageHeader, Spinner, StatusPill } from "@/components/gj";
import { errMsg } from "@/lib/format";
import { planSummary } from "@/lib/billing";

export const Route = createFileRoute("/_authenticated/admin/planos")({
  head: () => ({ meta: [
    { title: "Planos — GiraJob" },
    { name: "description", content: "Administre os planos e condições de publicação de eventos na GiraJob." },
    { property: "og:title", content: "Planos — GiraJob" },
    { property: "og:description", content: "Administre os planos e condições de publicação de eventos na GiraJob." },
    { property: "og:type", content: "website" },
    { name: "twitter:card", content: "summary" },
  ] }),
  component: Plans,
});

type Plan = { id: string; name: string; kind: string; price: number; events_per_month: number | null; extra_event_price: number | null; min_months: number; public: boolean; active: boolean; description: string | null; companies: number; unit?: string; archived_at?: string | null; used?: boolean };
type Form = { id: string | null; name: string; kind: string; unit: string; price: string; events: string; extra: string; min_months: string; public: boolean; active: boolean; description: string };
const KIND_LABEL: Record<string, string> = { mensal: "Mensal", avulsa: "Vaga avulsa", cortesia: "Cortesia" };
const num = (v: string) => Number(v.replace(",", ".")) || 0;
const money = (v: string) => moneyNumber(v) || 0;
const sel = "h-10 w-full rounded-md border bg-background px-3 text-sm";

function Plans() {
  const qc = useQueryClient();
  const [form, setForm] = useState<Form | null>(null);
  const [busy, setBusy] = useState(false);
  const [removing, setRemoving] = useState<Plan | null>(null);
  const q = useQuery({
    queryKey: ["admin-plans"],
    queryFn: async () => { const { data, error } = await supabase.rpc("admin_plans"); if (error) throw error; return (data ?? []) as Plan[]; },
  });
  const perEvent = useQuery({
    queryKey: ["events-plans-on"],
    queryFn: async () => (await supabase.rpc("events_plans_on")).data === true,
  });
  async function setPerEvent(on: boolean) {
    const { error } = await supabase.rpc("set_platform_setting", { _key: "planos_por_evento", _value: on });
    if (error) { toast.error(errMsg(error)); return; }
    toast.success(on ? "Planos por evento e publicação avulsa voltaram a aparecer para as empresas" : "Planos por evento e publicação avulsa escondidos");
    void qc.invalidateQueries({ queryKey: ["events-plans-on"] });
  }
  const edit = (p?: Plan) => setForm(p ? { id: p.id, name: p.name, kind: p.kind, unit: p.unit ?? "eventos", price: moneyText(p.price), events: String(p.events_per_month ?? ""), extra: moneyText(p.extra_event_price), min_months: String(p.min_months), public: p.public, active: p.active, description: p.description ?? "" }
    : { id: null, name: "", kind: "mensal", unit: "contratacoes", price: "", events: "100", extra: "", min_months: "3", public: true, active: true, description: "" });
  async function save() {
    if (!form) return;
    setBusy(true);
    const { error } = await supabase.rpc("admin_save_plan", { ...(form.id ? { _id: form.id } : {}), _data: {
      name: form.name.trim(), kind: form.kind, unit: form.unit, price: money(form.price), events_per_month: form.kind === "mensal" ? Number(form.events) : null,
      extra_event_price: form.kind === "mensal" ? money(form.extra) : null, min_months: Number(form.min_months) || 0, public: form.public, active: form.active, description: form.description.trim(),
    } });
    setBusy(false);
    if (error) { toast.error(errMsg(error)); return; }
    toast.success("Plano salvo");
    setForm(null);
    void qc.invalidateQueries({ queryKey: ["admin-plans"] });
  }
  async function remove(p: Plan, archive: boolean | null) {
    // SQL takes NULL to restore; generated RPC types omit nullability.
    const { data, error } = await supabase.rpc("admin_remove_plan", { _id: p.id, _archive: archive as boolean });
    if (error) { toast.error(errMsg(error)); return; }
    toast.success(data === "excluido" ? "Plano excluído" : data === "arquivado" ? "Plano arquivado" : "Plano restaurado");
    setRemoving(null);
    void qc.invalidateQueries({ queryKey: ["admin-plans"] });
  }
  const live = (q.data ?? []).filter((p) => !p.archived_at);
  const archived = (q.data ?? []).filter((p) => p.archived_at);
  return (
    <div className="space-y-6">
      <PageHeader title="Planos" subtitle="O que as empresas pagam para publicar. Planos marcados como visíveis aparecem para a empresa escolher; os outros você aplica em Clientes."
        action={<Button variant="cta" onClick={() => edit()}><Plus /> Novo plano</Button>} />
      <label className="flex cursor-pointer items-start gap-3 rounded-2xl border bg-card p-4 text-sm shadow-card">
        <Switch className="mt-0.5" checked={perEvent.data ?? false} disabled={perEvent.isLoading} onCheckedChange={(v) => void setPerEvent(v)} />
        <span><strong className="block">Oferecer planos por evento e publicação avulsa</strong>
          <span className="text-muted-foreground">Desligado: as empresas só veem os planos por pessoa contratada. Os planos por evento continuam valendo para quem já tem.</span></span>
      </label>
      <AdminPackages />
      {q.data && <PlanSimulator plans={live} />}
      <h2 className="pt-2 text-lg font-extrabold">Planos mensais</h2>
      {q.isLoading ? <Spinner /> : !live.length ? <EmptyState icon={Tag} title="Nenhum plano" text="Crie o primeiro plano." /> : (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {live.map((p) => (
            <div key={p.id} className={`flex flex-col rounded-2xl border bg-card p-4 shadow-card ${p.active ? "" : "opacity-60"}`}>
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="text-xs font-bold uppercase tracking-wide text-muted-foreground">{KIND_LABEL[p.kind]}</p>
                  <p className="text-lg font-extrabold">{p.name}</p>
                </div>
                <div className="flex flex-col items-end gap-1">
                  {!p.active && <StatusPill status="closed" label="Inativo" />}
                  {p.active && p.public && <StatusPill status="published" label="Visível" />}
                </div>
              </div>
              <p className="mt-1 text-sm">{planSummary({ kind: p.kind, price: p.price, events: p.events_per_month, extra_price: p.extra_event_price, unit: p.unit })}</p>
              {p.min_months > 0 && <p className="text-xs text-muted-foreground">Fidelidade de {p.min_months} {p.min_months === 1 ? "mês" : "meses"}</p>}
              {p.description && <p className="mt-1 text-xs text-muted-foreground">{p.description}</p>}
              <div className="mt-auto flex items-center justify-between pt-3">
                <span className="text-xs text-muted-foreground">{p.companies} {Number(p.companies) === 1 ? "empresa" : "empresas"}</span>
                <span className="flex gap-1">
                  <Button size="sm" variant="ghost" className="text-destructive" onClick={() => setRemoving(p)}>{p.used ? <><Archive /> Arquivar</> : <><Trash2 /> Excluir</>}</Button>
                  <Button size="sm" variant="outline" onClick={() => edit(p)}><Pencil /> Editar</Button>
                </span>
              </div>
            </div>
          ))}
        </div>
      )}
      {archived.length > 0 && (
        <details className="rounded-2xl border bg-card p-4 text-sm shadow-card">
          <summary className="cursor-pointer font-semibold text-muted-foreground">Planos arquivados ({archived.length})</summary>
          <ul className="mt-2 divide-y">
            {archived.map((p) => (
              <li key={p.id} className="flex flex-wrap items-center gap-2 py-2">
                <span className="min-w-0 flex-1 text-muted-foreground">{p.name} · {planSummary({ kind: p.kind, price: p.price, events: p.events_per_month, extra_price: p.extra_event_price, unit: p.unit })}{Number(p.companies) ? ` · ${p.companies} ${Number(p.companies) === 1 ? "empresa continua nele" : "empresas continuam nele"}` : ""}</span>
                <Button size="sm" variant="ghost" onClick={() => void remove(p, null)}><RotateCcw /> Restaurar</Button>
              </li>
            ))}
          </ul>
        </details>
      )}
      {removing && (
        <Dialog open onOpenChange={(o) => { if (!o) setRemoving(null); }}>
          <DialogContent className="max-w-sm">
            <DialogHeader><DialogTitle>{removing.used ? "Arquivar plano" : "Excluir plano"}</DialogTitle>
              <DialogDescription>{removing.used
                ? `${removing.name} já foi usado. Ele sai da lista e deixa de ser oferecido${Number(removing.companies) ? `; as ${removing.companies} empresas que estão nele continuam com o mesmo plano até você mudar em Clientes` : ""}. Dá para restaurar em Planos arquivados.`
                : `${removing.name} nunca foi usado. Ele será apagado de vez.`}</DialogDescription></DialogHeader>
            <DialogFooter><Button variant="ghost" onClick={() => setRemoving(null)}>Cancelar</Button>
              <Button variant="destructive" onClick={() => void remove(removing, !!removing.used)}>{removing.used ? "Arquivar" : "Excluir"}</Button></DialogFooter>
          </DialogContent>
        </Dialog>
      )}
      <Dialog open={!!form} onOpenChange={(o) => !o && setForm(null)}>
        <DialogContent>
          <DialogHeader><DialogTitle>{form?.id ? "Editar plano" : "Novo plano"}</DialogTitle></DialogHeader>
          {form && (
            <div className="space-y-3">
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Nome"><Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Ex.: Plano 10" /></Field>
                <Field label="Tipo"><select className={sel} value={form.kind} onChange={(e) => setForm({ ...form, kind: e.target.value })}>{Object.entries(KIND_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></Field>
                <Field label={form.kind === "avulsa" ? "Preço por evento (R$)" : form.kind === "mensal" ? "Mensalidade (R$)" : "Preço (R$)"}><MoneyInput value={form.price} onValueChange={(v) => setForm({ ...form, price: v })} disabled={form.kind === "cortesia"} /></Field>
                {form.kind === "mensal" && (
                  <Field label="Cobrar por" hint="Pessoas = quem entrou no evento (faltas não contam)">
                    <select className="h-10 w-full rounded-md border bg-background px-3 text-sm" value={form.unit} onChange={(e) => setForm({ ...form, unit: e.target.value })}>
                      <option value="contratacoes">Pessoas contratadas</option>
                      <option value="eventos">Eventos publicados</option>
                    </select>
                  </Field>
                )}
                {form.kind === "mensal" && <Field label={form.unit === "contratacoes" ? "Pessoas por mês (0 = só paga por pessoa)" : "Eventos por mês"}><Input value={form.events} onChange={(e) => setForm({ ...form, events: e.target.value.replace(/\D/g, "") })} inputMode="numeric" /></Field>}
                {form.kind === "mensal" && <Field label={form.unit === "contratacoes" ? "Preço da pessoa extra (R$)" : "Preço do evento extra (R$)"} hint="Quando passar do limite do mês"><MoneyInput value={form.extra} onValueChange={(v) => setForm({ ...form, extra: v })} /></Field>}
                {form.kind === "mensal" && <Field label="Fidelidade (meses)" hint="Tempo mínimo antes de descer de plano"><Input value={form.min_months} onChange={(e) => setForm({ ...form, min_months: e.target.value.replace(/\D/g, "") })} inputMode="numeric" /></Field>}
              </div>
              <Field label="Descrição (opcional)"><Textarea value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} rows={2} maxLength={400} /></Field>
              <label className="flex items-center gap-2 text-sm font-semibold"><Switch checked={form.public} onCheckedChange={(v) => setForm({ ...form, public: v })} /> A empresa pode escolher este plano sozinha</label>
              <label className="flex items-center gap-2 text-sm font-semibold"><Switch checked={form.active} onCheckedChange={(v) => setForm({ ...form, active: v })} /> Ativo</label>
            </div>
          )}
          <DialogFooter><Button variant="ghost" onClick={() => setForm(null)}>Cancelar</Button><Button variant="cta" disabled={busy || !form?.name.trim()} onClick={() => void save()}>Salvar</Button></DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
