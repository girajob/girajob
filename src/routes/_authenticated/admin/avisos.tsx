import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { BellRing, CircleDollarSign, MessageCircle, TriangleAlert } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { PageHeader, Spinner, StatCard } from "@/components/gj";
import { brl } from "@/lib/format";
import { WHATSAPP_COST_BRL, whatsappCost } from "@/lib/notifications/kinds";

import { PresenceDeadlines } from "@/components/presence-settings";
import { NoticeSettings } from "@/components/notices";
export const Route = createFileRoute("/_authenticated/admin/avisos")({
  head: () => ({ meta: [{ title: "Avisos — GiraJob" }] }),
  component: Avisos,
});

type Counts = { enviado?: number; falhou?: number; sem_inscricao?: number };
const STOPPED = ["PARTNER_REMOVED", "PARTNER_APP_UNINSTALLED", "ACCOUNT_OFFBOARDED", "ACCOUNT_DELETED", "DISABLED_UPDATE"];

function Avisos() {
  const stats = useQuery({
    queryKey: ["admin-notice-stats"],
    queryFn: async () => {
      const { data, error } = await supabase.rpc("admin_notification_stats", { _days: 7 });
      if (error) throw error;
      return (data ?? {}) as { push?: Counts; whatsapp?: Counts };
    },
  });
  const account = useQuery({
    queryKey: ["whatsapp-account-state"],
    queryFn: async () => {
      const { data } = await supabase.from("platform_settings").select("value").eq("key", "whatsapp_account_state").maybeSingle();
      return (data?.value ?? null) as { event?: string } | null;
    },
  });
  if (stats.isLoading) return <Spinner />;
  const push = stats.data?.push ?? {};
  const wa = stats.data?.whatsapp ?? {};
  const sent = wa.enviado ?? 0;
  return (
    <div className="space-y-8">
      <PageHeader title="Avisos" subtitle="Envios dos últimos 7 dias, por canal" />
      <NoticeSettings audience="admin" />
      {account.data?.event && STOPPED.includes(account.data.event) && (
        <div className="flex items-start gap-3 rounded-2xl border border-destructive bg-destructive-soft p-4 text-sm text-destructive">
          <TriangleAlert className="mt-0.5 size-5 shrink-0" />
          <div><strong>WhatsApp desconectado.</strong> Os avisos pelo WhatsApp pararam. Reconecte o número em Conectores → WhatsApp.</div>
        </div>
      )}
      <section>
        <h2 className="mb-3 flex items-center gap-2 text-xl font-extrabold"><BellRing className="size-5" /> Celular</h2>
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-3">
          <StatCard label="Enviados" value={push.enviado ?? 0} icon={BellRing} />
          <StatCard label="Falharam" value={push.falhou ?? 0} icon={TriangleAlert} />
          <StatCard label="Sem aparelho ativo" value={push.sem_inscricao ?? 0} icon={BellRing} hint="Pessoa ainda não ativou os avisos" />
        </div>
      </section>
      <section>
        <h2 className="mb-3 flex items-center gap-2 text-xl font-extrabold"><MessageCircle className="size-5" /> WhatsApp</h2>
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <StatCard label="Enviados" value={sent} icon={MessageCircle} />
          <StatCard label="Falharam" value={wa.falhou ?? 0} icon={TriangleAlert} />
          <StatCard label="Não enviados" value={wa.sem_inscricao ?? 0} icon={MessageCircle} hint="WhatsApp não conectado ou sem número" />
          <StatCard label="Custo estimado" value={brl(whatsappCost(sent))} icon={CircleDollarSign} hint={`${sent} mensagens × R$ ${WHATSAPP_COST_BRL.toLocaleString("pt-BR", { minimumFractionDigits: 3 })}`} />
        </div>
      </section>
      <PresenceDeadlines />
    </div>
  );
}
