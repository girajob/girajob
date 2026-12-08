import { queryOptions } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import type { Bounds } from "@/lib/geo";

export type AreaRole = { label: string; category_id: string | null; pay_amount: number };

export const jobsInAreaQuery = (b: Bounds | null) => queryOptions({
  queryKey: ["jobs", "area", b],
  enabled: !!b,
  staleTime: 60_000,
  queryFn: async () => {
    if (!b) return [];
    const { data, error } = await supabase.rpc("jobs_in_area", { _min_lat: b.minLat, _max_lat: b.maxLat, _min_lng: b.minLng, _max_lng: b.maxLng });
    if (error) throw error;
    return data.map((j) => ({ ...j, roles: (Array.isArray(j.roles) ? j.roles : []) as unknown as AreaRole[] }));
  },
});

export const checkinPointQuery = (jobId: string | undefined) => queryOptions({
  queryKey: ["job-checkin-point", jobId],
  enabled: !!jobId,
  queryFn: async () => {
    if (!jobId) return null;
    const { data, error } = await supabase.from("job_checkin_points").select("checkin_lat, checkin_lng").eq("job_id", jobId).maybeSingle();
    if (error) throw error;
    return data;
  },
});
