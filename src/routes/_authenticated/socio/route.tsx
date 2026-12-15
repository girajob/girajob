import { createFileRoute, Outlet, redirect } from "@tanstack/react-router";
import { Gauge, LayoutDashboard } from "lucide-react";
import { AppShell, type NavItem } from "@/components/shell";
import { meQuery } from "@/lib/session";

/** Read-only partner panel of GiraJob's team (sócios). Admins may open it too. Every number is re-checked in the database. */
export const Route = createFileRoute("/_authenticated/socio")({
  beforeLoad: async ({ context }) => {
    const me = await context.queryClient.ensureQueryData(meQuery);
    if (!me || !(me.girajobAccess === "socio" || me.roles.includes("admin"))) throw redirect({ to: "/inicio" });
  },
  component: () => <AppShell badge="Sócio" nav={nav}><Outlet /></AppShell>,
});

const nav: NavItem[] = [
  { to: "/socio", label: "Painel", icon: LayoutDashboard, exact: true, mobile: true },
  { to: "/socio/uso", label: "Uso das funções", icon: Gauge, mobile: true },
];
