-- The worker's usage fee gets a payment term: platform_settings 'taxa_prazo_dias' (default 3) days after the company
-- marks the daily pay as paid. Within the term the fee is "a pagar" and does not block applying; after it, "em atraso"
-- and the usual block applies. The entry to a job still asks for any open fee to be paid (unchanged).

INSERT INTO public.platform_settings(key, value) VALUES ('taxa_prazo_dias', '3'::jsonb) ON CONFLICT (key) DO NOTHING;

CREATE OR REPLACE FUNCTION public.pro_fee_grace_days()
RETURNS integer LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT greatest(0, least(30, coalesce((SELECT (value#>>'{}')::int FROM public.platform_settings WHERE key = 'taxa_prazo_dias'), 3)))
$$;
GRANT EXECUTE ON FUNCTION public.pro_fee_grace_days() TO authenticated;

-- Applying: only overdue fees count.
DO $do$
DECLARE def text; patched text;
BEGIN
  def := pg_get_functiondef('public.guard_professional_standing()'::regprocedure);
  patched := replace(def, 'FROM public.pro_open_fee_rows(NEW.professional_id);',
    'FROM public.pro_open_fee_rows(NEW.professional_id) r WHERE r.paid_at + make_interval(days => public.pro_fee_grace_days()) <= now();');
  IF patched = def THEN RAISE EXCEPTION 'guard_professional_standing: statement not found'; END IF;
  patched := replace(patched, 'Você tem % em aberto (R$ %).', 'Você tem % em atraso (R$ %).');
  EXECUTE patched;

  -- The notice when the company marks as paid says until when.
  def := pg_get_functiondef('public.payments_tell_open_fee()'::regprocedure);
  patched := replace(def, '''. Pague pelo Pix no app para continuar se candidatando.''',
    '''. Pague pelo Pix no app até '' || to_char((now() + make_interval(days => public.pro_fee_grace_days())) AT TIME ZONE ''America/Sao_Paulo'', ''DD/MM'')
        || '' para continuar se candidatando.''');
  IF patched = def THEN RAISE EXCEPTION 'payments_tell_open_fee: statement not found'; END IF;
  EXECUTE patched;
END $do$;

-- The worker's card: each fee with its due date, how many are overdue, and blocked only by overdue ones.
CREATE OR REPLACE FUNCTION public.my_open_fees()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE v_items jsonb; v_count integer; v_sum numeric; v_over integer; v_next timestamptz;
        v_limit integer := public.pro_unpaid_fee_limit(); g integer := public.pro_fee_grace_days();
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Sem permissão'; END IF;
  SELECT coalesce(jsonb_agg(jsonb_build_object('payment_id', payment_id, 'title', title, 'starts_at', starts_at, 'amount', amount,
           'due_at', paid_at + make_interval(days => g), 'overdue', paid_at + make_interval(days => g) <= now()) ORDER BY paid_at), '[]'::jsonb),
         count(*), coalesce(sum(amount), 0),
         count(*) FILTER (WHERE paid_at + make_interval(days => g) <= now()),
         min(paid_at + make_interval(days => g)) FILTER (WHERE paid_at + make_interval(days => g) > now())
    INTO v_items, v_count, v_sum, v_over, v_next FROM public.pro_open_fee_rows(auth.uid());
  RETURN jsonb_build_object('count', v_count, 'amount', v_sum, 'limit', v_limit, 'overdue', v_over, 'next_due', v_next, 'grace_days', g,
    'blocked', v_limit > 0 AND v_over >= v_limit, 'items', v_items,
    'pix_key', coalesce((SELECT value#>>'{}' FROM public.platform_settings WHERE key='pix_key'), ''));
END $$;
