import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { HandCoins } from "lucide-react";
import { toast } from "sonner";
import { GIRAJOB_PAYS_ENABLED } from "@/lib/payments";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { EmptyState, Spinner } from "@/components/gj";
import { brl, errMsg, fmtDate } from "@/lib/format";
import { paidStamp, PIX_TYPE_LABEL } from "@/lib/payments";

type Person = {
  booking_id: string; name: string; role_label: string | null; gross: number; net: number | null; checked_in_at: string | null;
  payment_id: string | null; status: string; paid_at: string | null; pix_key: string | null; pix_key_type: string | null;
};
type Payout = {
  payment_id: string; status: string; total: number; gross: number; paid_at: string | null; reference: string;
  job_id: string; title: string; starts_at: string; company: string; people: Person[];
};

/** Admin · Financeiro: events GiraJob pays. Mark the company's deposit as received, then each person's payout. */
export function GirajobPayouts() {
  const qc = useQueryClient();
  const [busy, setBusy] = useState<string | null>(null);
  const q = useQuery({
    queryKey: ["admin-girajob-payouts"],
    queryFn: async () => {
      const { data, error } = await supabase.rpc("admin_girajob_payouts");
      if (error) throw error;
      return data as unknown as Payout[];
    },
  });

  async function run(id: string, fn: "admin_mark_deposit_received" | "admin_mark_payout_done", done: string) {
    setBusy(id);
    const { error } = await supabase.rpc(fn, { _payment: id });
    setBusy(null);
    if (error) { toast.error(errMsg(error)); return; }
    toast.success(done);
    for (const key of ["admin-girajob-payouts", "admin-payments", "admin-fin"]) qc.invalidateQueries({ queryKey: [key] });
  }

  // "A GiraJob paga por mim" is hidden while it is not offered: the section shows only if some event still uses it.
  if (!GIRAJOB_PAYS_ENABLED && !q.isLoading && !q.data?.length) return null;
  return (
    <section>
      <h2 className="mb-3 text-lg font-extrabold">Vagas pagas pela GiraJob</h2>
      {q.isLoading ? <Spinner /> : !q.data?.length ? (
        <EmptyState icon={HandCoins} title="Nenhuma vaga paga pela GiraJob" text="Quando uma empresa escolher que a GiraJob paga a equipe, a cobrança aparece aqui." />
      ) : (
        <div className="space-y-4">
          {q.data.map((d) => {
            const received = d.status === "paid";
            return (
              <article key={d.payment_id} className="rounded-2xl border bg-card p-4 shadow-card">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="font-bold">{d.company} · {d.title}</div>
                    <div className="text-sm text-muted-foreground">{fmtDate(d.starts_at)} · {d.reference} · {brl(d.gross)} em diárias</div>
                  </div>
                  <div className="flex items-center gap-3">
                    <span className="font-display text-xl font-extrabold">{brl(d.total)}</span>
                    {received ? (
                      <span className="rounded-md bg-success-soft px-2 py-0.5 text-[11px] font-extrabold uppercase tracking-wide text-success">
                        Depósito recebido{d.paid_at ? ` · ${paidStamp(d.paid_at)}` : ""}
                      </span>
                    ) : (
                      <Button variant="cta" size="sm" disabled={busy === d.payment_id}
                        onClick={() => run(d.payment_id, "admin_mark_deposit_received", "Depósito marcado como recebido")}>
                        Marcar depósito recebido
                      </Button>
                    )}
                  </div>
                </div>
                <ul className="mt-3 divide-y">
                  {d.people.map((p) => (
                    <li key={p.booking_id} className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-sm">
                      <div className="min-w-0">
                        <div className="font-semibold">{p.name}{p.role_label ? ` · ${p.role_label}` : ""}</div>
                        <div className="text-muted-foreground">
                          {p.pix_key ? <>Pix{PIX_TYPE_LABEL[p.pix_key_type ?? ""] ? ` (${PIX_TYPE_LABEL[p.pix_key_type ?? ""]})` : ""}: <code className="rounded bg-muted px-1.5 py-0.5 text-foreground">{p.pix_key}</code></> : "Ainda não cadastrou a chave Pix"}
                        </div>
                      </div>
                      <div className="flex items-center gap-3">
                        <span className="text-right">
                          <span className="block font-bold">{brl(p.net ?? p.gross)}</span>
                          {p.net != null && Number(p.net) !== Number(p.gross) && <span className="block text-xs text-muted-foreground">diária {brl(p.gross)}</span>}
                        </span>
                        {p.status === "paid" ? (
                          <span className="rounded-md bg-success-soft px-2 py-0.5 text-[11px] font-extrabold uppercase tracking-wide text-success">
                            Repasse feito{p.paid_at ? ` · ${paidStamp(p.paid_at)}` : ""}
                          </span>
                        ) : !p.payment_id ? (
                          <span className="text-xs font-semibold text-destructive">Sem entrada registrada</span>
                        ) : (
                          <Button variant="outline" size="sm" disabled={!received || busy === p.payment_id}
                            title={received ? undefined : "Marque o depósito como recebido primeiro"}
                            onClick={() => run(p.payment_id!, "admin_mark_payout_done", `Repasse de ${p.name} marcado`)}>
                            Marcar repasse feito
                          </Button>
                        )}
                      </div>
                    </li>
                  ))}
                </ul>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
