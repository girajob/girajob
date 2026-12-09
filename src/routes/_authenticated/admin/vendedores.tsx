import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Briefcase, Copy, MessageCircle, Pencil, UserPlus, Wallet } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { EmptyState, Field, PageHeader, Spinner, StatusPill } from "@/components/gj";
import { brl, errMsg, fmtDate } from "@/lib/format";
import { sellerInviteUrl, termsText } from "@/lib/seller";
import { whatsappShare } from "@/lib/share";
import { SellerWithdrawals } from "@/components/admin-seller-withdrawals";
import { PendingSellerInvites } from "@/components/admin-seller-invites";

export const Route = createFileRoute("/_authenticated/admin/vendedores")({
  head: () => ({ meta: [{ title: "Vendedores — GiraJob" }] }),
  component: Sellers,
});

type Terms = { pro: string; company: string; months: string; active: boolean };
type Seller = {
  seller_id: string; full_name: string | null; email: string | null; pro_fee_pct: number; company_pct: number; months: number | null;
  active: boolean; pix_key: string | null; workers: number; workers_worked: number; companies: number; earned_total: number; unpaid: number; last_payout: string | null;
  document: string | null; phone: string | null; profile_done: boolean; requested: number | null;
};
const MONTHS = [{ v: "6", l: "6 meses" }, { v: "12", l: "12 meses" }, { v: "24", l: "24 meses" }, { v: "", l: "Sem prazo" }];
const num = (v: string) => Number(v.replace(",", "."));

function TermsFields({ t, set }: { t: Terms; set: (t: Terms) => void }) {
  return (
    <div className="grid gap-3 sm:grid-cols-3">
      <Field label="% da taxa dos trabalhadores"><Input value={t.pro} onChange={(e) => set({ ...t, pro: e.target.value })} inputMode="decimal" /></Field>
      <Field label="% da mensalidade das empresas"><Input value={t.company} onChange={(e) => set({ ...t, company: e.target.value })} inputMode="decimal" /></Field>
      <Field label="Por quanto tempo">
        <select value={t.months} onChange={(e) => set({ ...t, months: e.target.value })} className="h-10 w-full rounded-md border bg-background px-3 text-sm">
          {MONTHS.map((m) => <option key={m.v} value={m.v}>{m.l}</option>)}
        </select>
      </Field>
    </div>
  );
}

