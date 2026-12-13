-- Training for hired people: the company keeps materials (PDF or video file in 'documents', or a link) tied to functions;
-- everyone hired for a role of those functions gets them. The worker opens, says "Li e estou ciente" or asks a question.
-- Nobody is blocked: company and gate only SEE who opened, who is aware and who has doubts (first time with the company
-- highlighted). Anyone of the company with 'vagas' or 'portaria' answers questions.
CREATE TABLE IF NOT EXISTS public.training_materials (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  title text NOT NULL CHECK (length(btrim(title)) BETWEEN 3 AND 120),
  description text,
  kind text NOT NULL CHECK (kind IN ('pdf', 'video', 'link')),
  file_path text,
  url text,
  categories uuid[] NOT NULL DEFAULT '{}',   -- functions it applies to (empty = every function)
  job_id uuid REFERENCES public.jobs(id) ON DELETE CASCADE,  -- set = only for this event (file attached to the job)
  archived boolean NOT NULL DEFAULT false,
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((kind = 'link' AND url ~ '^https://') OR (kind <> 'link' AND file_path IS NOT NULL))
);
CREATE TABLE IF NOT EXISTS public.training_progress (
  booking_id uuid NOT NULL REFERENCES public.bookings(id) ON DELETE CASCADE,
  material_id uuid NOT NULL REFERENCES public.training_materials(id) ON DELETE CASCADE,
  opened_at timestamptz,
  acknowledged_at timestamptz,
  PRIMARY KEY (booking_id, material_id)
);
CREATE TABLE IF NOT EXISTS public.training_questions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id uuid NOT NULL REFERENCES public.bookings(id) ON DELETE CASCADE,
  material_id uuid NOT NULL REFERENCES public.training_materials(id) ON DELETE CASCADE,
  question text NOT NULL,
  asked_at timestamptz NOT NULL DEFAULT now(),
  answer text,
  answered_by uuid,
  answered_at timestamptz
);
CREATE INDEX IF NOT EXISTS training_materials_company ON public.training_materials(company_id) WHERE NOT archived;
CREATE INDEX IF NOT EXISTS training_questions_booking ON public.training_questions(booking_id);
ALTER TABLE public.training_materials ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.training_progress ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.training_questions ENABLE ROW LEVEL SECURITY;  -- no policies: functions only
ALTER TABLE public.bookings ADD COLUMN IF NOT EXISTS training_reminded_at timestamptz;

-- Materials that apply to a booking: active materials of the job's company for the role's function (or for all).
CREATE OR REPLACE FUNCTION public.booking_training(_booking uuid)
RETURNS SETOF public.training_materials LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$
  SELECT m.* FROM public.bookings b
    JOIN public.jobs j ON j.id = b.job_id
    LEFT JOIN public.job_roles r ON r.id = b.job_role_id
    JOIN public.training_materials m ON m.company_id = j.company_id AND NOT m.archived AND (m.job_id IS NULL OR m.job_id = b.job_id)
  WHERE b.id = _booking
    AND (cardinality(m.categories) = 0 OR coalesce(r.category_id, j.category_id) = ANY (m.categories))
  ORDER BY m.created_at;
$$;
REVOKE ALL ON FUNCTION public.booking_training(uuid) FROM PUBLIC, anon, authenticated;

-- Files: the hired worker (booking of that company) and the company's people may read them.
CREATE OR REPLACE FUNCTION public.can_read_training_file(_name text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.training_materials m
    WHERE m.file_path = _name AND (
      public.company_can(m.company_id, 'vagas') OR public.company_can(m.company_id, 'portaria')
      OR EXISTS (SELECT 1 FROM public.bookings b WHERE b.professional_id = auth.uid() AND b.company_id = m.company_id
                   AND b.status <> 'cancelled' AND b.ends_at > now() - interval '30 days'
                   AND EXISTS (SELECT 1 FROM public.booking_training(b.id) t WHERE t.id = m.id))));
$$;
DROP POLICY IF EXISTS "training files readable" ON storage.objects;
CREATE POLICY "training files readable" ON storage.objects FOR SELECT USING (
  bucket_id = 'documents' AND name ~ '^[0-9a-f-]{36}/treinamentos/' AND public.can_read_training_file(name));

