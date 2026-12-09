import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { BadgeDollarSign, Building2, Copy, MessageCircle, RefreshCcw } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { EmptyState, PageHeader, Spinner, StatCard, StatusPill } from "@/components/gj";
import { errMsg, fmtDate } from "@/lib/format";
import { ownerInviteUrl, ownerInviteWhatsapp, sellerStatus, type SellerCompany } from "@/lib/seller";
import { planSummary } from "@/lib/billing";
import { CompanyPlanDialog, useCompanyPlans } from "@/components/admin-company-plan";

export const Route = createFileRoute("/_authenticated/vendedor/")({
  head: () => ({ meta: [{ title: "Minhas empresas — GiraJob" }] }),
  component: SellerHome,
});

const TONE = { ok: "published", wait: "paused", bad: "blocked", off: "draft" } as const;

function SellerHome() {
  const qc = useQueryClient();
  const [busy, setBusy] = useState<string | null>(null);
  const [planFor, setPlanFor] = useState<SellerCompany | null>(null);
  const plans = useCompanyPlans();
  const q = useQuery({
    queryKey: ["seller-companies"],
    queryFn: async () => {
      const { data, error } = await supabase.rpc("seller_companies");
      if (error) throw error;
      return (data ?? []) as SellerCompany[];
    },
  });

  async function newLink(c: SellerCompany, share: "copy" | "whatsapp") {
    setBusy(c.company_id);
    const { data, error } = await supabase.rpc("seller_renew_owner_invite", { _company: c.company_id });
    setBusy(null);
    if (error) { toast.error(errMsg(error)); return; }
    const url = ownerInviteUrl(window.location.origin, data as string);
    if (share === "whatsapp") window.open(ownerInviteWhatsapp(url, c.name, c.invited_name, c.invited_contact), "_blank", "noopener");
    else { try { await navigator.clipboard.writeText(url); toast.success("Link novo copiado. O anterior deixou de valer."); } catch { toast.info(url); } }
    void qc.invalidateQueries({ queryKey: ["seller-companies"] });
  }

  const rows = q.data ?? [];
  const active = rows.filter((c) => c.claimed).length;
  const using = rows.filter((c) => Number(c.jobs_30d) > 0).length;
  const hires = rows.reduce((s, c) => s + Number(c.hires_30d), 0);
  return (
    <div className="space-y-6">
      <PageHeader title="Minhas empresas" subtitle="Clientes que você trouxe para a GiraJob e como cada um está usando."
        action={<Button asChild variant="cta"><Link to="/vendedor/nova">Cadastrar empresa</Link></Button>} />
      {q.isLoading ? <Spinner /> : q.isError ? <p role="alert" className="text-destructive">Não foi possível carregar suas empresas.</p> : !rows.length ? (
        <EmptyState icon={Building2} title="Nenhuma empresa ainda" text="Cadastre a empresa do seu cliente e mande o link para ele ativar."
          action={<Button asChild variant="cta"><Link to="/vendedor/nova">Cadastrar empresa</Link></Button>} />
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <StatCard label="Empresas" value={rows.length} icon={Building2} />
            <StatCard label="Ativadas pelo cliente" value={active} icon={Building2} />
            <StatCard label="Com eventos em 30 dias" value={using} icon={Building2} />
            <StatCard label="Contratações em 30 dias" value={hires} icon={Building2} />
          </div>
          <ul className="space-y-3">
            {rows.map((c) => {
              const st = sellerStatus(c);
              const plan = plans.data?.get(c.company_id);
              return (
                <li key={c.company_id} className="space-y-2 rounded-2xl border bg-card p-4 shadow-card">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <p className="font-extrabold">{c.name}</p>
                      <p className="text-sm text-muted-foreground">
                        {[c.document, c.city ? `${c.city}/${c.state}` : null, c.claimed ? `Responsável: ${c.owner_name ?? "—"}` : c.invited_name ? `Para: ${c.invited_name}` : null].filter(Boolean).join(" · ")}
                      </p>
                    </div>
                    <StatusPill status={TONE[st.tone]} label={st.label} />
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-muted px-3 py-2 text-sm">
                    <span>
                      <strong>Plano:</strong>{" "}
                      {plan ? `${plan.plan_name} · ${planSummary({ kind: plan.kind, price: plan.price, events: plan.events, extra_price: plan.extra_price })}${plan.custom ? " (negociado)" : ""}${plan.due_day && plan.kind === "mensal" ? ` · vence dia ${plan.due_day}` : ""}` : "sem plano: o cliente não consegue publicar"}
                    </span>
                    <Button size="sm" variant="outline" onClick={() => setPlanFor(c)}><BadgeDollarSign /> {plan ? "Trocar plano" : "Definir plano"}</Button>
                  </div>
                  {c.claimed ? (
                    <p className="text-sm">
                      <strong>{c.jobs_30d}</strong> {Number(c.jobs_30d) === 1 ? "evento" : "eventos"} e <strong>{c.hires_30d}</strong> {Number(c.hires_30d) === 1 ? "contratação" : "contratações"} nos últimos 30 dias
                      {c.last_event ? ` · último evento em ${fmtDate(c.last_event)}` : ""}
                    </p>
                  ) : (
                    <div className="flex flex-wrap gap-2">
                      <Button size="sm" variant="cta" disabled={busy === c.company_id} onClick={() => void newLink(c, "whatsapp")}><MessageCircle /> Mandar link no WhatsApp</Button>
                      <Button size="sm" variant="outline" disabled={busy === c.company_id} onClick={() => void newLink(c, "copy")}>{c.invite_valid ? <Copy /> : <RefreshCcw />} {c.invite_valid ? "Copiar link novo" : "Gerar link novo"}</Button>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        </>
      )}
      {planFor && <CompanyPlanDialog seller companyId={planFor.company_id} companyName={planFor.name} onClose={() => setPlanFor(null)} />}
    </div>
  );
}
