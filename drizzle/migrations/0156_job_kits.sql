-- Kit de entrega: per job and per role, only when the company turns it on ("Teremos kit de entrega").
-- Items are a mark (badge, radio, card machine, with an optional number) or a typed amount (change money).
-- The gate (portaria or vagas) records what it handed over; the worker confirms "Recebi" in the app; at the exit the gate
-- records what came back, and a shortfall shows as a difference (the company may open an incident; nothing is ever
-- deducted from pay). No client access to the tables: everything through the RPCs below.
CREATE TABLE IF NOT EXISTS public.job_kit_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  job_id uuid NOT NULL REFERENCES public.jobs(id) ON DELETE CASCADE,
  job_role_id uuid NOT NULL REFERENCES public.job_roles(id) ON DELETE CASCADE,
  label text NOT NULL CHECK (char_length(label) BETWEEN 2 AND 60),
  kind text NOT NULL DEFAULT 'item' CHECK (kind IN ('item', 'valor')),
  position integer NOT NULL DEFAULT 0,
  archived_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS job_kit_items_role ON public.job_kit_items(job_role_id) WHERE archived_at IS NULL;

CREATE TABLE IF NOT EXISTS public.booking_kit (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id uuid NOT NULL REFERENCES public.bookings(id) ON DELETE CASCADE,
  item_id uuid NOT NULL REFERENCES public.job_kit_items(id) ON DELETE CASCADE,
  delivered_at timestamptz NOT NULL DEFAULT now(),
  delivered_by uuid,
  amount numeric(10,2) CHECK (amount IS NULL OR amount >= 0),
  note text CHECK (note IS NULL OR char_length(note) <= 80),
  received_at timestamptz,
  returned_at timestamptz,
  returned_by uuid,
  returned_amount numeric(10,2) CHECK (returned_amount IS NULL OR returned_amount >= 0),
  return_note text CHECK (return_note IS NULL OR char_length(return_note) <= 200),
  UNIQUE (booking_id, item_id)
);
ALTER TABLE public.job_kit_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.booking_kit ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.job_kit_items, public.booking_kit FROM anon, authenticated;

-- Who may run the gate side for one booking: portaria or vagas, within a manager's area.
CREATE OR REPLACE FUNCTION public.kit_gate_ok(_booking uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM public.bookings b
                  WHERE b.id = _booking
                    AND (public.company_can(b.company_id, 'portaria') OR public.company_can(b.company_id, 'vagas'))
                    AND (b.job_role_id IS NULL OR public.scope_role_ok(b.company_id, b.job_role_id)));
$$;
REVOKE ALL ON FUNCTION public.kit_gate_ok(uuid) FROM PUBLIC, anon, authenticated;

-- The company sets (or turns off with an empty list) the kit of one role. Items already handed over are archived, never
-- deleted, so the history stays.
CREATE OR REPLACE FUNCTION public.set_role_kit(_role uuid, _items jsonb)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE r record; it jsonb; keep uuid[] := '{}'; n integer := 0; pos integer := 0; lbl text; k text; iid uuid;
BEGIN
  SELECT jr.id, jr.job_id, j.company_id, j.status INTO r FROM public.job_roles jr JOIN public.jobs j ON j.id = jr.job_id WHERE jr.id = _role;
  IF NOT FOUND OR NOT public.company_can(r.company_id, 'vagas') OR NOT public.scope_role_ok(r.company_id, _role) THEN RAISE EXCEPTION 'Sem permissão'; END IF;
  IF r.status = 'closed' THEN RAISE EXCEPTION 'A vaga está encerrada'; END IF;
  IF jsonb_typeof(coalesce(_items, '[]'::jsonb)) <> 'array' OR jsonb_array_length(coalesce(_items, '[]'::jsonb)) > 15 THEN
    RAISE EXCEPTION 'No máximo 15 itens por cargo'; END IF;
  FOR it IN SELECT * FROM jsonb_array_elements(coalesce(_items, '[]'::jsonb)) LOOP
    lbl := btrim(coalesce(it->>'label', ''));
    k := CASE WHEN it->>'kind' = 'valor' THEN 'valor' ELSE 'item' END;
    IF char_length(lbl) < 2 OR char_length(lbl) > 60 THEN RAISE EXCEPTION 'Dê um nome a cada item (2 a 60 letras)'; END IF;
    iid := NULLIF(it->>'id', '')::uuid;
    IF iid IS NOT NULL AND EXISTS (SELECT 1 FROM public.job_kit_items WHERE id = iid AND job_role_id = _role AND archived_at IS NULL) THEN
      UPDATE public.job_kit_items SET label = lbl, kind = k, position = pos WHERE id = iid;
    ELSE
      INSERT INTO public.job_kit_items(job_id, job_role_id, label, kind, position) VALUES (r.job_id, _role, lbl, k, pos) RETURNING id INTO iid;
    END IF;
    keep := keep || iid; pos := pos + 1; n := n + 1;
  END LOOP;
  UPDATE public.job_kit_items SET archived_at = now() WHERE job_role_id = _role AND archived_at IS NULL AND NOT (id = ANY(keep));
  RETURN n;