function Sellers() {
  const qc = useQueryClient();
  const [invite, setInvite] = useState<Terms & { name: string }>({ name: "", pro: "20", company: "20", months: "12", active: true });
  const [link, setLink] = useState<{ url: string; name: string } | null>(null);
  const [editing, setEditing] = useState<(Seller & { t: Terms }) | null>(null);
  const [busy, setBusy] = useState(false);
  const q = useQuery({
    queryKey: ["admin-sellers"],
    queryFn: async () => {
      const { data, error } = await supabase.rpc("admin_sellers");
      if (error) throw error;
      return (data ?? []) as Seller[];
    },
  });

  async function createInvite() {
    setBusy(true);
    const { data, error } = await supabase.rpc("admin_create_seller_invite", {
      _name: invite.name, _pro_fee_pct: num(invite.pro), _company_pct: num(invite.company), ...(invite.months ? { _months: Number(invite.months) } : { _months: null as unknown as number }),
    });
    setBusy(false);
    if (error) { toast.error(errMsg(error)); return; }
    setLink({ url: sellerInviteUrl(window.location.origin, data as string), name: invite.name });
    void qc.invalidateQueries({ queryKey: ["admin-seller-invites"] });
  }
  async function saveTerms() {
    if (!editing) return;
    setBusy(true);
    const { error } = await supabase.rpc("admin_set_seller_terms", {
      _seller: editing.seller_id, _pro_fee_pct: num(editing.t.pro), _company_pct: num(editing.t.company),
      _months: (editing.t.months ? Number(editing.t.months) : null) as unknown as number, _active: editing.t.active,
    });
    setBusy(false);
    if (error) { toast.error(errMsg(error)); return; }
    toast.success("Condições salvas");
    setEditing(null);
    void qc.invalidateQueries({ queryKey: ["admin-sellers"] });
  }
  async function pay(s: Seller) {
    if (!window.confirm(`Confirmar que você pagou ${brl(s.unpaid)} para ${s.full_name ?? "o vendedor"}${s.pix_key ? ` (Pix ${s.pix_key})` : ""}?`)) return;
    const { error } = await supabase.rpc("admin_pay_seller", { _seller: s.seller_id, _note: `Pix ${new Date().toLocaleDateString("pt-BR")}` });
    if (error) { toast.error(errMsg(error)); return; }
    toast.success("Pagamento registrado. O vendedor foi avisado.");
    void qc.invalidateQueries({ queryKey: ["admin-sellers"] });
    void qc.invalidateQueries({ queryKey: ["admin-seller-withdrawals"] });
  }

  const rows = q.data ?? [];
  return (
    <div className="space-y-6">
      <PageHeader title="Vendedores" subtitle="Quem traz empresas e trabalhadores para a GiraJob, as condições de cada um e as comissões." />
      <SellerWithdrawals />
      <section className="space-y-3 rounded-2xl border bg-card p-5 shadow-card">
        <h2 className="flex items-center gap-2 font-extrabold"><UserPlus className="size-5 text-primary" /> Convidar vendedor</h2>
        <Field label="Nome"><Input value={invite.name} onChange={(e) => setInvite({ ...invite, name: e.target.value })} placeholder="Nome do vendedor" /></Field>
        <TermsFields t={invite} set={(t) => setInvite({ ...invite, ...t })} />
        <Button variant="cta" disabled={busy} onClick={() => void createInvite()}>Gerar link de convite</Button>
        {link && (
          <div className="space-y-2 rounded-xl bg-muted p-3 text-sm">
            <p>Link pronto (vale 7 dias, uma vez só):</p>
            <p className="break-all font-mono text-xs">{link.url}</p>
            <div className="flex flex-wrap gap-2">
              <Button size="sm" asChild><a href={whatsappShare(`Oi${link.name ? `, ${link.name.split(" ")[0]}` : ""}! Este é o seu convite para ser vendedor GiraJob:`, link.url)} target="_blank" rel="noopener noreferrer"><MessageCircle /> WhatsApp</a></Button>
              <Button size="sm" variant="outline" onClick={async () => { try { await navigator.clipboard.writeText(link.url); toast.success("Link copiado"); } catch { toast.info(link.url); } }}><Copy /> Copiar</Button>
            </div>
          </div>
        )}
      </section>
      <PendingSellerInvites />

      {q.isLoading ? <Spinner /> : q.isError ? <p role="alert" className="text-destructive">Não foi possível carregar os vendedores.</p> : !rows.length ? (
        <EmptyState icon={Briefcase} title="Nenhum vendedor ainda" text="Gere um convite acima ou use Tornar vendedor em Novos cadastros." />
      ) : (
        <ul className="space-y-3">
          {rows.map((s) => (
            <li key={s.seller_id} className="space-y-2 rounded-2xl border bg-card p-4 shadow-card">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <p className="flex flex-wrap items-center gap-2 font-extrabold">{s.full_name ?? "Vendedor"} {!s.active && <StatusPill status="blocked" label="Pausado" />}{!s.profile_done && <StatusPill status="paused" label="Dados incompletos" />}</p>
                  <p className="text-sm text-muted-foreground">{s.email}{s.phone ? ` · ${s.phone}` : ""}{s.document ? ` · ${s.document}` : ""}</p>
                  <p className="text-sm text-muted-foreground">{s.pix_key ? `Pix: ${s.pix_key}` : "Sem chave Pix"}</p>
                  <p className="text-sm">{termsText(s.pro_fee_pct, s.months, "da taxa dos trabalhadores")} · {Number(s.company_pct).toLocaleString("pt-BR")}% da mensalidade</p>
                </div>
                <div className="text-right">
                  <p className="text-xl font-extrabold">{brl(s.unpaid)}</p>
                  <p className="text-xs text-muted-foreground">a pagar{s.requested ? ` (${brl(s.requested)} em saque pedido)` : ""} · {brl(s.earned_total)} no total{s.last_payout ? ` · último pago em ${fmtDate(s.last_payout)}` : ""}</p>
                </div>
              </div>
              <p className="text-sm">{s.companies} {Number(s.companies) === 1 ? "empresa" : "empresas"} · {s.workers} {Number(s.workers) === 1 ? "trabalhador" : "trabalhadores"} ({s.workers_worked} já trabalharam)</p>
              <div className="flex flex-wrap gap-2">
                <Button size="sm" variant="outline" onClick={() => setEditing({ ...s, t: { pro: String(s.pro_fee_pct), company: String(s.company_pct), months: s.months ? String(s.months) : "", active: s.active } })}><Pencil /> Condições</Button>
                <Button size="sm" variant="cta" disabled={Number(s.unpaid) <= 0} onClick={() => void pay(s)}><Wallet /> Pagar tudo agora</Button>
              </div>
            </li>
          ))}
        </ul>
      )}

      <Dialog open={!!editing} onOpenChange={(o) => !o && setEditing(null)}>
        <DialogContent>
          <DialogHeader><DialogTitle>Condições de {editing?.full_name ?? "vendedor"}</DialogTitle></DialogHeader>
          {editing && (
            <div className="space-y-3">
              <TermsFields t={editing.t} set={(t) => setEditing({ ...editing, t })} />
              <label className="flex items-center gap-2 text-sm font-semibold"><Switch checked={editing.t.active} onCheckedChange={(v) => setEditing({ ...editing, t: { ...editing.t, active: v } })} /> Comissão ativa</label>
              <p className="text-xs text-muted-foreground">Mudanças valem para as próximas comissões. O que já foi calculado não muda.</p>
            </div>
          )}
          <DialogFooter><Button variant="ghost" onClick={() => setEditing(null)}>Cancelar</Button><Button variant="cta" disabled={busy} onClick={() => void saveTerms()}>Salvar</Button></DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