-- Company: materials (create / edit / archive) and list.
CREATE OR REPLACE FUNCTION public.save_training_material(_id uuid, _company uuid, _title text, _description text, _kind text,
                                                         _file_path text, _url text, _categories uuid[], _job uuid DEFAULT NULL)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE mid uuid := coalesce(_id, gen_random_uuid());
BEGIN
  IF NOT public.company_can(_company, 'vagas') THEN RAISE EXCEPTION 'Sem permissão'; END IF;
  IF _job IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.jobs WHERE id = _job AND company_id = _company) THEN RAISE EXCEPTION 'Vaga não encontrada'; END IF;
  IF _kind <> 'link' AND (_file_path IS NULL OR _file_path !~ ('^' || auth.uid()::text || '/treinamentos/') ) THEN
    IF _id IS NULL OR NOT EXISTS (SELECT 1 FROM public.training_materials WHERE id = _id AND file_path = _file_path) THEN
      RAISE EXCEPTION 'Envie o arquivo de novo';
    END IF;
  END IF;
  INSERT INTO public.training_materials(id, company_id, job_id, title, description, kind, file_path, url, categories, created_by)
    VALUES (mid, _company, _job, btrim(_title), nullif(btrim(coalesce(_description, '')), ''), _kind,
            CASE WHEN _kind = 'link' THEN NULL ELSE _file_path END, CASE WHEN _kind = 'link' THEN btrim(_url) END, coalesce(_categories, '{}'), auth.uid())
  ON CONFLICT (id) DO UPDATE SET title = excluded.title, description = excluded.description, kind = excluded.kind,
    file_path = excluded.file_path, url = excluded.url, categories = excluded.categories, updated_at = now()
    WHERE training_materials.company_id = _company;
  RETURN mid;
END $$;

CREATE OR REPLACE FUNCTION public.archive_training_material(_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE m public.training_materials;
BEGIN
  SELECT * INTO m FROM public.training_materials WHERE id = _id;
  IF NOT FOUND OR NOT public.company_can(m.company_id, 'vagas') THEN RAISE EXCEPTION 'Sem permissão'; END IF;
  UPDATE public.training_materials SET archived = true, updated_at = now() WHERE id = _id;
END $$;

CREATE OR REPLACE FUNCTION public.company_training_materials(_company uuid)
RETURNS TABLE(id uuid, title text, description text, kind text, file_path text, url text, categories uuid[], category_names text[],
              people integer, acknowledged integer, created_at timestamptz)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public AS $$
BEGIN
  IF NOT (public.company_can(_company, 'vagas') OR public.company_can(_company, 'portaria')) THEN RAISE EXCEPTION 'Sem permissão'; END IF;
  RETURN QUERY SELECT m.id, m.title, m.description, m.kind, m.file_path, m.url, m.categories,
      coalesce((SELECT array_agg(c.name ORDER BY c.name) FROM public.professional_categories c WHERE c.id = ANY (m.categories)), '{}'),
      (SELECT count(*)::integer FROM public.training_progress p WHERE p.material_id = m.id),
      (SELECT count(*)::integer FROM public.training_progress p WHERE p.material_id = m.id AND p.acknowledged_at IS NOT NULL),
      m.created_at
    FROM public.training_materials m WHERE m.company_id = _company AND NOT m.archived AND m.job_id IS NULL ORDER BY m.created_at DESC;
END $$;

-- Worker: what to study for a booking, with progress, questions and answers.
CREATE OR REPLACE FUNCTION public.my_training(_booking uuid)
RETURNS TABLE(material_id uuid, title text, description text, kind text, file_path text, url text,
              opened_at timestamptz, acknowledged_at timestamptz, questions jsonb)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.bookings b WHERE b.id = _booking AND b.professional_id = auth.uid()) THEN RAISE EXCEPTION 'Trabalho não encontrado'; END IF;
  RETURN QUERY SELECT m.id, m.title, m.description, m.kind, m.file_path, m.url, p.opened_at, p.acknowledged_at,
      coalesce((SELECT jsonb_agg(jsonb_build_object('id', q.id, 'question', q.question, 'asked_at', q.asked_at, 'answer', q.answer, 'answered_at', q.answered_at) ORDER BY q.asked_at)
                FROM public.training_questions q WHERE q.booking_id = _booking AND q.material_id = m.id), '[]'::jsonb)
    FROM public.booking_training(_booking) m
    LEFT JOIN public.training_progress p ON p.booking_id = _booking AND p.material_id = m.id;
