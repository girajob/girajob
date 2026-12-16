import { getUserFast } from "@/lib/auth-fast";
import { queryOptions } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import type { TeamPerson, TeamRef } from "./team";

export const myTeamQuery = (companyId: string, day: string | null = null) => queryOptions({
  queryKey: ["my-team", companyId, day],
  queryFn: async (): Promise<TeamPerson[]> => {
    const { data, error } = await supabase.rpc("my_team", { _company: companyId, ...(day ? { _date: day } : {}) });
    if (error) throw error;
    return data.map((p) => ({ ...p, teams: (p.teams ?? []) as unknown as TeamRef[], jobs_with_company: Number(p.jobs_with_company) }));
  },
});

export const teamsQuery = (companyId: string) => queryOptions({
  queryKey: ["company-teams", companyId],
  queryFn: async () => {
    const { data, error } = await supabase.from("company_teams").select("id, name, company_team_members(professional_id, role_label, position)").eq("company_id", companyId).order("name");
    if (error) throw error;
    return data;
  },
});

/** Published events that have not started, with their roles: where an invite can go. */
export const openJobsForInviteQuery = (companyId: string) => queryOptions({
  queryKey: ["invite-jobs", companyId],
  queryFn: async () => {
    const { data, error } = await supabase.from("jobs").select("id, title, starts_at, job_roles(id, label, pay_amount, created_at)")
      .eq("company_id", companyId).eq("status", "published").gt("starts_at", new Date().toISOString()).order("starts_at");
    if (error) throw error;
    return data;
  },
});

export const myInvitesQuery = queryOptions({
  queryKey: ["my-invites"],
  queryFn: async () => {
    const { data, error } = await supabase.rpc("my_invites");
    if (error) throw error;
    return data;
  },
});

/** Job ids the signed-in professional was invited to. */
export const myInvitedJobsQuery = queryOptions({
  queryKey: ["my-invited-jobs"],
  queryFn: async () => {
    const { data: u } = await getUserFast();
    const { data, error } = await supabase.from("job_invites").select("job_id").eq("professional_id", u.user?.id ?? "");
    if (error) throw error;
    return data.map((i) => i.job_id);
  },
});

/** Booking ids the signed-in person already reviewed. */
export const myReviewsQuery = queryOptions({
  queryKey: ["my-reviews"],
  queryFn: async () => {
    const { data: u } = await getUserFast();
    const { data, error } = await supabase.from("reviews").select("booking_id, rating").eq("reviewer_id", u.user?.id ?? "");
    if (error) throw error;
    return data;
  },
});

export const reviewBoardQuery = (jobId: string) => queryOptions({
  queryKey: ["review-board", jobId],
  queryFn: async () => {
    const { data, error } = await supabase.rpc("job_review_board", { _job: jobId });
    if (error) throw error;
    return data;
  },
});
