import { supabase } from "@/integrations/supabase/client";

/** Counts a worker's view/click on a job. The query only runs when awaited or then'd, so it is sent here; errors are ignored. */
export function trackJob(job: string, type: "view" | "click" | "apply_started") {
  if (job === "preview") return;
  supabase.rpc("track_job_event", { _job: job, _type: type }).then(() => undefined, () => undefined);
}
