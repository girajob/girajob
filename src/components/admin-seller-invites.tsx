import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Copy, MessageCircle, RefreshCcw, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { StatusPill } from "@/components/gj";
import { errMsg, fmtDate } from "@/lib/format";
import { sellerInviteUrl, termsText } from "@/lib/seller";
import { whatsappShare } from "@/lib/share";

type Invite = { token: string; name: string | null; pro_fee_pct: number; company_pct: number; months: number | null; created_at: string; expires_at: string; expired: boolean };

const inviteText = (name: string | null) => `Oi${name ? `, ${name.split(" ")[0]}` : ""}! Este é o seu convite para ser vendedor GiraJob:`;

/** Admin: seller invites nobody accepted yet — copy or resend the link, renew an expired one, or cancel. */
export function PendingSellerInvites() {
  const qc = useQueryClient();
  const [busy, setBusy] = useState<string | null>(null);
  const q = useQuery({
    queryKey: ["admin-seller-invites"],
    queryFn: async () => {
      const { data, error } = await supabase.rpc("admin_seller_invites");
      if (error) throw error;
      return (data ?? []) as Invite[];
    },
  });

  async function copy(url: string) {
    try { await navigator.clipboard.writeText(url); toast.success("Link copiado"); } catch { toast.info(url); }
  }
  async function renew(i: Invite, then: "copy" | "whatsapp") {
    setBusy(i.token);
    const { data, error } = await supabase.rpc("admin_renew_seller_invite", { _token: i.token });
    setBusy(null);
    if (error) { toast.error(errMsg(error)); return; }
    const url = sellerInviteUrl(window.location.origin, data as string);
    if (then === "whatsapp") window.open(whatsappShare(inviteText(i.name), url), "_blank", "noopener");
    else { await copy(url); toast.info("O link anterior deixou de valer. Este vale por 7 dias."); }
    void qc.invalidateQueries({ queryKey: ["admin-seller-invites"] });
  }
  async function cancel(i: Invite) {
    if (!window.confirm(`Cancelar o convite${i.name ? ` de ${i.name}` : ""}? O link deixa de funcionar.`)) return;
    setBusy(i.token);
    const { error } = await supabase.rpc("admin_cancel_seller_invite", { _token: i.token });
    setBusy(null);
    if (error) { toast.error(errMsg(error)); return; }
    toast.success("Convite cancelado");
    void qc.invalidateQueries({ queryKey: ["admin-seller-invites"] });
  }

  const rows = q.data ?? [];
  if (q.isLoading || q.isError || !rows.length) return null;
  return (
    <section className="space-y-3 rounded-2xl border bg-card p-5 shadow-card">
      <h2 className="font-extrabold">Convites ainda não aceitos</h2>
      <p className="text-sm text-muted-foreground">A pessoa perdeu o link ou ele venceu? Mande de novo daqui. Ao gerar um link novo, o anterior para de funcionar.</p>
      <ul className="divide-y">
        {rows.map((i) => {
          const url = sellerInviteUrl(window.location.origin, i.token);
          return (
            <li key={i.token} className="space-y-2 py-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-sm">
                  <p className="font-bold">{i.name ?? "Sem nome"}</p>
                  <p className="text-muted-foreground">{termsText(i.pro_fee_pct, i.months, "da taxa")} · {Number(i.company_pct).toLocaleString("pt-BR")}% da mensalidade · criado em {fmtDate(i.created_at)}</p>
                </div>
                <StatusPill status={i.expired ? "blocked" : "paused"} label={i.expired ? "Link vencido" : `Vale até ${fmtDate(i.expires_at)}`} />
              </div>
              <div className="flex flex-wrap gap-2">
                {i.expired ? (
                  <>
                    <Button size="sm" variant="cta" disabled={busy === i.token} onClick={() => void renew(i, "whatsapp")}><MessageCircle /> Gerar link novo no WhatsApp</Button>
                    <Button size="sm" variant="outline" disabled={busy === i.token} onClick={() => void renew(i, "copy")}><RefreshCcw /> Gerar e copiar</Button>
                  </>
                ) : (
                  <>
                    <Button size="sm" variant="cta" asChild><a href={whatsappShare(inviteText(i.name), url)} target="_blank" rel="noopener noreferrer"><MessageCircle /> Mandar no WhatsApp</a></Button>
                    <Button size="sm" variant="outline" onClick={() => void copy(url)}><Copy /> Copiar link</Button>
                    <Button size="sm" variant="ghost" disabled={busy === i.token} onClick={() => void renew(i, "copy")}><RefreshCcw /> Gerar link novo</Button>
                  </>
                )}
                <Button size="sm" variant="ghost" disabled={busy === i.token} onClick={() => void cancel(i)}><Trash2 /> Cancelar</Button>
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
