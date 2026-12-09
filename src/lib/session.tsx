import { queryOptions, useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import type { Database } from "@/integrations/supabase/types";
import { pendingInvite } from "@/lib/team-access";

export type Profile = Database["public"]["Tables"]["profiles"]["Row"];
export type AppRole = Database["public"]["Enums"]["app_role"];

export const meQuery = queryOptions({
  queryKey: ["me"],
  queryFn: async () => {
    const { data: u } = await supabase.auth.getUser();
    if (!u.user) return null;
    const [{ data: profile }, { data: roles }, { data: company }, { data: memberships }] = await Promise.all([
      supabase.from("profiles").select("*").eq("id", u.user.id).maybeSingle(),
      supabase.from("user_roles").select("role").eq("user_id", u.user.id),
      supabase.from("companies").select("*").eq("owner_id", u.user.id).maybeSingle(),
      // Companies this person works for with their own login (team access). A failure only hides it.
      supabase.rpc("my_memberships"),
    ]);
    return {
      user: u.user,
      profile: profile as Profile | null,
      roles: (roles ?? []).map((r) => r.role as AppRole),
      company,
      memberships: (memberships ?? []) as { member_id: string; company_id: string; company: string; logo_url: string | null; perms: string[] }[],
    };
  },
});

export function useMe() {
  return useQuery(meQuery);
}

export function homeFor(me: { profile: Profile | null; roles: AppRole[]; company: unknown; memberships?: unknown[] } | null) {
  if (!me) return "/auth";
  // Someone who opened a team invite before signing in goes back to it.
  const invite = pendingInvite();
  if (invite) return `/convite/${invite}`;
  if (me.roles.includes("admin")) return "/admin";
  // Team members (e.g. the gate person) with no account of their own go straight to the gate.
  if (!me.profile?.account_type) return me.memberships?.length ? "/portaria" : "/escolher-perfil";
  if (me.profile.account_type === "contractor") return me.company ? "/contratante" : "/contratante/empresa";
  return me.profile.status === "incomplete" ? "/profissional/cadastro" : "/profissional";
}
