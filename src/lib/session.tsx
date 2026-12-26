import { getUserFast } from "@/lib/auth-fast";
import { queryOptions, useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import type { Database } from "@/integrations/supabase/types";
import { pendingInvite } from "@/lib/team-access";
import { pendingOwnerInvite, pendingSellerInvite } from "@/lib/seller";
import { pendingTeamInvite } from "@/lib/girajob-team";

export type Profile = Database["public"]["Tables"]["profiles"]["Row"];
export type AppRole = Database["public"]["Enums"]["app_role"];

export const meQuery = queryOptions({
  queryKey: ["me"],
  queryFn: async () => {
    const { data: u } = await getUserFast();
    if (!u.user) return null;
    const [{ data: profile }, { data: roles }, { data: owned }, { data: memberships }, { data: scopes }, { data: gjAccess }] = await Promise.all([
      supabase.from("profiles").select("*").eq("id", u.user.id).maybeSingle(),
      supabase.from("user_roles").select("role").eq("user_id", u.user.id),
      supabase.from("companies").select("*").eq("owner_id", u.user.id).limit(1).maybeSingle(),
      // Companies this person works for with their own login (team access). A failure only hides it.
      supabase.rpc("my_memberships"),
      supabase.rpc("my_member_scope"),
      // GiraJob's own team: 'admin' or 'socio' (read-only partner panel). A failure only hides the partner panel.
      supabase.rpc("my_girajob_access"),
    ]);
    const list = (memberships ?? []) as Membership[];
    // Owner of a company, or a team member who works in the company portal (any permission beyond the gate).
    const portal = owned ? null : list.find((m) => m.perms.some((p) => PORTAL_PERMS.includes(p)));
    let company = owned;
    if (portal) {
      const { data } = await supabase.from("companies").select("*").eq("id", portal.company_id).maybeSingle();
      company = data;
    }
    return {
      user: u.user,
      profile: profile as Profile | null,
      roles: (roles ?? []).map((r) => r.role as AppRole),
      company,
      /** True for the company's owner; team members see only what their permissions allow. */
      isOwner: !!owned,
      perms: owned ? ALL_PERMS : (portal?.perms ?? []),
      /** Area manager: the functions this member is limited to (null = every function). */
      area: owned || !portal ? null : (((scopes ?? []) as { company_id: string; names: string[] | null }[]).find((s) => s.company_id === portal.company_id)?.names ?? null),
      /** Area manager limited to some events: their ids and titles (null = every event). */
      areaJobs: owned || !portal ? null : (((scopes ?? []) as { company_id: string; jobs: string[] | null; job_titles: string[] | null }[]).find((s) => s.company_id === portal.company_id) ?? null),
      memberships: list,
      girajobAccess: (gjAccess ?? null) as "admin" | "socio" | null,
    };
  },
});

export function useMe() {
  return useQuery(meQuery);
}

type Membership = { member_id: string; company_id: string; company: string; logo_url: string | null; perms: string[] };
const ALL_PERMS = ["portaria", "listas", "vagas", "financeiro", "ocorrencias", "caixa", "mensagens", "saida"];
/** Permissions that open the company portal; 'portaria' alone uses /portaria. */
export const PORTAL_PERMS = ["vagas", "financeiro", "ocorrencias", "listas"];

/** What the signed-in person may do in the company portal. The database checks it again on every call. */
export function useCan(perm: "portaria" | "listas" | "vagas" | "financeiro" | "ocorrencias" | "mensagens" | "saida" | "dono" | "editar_vagas") {
  const { data: me } = useMe();
  if (!me) return false;
  if (perm === "editar_vagas") return me.isOwner || (me.perms.includes("vagas") && !me.area);
  return perm === "dono" ? me.isOwner : me.perms.includes(perm);
}

export function homeFor(me: { profile: Profile | null; roles: AppRole[]; company: unknown; isOwner?: boolean; memberships?: { perms: string[] }[]; girajobAccess?: string | null } | null) {
  if (!me) return "/auth";
  const teamInvite = pendingTeamInvite();
  if (teamInvite) return `/convite-equipe/${teamInvite}`;
  // Someone who opened a team invite before signing in goes back to it.
  const invite = pendingInvite();
  if (invite) return `/convite/${invite}`;
  const sellerInvite = pendingSellerInvite();
  if (sellerInvite && !me.roles.includes("seller")) return `/convite-vendedor/${sellerInvite}`;
  const ownerInvite = pendingOwnerInvite();
  if (ownerInvite && !me.company) return `/ativar-empresa/${ownerInvite}`;
  if (me.roles.includes("admin")) return "/admin";
  if (me.girajobAccess === "socio" && !me.company && !me.profile?.account_type) return "/socio";
  if (me.roles.includes("seller") && !me.company) return "/vendedor";
  // Team members (e.g. the gate person) with no account of their own go straight to the gate.
  if (!me.profile?.account_type) {
    if (me.company && !me.isOwner) return "/contratante";
    return me.memberships?.length ? "/portaria" : "/escolher-perfil";
  }
  if (me.profile.account_type === "contractor") return me.company ? "/contratante" : "/contratante/empresa";
  return me.profile.status === "incomplete" ? "/profissional/cadastro" : "/profissional";
}