END $$;

-- The kit of a job, by role (company with vagas or portaria).
CREATE OR REPLACE FUNCTION public.job_kit(_job uuid)
RETURNS TABLE(id uuid, job_role_id uuid, role_label text, label text, kind text, item_order integer)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE c uuid;
BEGIN
  SELECT company_id INTO c FROM public.jobs WHERE jobs.id = _job;
  IF c IS NULL OR NOT (public.company_can(c, 'vagas') OR public.company_can(c, 'portaria')) THEN RAISE EXCEPTION 'Sem permissão'; END IF;
  RETURN QUERY SELECT k.id, k.job_role_id, jr.label, k.label, k.kind, k.position
    FROM public.job_kit_items k JOIN public.job_roles jr ON jr.id = k.job_role_id
   WHERE k.job_id = _job AND k.archived_at IS NULL AND public.scope_role_ok(c, k.job_role_id)
   ORDER BY jr.label, k.position;
END $$;

-- Each hired person's kit status for the gate and the job page.
CREATE OR REPLACE FUNCTION public.job_kit_board(_job uuid)
RETURNS TABLE(booking_id uuid, item_id uuid, label text, kind text, delivered_at timestamptz, amount numeric, note text,
              received_at timestamptz, returned_at timestamptz, returned_amount numeric, return_note text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE c uuid;
BEGIN
  SELECT company_id INTO c FROM public.jobs WHERE jobs.id = _job;
  IF c IS NULL OR NOT (public.company_can(c, 'vagas') OR public.company_can(c, 'portaria')) THEN RAISE EXCEPTION 'Sem permissão'; END IF;
  RETURN QUERY
  SELECT b.id, k.id, k.label, k.kind, d.delivered_at, d.amount, d.note, d.received_at, d.returned_at, d.returned_amount, d.return_note
    FROM public.bookings b
    JOIN public.job_kit_items k ON k.job_role_id = b.job_role_id AND (k.archived_at IS NULL OR EXISTS (SELECT 1 FROM public.booking_kit x WHERE x.item_id = k.id AND x.booking_id = b.id))
    LEFT JOIN public.booking_kit d ON d.booking_id = b.id AND d.item_id = k.id
   WHERE b.job_id = _job AND b.status = 'confirmed' AND public.scope_role_ok(c, b.job_role_id)
   ORDER BY b.id, k.position;
END $$;

-- Gate hands over items: [{item_id, amount?, note?}]. Asks the worker to confirm.
CREATE OR REPLACE FUNCTION public.deliver_kit(_booking uuid, _items jsonb)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE b record; it jsonb; n integer := 0; k record; amt numeric; names text := '';
BEGIN
  IF NOT public.kit_gate_ok(_booking) THEN RAISE EXCEPTION 'Sem permissão'; END IF;
  SELECT bk.*, j.title INTO b FROM public.bookings bk JOIN public.jobs j ON j.id = bk.job_id WHERE bk.id = _booking;
  IF b.status <> 'confirmed' THEN RAISE EXCEPTION 'Esta contratação não está ativa'; END IF;
  FOR it IN SELECT * FROM jsonb_array_elements(coalesce(_items, '[]'::jsonb)) LOOP
    SELECT * INTO k FROM public.job_kit_items WHERE id = (it->>'item_id')::uuid AND job_role_id = b.job_role_id AND archived_at IS NULL;
    IF NOT FOUND THEN RAISE EXCEPTION 'Item fora do kit deste cargo'; END IF;
    amt := NULLIF(it->>'amount', '')::numeric;
    IF k.kind = 'valor' AND (amt IS NULL OR amt < 0) THEN RAISE EXCEPTION 'Digite o valor entregue de %', k.label; END IF;
    INSERT INTO public.booking_kit(booking_id, item_id, delivered_by, amount, note)
    VALUES (_booking, k.id, auth.uid(), CASE WHEN k.kind = 'valor' THEN amt END, NULLIF(left(btrim(coalesce(it->>'note', '')), 80), ''))
    ON CONFLICT (booking_id, item_id) DO UPDATE SET delivered_at = now(), delivered_by = auth.uid(), amount = EXCLUDED.amount,
      note = EXCLUDED.note, received_at = NULL, returned_at = NULL, returned_by = NULL, returned_amount = NULL, return_note = NULL;
    names := names || CASE WHEN names = '' THEN '' ELSE ', ' END || k.label
      || CASE WHEN k.kind = 'valor' THEN ' R$ ' || replace(to_char(amt, 'FM999999990.00'), '.', ',') ELSE '' END
      || coalesce(' nº ' || NULLIF(btrim(coalesce(it->>'note', '')), ''), '');
    n := n + 1;
  END LOOP;
  IF n = 0 THEN RAISE EXCEPTION 'Marque o que foi entregue'; END IF;
  PERFORM public.notify(b.professional_id, 'Confirme o kit que você recebeu', b.title || ': ' || names || '. Toque para confirmar.',
    '/profissional/agenda', NULL, false, jsonb_build_object('booking', _booking));
  RETURN n;
END $$;

-- Worker confirms everything handed over and not yet confirmed.
CREATE OR REPLACE FUNCTION public.confirm_kit(_booking uuid)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE n integer;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.bookings WHERE id = _booking AND professional_id = auth.uid()) THEN RAISE EXCEPTION 'Sem permissão'; END IF;
  UPDATE public.booking_kit SET received_at = now() WHERE booking_id = _booking AND received_at IS NULL;
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN n;
END $$;

