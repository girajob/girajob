-- Fechamento de caixa: at the exit, whoever has the new team permission 'caixa' (or the owner) types what one person sold
-- by payment method (the methods are set once per event: Débito, Crédito, Dinheiro, Pix by default). The sum becomes the
-- person's sales (commission base). Cash is checked against the change handed over in the kit: expected = change + cash
-- sales; the counted cash shows the difference. The worker accepts or contests in the app. Nothing is deducted from pay.
-- Multi-day events: one closing per day. No client access to the table: everything through the RPCs below.

ALTER TABLE public.company_members DROP CONSTRAINT IF EXISTS company_members_perms_check;
ALTER TABLE public.company_members ADD CONSTRAINT company_members_perms_check
  CHECK (perms <@ ARRAY['portaria','listas','vagas','financeiro','ocorrencias','caixa']::text[]);

ALTER TABLE public.job_roles ADD COLUMN IF NOT EXISTS closes_register boolean NOT NULL DEFAULT false;
ALTER TABLE public.jobs ADD COLUMN IF NOT EXISTS register_methods text[] NOT NULL DEFAULT ARRAY['Débito','Crédito','Dinheiro','Pix']::text[];
ALTER TABLE public.jobs DROP CONSTRAINT IF EXISTS jobs_register_methods_check;
ALTER TABLE public.jobs ADD CONSTRAINT jobs_register_methods_check CHECK (cardinality(register_methods) BETWEEN 1 AND 10);

CREATE TABLE IF NOT EXISTS public.register_closings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id uuid NOT NULL REFERENCES public.bookings(id) ON DELETE CASCADE,
  job_id uuid NOT NULL REFERENCES public.jobs(id) ON DELETE CASCADE,
  day_no integer NOT NULL DEFAULT 1,
  amounts jsonb NOT NULL,               -- [{method, amount}] in the event's order
  total numeric(12,2) NOT NULL CHECK (total >= 0),
  cash_sales numeric(12,2) NOT NULL DEFAULT 0,
  change_given numeric(12,2) NOT NULL DEFAULT 0,
  cash_counted numeric(12,2) CHECK (cash_counted IS NULL OR cash_counted >= 0),
  difference numeric(12,2),             -- counted - expected (negative = faltou)
  note text CHECK (note IS NULL OR char_length(note) <= 200),
  closed_by uuid,
  closed_at timestamptz NOT NULL DEFAULT now(),
  status text NOT NULL DEFAULT 'aguardando' CHECK (status IN ('aguardando','aceito','contestado')),
  answer_note text CHECK (answer_note IS NULL OR char_length(answer_note) <= 300),
  answered_at timestamptz,
  UNIQUE (booking_id, day_no)
);
CREATE INDEX IF NOT EXISTS register_closings_job ON public.register_closings(job_id);
ALTER TABLE public.register_closings ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.register_closings FROM anon, authenticated;

-- Who may close one person's register: 'caixa' (owner always), within a manager's area.
CREATE OR REPLACE FUNCTION public.register_ok(_booking uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM public.bookings b
                  WHERE b.id = _booking AND public.company_can(b.company_id, 'caixa')
                    AND (b.job_role_id IS NULL OR public.scope_role_ok(b.company_id, b.job_role_id)));
$$;
REVOKE ALL ON FUNCTION public.register_ok(uuid) FROM PUBLIC, anon, authenticated;

-- A person's sales in the event: confirmed imports + what the company typed + register closings not contested.
CREATE OR REPLACE FUNCTION public.booking_sales_total(_booking uuid)
RETURNS numeric LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT coalesce((SELECT sum(l.total) FROM public.sales_lines l JOIN public.sales_imports i ON i.id = l.import_id
                    WHERE l.booking_id = _booking AND NOT l.ignored AND i.confirmed_at IS NOT NULL), 0)
       + coalesce((SELECT amount FROM public.booking_sales WHERE booking_id = _booking), 0)
       + coalesce((SELECT sum(total) FROM public.register_closings WHERE booking_id = _booking AND status <> 'contestado'), 0);
$$;

-- Company (vagas): which roles close a register.
CREATE OR REPLACE FUNCTION public.set_role_register(_role uuid, _on boolean)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE r record;
BEGIN
  SELECT jr.id, j.company_id, j.status INTO r FROM public.job_roles jr JOIN public.jobs j ON j.id = jr.job_id WHERE jr.id = _role;
  IF NOT FOUND OR NOT public.company_can(r.company_id, 'vagas') OR NOT public.scope_role_ok(r.company_id, _role) THEN RAISE EXCEPTION 'Sem permissão'; END IF;
  IF r.status = 'closed' THEN RAISE EXCEPTION 'A vaga está encerrada'; END IF;
  UPDATE public.job_roles SET closes_register = coalesce(_on, false) WHERE id = _role;
  RETURN coalesce(_on, false);
