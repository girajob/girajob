import { Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { PixPayDialog } from "@/components/pix-pay";
import { startProFeePix } from "@/lib/mercadopago.functions";
import { useCallback, useState } from "react";
import { toast } from "sonner";
import { Copy, QrCode, Receipt } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { brl, fmtDate } from "@/lib/format";
import { cn } from "@/lib/utils";

type OpenFees = { count: number; amount: number; limit: number; blocked: boolean; pix_key: string; overdue?: number; next_due?: string | null; grace_days?: number;
  items: { payment_id: string; title: string; starts_at: string; amount: number; due_at?: string; overdue?: boolean }[] };

export const myOpenFeesQuery = {
  queryKey: ["my-open-fees"],
  queryFn: async () => {
    const { data, error } = await supabase.rpc("my_open_fees");
    if (error) throw error;
    return data as unknown as OpenFees;
  },
  staleTime: 60_000,
};

/**
 * When the company pays the professional directly, the GiraJob usage fee is paid by the professional.
 * Shows nothing while there is no open fee; says plainly when applying is blocked.
 */
export function ProOpenFees({ className }: { className?: string }) {
  const q = useQuery(myOpenFeesQuery);
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [paying, setPaying] = useState(false);
  const start = useServerFn(startProFeePix);
  const startPix = useCallback(() => start(), [start]);
  const onPaid = useCallback(() => { void qc.invalidateQueries({ queryKey: ["my-open-fees"] }); }, [qc]);
  const f = q.data;
  if (!f || f.count === 0) return null;
  // Older servers (before 0192) have no due date: every open fee counts as late.
  const overdue = f.overdue ?? f.count;
  const late = overdue > 0;
  const copy = async () => {
    try { await navigator.clipboard.writeText(f.pix_key); toast.success("Chave Pix copiada"); } catch { toast.error("Não foi possível copiar"); }
  };
  return (
    <section className={cn("rounded-2xl border border-l-4 bg-card p-3 shadow-card", late ? "border-l-destructive" : "border-l-warning", className)} aria-live="polite">
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex min-w-0 flex-[1_1_16rem] items-start gap-3">
        <Receipt className={cn("mt-0.5 size-5 shrink-0", late ? "text-destructive" : "text-cta-ink")} aria-hidden />
        <p className="min-w-0 flex-1 text-sm">
          {late
            ? <strong>Você tem {overdue} {overdue === 1 ? "taxa" : "taxas"} de uso em atraso</strong>
            : <strong>Taxa de uso a pagar{f.next_due ? ` até ${fmtDate(f.next_due)}` : ""}</strong>} · {brl(f.amount)}
          <span className="block text-muted-foreground">
            {f.blocked ? "Pague para voltar a se candidatar e para a sua entrada ser liberada nos próximos trabalhos."
              : late ? "Pague pelo Pix da GiraJob. Com taxa em atraso, a entrada nos trabalhos não é liberada."
              : "Pague até essa data para continuar se candidatando. Para entrar no próximo trabalho, a taxa precisa estar paga."}
          </span>
        </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" variant="cta" onClick={() => setPaying(true)}><QrCode /> Pagar com Pix</Button>
          <Button size="sm" variant="ghost" onClick={() => setOpen(!open)} aria-expanded={open}>{open ? "Fechar" : "Outra forma"}</Button>
        </div>
      </div>
      {open && (
        <div className="mt-3 space-y-2 border-t pt-3 text-sm">
          <p>Nos eventos em que a empresa pagou você direto, a taxa de uso da GiraJob fica com você. Pague {brl(f.amount)} pelo Pix e mande o comprovante em <Link to="/profissional/ajuda" className="font-semibold underline">Fale com a GiraJob</Link>.</p>
          {f.pix_key && (
            <div className="flex flex-wrap items-center gap-2">
              <code className="rounded-lg bg-muted px-2 py-1">{f.pix_key}</code>
              <Button size="sm" variant="outline" onClick={() => void copy()}><Copy /> Copiar chave Pix</Button>
            </div>
          )}
          <ul className="space-y-1">
            {f.items.map((i) => <li key={i.payment_id} className="flex justify-between gap-3"><span>{i.title} · {fmtDate(i.starts_at)}{i.due_at ? (i.overdue ? " · em atraso" : ` · pagar até ${fmtDate(i.due_at)}`) : ""}</span><strong>{brl(i.amount)}</strong></li>)}
          </ul>
        </div>
      )}
      {paying && <PixPayDialog title="Pagar taxas de uso" start={startPix} onPaid={onPaid} onClose={() => setPaying(false)} />}
    </section>
  );
}
