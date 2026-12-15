DROP POLICY IF EXISTS job_days_read ON public.job_days;
CREATE POLICY job_days_read ON public.job_days FOR SELECT TO authenticated
USING (EXISTS (SELECT 1 FROM public.jobs j WHERE j.id = job_days.job_id));
CREATE INDEX IF NOT EXISTS job_days_job_id_idx ON public.job_days (job_id);