END $$;

-- Company (vagas): the payment methods of the event (1 to 10, each 2 to 30 letters).
CREATE OR REPLACE FUNCTION public.set_job_register_methods(_job uuid, _methods text[])
RETURNS text[] LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE j public.jobs; clean text[] := '{}'; m text;
BEGIN
  SELECT * INTO j FROM public.jobs WHERE id = _job;
  IF NOT FOUND OR NOT public.company_can(j.company_id, 'vagas') THEN RAISE EXCEPTION 'Sem permissão'; END IF;
  IF j.status = 'closed' THEN RAISE EXCEPTION 'A vaga está encerrada'; END IF;
  FOREACH m IN ARRAY coalesce(_methods, '{}') LOOP
    m := btrim(m);
    IF m = '' THEN CONTINUE; END IF;
    IF char_length(m) < 2 OR char_length(m) > 30 THEN RAISE EXCEPTION 'Cada forma de pagamento com 2 a 30 letras'; END IF;
    IF NOT lower(m) = ANY (SELECT lower(x) FROM unnest(clean) x) THEN clean := clean || m; END IF;
  END LOOP;
  IF cardinality(clean) < 1 OR cardinality(clean) > 10 THEN RAISE EXCEPTION 'Cadastre de 1 a 10 formas de pagamento'; END IF;
  UPDATE public.jobs SET register_methods = clean WHERE id = _job;
  RETURN clean;
END $$;

-- Is this method cash?
CREATE OR REPLACE FUNCTION public.register_is_cash(_method text)
RETURNS boolean LANGUAGE sql IMMUTABLE AS $$
  SELECT lower(btrim(_method)) IN ('dinheiro', 'espécie', 'especie', 'em espécie', 'em especie', 'dinheiro em espécie');
$$;

