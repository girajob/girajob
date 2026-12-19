-- 1) After signing up, the company says how many events it does per month and how many people per event;
--    the plan page suggests the cheapest plan for that (computed in the app from the public plans) and the admin sees the answers.
-- 2) A plan started from now on must have its first monthly charge paid before the company publishes (or sends a job to review).
--    Companies already billed before this migration, cortesia and free plans are not affected; the cron robot is never blocked.

CREATE TABLE IF NOT EXISTS public.company_size_answers (
  company_id uuid PRIMARY KEY REFERENCES public.companies(id) ON DELETE CASCADE,
  events_per_month int NOT NULL CHECK (events_per_month BETWEEN 0 AND 1000),
  people_per_event int NOT NULL CHECK (people_per_event BETWEEN 0 AND 100000),
  business text CHECK (business IS NULL OR business IN ('bar_restaurante', 'buffet_casa', 'produtora', 'outro')),
  answered_at timestamptz NOT NULL DEFAULT now(),
  answered_by uuid
);
ALTER TABLE public.company_size_answers ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION public.set_company_size(_company uuid, _events int, _people int, _business text DEFAULT NULL)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.companies c WHERE c.id = _company AND c.owner_id = auth.uid()) THEN RAISE EXCEPTION 'Sem permissão'; END IF;
  INSERT INTO public.company_size_answers(company_id, events_per_month, people_per_event, business, answered_by)
  VALUES (_company, greatest(_events, 0), greatest(_people, 0), nullif(_business, ''), auth.uid())
  ON CONFLICT (company_id) DO UPDATE SET events_per_month = excluded.events_per_month, people_per_event = excluded.people_per_event,
    business = excluded.business, answered_at = now(), answered_by = excluded.answered_by;
END $$;

CREATE OR REPLACE FUNCTION public.my_company_size(_company uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT (EXISTS (SELECT 1 FROM public.companies c WHERE c.id = _company AND c.owner_id = auth.uid()) OR public.has_role(auth.uid(), 'admin'::public.app_role)) THEN
    RAISE EXCEPTION 'Sem permissão';
  END IF;
  RETURN (SELECT jsonb_build_object('events', a.events_per_month, 'people', a.people_per_event, 'business', a.business, 'answered_at', a.answered_at)
            FROM public.company_size_answers a WHERE a.company_id = _company);
END $$;

CREATE OR REPLACE FUNCTION public.admin_company_sizes(_ids uuid[])
RETURNS TABLE(company_id uuid, events_per_month int, people_per_event int, business text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin'::public.app_role) THEN RAISE EXCEPTION 'Sem permissão'; END IF;
  RETURN QUERY SELECT a.company_id, a.events_per_month, a.people_per_event, a.business FROM public.company_size_answers a WHERE a.company_id = ANY(_ids);
END $$;

-- The first monthly charge still open (plans started after this migration only: the date is kept in platform_settings).
INSERT INTO public.platform_settings(key, value, updated_at) VALUES ('primeira_mensalidade_desde', to_jsonb(now()), now())
ON CONFLICT (key) DO NOTHING;
CREATE OR REPLACE FUNCTION public.first_payment_due_internal(_company uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT CASE WHEN b.company_id IS NULL OR b.started_at < coalesce((SELECT (value#>>'{}')::timestamptz FROM public.platform_settings WHERE key = 'primeira_mensalidade_desde'), 'infinity')
              OR EXISTS (SELECT 1 FROM public.payments x WHERE x.company_id = _company AND x.kind = 'plano_mensal' AND x.status = 'paid')
           THEN jsonb_build_object('due', false)
           ELSE coalesce((SELECT jsonb_build_object('due', true, 'payment_id', p.id, 'amount', p.gross_amount, 'description', p.description)
                            FROM public.payments p WHERE p.company_id = _company AND p.kind = 'plano_mensal' AND p.status = 'pending'
                           ORDER BY p.created_at LIMIT 1), jsonb_build_object('due', false)) END
  FROM (SELECT _company AS c) k LEFT JOIN public.company_billing b ON b.company_id = k.c;
$$;
REVOKE ALL ON FUNCTION public.first_payment_due_internal(uuid) FROM public, anon, authenticated;

CREATE OR REPLACE FUNCTION public.company_first_payment(_company uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT (public.company_can(_company, 'vagas') OR public.company_can(_company, 'financeiro') OR public.has_role(auth.uid(), 'admin'::public.app_role)) THEN
    RAISE EXCEPTION 'Sem permissão';
  END IF;
  RETURN public.first_payment_due_internal(_company);
END $$;

CREATE OR REPLACE FUNCTION public.jobs_first_payment_gate()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE d jsonb;
BEGIN
  -- Only a person publishing or sending to review; the robot (no user) and admins pass.
  IF auth.uid() IS NULL OR public.has_role(auth.uid(), 'admin'::public.app_role) THEN RETURN NEW; END IF;
  IF NOT ((TG_OP = 'INSERT' AND NEW.status <> 'draft') OR (TG_OP = 'UPDATE' AND OLD.status = 'draft' AND NEW.status <> 'draft')) THEN RETURN NEW; END IF;
  d := public.first_payment_due_internal(NEW.company_id);
  IF coalesce((d->>'due')::boolean, false) THEN
    RAISE EXCEPTION 'Pague a primeira mensalidade do seu plano para publicar. Pague por Pix em Meu plano: a liberação é na hora.'
      USING DETAIL = 'primeira_mensalidade';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS jobs_0_first_payment_gate ON public.jobs;
CREATE TRIGGER jobs_0_first_payment_gate BEFORE INSERT OR UPDATE OF status ON public.jobs
  FOR EACH ROW EXECUTE FUNCTION public.jobs_first_payment_gate();

-- The guide knows whether the first payment is still open.
DO $$
DECLARE def text; a text := '''approval'', c.approval,';
BEGIN
  def := pg_get_functiondef('public.company_first_steps(uuid)'::regprocedure);
  IF position(a IN def) = 0 THEN RAISE EXCEPTION 'company_first_steps: trecho não encontrado'; END IF;
  EXECUTE replace(def, a, '''plan_paid'', NOT coalesce((public.first_payment_due_internal(_company)->>''due'')::boolean, false),
    ''approval'', c.approval,');
END $$;

REVOKE EXECUTE ON FUNCTION public.set_company_size(uuid, int, int, text), public.my_company_size(uuid), public.admin_company_sizes(uuid[]),
  public.company_first_payment(uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.set_company_size(uuid, int, int, text), public.my_company_size(uuid), public.admin_company_sizes(uuid[]),
  public.company_first_payment(uuid) TO authenticated;

NOTIFY pgrst, 'reload schema';