END $$;

-- How many materials are still pending per booking of the worker (agenda badge).
CREATE OR REPLACE FUNCTION public.my_training_pending()
RETURNS TABLE(booking_id uuid, total integer, pending integer)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$
  SELECT b.id, count(m.id)::integer, count(m.id) FILTER (WHERE p.acknowledged_at IS NULL)::integer
  FROM public.bookings b
  CROSS JOIN LATERAL public.booking_training(b.id) m
  LEFT JOIN public.training_progress p ON p.booking_id = b.id AND p.material_id = m.id
  WHERE b.professional_id = auth.uid() AND b.status = 'confirmed' AND b.ends_at > now()
  GROUP BY b.id;
$$;

CREATE OR REPLACE FUNCTION public.training_mark(_booking uuid, _material uuid, _ack boolean)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.bookings b WHERE b.id = _booking AND b.professional_id = auth.uid())
     OR NOT EXISTS (SELECT 1 FROM public.booking_training(_booking) m WHERE m.id = _material) THEN RAISE EXCEPTION 'Treinamento não encontrado'; END IF;
  INSERT INTO public.training_progress(booking_id, material_id, opened_at, acknowledged_at)
    VALUES (_booking, _material, now(), CASE WHEN _ack THEN now() END)
  ON CONFLICT (booking_id, material_id) DO UPDATE SET opened_at = coalesce(training_progress.opened_at, now()),
    acknowledged_at = CASE WHEN _ack THEN coalesce(training_progress.acknowledged_at, now()) ELSE training_progress.acknowledged_at END;
END $$;

