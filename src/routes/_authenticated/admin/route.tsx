import { createFileRoute, Outlet, redirect } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { BadgePercent, Bell, ReceiptText, Tag, Inbox, Trophy, Building, ChartColumn, ClipboardCheck, Map as MapIcon, Radio, ShieldAlert, CircleDollarSign, LayoutDashboard, Palette, Building2, Tags, UserPlus, Users, Megaphone, CalendarSearch, Wallet, Gauge, ShieldCheck, TrendingUp } from "lucide-react";
import { AppShell, type NavItem } from "@/components/shell";
import { supabase } from "@/integrations/supabase/client";
import { meQuery } from "@/lib/session";

export const Route = createFileRoute("/_authenticated/admin")({
  beforeLoad: async ({ context }) => {
    const me = await context.queryClient.ensureQueryData(meQuery);
    // UI gate only; every admin read/write is re-checked in the database.
    if (!me?.roles.includes("admin")) throw redirect({ to: "/inicio" });
  },
  component: AdminLayout,
});

type Counts = { live: number; incidents: number; professionals: number; fee_people: number; jobs_review?: number; jobs_review_late?: number; companies_review?: number; support_open?: number; seller_withdrawals?: number; pay_late?: number };

function AdminLayout() {
  // Pending numbers beside the menu items; a failure only hides them.
  const counts = useQuery({
    queryKey: ["admin-nav-counts"],
    staleTime: 60_000,
    refetchInterval: 120_000,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("admin_nav_counts");
      if (error) throw error;
      return data as unknown as Counts;
    },
  });
  const c = counts.data;
  const nav: NavItem[] = [
    { group: "Visualização", to: "/admin", label: "Painel", icon: LayoutDashboard, exact: true, mobile: true },
    { group: "Visualização", to: "/admin/ao-vivo", label: "Eventos ao vivo", icon: Radio, count: c?.live, mobile: true },
    { group: "Visualização", to: "/admin/eventos", label: "Eventos e equipes", icon: CalendarSearch },
    { group: "Visualização", to: "/admin/ranking", label: "Ranking de profissionais", icon: Trophy },
    { group: "Visualização", to: "/admin/mercado", label: "Mercado", icon: MapIcon },
    { group: "Visualização", to: "/admin/relatorios", label: "Relatórios", icon: ChartColumn },
    { group: "Visualização", to: "/admin/uso", label: "Uso das funções", icon: Gauge },
    { group: "Contratação", to: "/admin/empresas", label: "Empresas para aprovar", icon: Building, count: c?.companies_review },
    { group: "Contratação", to: "/admin/vagas", label: "Vagas para aprovar", icon: ClipboardCheck, count: c?.jobs_review, alert: (c?.jobs_review_late ?? 0) > 0, mobile: true },
    { group: "Contratação", to: "/admin/cadastros", label: "Cadastros", icon: UserPlus, count: c?.professionals, mobile: true },
    { group: "Contratação", to: "/admin/usuarios", label: "Usuários", icon: Users },
    { group: "Contratação", to: "/admin/auditoria", label: "Clientes", icon: Building2 },
    { group: "Contratação", to: "/admin/ocorrencias", label: "Ocorrências", icon: ShieldAlert, count: c?.incidents, alert: true },
    { group: "Contratação", to: "/admin/categorias", label: "Funções", icon: Tags },
    { group: "Financeiro", to: "/admin/financeiro", label: "Cobranças, repasses e taxas", icon: CircleDollarSign, count: c?.fee_people, alert: true, mobile: true },
    { group: "Financeiro", to: "/admin/pagamentos-equipes", label: "Pagamento das equipes", icon: Wallet, count: c?.pay_late, alert: (c?.pay_late ?? 0) > 0, mobile: true },
    { group: "Financeiro", to: "/admin/receita", label: "Receita", icon: TrendingUp },
    { group: "Financeiro", to: "/admin/cobrancas", label: "Cobranças das empresas", icon: ReceiptText },
    { group: "Financeiro", to: "/admin/planos", label: "Planos", icon: Tag },
    { group: "Financeiro", to: "/admin/vendedores", label: "Vendedores e comissões", icon: BadgePercent, count: c?.seller_withdrawals },
    { group: "Contratação", to: "/admin/atendimento", label: "Atendimento", icon: Inbox, count: c?.support_open, alert: (c?.support_open ?? 0) > 0 },
    { group: "Divulgação", to: "/admin/campanhas", label: "Campanhas", icon: Megaphone },
    { group: "Divulgação", to: "/admin/avisos", label: "Avisos", icon: Bell },
    { group: "Sistema", to: "/admin/aparencia", label: "Aparência", icon: Palette },
    { group: "Sistema", to: "/admin/equipe", label: "Equipe GiraJob", icon: ShieldCheck },
  ];
  return (
    <AppShell badge="Administrador" nav={nav}>
      <Outlet />
    </AppShell>
  );
}
