import { createFileRoute, Outlet, redirect } from "@tanstack/react-router";
import { Building2, IdCard, PlusCircle, Wallet } from "lucide-react";
import { AppShell, type NavItem } from "@/components/shell";
import { meQuery } from "@/lib/session";
import { sellerProfileQuery } from "@/lib/seller-queries";

export const Route = createFileRoute("/_authenticated/vendedor")({
  beforeLoad: async ({ context, location }) => {
    const me = await context.queryClient.ensureQueryData(meQuery);
    if (!me || !(me.roles.includes("seller") || me.roles.includes("admin"))) throw redirect({ to: "/inicio" });
    // A new seller fills "Seus dados" (name, CPF/CNPJ, phone, Pix) before anything else. If it can't be read, let them in.
    if (me.roles.includes("seller") && location.pathname !== "/vendedor/dados") {
      const p = await context.queryClient.ensureQueryData(sellerProfileQuery).catch(() => null);
      if (p && !p.done) throw redirect({ to: "/vendedor/dados" });
    }
  },
  component: SellerShell,
});

const nav: NavItem[] = [
  { to: "/vendedor", label: "Minhas empresas", icon: Building2, exact: true, mobile: true },
  { to: "/vendedor/nova", label: "Cadastrar empresa", icon: PlusCircle, mobile: true },
  { to: "/vendedor/ganhos", label: "Meus ganhos", icon: Wallet, mobile: true },
  { to: "/vendedor/dados", label: "Meus dados", icon: IdCard, mobile: true },
];

function SellerShell() {
  return <AppShell badge="Vendedor" nav={nav}><Outlet /></AppShell>;
}
