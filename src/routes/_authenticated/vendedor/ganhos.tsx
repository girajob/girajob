import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { ArrowDownToLine, Copy, FileText, Share2, Users, Wallet } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Field, PageHeader, Spinner, StatCard, StatusPill } from "@/components/gj";
import { brl, errMsg, fmtDate } from "@/lib/format";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { invoicePath, termsText, WITHDRAWAL_LABEL, type SellerStatement } from "@/lib/seller";
import { paymentFileProblem } from "@/lib/payment-files";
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
  const [asking, setAsking] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [number, setNumber] = useState("");
  const [busy, setBusy] = useState(false);

  async function requestWithdrawal() {
    const required = st.data?.invoice_required;
    if (required && !file) { toast.error("Anexe a nota fiscal do valor do saque"); return; }
    setBusy(true);
    try {
      let path: string | null = null;
      if (file) {
        const problem = paymentFileProblem(file);
        if (problem) throw new Error(problem);
        const { data: u } = await supabase.auth.getUser();
        if (!u.user) throw new Error("Entre na sua conta de novo");
        path = invoicePath(u.user.id, file.name);
        const up = await supabase.storage.from("documents").upload(path, file, { contentType: file.type, upsert: false });
        if (up.error) throw up.error;
      }
      const { data, error } = await supabase.rpc("request_seller_withdrawal", {
        ...(path ? { _invoice_path: path } : {}), ...(number.trim() ? { _invoice_number: number.trim() } : {}),
      });
      if (error) throw error;
      toast.success(`Saque de ${brl(Number(data))} pedido. A GiraJob avisa quando pagar.`);
      setAsking(false); setFile(null); setNumber("");
      void qc.invalidateQueries({ queryKey: ["seller-statement"] });
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setBusy(false);
    }
  }

  async function cancelWithdrawal(id: string) {
    if (!window.confirm("Cancelar este pedido de saque? O valor volta para o seu saldo disponível.")) return;
    const { error } = await supabase.rpc("cancel_seller_withdrawal", { _id: id });
    if (error) { toast.error(errMsg(error)); return; }
    toast.success("Pedido cancelado");
    void qc.invalidateQueries({ queryKey: ["seller-statement"] });
  }

  if (st.isLoading) return <Spinner />;
  if (st.isError || !st.data) return <p role="alert" className="text-destructive">Não foi possível carregar seus ganhos.</p>;
  const s = st.data;
  const link = code.data ? inviteUrl(window.location.origin, code.data) : "";
  const open = s.withdrawals.find((w) => w.status === "pedido");
  const available = Number(s.available ?? s.unpaid);
  return (
    <div className="space-y-6">
      <PageHeader title="Meus ganhos" subtitle={termsText(s.terms.pro_fee_pct, s.terms.months, "da taxa dos trabalhadores que você trouxe")} />
      {!s.terms.active && <p role="alert" className="rounded-2xl bg-destructive-soft p-4 text-sm font-semibold text-destructive">Sua comissão está pausada. Fale com a GiraJob.</p>}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="Disponível para saque" value={brl(available)} icon={Wallet} {...(open ? { hint: `${brl(open.amount)} em saque pedido` } : {})} />
        <StatCard label="Ganho neste mês" value={brl(s.earned_month)} icon={Wallet} />
        <StatCard label="Já recebido" value={brl(s.paid)} icon={Wallet} />
        <StatCard label="Trabalhadores" value={s.workers} icon={Users} hint={`${s.workers_worked} já trabalharam`} />
      </div>

      <section className="space-y-3 rounded-2xl border bg-card p-5 shadow-card">
        <h2 className="flex items-center gap-2 text-lg font-extrabold"><ArrowDownToLine className="size-5 text-primary" /> Sacar</h2>
        {open ? (
          <div className="space-y-2 rounded-xl bg-muted p-3 text-sm">
            <p><strong>Saque de {brl(open.amount)}</strong> pedido em {fmtDate(open.at)}: aguardando a GiraJob pagar no Pix <strong>{s.terms.pix_key}</strong>.</p>
            <p className="text-muted-foreground">{open.invoice ? `Nota fiscal enviada${open.invoice_number ? ` (nº ${open.invoice_number})` : ""}.` : "Sem nota fiscal."}</p>
            <Button size="sm" variant="ghost" onClick={() => void cancelWithdrawal(open.id)}>Cancelar pedido</Button>
          </div>
        ) : (
          <>
            <p className="text-sm text-muted-foreground">
              Você pede tudo o que está disponível e a GiraJob paga no Pix <strong className="text-foreground">{s.terms.pix_key ?? "(sem chave)"}</strong>.{" "}
              <Link to="/vendedor/dados" className="font-semibold text-primary underline-offset-2 hover:underline">Trocar chave</Link>
            </p>
            <Button variant="cta" disabled={available <= 0} onClick={() => setAsking(true)}><ArrowDownToLine /> Pedir saque de {brl(available)}</Button>
            {available <= 0 && <p className="text-xs text-muted-foreground">Ainda não há saldo para sacar.</p>}
          </>
        )}
      </section>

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
                <StatusPill status={c.paid ? "published" : "paused"} label={c.paid ? "Pago" : c.requested ? "Em saque" : "A receber"} />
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
        <div className="rounded-2xl border bg-card p-5 shadow-card">
          <h2 className="mb-2 text-lg font-extrabold">Seus pedidos de saque</h2>
          {!s.withdrawals.length ? <p className="text-sm text-muted-foreground">Nenhum ainda.</p> : (
            <ul className="divide-y text-sm">
              {s.withdrawals.map((w) => (
                <li key={w.id} className="space-y-1 py-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span>{fmtDate(w.at)}{w.invoice ? <FileText className="ml-1 inline size-3.5 text-muted-foreground" aria-label="com nota fiscal" /> : null}</span>
                    <span className="flex items-center gap-2"><strong>{brl(w.amount)}</strong><StatusPill status={WITHDRAWAL_LABEL[w.status].tone} label={WITHDRAWAL_LABEL[w.status].label} /></span>
                  </div>
                  {w.status === "recusado" && w.reason && <p className="text-xs text-destructive">Motivo: {w.reason}</p>}
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>

      <Dialog open={asking} onOpenChange={(o) => { if (!busy) setAsking(o); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Pedir saque de {brl(available)}</DialogTitle>
            <DialogDescription>A GiraJob paga no Pix {s.terms.pix_key} e avisa você aqui no app.</DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <Field label={s.invoice_required ? "Nota fiscal do valor do saque" : "Nota fiscal (opcional)"} hint="PDF ou foto, até 5 MB.">
              <Input type="file" accept="application/pdf,image/jpeg,image/png,image/webp,image/heic" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
            </Field>
            <Field label="Número da nota (opcional)"><Input value={number} onChange={(e) => setNumber(e.target.value)} maxLength={60} /></Field>
          </div>
          <DialogFooter>
            <Button variant="ghost" disabled={busy} onClick={() => setAsking(false)}>Voltar</Button>
            <Button variant="cta" disabled={busy || (s.invoice_required && !file)} onClick={() => void requestWithdrawal()}>Pedir saque</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