-- Everything the gate and the job page need: methods, which roles close, who may close, and the closings.
CREATE OR REPLACE FUNCTION public.job_register(_job uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE j public.jobs;
BEGIN
  SELECT * INTO j FROM public.jobs WHERE id = _job;
  IF NOT FOUND OR NOT (public.company_can(j.company_id, 'vagas') OR public.company_can(j.company_id, 'portaria')
                       OR public.company_can(j.company_id, 'caixa') OR public.company_can(j.company_id, 'financeiro')) THEN
    RAISE EXCEPTION 'Sem permissão'; END IF;
  RETURN jsonb_build_object(
    'methods', to_jsonb(j.register_methods),
    'can_close', public.company_can(j.company_id, 'caixa'),
    'roles', coalesce((SELECT jsonb_agg(r.id) FROM public.job_roles r WHERE r.job_id = _job AND r.closes_register
                        AND public.scope_role_ok(j.company_id, r.id)), '[]'::jsonb),
    'people', coalesce((SELECT jsonb_agg(jsonb_build_object('booking_id', b.id, 'name', coalesce(p.full_name, 'Profissional'),
                          'role_label', r.label, 'checked_in_at', b.checked_in_at, 'day_no', coalesce(b.day_no, 1)) ORDER BY r.label, p.full_name)
                        FROM public.bookings b JOIN public.job_roles r ON r.id = b.job_role_id
                        LEFT JOIN public.profiles p ON p.id = b.professional_id
                        WHERE b.job_id = _job AND b.status = 'confirmed' AND r.closes_register
                          AND public.scope_role_ok(j.company_id, r.id)), '[]'::jsonb),
    'closings', coalesce((SELECT jsonb_agg(jsonb_build_object(
        'id', c.id, 'booking_id', c.booking_id, 'day_no', c.day_no, 'amounts', c.amounts, 'total', c.total,
        'cash_sales', c.cash_sales, 'change_given', c.change_given, 'cash_counted', c.cash_counted, 'difference', c.difference,
        'note', c.note, 'closed_at', c.closed_at, 'closed_by_name', coalesce(p.full_name, 'Empresa'),
        'status', c.status, 'answer_note', c.answer_note, 'answered_at', c.answered_at) ORDER BY c.booking_id, c.day_no)
      FROM public.register_closings c JOIN public.bookings b ON b.id = c.booking_id
      LEFT JOIN public.profiles p ON p.id = c.closed_by
      WHERE c.job_id = _job AND (b.job_role_id IS NULL OR public.scope_role_ok(j.company_id, b.job_role_id))), '[]'::jsonb));
END $$;

-- Gate ('caixa'): types the closing of one person for today. _amounts = {"Débito": 120.5, ...}.
CREATE OR REPLACE FUNCTION public.close_register(_booking uuid, _amounts jsonb, _cash_counted numeric DEFAULT NULL, _note text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE b public.bookings; j public.jobs; rl public.job_roles; m text; v numeric; lines jsonb := '[]'::jsonb; tot numeric := 0; cash numeric := 0;
        chg numeric; dif numeric; d integer; prev public.register_closings; out public.register_closings; brl text; k text;
BEGIN
  IF auth.uid() IS NULL OR NOT public.register_ok(_booking) THEN RAISE EXCEPTION 'Sem permissão para fechar caixa'; END IF;
  SELECT * INTO b FROM public.bookings WHERE id = _booking;
  IF b.status <> 'confirmed' THEN RAISE EXCEPTION 'Esta contratação não está ativa'; END IF;
  SELECT * INTO j FROM public.jobs WHERE id = b.job_id;
  SELECT * INTO rl FROM public.job_roles WHERE id = b.job_role_id;
  IF rl.id IS NULL OR NOT rl.closes_register THEN RAISE EXCEPTION 'Este cargo não fecha caixa'; END IF;
  IF b.checked_in_at IS NULL THEN RAISE EXCEPTION 'A pessoa ainda não entrou'; END IF;
  IF jsonb_typeof(coalesce(_amounts, '{}'::jsonb)) <> 'object' THEN RAISE EXCEPTION 'Valores inválidos'; END IF;
  FOR k IN SELECT jsonb_object_keys(coalesce(_amounts, '{}'::jsonb)) LOOP
    IF NOT k = ANY (j.register_methods) THEN RAISE EXCEPTION 'Forma de pagamento fora do evento: %', k; END IF;
  END LOOP;
  FOREACH m IN ARRAY j.register_methods LOOP
    v := round(coalesce(NULLIF(_amounts->>m, '')::numeric, 0), 2);
    IF v < 0 OR v > 10000000 THEN RAISE EXCEPTION 'Valor inválido em %', m; END IF;
    lines := lines || jsonb_build_object('method', m, 'amount', v);
    tot := tot + v;
    IF public.register_is_cash(m) THEN cash := cash + v; END IF;
  END LOOP;
  IF _cash_counted IS NOT NULL AND (_cash_counted < 0 OR _cash_counted > 10000000) THEN RAISE EXCEPTION 'Dinheiro conferido inválido'; END IF;
  -- Change handed over in the kit (typed-amount items) for this booking.
  SELECT coalesce(sum(bk.amount), 0) INTO chg FROM public.booking_kit bk JOIN public.job_kit_items ki ON ki.id = bk.item_id
   WHERE bk.booking_id = _booking AND ki.kind = 'valor';
  dif := CASE WHEN _cash_counted IS NULL THEN NULL ELSE round(_cash_counted - (chg + cash), 2) END;
  d := coalesce(b.day_no, 1);
  SELECT * INTO prev FROM public.register_closings WHERE booking_id = _booking AND day_no = d;
  IF prev.status = 'aceito' THEN RAISE EXCEPTION 'Este fechamento já foi aceito pelo profissional'; END IF;
  INSERT INTO public.register_closings (booking_id, job_id, day_no, amounts, total, cash_sales, change_given, cash_counted, difference, note, closed_by)
  VALUES (_booking, b.job_id, d, lines, tot, cash, chg, _cash_counted, dif, NULLIF(left(btrim(coalesce(_note, '')), 200), ''), auth.uid())
  ON CONFLICT (booking_id, day_no) DO UPDATE SET amounts = excluded.amounts, total = excluded.total, cash_sales = excluded.cash_sales,
    change_given = excluded.change_given, cash_counted = excluded.cash_counted, difference = excluded.difference, note = excluded.note,
    closed_by = excluded.closed_by, closed_at = now(), status = 'aguardando', answer_note = NULL, answered_at = NULL
  RETURNING * INTO out;
  brl := 'R$ ' || replace(to_char(tot, 'FM999999990.00'), '.', ',');
  PERFORM public.notify(b.professional_id, 'Confira o fechamento do seu caixa',
    j.title || coalesce(' · dia ' || b.day_no, '') || ': total vendido ' || brl
      || CASE WHEN dif < 0 THEN '. Faltaram R$ ' || replace(to_char(-dif, 'FM999999990.00'), '.', ',') || ' no dinheiro' ELSE '' END
      || '. Toque para aceitar ou contestar.',
    '/profissional/agenda', NULL, false, jsonb_build_object('booking', _booking, 'closing', out.id));
  PERFORM public.apply_commissions(b.job_id, _booking);
  PERFORM public.write_audit('register_closed', 'booking', _booking, jsonb_build_object('day', d, 'total', tot, 'difference', dif));
  RETURN to_jsonb(out);
END $$;

-- Worker: their own closings for one booking (agenda).
CREATE OR REPLACE FUNCTION public.my_register_closings(_booking uuid)
RETURNS TABLE(id uuid, day_no integer, amounts jsonb, total numeric, cash_sales numeric, change_given numeric, cash_counted numeric,
              difference numeric, note text, closed_at timestamptz, status text, answer_note text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT c.id, c.day_no, c.amounts, c.total, c.cash_sales, c.change_given, c.cash_counted, c.difference, c.note, c.closed_at, c.status, c.answer_note
    FROM public.register_closings c JOIN public.bookings b ON b.id = c.booking_id
   WHERE c.booking_id = _booking AND b.professional_id = auth.uid()
   ORDER BY c.day_no;
$$;

-- Worker: closings still waiting for an answer (agenda badge).
CREATE OR REPLACE FUNCTION public.my_register_pending()
RETURNS TABLE(booking_id uuid, closings integer)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT c.booking_id, count(*)::integer FROM public.register_closings c JOIN public.bookings b ON b.id = c.booking_id
   WHERE b.professional_id = auth.uid() AND c.status = 'aguardando' GROUP BY c.booking_id;
$$;

-- Worker: accept, or contest with a reason. Contesting takes the day out of the commission until the gate fixes it.
CREATE OR REPLACE FUNCTION public.answer_register_closing(_closing uuid, _accept boolean, _note text DEFAULT NULL)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE c public.register_closings; b public.bookings; j public.jobs; who text; owner uuid; nt text := NULLIF(left(btrim(coalesce(_note, '')), 300), '');
BEGIN
  SELECT * INTO c FROM public.register_closings WHERE id = _closing;
  IF NOT FOUND THEN RAISE EXCEPTION 'Fechamento não encontrado'; END IF;
  SELECT * INTO b FROM public.bookings WHERE id = c.booking_id;
  IF b.professional_id IS DISTINCT FROM auth.uid() THEN RAISE EXCEPTION 'Sem permissão'; END IF;
  IF c.status <> 'aguardando' THEN RAISE EXCEPTION 'Este fechamento já foi respondido'; END IF;
  IF NOT coalesce(_accept, false) AND nt IS NULL THEN RAISE EXCEPTION 'Conte o que está errado no fechamento'; END IF;
  UPDATE public.register_closings SET status = CASE WHEN _accept THEN 'aceito' ELSE 'contestado' END, answer_note = nt, answered_at = now()
   WHERE id = _closing;
  IF NOT _accept THEN
    SELECT * INTO j FROM public.jobs WHERE id = b.job_id;
    SELECT coalesce(full_name, 'O profissional') INTO who FROM public.profiles WHERE id = b.professional_id;
    SELECT owner_id INTO owner FROM public.companies WHERE id = b.company_id;
    PERFORM public.notify(x, 'Fechamento de caixa contestado', who || ' contestou o caixa de ' || j.title || ': ' || nt,
      '/contratante/vagas/' || j.id, NULL, false, jsonb_build_object('booking', b.id, 'closing', _closing))
      FROM (SELECT DISTINCT unnest(ARRAY[owner, c.closed_by]) AS x) u WHERE x IS NOT NULL;
    PERFORM public.apply_commissions(b.job_id, b.id);
  END IF;
  PERFORM public.write_audit(CASE WHEN _accept THEN 'register_accepted' ELSE 'register_contested' END, 'booking', b.id, jsonb_build_object('closing', _closing));
  RETURN CASE WHEN _accept THEN 'aceito' ELSE 'contestado' END;
END $$;

REVOKE ALL ON FUNCTION public.set_role_register(uuid, boolean), public.set_job_register_methods(uuid, text[]), public.job_register(uuid),
  public.close_register(uuid, jsonb, numeric, text), public.my_register_closings(uuid), public.my_register_pending(),
  public.answer_register_closing(uuid, boolean, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_role_register(uuid, boolean), public.set_job_register_methods(uuid, text[]), public.job_register(uuid),
  public.close_register(uuid, jsonb, numeric, text), public.my_register_closings(uuid), public.my_register_pending(),
  public.answer_register_closing(uuid, boolean, text) TO authenticated;
