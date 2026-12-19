-- Notice texts found in the full-system test:
-- 1) urgent substitute call showed "150.00 reais" → "R$ 150,00";
-- 2) "Evento alterado" said "Antes:" with only the old start (often equal to the new one) → old start and end;
-- 3) "Candidatura atualizada" said only the event name → says what happened (aprovada / não selecionada / em análise);
-- 4) early exit: the reason ran into the next sentence ("Motivo: Passou mal Se discordar") → ends with a period.
DO $$
DECLARE def text; a text; b text;
BEGIN
  def := pg_get_functiondef('public.call_substitutes'::regproc);
  a := $q$coalesce(r.pay_amount, j.pay_amount)::text || ' reais. Quem aceitar primeiro fica com a vaga.'$q$;
  b := $q$'R$ ' || replace(trim(to_char(coalesce(r.pay_amount, j.pay_amount), '9999990D00')), '.', ',') || '. Quem aceitar primeiro fica com a vaga.'$q$;
  IF position(a IN def) = 0 THEN RAISE EXCEPTION 'call_substitutes: trecho não encontrado'; END IF;
  EXECUTE replace(def, a, b);

  def := pg_get_functiondef('public.resync_job_times'::regproc);
  a := $q$'. Antes: ' || to_char(b.starts_at AT TIME ZONE 'America/Sao_Paulo', fmt) || '.'$q$;
  b := $q$'. Antes: ' || to_char(b.starts_at AT TIME ZONE 'America/Sao_Paulo', fmt) || ' até ' || to_char(b.ends_at AT TIME ZONE 'America/Sao_Paulo', fmt) || '.'$q$;
  IF position(a IN def) = 0 THEN RAISE EXCEPTION 'resync_job_times: trecho não encontrado'; END IF;
  EXECUTE replace(def, a, b);

  def := pg_get_functiondef('public.set_application_status'::regproc);
  a := $q$perform public.notify(a.professional_id, 'Candidatura atualizada', j.title, '/profissional/candidaturas');$q$;
  b := $q$perform public.notify(a.professional_id,
    CASE _status WHEN 'approved' THEN 'Candidatura aprovada: ' || j.title
                 WHEN 'rejected' THEN 'Candidatura não selecionada'
                 ELSE 'Candidatura em análise: ' || j.title END,
    CASE _status WHEN 'approved' THEN 'A empresa aprovou você. Agora é só aguardar a contratação: avisamos aqui.'
                 WHEN 'rejected' THEN j.title || ': a empresa escolheu outras pessoas desta vez. Veja outras vagas perto de você em Explorar.'
                 ELSE j.title || ': a empresa está olhando os candidatos. Avisamos quando tiver resposta.' END,
    '/profissional/candidaturas');$q$;
  IF position(a IN def) = 0 THEN RAISE EXCEPTION 'set_application_status: trecho não encontrado'; END IF;
  EXECUTE replace(def, a, b);

  def := pg_get_functiondef('public.end_work_early(uuid, text, text)'::regprocedure);
  a := $q$coalesce(' Motivo: ' || note, '')$q$;
  b := $q$coalesce(' Motivo: ' || note || CASE WHEN note ~ '[.!?]$' THEN '' ELSE '.' END, '')$q$;
  IF position(a IN def) = 0 THEN RAISE EXCEPTION 'end_work_early: trecho não encontrado'; END IF;
  EXECUTE replace(def, a, b);
END $$;