CREATE OR REPLACE FUNCTION public.training_ask(_booking uuid, _material uuid, _question text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE b public.bookings; j public.jobs; qid uuid; q text := btrim(coalesce(_question, '')); pid uuid; nm text; mt text;
BEGIN
  SELECT * INTO b FROM public.bookings WHERE id = _booking AND professional_id = auth.uid();
  IF NOT FOUND OR NOT EXISTS (SELECT 1 FROM public.booking_training(_booking) m WHERE m.id = _material) THEN RAISE EXCEPTION 'Treinamento não encontrado'; END IF;
  IF length(q) < 3 OR length(q) > 500 THEN RAISE EXCEPTION 'Escreva a dúvida (até 500 letras)'; END IF;
  IF (SELECT count(*) FROM public.training_questions WHERE booking_id = _booking AND asked_at > now() - interval '1 day') >= 10 THEN
    RAISE EXCEPTION 'Muitas dúvidas hoje: fale com a empresa na chegada';
  END IF;
  PERFORM public.training_mark(_booking, _material, false);
  INSERT INTO public.training_questions(booking_id, material_id, question) VALUES (_booking, _material, q) RETURNING id INTO qid;
  SELECT * INTO j FROM public.jobs WHERE id = b.job_id;
  SELECT full_name INTO nm FROM public.profiles WHERE id = b.professional_id;
  SELECT title INTO mt FROM public.training_materials WHERE id = _material;
  FOR pid IN
    SELECT owner_id FROM public.companies WHERE id = j.company_id AND owner_id IS NOT NULL
    UNION SELECT m.user_id FROM public.company_members m
      WHERE m.company_id = j.company_id AND m.status = 'ativo' AND m.user_id IS NOT NULL AND (m.perms && ARRAY['vagas', 'portaria'])
  LOOP
    PERFORM public.notify(pid, 'Dúvida no treinamento', coalesce(split_part(nm, ' ', 1), 'Profissional') || ' (' || j.title || ') sobre “' || mt || '”: ' || left(q, 140),
      '/contratante/vagas/' || j.id, 'ocorrencia', false, '{}'::jsonb);
  END LOOP;
  RETURN qid;
END $$;

-- Company / gate: status per hired person, and the questions.
CREATE OR REPLACE FUNCTION public.job_training_status(_job uuid)
RETURNS TABLE(booking_id uuid, professional_id uuid, full_name text, role_label text, first_time boolean,
              total integer, opened integer, acknowledged integer, open_questions integer)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public AS $$
DECLARE j public.jobs;
BEGIN
  SELECT * INTO j FROM public.jobs WHERE id = _job;
  IF NOT FOUND OR NOT (public.company_can(j.company_id, 'vagas') OR public.company_can(j.company_id, 'portaria')) THEN RAISE EXCEPTION 'Sem permissão'; END IF;
  RETURN QUERY
  SELECT b.id, b.professional_id, coalesce(p.full_name, 'Profissional'), b.role_label,
    NOT EXISTS (SELECT 1 FROM public.bookings o WHERE o.professional_id = b.professional_id AND o.company_id = j.company_id
                AND o.id <> b.id AND o.checked_in_at IS NOT NULL),
    t.total, t.opened, t.acked,
    (SELECT count(*)::integer FROM public.training_questions q WHERE q.booking_id = b.id AND q.answer IS NULL)
  FROM public.bookings b
  LEFT JOIN public.profiles p ON p.id = b.professional_id
  CROSS JOIN LATERAL (
    SELECT count(m.id)::integer AS total, count(tp.opened_at)::integer AS opened, count(tp.acknowledged_at)::integer AS acked
    FROM public.booking_training(b.id) m LEFT JOIN public.training_progress tp ON tp.booking_id = b.id AND tp.material_id = m.id) t
  WHERE b.job_id = _job AND b.status = 'confirmed' AND t.total > 0 AND public.scope_role_ok(j.company_id, b.job_role_id)
  ORDER BY p.full_name;
END $$;

CREATE OR REPLACE FUNCTION public.job_training_questions(_job uuid)
RETURNS TABLE(id uuid, booking_id uuid, full_name text, material text, question text, asked_at timestamptz, answer text, answered_at timestamptz)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public AS $$
DECLARE j public.jobs;
BEGIN
  SELECT x.* INTO j FROM public.jobs x WHERE x.id = _job;
  IF NOT FOUND OR NOT (public.company_can(j.company_id, 'vagas') OR public.company_can(j.company_id, 'portaria')) THEN RAISE EXCEPTION 'Sem permissão'; END IF;
  RETURN QUERY SELECT q.id, q.booking_id, coalesce(p.full_name, 'Profissional'), m.title, q.question, q.asked_at, q.answer, q.answered_at
    FROM public.training_questions q JOIN public.bookings b ON b.id = q.booking_id JOIN public.training_materials m ON m.id = q.material_id
    LEFT JOIN public.profiles p ON p.id = b.professional_id
    WHERE b.job_id = _job AND public.scope_role_ok(j.company_id, b.job_role_id)
    ORDER BY (q.answer IS NULL) DESC, q.asked_at DESC;
END $$;

CREATE OR REPLACE FUNCTION public.answer_training_question(_question uuid, _answer text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE q public.training_questions; b public.bookings; a text := btrim(coalesce(_answer, '')); jt text;
BEGIN
  SELECT * INTO q FROM public.training_questions WHERE id = _question FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Dúvida não encontrada'; END IF;
  SELECT * INTO b FROM public.bookings WHERE id = q.booking_id;
  IF NOT (public.company_can(b.company_id, 'vagas') OR public.company_can(b.company_id, 'portaria')) OR NOT public.scope_role_ok(b.company_id, b.job_role_id) THEN
    RAISE EXCEPTION 'Sem permissão';
  END IF;
  IF length(a) < 2 OR length(a) > 1000 THEN RAISE EXCEPTION 'Escreva a resposta'; END IF;
  UPDATE public.training_questions SET answer = a, answered_by = auth.uid(), answered_at = now() WHERE id = _question;
  SELECT title INTO jt FROM public.jobs WHERE id = b.job_id;
  PERFORM public.notify(b.professional_id, 'Sua dúvida foi respondida', jt || ': ' || left(a, 160), '/profissional/treinamento/' || b.id, 'evento_alterado', false, '{}'::jsonb);
END $$;

-- Notices: when hired (if there is training) and a reminder the day before for whoever has not said "ciente".
CREATE OR REPLACE FUNCTION public.bookings_training_notice() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE n integer; jt text;
BEGIN
  SELECT count(*) INTO n FROM public.booking_training(NEW.id);
  IF n > 0 THEN
    SELECT title INTO jt FROM public.jobs WHERE id = NEW.job_id;
    PERFORM public.notify(NEW.professional_id, 'Treinamento para o seu trabalho',
      jt || ': a empresa preparou ' || n || CASE WHEN n = 1 THEN ' material' ELSE ' materiais' END || ' para você ler antes do evento.',
      '/profissional/treinamento/' || NEW.id, 'evento_alterado', false, '{}'::jsonb);
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS bookings_training_notice ON public.bookings;
CREATE TRIGGER bookings_training_notice AFTER INSERT ON public.bookings FOR EACH ROW EXECUTE FUNCTION public.bookings_training_notice();

CREATE OR REPLACE FUNCTION public.process_training_reminders(_now timestamptz, _job uuid DEFAULT NULL)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE b record; n integer := 0;
BEGIN
  FOR b IN SELECT k.id, k.professional_id, j.title FROM public.bookings k JOIN public.jobs j ON j.id = k.job_id
            WHERE k.status = 'confirmed' AND k.training_reminded_at IS NULL AND k.checked_in_at IS NULL
              AND k.starts_at > _now AND k.starts_at <= _now + interval '24 hours' AND (_job IS NULL OR k.job_id = _job)
              AND EXISTS (SELECT 1 FROM public.booking_training(k.id) m
                          WHERE NOT EXISTS (SELECT 1 FROM public.training_progress p WHERE p.booking_id = k.id AND p.material_id = m.id AND p.acknowledged_at IS NOT NULL))
            FOR UPDATE OF k LIMIT 1000 LOOP
    UPDATE public.bookings SET training_reminded_at = _now WHERE id = b.id;
    PERFORM public.notify(b.professional_id, 'Leia o treinamento antes do evento', b.title || ': falta marcar “Li e estou ciente”. Se tiver dúvida, pergunte por lá.',
      '/profissional/treinamento/' || b.id, 'evento_alterado', false, '{}'::jsonb);
    n := n + 1;
  END LOOP;
  RETURN n;
END $$;
REVOKE ALL ON FUNCTION public.process_training_reminders(timestamptz, uuid), public.can_read_training_file(text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.process_training_reminders(timestamptz, uuid) FROM authenticated;

REVOKE ALL ON FUNCTION public.save_training_material(uuid, uuid, text, text, text, text, text, uuid[], uuid), public.archive_training_material(uuid),
  public.company_training_materials(uuid), public.my_training(uuid), public.my_training_pending(), public.training_mark(uuid, uuid, boolean),
  public.training_ask(uuid, uuid, text), public.job_training_status(uuid), public.job_training_questions(uuid), public.answer_training_question(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_training_material(uuid, uuid, text, text, text, text, text, uuid[], uuid), public.archive_training_material(uuid),
  public.company_training_materials(uuid), public.my_training(uuid), public.my_training_pending(), public.training_mark(uuid, uuid, boolean),
  public.training_ask(uuid, uuid, text), public.job_training_status(uuid), public.job_training_questions(uuid), public.answer_training_question(uuid, text),
  public.can_read_training_file(text) TO authenticated;

-- The 5-minute robot also sends the training reminder.
CREATE OR REPLACE FUNCTION public.process_presence_and_waitlist(_now timestamp with time zone DEFAULT now(), _job uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE b record; w record; hours numeric; deadline timestamptz; opened int := 0; released int := 0; expired int := 0; called int := 0;
BEGIN
  hours := public.setting_number('confirmacao_horas_antes', 12);
  FOR b IN SELECT k.id, k.professional_id, k.starts_at, k.role_label, j.title, k.created_at
             FROM public.bookings k JOIN public.jobs j ON j.id = k.job_id
            WHERE k.status = 'confirmed' AND k.confirmed_at IS NULL AND k.confirm_deadline IS NULL AND k.checked_in_at IS NULL
              AND k.starts_at > _now AND k.starts_at <= _now + interval '24 hours'
              AND (_job IS NULL OR k.job_id = _job)
            FOR UPDATE OF k LOOP
    deadline := b.starts_at - make_interval(secs => (hours * 3600)::double precision);
    IF deadline <= _now AND b.created_at >= deadline THEN
      -- Hired after the deadline window had already started: the hire itself is the confirmation.
      UPDATE public.bookings SET confirmed_at = _now WHERE id = b.id;
    ELSIF deadline <= _now THEN
      -- Hired earlier but the request was reset (the event time changed): ask again with a short deadline,
      -- never confirm by itself. Too close to the start to ask: leave it unconfirmed for the company to see.
      deadline := least(_now + interval '2 hours', b.starts_at - interval '1 hour');
      IF deadline > _now + interval '15 minutes' THEN
        UPDATE public.bookings SET confirm_deadline = deadline WHERE id = b.id;
        PERFORM public.notify(b.professional_id, 'O horário mudou: confirme sua presença',
          b.title || coalesce(' · ' || b.role_label, '') || '. Responda até ' || to_char(deadline AT TIME ZONE 'America/Sao_Paulo', 'DD/MM "às" HH24:MI') || '.',
          '/profissional/confirmar/' || b.id, 'confirmar_presenca', true, '{}'::jsonb);
        opened := opened + 1;
      END IF;
    ELSE
      UPDATE public.bookings SET confirm_deadline = deadline WHERE id = b.id;
      PERFORM public.notify(b.professional_id, 'Confirme sua presença',
        b.title || coalesce(' · ' || b.role_label, '') || '. Responda até ' || to_char(deadline AT TIME ZONE 'America/Sao_Paulo', 'DD/MM "às" HH24:MI') || '.',
        '/profissional/confirmar/' || b.id, 'confirmar_presenca', false,
        jsonb_build_object('cargo', coalesce(b.role_label, b.title), 'evento', b.title, 'data', to_char(b.starts_at AT TIME ZONE 'America/Sao_Paulo', 'DD/MM/YYYY HH24:MI')));
      opened := opened + 1;
    END IF;
  END LOOP;

  FOR b IN SELECT k.id FROM public.bookings k
            WHERE k.status = 'confirmed' AND k.confirmed_at IS NULL AND k.confirm_deadline IS NOT NULL AND k.confirm_deadline <= _now AND k.checked_in_at IS NULL
              AND (_job IS NULL OR k.job_id = _job) LOOP
    PERFORM public.release_booking_internal(b.id, 'sem_resposta', _now);
    released := released + 1;
  END LOOP;

  FOR w IN SELECT x.id, x.job_id, x.job_role_id, x.professional_id, x.application_id FROM public.waitlist x
            WHERE x.status = 'chamado' AND x.expires_at <= _now AND (_job IS NULL OR x.job_id = _job)
            ORDER BY x.position FOR UPDATE LOOP
    UPDATE public.waitlist SET status = 'expirou' WHERE id = w.id;
    -- Off the queue, the application counts for the day again: it cannot coexist with another job that day.
    IF public.application_day_conflict(w.professional_id, w.job_id, w.application_id) IS NOT NULL THEN
      UPDATE public.applications SET status = 'withdrawn' WHERE id = w.application_id AND status IN ('applied','in_review','approved');
    END IF;
    expired := expired + 1;
  END LOOP;
  FOR w IN SELECT DISTINCT x.job_id, x.job_role_id FROM public.waitlist x
            WHERE x.status = 'expirou' AND x.updated_at >= now() - interval '1 minute' AND (_job IS NULL OR x.job_id = _job) LOOP
    called := called + public.call_waitlist_internal(w.job_id, w.job_role_id, _now);
  END LOOP;
  PERFORM public.process_late_checkins(_now, _job);
  PERFORM public.process_review_prompts(_now, _job);
  IF _job IS NULL THEN PERFORM public.process_billing(); END IF;
  PERFORM public.process_booking_closure(_now, _job);
  PERFORM public.process_fee_warnings(_now, _job);
  PERFORM public.process_open_applications(_now, _job);
  PERFORM public.process_training_reminders(_now, _job);
  RETURN jsonb_build_object('opened', opened, 'released', released, 'expired', expired, 'called', called);
END $function$;

-- Files attached to one job, for the company job page.
CREATE OR REPLACE FUNCTION public.job_training_materials(_job uuid)
RETURNS TABLE(id uuid, title text, description text, kind text, file_path text, url text, categories uuid[], category_names text[], for_job boolean)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public AS $$
DECLARE j public.jobs;
BEGIN
  SELECT x.* INTO j FROM public.jobs x WHERE x.id = _job;
  IF NOT FOUND OR NOT (public.company_can(j.company_id, 'vagas') OR public.company_can(j.company_id, 'portaria')) THEN RAISE EXCEPTION 'Sem permissão'; END IF;
  RETURN QUERY SELECT m.id, m.title, m.description, m.kind, m.file_path, m.url, m.categories,
      coalesce((SELECT array_agg(c.name ORDER BY c.name) FROM public.professional_categories c WHERE c.id = ANY (m.categories)), '{}'),
      m.job_id IS NOT NULL
    FROM public.training_materials m
    WHERE m.company_id = j.company_id AND NOT m.archived AND (m.job_id = _job OR (m.job_id IS NULL AND (cardinality(m.categories) = 0
      OR EXISTS (SELECT 1 FROM public.job_roles r WHERE r.job_id = _job AND r.category_id = ANY (m.categories)))))
    ORDER BY m.job_id IS NULL, m.created_at;
END $$;
REVOKE ALL ON FUNCTION public.job_training_materials(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.job_training_materials(uuid) TO authenticated;

-- A new material (or one that now reaches more functions) is announced to people already hired for upcoming events
-- whom it now applies to. Nothing applies: nobody is told.
CREATE OR REPLACE FUNCTION public.training_materials_tell_hired() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE b record;
BEGIN
  IF NEW.archived THEN RETURN NEW; END IF;
  IF TG_OP = 'UPDATE' AND NEW.categories = OLD.categories AND NEW.job_id IS NOT DISTINCT FROM OLD.job_id
     AND NEW.file_path IS NOT DISTINCT FROM OLD.file_path AND NEW.url IS NOT DISTINCT FROM OLD.url THEN RETURN NEW; END IF;
  FOR b IN SELECT k.id, k.professional_id, j.title FROM public.bookings k JOIN public.jobs j ON j.id = k.job_id
            LEFT JOIN public.job_roles r ON r.id = k.job_role_id
            WHERE j.company_id = NEW.company_id AND k.status = 'confirmed' AND k.checked_out_at IS NULL AND k.ends_at > now()
              AND (NEW.job_id IS NULL OR k.job_id = NEW.job_id)
              AND (cardinality(NEW.categories) = 0 OR coalesce(r.category_id, j.category_id) = ANY (NEW.categories))
            LIMIT 2000 LOOP
    PERFORM public.notify(b.professional_id, CASE WHEN TG_OP = 'INSERT' THEN 'Novo material para o seu trabalho' ELSE 'Material do trabalho atualizado' END,
      b.title || ': “' || NEW.title || '”. Abra antes do evento e marque Li e estou ciente.',
      '/profissional/treinamento/' || b.id, 'evento_alterado', false, '{}'::jsonb);
    IF TG_OP = 'UPDATE' THEN
      UPDATE public.training_progress SET acknowledged_at = NULL WHERE booking_id = b.id AND material_id = NEW.id
        AND (NEW.file_path IS DISTINCT FROM OLD.file_path OR NEW.url IS DISTINCT FROM OLD.url);
    END IF;
  END LOOP;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS training_materials_tell_hired ON public.training_materials;
CREATE TRIGGER training_materials_tell_hired AFTER INSERT OR UPDATE ON public.training_materials
  FOR EACH ROW EXECUTE FUNCTION public.training_materials_tell_hired();
