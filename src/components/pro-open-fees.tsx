import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";
import { Copy, Receipt } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { brl, fmtDate } from "@/lib/format";
import { cn } from "@/lib/utils";

type OpenFees = { count: number; amount: number; limit: number; blocked: boolean; pix_key: string; items: { payment_id: string; title: string; starts_at: string; amount: number }[] };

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
  const [open, setOpen] = useState(false);
  const f = q.data;
  if (!f || f.count === 0) return null;
  const copy = async () => {
    try { await navigator.clipboard.writeText(f.pix_key); toast.success("Chave Pix copiada"); } catch { toast.error("Não foi possível copiar"); }
  };
  return (
    <section className={cn("rounded-2xl border-2 p-4", f.blocked ? "border-destructive bg-destructive-soft" : "border-warning bg-warning-soft", className)} aria-live="polite">
      <div className="flex flex-wrap items-start gap-3">
        <Receipt className={cn("mt-0.5 size-5 shrink-0", f.blocked ? "text-destructive" : "text-cta-ink")} />
        <div className="min-w-0 flex-1">
          <div className="font-bold">
            {f.blocked
              ? `Você tem ${f.count} ${f.count === 1 ? "taxa" : "taxas"} de uso em aberto. Regularize para voltar a se candidatar.`
              : `${f.count === 1 ? "1 taxa de uso em aberto" : `${f.count} taxas de uso em aberto`} · ${brl(f.amount)}`}
          </div>
          <p className="text-sm">
            Nos eventos em que a empresa pagou você direto, a taxa de uso da GiraJob fica com você. Pague {brl(f.amount)} pelo Pix abaixo e mande o comprovante em <Link to="/profissional/ajuda" className="font-semibold underline">Fale com a GiraJob</Link>.
            {!f.blocked && f.limit > 0 ? ` Com ${f.limit} em aberto, as candidaturas ficam bloqueadas.` : ""}
          </p>
          {f.pix_key && (
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <code className="rounded-lg bg-card px-2 py-1 text-sm">{f.pix_key}</code>
              <Button size="sm" variant="outline" onClick={() => void copy()}><Copy /> Copiar chave Pix</Button>
              <Button size="sm" variant="ghost" onClick={() => setOpen(!open)} aria-expanded={open}>{open ? "Esconder eventos" : "Ver eventos"}</Button>
            </div>
          )}
          {open && (
            <ul className="mt-2 space-y-1 text-sm">
              {f.items.map((i) => <li key={i.payment_id} className="flex justify-between gap-3"><span>{i.title} · {fmtDate(i.starts_at)}</span><strong>{brl(i.amount)}</strong></li>)}
            </ul>
          )}
        </div>
      </div>
    </section>
  );
}
