import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { ArrowDownToLine, FileText } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { StatusPill } from "@/components/gj";
import { brl, errMsg, fmtDate } from "@/lib/format";
import { usePaymentFileUrl } from "@/lib/payment-files";
import { WITHDRAWAL_LABEL, type WithdrawalStatus } from "@/lib/seller";
import { FileViewer } from "@/components/file-viewer";

type Row = {
  id: string; seller: string | null; document: string | null; phone: string | null; amount: number; pix_key: string;
  invoice_path: string | null; invoice_number: string | null; status: WithdrawalStatus; reason: string | null; requested_at: string; decided_at: string | null;
};

function InvoiceLink({ path, number }: { path: string | null; number: string | null }) {
  const url = usePaymentFileUrl(path);
  if (!path) return <span className="text-muted-foreground">Sem nota fiscal{number ? ` (nº ${number})` : ""}</span>;
  return url
    ? <FileViewer url={url} pdf={/\.pdf$/i.test(path)} title={`Nota fiscal${number ? ` nº ${number}` : ""}`} className="inline-flex items-center gap-1 font-semibold text-primary underline-offset-2 hover:underline"><FileText className="size-4" /> Ver nota fiscal{number ? ` nº ${number}` : ""}</FileViewer>
    : <span className="text-muted-foreground">Abrindo a nota…</span>;
}

/** Withdrawal requests from sellers, and whether an invoice is required. Shown on /admin/vendedores. */
export function SellerWithdrawals() {
  const qc = useQueryClient();
  const [refusing, setRefusing] = useState<Row | null>(null);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const q = useQuery({
    queryKey: ["admin-seller-withdrawals"],
    queryFn: async () => {
      const { data, error } = await supabase.rpc("admin_seller_withdrawals");
      if (error) throw error;
      return (data ?? []) as Row[];
    },
  });
  const required = useQuery({
    queryKey: ["seller-invoice-required"],
    queryFn: async () => {
      const { data, error } = await supabase.rpc("seller_invoice_required");
      if (error) throw error;
      return !!data;
    },
  });

  function refresh() {
    void qc.invalidateQueries({ queryKey: ["admin-seller-withdrawals"] });
    void qc.invalidateQueries({ queryKey: ["admin-sellers"] });
    void qc.invalidateQueries({ queryKey: ["admin-nav-counts"] });
  }
  async function setRequired(v: boolean) {
    const { error } = await supabase.rpc("set_platform_setting", { _key: "seller_invoice_required", _value: v });
    if (error) { toast.error(errMsg(error)); return; }
    toast.success(v ? "Nota fiscal agora é obrigatória no saque" : "Nota fiscal agora é opcional");
    void qc.invalidateQueries({ queryKey: ["seller-invoice-required"] });
  }
  async function pay(r: Row) {
    if (!window.confirm(`Confirmar que você pagou ${brl(r.amount)} para ${r.seller ?? "o vendedor"} no Pix ${r.pix_key}?`)) return;
    const { error } = await supabase.rpc("admin_pay_withdrawal", { _id: r.id });
    if (error) { toast.error(errMsg(error)); return; }
    toast.success("Saque marcado como pago. O vendedor foi avisado.");
    refresh();
  }
  async function refuse() {
    if (!refusing) return;
    setBusy(true);
    const { error } = await supabase.rpc("admin_reject_withdrawal", { _id: refusing.id, _reason: reason });
    setBusy(false);
    if (error) { toast.error(errMsg(error)); return; }
    toast.success("Pedido recusado. O valor voltou para o saldo do vendedor.");
    setRefusing(null); setReason("");
    refresh();
  }

  const rows = q.data ?? [];
  const open = rows.filter((r) => r.status === "pedido");
  const done = rows.filter((r) => r.status !== "pedido").slice(0, 10);
  return (
    <section className="space-y-3 rounded-2xl border bg-card p-5 shadow-card">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="flex items-center gap-2 font-extrabold"><ArrowDownToLine className="size-5 text-primary" /> Saques pedidos {open.length > 0 && <span className="rounded-full bg-primary px-2 text-xs text-primary-foreground">{open.length}</span>}</h2>
        <label className="flex items-center gap-2 text-sm font-semibold">
          <Switch checked={!!required.data} disabled={required.isLoading} onCheckedChange={(v) => void setRequired(v)} /> Exigir nota fiscal no saque
        </label>
      </div>
      {q.isLoading ? <p className="text-sm text-muted-foreground">Carregando…</p> : q.isError ? <p role="alert" className="text-sm text-destructive">Não foi possível carregar os saques.</p> : !open.length ? (
        <p className="text-sm text-muted-foreground">Nenhum saque esperando pagamento.</p>
      ) : (
        <ul className="space-y-3">
          {open.map((r) => (
            <li key={r.id} className="space-y-2 rounded-xl border p-3">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="text-sm">
                  <p className="font-extrabold">{r.seller ?? "Vendedor"}</p>
                  <p className="text-muted-foreground">{r.document ?? "Sem documento"}{r.phone ? ` · ${r.phone}` : ""} · pedido em {fmtDate(r.requested_at)}</p>
                  <p>Pix: <strong className="break-all">{r.pix_key}</strong></p>
                </div>
                <p className="text-xl font-extrabold">{brl(r.amount)}</p>
              </div>
              <p className="text-sm"><InvoiceLink path={r.invoice_path} number={r.invoice_number} /></p>
              <div className="flex flex-wrap gap-2">
                <Button size="sm" variant="cta" onClick={() => void pay(r)}>Marcar como pago</Button>
                <Button size="sm" variant="outline" onClick={() => { setRefusing(r); setReason(""); }}>Recusar</Button>
              </div>
            </li>
          ))}
        </ul>
      )}
      {done.length > 0 && (
        <details className="text-sm">
          <summary className="cursor-pointer font-semibold text-muted-foreground">Últimos resolvidos</summary>
          <ul className="mt-2 divide-y">
            {done.map((r) => (
              <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <span>{r.seller ?? "Vendedor"} · {fmtDate(r.requested_at)}{r.reason ? ` · ${r.reason}` : ""}</span>
                <span className="flex items-center gap-2"><strong>{brl(r.amount)}</strong><StatusPill status={WITHDRAWAL_LABEL[r.status].tone} label={WITHDRAWAL_LABEL[r.status].label} /></span>
              </li>
            ))}
          </ul>
        </details>
      )}

      <Dialog open={!!refusing} onOpenChange={(o) => { if (!o && !busy) setRefusing(null); }}>
        <DialogContent>
          <DialogHeader><DialogTitle>Recusar saque de {refusing ? brl(refusing.amount) : ""}</DialogTitle></DialogHeader>
          <p className="text-sm text-muted-foreground">O valor volta para o saldo do vendedor e ele recebe o motivo. Ele pode pedir de novo.</p>
          <Textarea value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} placeholder="Ex.: a nota está com valor diferente do saque" />
          <DialogFooter>
            <Button variant="ghost" disabled={busy} onClick={() => setRefusing(null)}>Voltar</Button>
            <Button variant="destructive" disabled={busy || reason.trim().length < 3} onClick={() => void refuse()}>Recusar</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  );
}
