-- Pending 0068 and 0069 run first, preserving their SQL unchanged.
-- Keep a single callable signature: reversed overloads with the same named
-- arguments are ambiguous to PostgREST, even though PostgreSQL accepts them.
DROP FUNCTION IF EXISTS public.admin_save_plan(uuid, jsonb);
CREATE OR REPLACE FUNCTION public.admin_save_plan(_data jsonb, _id uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE rid uuid := _id; k text := _data->>'kind';
BEGIN
  IF auth.uid() IS NULL OR NOT coalesce(public.has_role(auth.uid(), 'admin'::public.app_role), false) THEN
    RAISE EXCEPTION 'Sem permissão' USING ERRCODE = '42501';
  END IF;
  IF k IS NULL OR k NOT IN ('mensal', 'avulsa', 'cortesia') THEN RAISE EXCEPTION 'Tipo de plano inválido'; END IF;
  IF k = 'mensal' AND coalesce((_data->>'events_per_month')::int, 0) < 1 THEN RAISE EXCEPTION 'Informe quantos eventos por mês'; END IF;
  IF rid IS NULL THEN
    INSERT INTO public.plans (name, kind, price, events_per_month, extra_event_price, min_months, public, active, description)
    VALUES (btrim(_data->>'name'), k, coalesce((_data->>'price')::numeric, 0), CASE WHEN k = 'mensal' THEN (_data->>'events_per_month')::int END,
      CASE WHEN k = 'mensal' THEN (_data->>'extra_event_price')::numeric END, coalesce((_data->>'min_months')::int, 0),
      coalesce((_data->>'public')::boolean, false), coalesce((_data->>'active')::boolean, true), nullif(btrim(coalesce(_data->>'description', '')), ''))
    RETURNING id INTO rid;
  ELSE
    UPDATE public.plans SET name = btrim(_data->>'name'), kind = k, price = coalesce((_data->>'price')::numeric, 0),
      events_per_month = CASE WHEN k = 'mensal' THEN (_data->>'events_per_month')::int END,
      extra_event_price = CASE WHEN k = 'mensal' THEN (_data->>'extra_event_price')::numeric END,
      min_months = coalesce((_data->>'min_months')::int, 0), public = coalesce((_data->>'public')::boolean, false),
      active = coalesce((_data->>'active')::boolean, true), description = nullif(btrim(coalesce(_data->>'description', '')), '')
    WHERE id = rid;
    IF NOT FOUND THEN RAISE EXCEPTION 'Plano não encontrado'; END IF;
  END IF;
  PERFORM public.write_audit('plan_saved', 'plan', rid, _data);
  RETURN rid;
END $function$;
REVOKE EXECUTE ON FUNCTION public.admin_save_plan(jsonb, uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.admin_save_plan(jsonb, uuid) TO authenticated;
-- These tables are RPC-only; retain the lack of client table grants.
GRANT ALL ON public.plans, public.company_billing TO service_role;
NOTIFY pgrst, 'reload schema';