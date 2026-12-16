import { createFileRoute, Outlet, redirect } from "@tanstack/react-router";
import { Briefcase, Building2, IdCard, PlusCircle, Wallet } from "lucide-react";
import { AppShell, type NavItem } from "@/components/shell";
import { meQuery, useMe } from "@/lib/session";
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
  const { data: me } = useMe();
  // A seller who also has a company (or works in one) gets a way back to it.
  const items: NavItem[] = me?.company ? [...nav, { to: "/contratante", label: "Minha empresa", icon: Briefcase, mobile: true }] : nav;
  return <AppShell badge="Vendedor" nav={items}><Outlet /></AppShell>;
}