-- The worker's own kit for one booking (agenda).
CREATE OR REPLACE FUNCTION public.my_kit(_booking uuid)
RETURNS TABLE(item_id uuid, label text, kind text, delivered_at timestamptz, amount numeric, note text, received_at timestamptz,
              returned_at timestamptz, returned_amount numeric)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT k.id, k.label, k.kind, d.delivered_at, d.amount, d.note, d.received_at, d.returned_at, d.returned_amount
    FROM public.booking_kit d JOIN public.job_kit_items k ON k.id = d.item_id
    JOIN public.bookings b ON b.id = d.booking_id
   WHERE d.booking_id = _booking AND b.professional_id = auth.uid()
   ORDER BY k.position;
$$;

-- Bookings of mine with a kit still to confirm (agenda badge).
CREATE OR REPLACE FUNCTION public.my_kit_pending()
RETURNS TABLE(booking_id uuid, items integer)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT d.booking_id, count(*)::integer FROM public.booking_kit d JOIN public.bookings b ON b.id = d.booking_id
   WHERE b.professional_id = auth.uid() AND d.received_at IS NULL AND d.returned_at IS NULL GROUP BY d.booking_id;
$$;

-- Gate records what came back: [{item_id, returned_amount?, note?}]. Returns the shortfall lines.
CREATE OR REPLACE FUNCTION public.return_kit(_booking uuid, _items jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE it jsonb; d record; ret numeric; diff jsonb := '[]'::jsonb; n integer := 0;
BEGIN
  IF NOT public.kit_gate_ok(_booking) THEN RAISE EXCEPTION 'Sem permissão'; END IF;
  FOR it IN SELECT * FROM jsonb_array_elements(coalesce(_items, '[]'::jsonb)) LOOP
    SELECT bk.*, k.kind, k.label INTO d FROM public.booking_kit bk JOIN public.job_kit_items k ON k.id = bk.item_id
     WHERE bk.booking_id = _booking AND bk.item_id = (it->>'item_id')::uuid;
    IF NOT FOUND THEN RAISE EXCEPTION 'Este item não foi entregue'; END IF;
    ret := NULLIF(it->>'returned_amount', '')::numeric;
    IF d.kind = 'valor' AND ret IS NULL THEN RAISE EXCEPTION 'Digite o valor devolvido de %', d.label; END IF;
    UPDATE public.booking_kit SET returned_at = now(), returned_by = auth.uid(), returned_amount = CASE WHEN d.kind = 'valor' THEN ret END,
      return_note = NULLIF(left(btrim(coalesce(it->>'note', '')), 200), '') WHERE id = d.id;
    IF d.kind = 'valor' AND ret < coalesce(d.amount, 0) THEN
      diff := diff || jsonb_build_object('label', d.label, 'faltou', coalesce(d.amount, 0) - ret);
    END IF;
    n := n + 1;
  END LOOP;
  IF n = 0 THEN RAISE EXCEPTION 'Marque o que voltou'; END IF;
  RETURN jsonb_build_object('returned', n, 'shortfall', diff);
END $$;

REVOKE ALL ON FUNCTION public.set_role_kit(uuid, jsonb), public.job_kit(uuid), public.job_kit_board(uuid), public.deliver_kit(uuid, jsonb),
  public.confirm_kit(uuid), public.my_kit(uuid), public.my_kit_pending(), public.return_kit(uuid, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_role_kit(uuid, jsonb), public.job_kit(uuid), public.job_kit_board(uuid), public.deliver_kit(uuid, jsonb),
  public.confirm_kit(uuid), public.my_kit(uuid), public.my_kit_pending(), public.return_kit(uuid, jsonb) TO authenticated;
