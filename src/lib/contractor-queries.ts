import { queryOptions } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import type { Database } from "@/integrations/supabase/types";
import { invitedFirst } from "./team";

export type RoleApplicant = Database["public"]["Functions"]["job_applicants"]["Returns"][number] & { job_role_id: string | null; role_label: string | null; role_pay_amount: number; role_starts_at: string; completed_jobs: number | null; recent_no_show: boolean | null; invited?: boolean; in_team?: boolean };

export const companyJobsQuery = (companyId: string) =>
  queryOptions({
    queryKey: ["company-jobs", companyId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("jobs")
        .select("*, professional_categories(name), applications(id, status), bookings(id, status, confirmed_at, closed_at)")
        .eq("company_id", companyId)
        .order("starts_at", { ascending: false });
      if (error) throw error;
      return data;
    },
  });

export const companyEventsQuery = (companyId: string) =>
  queryOptions({
    queryKey: ["company-events", companyId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("job_analytics_events")
        .select("event_type, job_id, jobs!inner(company_id)")
        .eq("jobs.company_id", companyId);
      if (error) throw error;
      return data;
    },
  });

export const applicantsQuery = (jobId: string) =>
  queryOptions({
    queryKey: ["applicants", jobId],
    queryFn: async () => {
      const [{ data, error }, records] = await Promise.all([
        supabase.rpc("job_applicants_with_role", { _job: jobId }),
        supabase.rpc("job_applicant_track_record", { _job: jobId }),
      ]);
      if (error) throw error;
      if (records.error) throw records.error;
      return invitedFirst(data as unknown as RoleApplicant[]).map((applicant) => {
        const record = records.data.find((item) => item.professional_id === applicant.professional_id);
        return { ...applicant, completed_jobs: record?.completed_jobs ?? null, recent_no_show: record?.recent_no_show ?? null };
      });
    },
  });

/** Distance and "estarei em <cidade> no dia" of each applicant (0119). */
export const jobTravelQuery = (jobId: string) => ({
  queryKey: ["job-travel", jobId],
  queryFn: async () => {
    const { data, error } = await supabase.rpc("job_travel_info", { _job: jobId });
    if (error) throw error;
    return new Map((data ?? []).map((t) => [t.application_id, t]));
  },
  staleTime: 30_000,
});
