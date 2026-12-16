import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { CheckCircle2, ReceiptText, XCircle } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { EmptyState, PageHeader, Spinner, StatusPill } from "@/components/gj";
import { brl, errMsg, fmtDate } from "@/lib/format";
import { chargeLabel, chargeText } from "@/lib/billing";

export const Route = createFileRoute("/_authenticated/admin/cobrancas")({
  head: () => ({ meta: [{ title: "Cobranças das empresas — GiraJob" }] }),
  component: Billing,
});

const FILTERS = [{ v: "informadas", l: "Empresa disse que pagou" }, { v: "vencidas", l: "Vencidas" }, { v: "abertas", l: "Em aberto" }, { v: "pagas", l: "Pagas" }, { v: "", l: "Todas" }];

function Billing() {
  const qc = useQueryClient();
  const [filter, setFilter] = useState("informadas");
  const [busy, setBusy] = useState<string | null>(null);
  const q = useQuery({
    queryKey: ["admin-billing", filter],
    queryFn: async () => { const { data, error } = await supabase.rpc("admin_billing", filter ? { _status: filter } : {}); if (error) throw error; return data ?? []; },
  });
  async function act(id: string, paid: boolean) {
    if (!paid && !window.confirm("Cancelar esta cobrança?")) return;
    setBusy(id);
    const { error } = paid ? await supabase.rpc("admin_mark_billing_paid", { _payment: id }) : await supabase.rpc("admin_cancel_billing", { _payment: id });
    setBusy(null);
    if (error) { toast.error(errMsg(error)); return; }
    toast.success(paid ? "Pagamento confirmado. A empresa foi avisada." : "Cobrança cancelada");
    void qc.invalidateQueries({ queryKey: ["admin-billing"] });
  }
  return (
    <div className="space-y-6">
      <PageHeader title="Cobranças das empresas" subtitle="Mensalidades, publicações avulsas e publicações extras. Confira o Pix pela referência e confirme aqui: publicações avulsas são liberadas e o bloqueio por atraso sai sozinho." />
      <div className="flex flex-wrap gap-2">{FILTERS.map((f) => <Button key={f.v} size="sm" variant={filter === f.v ? "cta" : "outline"} onClick={() => setFilter(f.v)}>{f.l}</Button>)}</div>
      {q.isLoading ? <Spinner /> : q.isError ? <p role="alert" className="text-destructive">Não foi possível carregar.</p> : !q.data?.length ? (
        <EmptyState icon={ReceiptText} title="Nada por aqui" text="Mude o filtro para ver outras cobranças." />
      ) : (
        <ul className="divide-y rounded-2xl border bg-card shadow-card">
          {q.data.map((c) => (
            <li key={c.id} className="flex flex-wrap items-center gap-3 p-4">
              <span className="min-w-0 flex-1">
                <span className="block font-bold">{c.company}{c.plan_name ? <span className="font-normal text-muted-foreground"> · {c.plan_name}</span> : null}</span>
                <span className="block text-sm">{chargeLabel(c.kind, c.description) ?? c.kind}{c.description ? ` · ${chargeText(c.description)}` : ""}</span>
                <span className="block text-xs text-muted-foreground">Ref. {c.reference}{c.due_date ? ` · vence ${fmtDate(c.due_date)}` : ""}{c.reported_at ? ` · empresa avisou em ${fmtDate(c.reported_at)}` : ""}{c.paid_at ? ` · pago em ${fmtDate(c.paid_at)}` : ""}</span>
              </span>
              <strong>{brl(c.amount)}</strong>
              {c.status === "pending" ? (
                <>
                  {c.overdue && <StatusPill status="blocked" label="Vencida" />}
                  <Button size="sm" variant="cta" disabled={busy === c.id} onClick={() => void act(c.id, true)}><CheckCircle2 /> Recebi</Button>
                  <Button size="sm" variant="ghost" disabled={busy === c.id} onClick={() => void act(c.id, false)}><XCircle /> Cancelar</Button>
                </>
              ) : <StatusPill status={c.status === "paid" ? "published" : "closed"} label={c.status === "paid" ? "Paga" : "Cancelada"} />}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
