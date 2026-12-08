import { queryOptions } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

export const checkinBoardQuery = (jobId: string) => queryOptions({
  queryKey: ["job-checkin-board", jobId],
  refetchInterval: 30_000,
  queryFn: async () => {
    const { data, error } = await supabase.rpc("job_checkin_board", { _job: jobId });
    if (error) throw error;
    return data;
  },
});
