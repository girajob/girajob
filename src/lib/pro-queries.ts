import { getUserFast } from "@/lib/auth-fast";
import { queryOptions } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

export const JOB_SELECT = "*, professional_categories(name), companies:company_display_info(name, logo_url)";

function displayCompany<T extends { companies: { name: string | null; logo_url: string | null } | null }>(job: T) {
  return { ...job, companies: job.companies ? { ...job.companies, name: job.companies.name ?? "Empresa" } : null };
}

export const jobRolesQuery = (id: string) => queryOptions({
  queryKey: ["job-roles", id],
  queryFn: async () => {
    const { data, error } = await supabase.from("job_roles").select("*, professional_categories(name)").eq("job_id", id).order("created_at");
    if (error) throw error;
    return data;
  },
});

export const roleAvailabilityQuery = (id: string) => queryOptions({
  queryKey: ["role-availability", id],
  queryFn: async () => {
    const { data, error } = await supabase.rpc("job_role_availability", { _job: id });
    if (error) throw error;
    return data;
  },
});

export const myCategoriesQuery = queryOptions({
  queryKey: ["my-categories"],
  queryFn: async () => {
    const { data: { user }, error: authError } = await getUserFast();
    if (authError) throw authError;
    if (!user) throw new Error("Entre para consultar suas categorias");
    const { data, error } = await supabase.from("professional_categories_map").select("category_id").eq("professional_id", user.id);
    if (error) throw error;
    return data.map((item) => item.category_id);
  },
});

export const categoriesQuery = queryOptions({
  queryKey: ["categories"],
  queryFn: async () => {
    const { data, error } = await supabase.from("professional_categories").select("*").order("name");
    if (error) throw error;
    return data;
  },
});

export const openJobsQuery = queryOptions({
  queryKey: ["jobs", "open"],
  queryFn: async () => {
    const { data, error } = await supabase
      .from("jobs").select(JOB_SELECT)
      .eq("status", "published").gt("starts_at", new Date().toISOString())
      .order("starts_at").limit(200);
    if (error) throw error;
    return data.map(displayCompany);
  },
});

export const jobQuery = (id: string) =>
  queryOptions({
    queryKey: ["job", id],
    queryFn: async () => {
      const { data, error } = await supabase.from("jobs").select(JOB_SELECT).eq("id", id).maybeSingle();
      if (error) throw error;
      return data ? displayCompany(data) : null;
    },
  });

export const myApplicationsQuery = queryOptions({
  queryKey: ["my-applications"],
  queryFn: async () => {
    const { data: u } = await getUserFast();
    const { data, error } = await supabase
      .from("applications").select(`*, job_roles(label, pay_amount, entry_time, commission_pct), jobs(${JOB_SELECT}), bookings(status, checked_out_at)`)
      .eq("professional_id", u.user?.id ?? "").order("created_at", { ascending: false });
    if (error) throw error;
    return data.map((application) => ({ ...application, jobs: displayCompany(application.jobs) }));
  },
});

export const myBookingsQuery = queryOptions({
  queryKey: ["my-bookings"],
  queryFn: async () => {
    const { data: u } = await getUserFast();
    const { data, error } = await supabase
      .from("bookings").select(`*, job_roles(commission_pct), jobs(${JOB_SELECT})`)
      .eq("professional_id", u.user?.id ?? "").order("starts_at");
    if (error) throw error;
    return data.map((booking) => ({ ...booking, jobs: displayCompany(booking.jobs) }));
  },
});

/** The worker's availability rows (same key as /profissional/disponibilidade, so a change there reorders the lists). */
export const myAvailabilityQuery = queryOptions({
  queryKey: ["my-availability"],
  queryFn: async () => {
    const { data, error } = await supabase.from("availability").select("id, weekday, day, available");
    if (error) throw error;
    return data;
  },
});
