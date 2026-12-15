import { createFileRoute, Outlet, redirect } from "@tanstack/react-router";
import { ArrowLeft, Gauge, LayoutDashboard } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { AppShell, type NavItem } from "@/components/shell";
import { meQuery } from "@/lib/session";

/** Read-only partner panel of GiraJob's team (sócios). Admins may open it too. Every number is re-checked in the database. */
export const Route = createFileRoute("/_authenticated/socio")({
  beforeLoad: async ({ context }) => {
    const me = await context.queryClient.ensureQueryData(meQuery);
    if (!me || !(me.girajobAccess === "socio" || me.roles.includes("admin"))) throw redirect({ to: "/inicio" });
  },
  component: PartnerShell,
});

function PartnerShell() {
  const { data: me } = useQuery(meQuery);
  // An admin opening the partner view gets a way back to the admin panel (first tab on the phone).
  const items: NavItem[] = me?.roles.includes("admin") ? [{ to: "/admin", label: "Voltar ao Admin", icon: ArrowLeft, exact: true, mobile: true }, ...nav] : nav;
  return <AppShell badge="Sócio" nav={items}><Outlet /></AppShell>;
}

const nav: NavItem[] = [
  { to: "/socio", label: "Painel", icon: LayoutDashboard, exact: true, mobile: true },
  { to: "/socio/uso", label: "Uso das funções", icon: Gauge, mobile: true },
];
