import { createFileRoute, Outlet, redirect } from "@tanstack/react-router";
import { Building2, PlusCircle, Wallet } from "lucide-react";
import { AppShell, type NavItem } from "@/components/shell";
import { meQuery } from "@/lib/session";

export const Route = createFileRoute("/_authenticated/vendedor")({
  beforeLoad: async ({ context }) => {
    const me = await context.queryClient.ensureQueryData(meQuery);
    if (!me || !(me.roles.includes("seller") || me.roles.includes("admin"))) throw redirect({ to: "/inicio" });
  },
  component: SellerShell,
});

const nav: NavItem[] = [
  { to: "/vendedor", label: "Minhas empresas", icon: Building2, exact: true, mobile: true },
  { to: "/vendedor/nova", label: "Cadastrar empresa", icon: PlusCircle, mobile: true },
  { to: "/vendedor/ganhos", label: "Meus ganhos", icon: Wallet, mobile: true },
];

function SellerShell() {
  return <AppShell badge="Vendedor" nav={nav}><Outlet /></AppShell>;
}
