import { getUserFast } from "@/lib/auth-fast";
import { queryOptions } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

export const bookingDetailQuery = (id: string) => queryOptions({
  queryKey: ["booking", id],
  queryFn: async () => {
    const { data, error } = await supabase.from("bookings")
      .select("*, jobs(title, venue_name, address, city, state, companies:company_display_info(name))").eq("id", id).maybeSingle();
    if (error) throw error;
    return data;
  },
});

const CALL_SELECT = "*, jobs(title, venue_name, city, state, starts_at, ends_at, pay_amount, companies:company_display_info(name)), job_roles(label, pay_amount, entry_time, commission_pct)";

export const waitlistCallQuery = (id: string) => queryOptions({
  queryKey: ["waitlist-call", id],
  queryFn: async () => {
    const { data, error } = await supabase.from("waitlist").select(CALL_SELECT).eq("id", id).maybeSingle();
    if (error) throw error;
    return data;
  },
});

/** The professional's own live entries: waiting or called. */
export const myWaitlistQuery = queryOptions({
  queryKey: ["my-waitlist"],
  queryFn: async () => {
    const { data: u } = await getUserFast();
    const { data, error } = await supabase.from("waitlist").select(CALL_SELECT)
      .eq("professional_id", u.user?.id ?? "").in("status", ["aguardando", "chamado"]).order("created_at");
    if (error) throw error;
    return data;
  },
});

export const jobWaitlistQuery = (jobId: string) => queryOptions({
  queryKey: ["job-waitlist", jobId],
  queryFn: async () => {
    const { data, error } = await supabase.from("waitlist").select("*").eq("job_id", jobId).order("position");
    if (error) throw error;
    return data;
  },
});

export const jobConfirmationsQuery = (jobId: string) => queryOptions({
  queryKey: ["job-confirmations", jobId],
  queryFn: async () => {
    const { data, error } = await supabase.rpc("job_confirmations", { _job: jobId });
    if (error) throw error;
    return data;
  },
});
