import { FounderButton, GrantPeopleButton } from "@/components/admin-packages";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Ban, CircleCheck, ShieldAlert } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { CompanyPlanDialog, useCompanyPlans } from "@/components/admin-company-plan";
import { FeeWaiverButton, useFeeWaivers } from "@/components/admin-fee-waiver";
import { EmptyState, PageHeader, Spinner, StatusPill } from "@/components/gj";
import { brl, errMsg, fmtDate } from "@/lib/format";

export const Route = createFileRoute("/_authenticated/admin/auditoria")({
  head: () => ({ meta: [{ title: "Clientes — GiraJob" }] }),
  component: Auditoria,
});

type Client = {
  company_id: string;
  company_name: string;
  owner_name: string | null;
  owner_email: string | null;
  city: string | null;
  state: string | null;
  blocked: boolean;
  blocked_reason: string | null;
  subscription_status: string | null;
  subscription_plan: string | null;
  current_period_end: string | null;
  pending_amount: number;
  paid_total: number;
  last_payment_at: string | null;
  seller_name: string | null;
};

const SUB_LABEL: Record<string, string> = { pending: "Pendente", active: "Ativa", past_due: "Em atraso", cancelled: "Cancelada" };

function Auditoria() {
  const qc = useQueryClient();
  const [blockingId, setBlockingId] = useState<string | null>(null);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);

  const clients = useQuery({
    queryKey: ["admin-clients"],
    queryFn: async () => {
      const { data, error } = await supabase.rpc("admin_client_status");
      if (error) throw error;
      return data as Client[];
    },
  });

  const companyPlans = useCompanyPlans();
  const waivers = useFeeWaivers();
  const ratingAccess = useQuery({
    queryKey: ["admin-company-ratings-access"],
    queryFn: async () => {
      const { data, error } = await supabase.rpc("admin_company_ratings_access");
      if (error) throw error;
      return new Set((data ?? []).map((x) => x.company_id));
    },
  });
  async function setRatings(companyId: string, on: boolean) {
    const { error } = await supabase.rpc("admin_set_company_ratings", { _company: companyId, _on: on });
    if (error) { toast.error(errMsg(error)); return; }
    toast.success(on ? "Esta empresa passa a ver a nota exata dos profissionais" : "Esta empresa volta a ver só o selo");
    void qc.invalidateQueries({ queryKey: ["admin-company-ratings-access"] });
  }
  const faceAccess = useQuery({
    queryKey: ["admin-company-face-access"],
    queryFn: async () => {
      const { data, error } = await supabase.rpc("admin_company_face_access");
      if (error) throw error;
      return new Set((data ?? []).map((x) => x.company_id));
    },
  });
  async function setFace(companyId: string, on: boolean) {
    const { error } = await supabase.rpc("admin_set_company_face", { _company: companyId, _on: on });
    if (error) { toast.error(errMsg(error)); return; }
    toast.success(on ? "Esta empresa pode usar a entrada pelo rosto" : "Entrada pelo rosto desligada (saiu dos eventos abertos)");
    void qc.invalidateQueries({ queryKey: ["admin-company-face-access"] });
  }
  const [planFor, setPlanFor] = useState<{ id: string; name: string } | null>(null);
  const trusted = useQuery({
    queryKey: ["admin-trusted-companies"],
    queryFn: async () => {
      const { data, error } = await supabase.from("companies").select("id").eq("publish_trusted", true);
      if (error) throw error;
      return new Set(data.map((c) => c.id));
    },
  });

  async function setTrusted(companyId: string, value: boolean) {
    setBusy(true);
    const { error } = await supabase.rpc("admin_set_company_trusted", { _company: companyId, _trusted: value });
    setBusy(false);
    if (error) { toast.error(errMsg(error)); return; }
    toast.success(value ? "Agora publica vagas sem análise" : "Vagas voltam a passar por análise");
    qc.invalidateQueries({ queryKey: ["admin-trusted-companies"] });
  }

  async function setBlocked(companyId: string, blocked: boolean) {
    setBusy(true);
    const args: { _company: string; _blocked: boolean; _reason?: string } = { _company: companyId, _blocked: blocked };
    if (blocked) args._reason = reason.trim() || "Mensalidade em atraso";
    const { error } = await supabase.rpc("set_company_blocked", args);
    setBusy(false);
    if (error) { toast.error(errMsg(error)); return; }
    toast.success(blocked ? "Cliente bloqueado" : "Cliente desbloqueado");
    setBlockingId(null);
    setReason("");
    qc.invalidateQueries({ queryKey: ["admin-clients"] });
  }

  function situation(c: Client): { status: string; label: string } {
    if (c.blocked) return { status: "blocked", label: "Bloqueado" };
    if (Number(c.pending_amount) > 0 || c.subscription_status === "past_due") return { status: "paused", label: "Inadimplente" };
    return { status: "published", label: "Adimplente" };
  }

  const rows = clients.data ?? [];
  const inadimplentes = rows.filter((c) => situation(c).label !== "Adimplente").length;

  return (
    <div className="space-y-8">
      <PageHeader
        title="Clientes"
        subtitle="Situação financeira de cada contratante: quem está em dia, quem deve e quem está bloqueado."
      />
      {clients.isLoading ? <Spinner /> : !rows.length ? (
        <EmptyState icon={CircleCheck} title="Nenhum cliente ainda" text="As empresas cadastradas aparecem aqui com a situação de pagamento." />
      ) : (
        <>
          <p className="text-sm text-muted-foreground">
            {rows.length} cliente(s) · <strong className="text-warning">{inadimplentes} com pendências ou bloqueio</strong>
          </p>
          <div className="space-y-3">
            {rows.map((c) => {
              const sit = situation(c);
              return (
                <div key={c.company_id} className="animate-rise space-y-3 rounded-2xl border bg-card p-4 shadow-card">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-bold">{c.company_name}</span>
                        <StatusPill status={sit.status} label={sit.label} />
                        {c.subscription_status && (
                          <StatusPill
                            status={c.subscription_status === "active" ? "published" : c.subscription_status === "past_due" ? "paused" : "draft"}
                            label={`Assinatura ${SUB_LABEL[c.subscription_status] ?? c.subscription_status}`}
                          />
                        )}
                      </div>
                      <div className="mt-1 text-xs text-muted-foreground">
                        {c.owner_name ?? "—"} · {c.owner_email ?? "—"}
                        {c.city ? ` · ${c.city}/${c.state}` : ""}
                        {c.seller_name ? ` · Vendedor: ${c.seller_name}` : ""}
                      </div>
                      {c.blocked && c.blocked_reason && (
                        <div className="mt-1 flex items-center gap-1 text-xs font-semibold text-destructive">
                          <ShieldAlert className="size-3.5" /> Motivo do bloqueio: {c.blocked_reason}
                        </div>
                      )}
                    </div>
                    <div className="text-right text-sm">
                      <div>
                        Pendente: <strong className={Number(c.pending_amount) > 0 ? "text-warning" : ""}>{brl(c.pending_amount)}</strong>
                      </div>
                      <div className="text-xs text-muted-foreground">
                        Pago: {brl(c.paid_total)}
                        {c.last_payment_at ? ` · último em ${fmtDate(c.last_payment_at)}` : ""}
                        {c.current_period_end ? ` · vigência até ${fmtDate(c.current_period_end)}` : ""}
                      </div>
                    </div>
                  </div>
                  {blockingId === c.company_id ? (
                    <div className="flex flex-wrap items-center gap-2 rounded-xl bg-muted p-3">
                      <Input
                        value={reason}
                        onChange={(e) => setReason(e.target.value)}
                        placeholder="Motivo do bloqueio (ex.: mensalidade em atraso)"
                        className="max-w-sm"
                      />
                      <Button variant="destructive" size="sm" disabled={busy} onClick={() => setBlocked(c.company_id, true)}>
                        <Ban className="size-4" /> Confirmar bloqueio
                      </Button>
                      <Button variant="ghost" size="sm" onClick={() => { setBlockingId(null); setReason(""); }}>Cancelar</Button>
                    </div>
                  ) : (
                    <div className="flex flex-wrap items-center gap-3">
                      <Button variant="outline" size="sm" onClick={() => setPlanFor({ id: c.company_id, name: c.company_name })}>
                        Plano: {companyPlans.data?.get(c.company_id)?.plan_name ?? "sem plano"}
                      </Button>
                      <FeeWaiverButton companyId={c.company_id} companyName={c.company_name} waiver={waivers.data?.get(c.company_id)} />
                      <label className="flex cursor-pointer items-center gap-2 text-sm font-semibold">
                        <Switch checked={trusted.data?.has(c.company_id) ?? false} disabled={busy || !trusted.data}
                          onCheckedChange={(v) => setTrusted(c.company_id, v)} />
                        Publica vagas sem análise
                      </label>
                      <label className="flex cursor-pointer items-center gap-2 text-sm font-semibold">
                        <Switch checked={ratingAccess.data?.has(c.company_id) ?? false} disabled={!ratingAccess.data}
                          onCheckedChange={(v) => void setRatings(c.company_id, v)} />
                        Vê a nota exata dos profissionais
                      </label>
                      <label className="flex cursor-pointer items-center gap-2 text-sm font-semibold">
                        <Switch checked={faceAccess.data?.has(c.company_id) ?? false} disabled={!faceAccess.data}
                          onCheckedChange={(v) => void setFace(c.company_id, v)} />
                        Entrada pelo rosto
                      </label>
                      <GrantPeopleButton companyId={c.company_id} name={c.company_name} />
                      <FounderButton companyId={c.company_id} name={c.company_name} />
                      {c.blocked ? (
                        <Button variant="outline" size="sm" disabled={busy} onClick={() => setBlocked(c.company_id, false)}>
                          <CircleCheck className="size-4" /> Desbloquear cliente
                        </Button>
                      ) : (
                        <Button variant="outline" size="sm" disabled={busy} onClick={() => setBlockingId(c.company_id)}>
                          <Ban className="size-4" /> Bloquear cliente
                        </Button>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </>
      )}

      {planFor && <CompanyPlanDialog companyId={planFor.id} companyName={planFor.name} onClose={() => setPlanFor(null)} />}
    </div>
  );
}
