import { createFileRoute, Link, Outlet, redirect } from "@tanstack/react-router";
import { Clock, KeyRound, LifeBuoy, Sparkles, Building2, Briefcase, ChartColumn, CircleDollarSign, LayoutDashboard, PlusCircle, QrCode, ShieldAlert, Tags, UsersRound, Wallet, GraduationCap, BadgeCheck, Handshake } from "lucide-react";
import { AppShell, type NavItem } from "@/components/shell";
import { CompanyLogo } from "@/components/gj";
import { meQuery, useMe } from "@/lib/session";

export const Route = createFileRoute("/_authenticated/contratante")({
  beforeLoad: async ({ context, location }) => {
    const me = await context.queryClient.ensureQueryData(meQuery);
    const member = !!me?.company && !me.isOwner;
    if (!me || (!me.roles.includes("contractor") && !member)) throw redirect({ to: "/inicio" });
    // Pages only the owner uses; a member who opens them goes back to the start of the portal.
    if (member && ["/contratante/empresa", "/contratante/acessos"].some((p) => location.pathname.startsWith(p))) throw redirect({ to: "/contratante" });
    if (!me.company && location.pathname !== "/contratante/empresa") throw redirect({ to: "/contratante/empresa" });
  },
  component: ContractorShell,
});

function ContractorShell() {
  const { data: me } = useMe();
  const blocked = !!me?.company?.blocked;
  const company = me?.company;
  const perms = me?.perms ?? [];
  const owner = !!me?.isOwner;
  // Each item shows only to whoever may use it (the database checks again on every call).
  const items: (NavItem & { need?: string[] })[] = [
    { to: "/contratante", label: "Painel", icon: LayoutDashboard, exact: true },
    { to: "/contratante/vagas", label: "Vagas", icon: Briefcase, exact: true, need: ["vagas"], group: "Vagas e equipe" },
    { to: "/contratante/vagas/nova", label: "Publicar", icon: PlusCircle, need: ["vagas"] },
    { to: "/contratante/equipe", label: "Minha equipe", icon: UsersRound, need: ["vagas"] },
    { to: "/contratante/treinamentos", label: "Treinamentos", icon: GraduationCap, need: ["vagas"] },
    { to: "/contratante/acessos", label: "Acessos da equipe", icon: KeyRound, need: ["dono"] },
    { to: "/portaria", label: "Portaria", icon: QrCode, need: ["portaria", "listas"], group: "No evento" },
    { to: "/contratante/ocorrencias", label: "Ocorrências", icon: ShieldAlert, need: ["ocorrencias"] },
    { to: "/contratante/pagamentos", label: "Pagamentos", icon: Wallet, need: ["financeiro"], group: "Dinheiro" },
    { to: "/contratante/plano", label: "Meu plano", icon: BadgeCheck, need: ["dono", "financeiro"] },
    { to: "/contratante/financeiro", label: "Financeiro", icon: CircleDollarSign, need: ["financeiro"] },
    { to: "/contratante/precos", label: "Meus preços", icon: Tags, need: ["vagas"] },
    { to: "/contratante/relatorios", label: "Relatórios", icon: ChartColumn, need: ["financeiro"] },
    { to: "/contratante/empresa", label: "Empresa", icon: Building2, need: ["dono"], group: "Empresa e ajuda" },
    { to: "/contratante/como-funciona", label: "Como funciona", icon: Sparkles },
    { to: "/contratante/ajuda", label: "Fale com a GiraJob", icon: LifeBuoy },
    // A seller who also has a company lands here on sign-in: this is the way to the seller area.
    ...(me?.roles.includes("seller") ? [{ to: "/vendedor", label: "Área do vendedor", icon: Handshake }] : []),
  ];
  const nav: NavItem[] = items
    .filter((i) => !i.need || i.need.some((n) => (n === "dono" ? owner : perms.includes(n))))
    .map(({ need: _need, ...i }) => i);
  // Phone tab bar: the first four of these that the person can use; the rest stay in "Menu".
  const TAB_ORDER = ["/contratante", "/contratante/vagas", "/contratante/vagas/nova", "/contratante/financeiro", "/portaria", "/contratante/pagamentos"];
  const tabs = new Set(TAB_ORDER.filter((to) => nav.some((n) => n.to === to)).slice(0, 4));
  for (const n of nav) if (tabs.has(n.to)) n.mobile = true;
  return (
    <AppShell
      badge={owner ? "Contratante" : "Equipe"}
      brand={company ? (
        <div className="flex min-w-0 items-center gap-2.5">
          <CompanyLogo name={company.name} path={company.logo_url} />
          <span className="truncate text-sm font-bold">{company.name}</span>
        </div>
      ) : undefined}
      nav={nav}
    >
      {company && company.approval === "pendente" && (
        <div role="status" className="mb-4 flex items-start gap-3 rounded-2xl border border-cta/40 bg-cta-soft p-4 text-sm text-cta-ink">
          <Clock className="mt-0.5 size-5 shrink-0" />
          <div><strong>Cadastro em análise.</strong> A GiraJob está conferindo os dados da empresa. Enquanto isso, você pode completar o cadastro e montar vagas em rascunho; a publicação libera assim que for aprovado.</div>
        </div>
      )}
      {company && company.approval === "recusada" && (
        <div role="alert" className="mb-4 flex items-start gap-3 rounded-2xl border border-destructive bg-destructive-soft p-4 text-sm text-destructive">
          <ShieldAlert className="mt-0.5 size-5 shrink-0" />
          <div>
            <strong>Cadastro não aprovado.</strong> {company.approval_note ?? ""}{" "}
            {owner ? <>Corrija em <Link to="/contratante/empresa" className="font-bold underline">Empresa</Link> e salve: o cadastro volta para análise.</> : "Fale com o responsável pela empresa."}
          </div>
        </div>
      )}
      {blocked && (
        <div className="mb-4 flex items-start gap-3 rounded-2xl border border-destructive bg-destructive-soft p-4 text-sm text-destructive">
          <ShieldAlert className="mt-0.5 size-5 shrink-0" />
          <div>
            <strong>Sistema bloqueado.</strong>{" "}
            {me?.company?.blocked_reason || "Há pendências financeiras na sua conta."} Você não pode publicar nem editar
            vagas no momento. Entre em contato com o suporte GiraJob para regularizar sua situação.
          </div>
        </div>
      )}
      <Outlet />
    </AppShell>
  );
}
