-- Saída da portaria: permissão própria "Registrar saída" ('saida'), saída pela leitura do QR, código ou rosto
-- (portaria_check_out) e saída sem leitura só com motivo. A empresa escolhe se o pagamento espera a saída registrada
-- (companies.pay_requires_exit) ou sai no fim do evento (como hoje).

ALTER TABLE public.company_members DROP CONSTRAINT IF EXISTS company_members_perms_check;
ALTER TABLE public.company_members ADD CONSTRAINT company_members_perms_check
  CHECK (perms <@ ARRAY['portaria', 'listas', 'vagas', 'financeiro', 'ocorrencias', 'caixa', 'mensagens', 'saida']);
-- quem já faz portaria continua podendo dar saída; o dono tira de quem não deve ter
UPDATE public.company_members SET perms = array_append(perms, 'saida')
 WHERE 'portaria' = ANY (perms) AND NOT 'saida' = ANY (perms);

ALTER TABLE public.companies ADD COLUMN IF NOT EXISTS pay_requires_exit boolean NOT NULL DEFAULT false;
ALTER TABLE public.bookings ADD COLUMN IF NOT EXISTS exit_confirmed_at timestamptz;

-- A pessoa já pode entrar no pagamento? Com "esperar a saída": só com saída registrada pela empresa (a automática do
-- fechamento precisa ser confirmada). Sem: saída, dia fechado ou fim do evento.
CREATE OR REPLACE FUNCTION public.exit_ready(_booking uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$
  SELECT CASE WHEN c.pay_requires_exit
    THEN b.checked_out_at IS NOT NULL AND (NOT coalesce(b.auto_checkout, false) OR b.exit_confirmed_at IS NOT NULL)
    ELSE b.checked_out_at IS NOT NULL OR b.closed_at IS NOT NULL OR j.ends_at <= now() END
  FROM public.bookings b JOIN public.jobs j ON j.id = b.job_id JOIN public.companies c ON c.id = j.company_id
  WHERE b.id = _booking
$function$;
REVOKE ALL ON FUNCTION public.exit_ready(uuid) FROM public, anon, authenticated;

DO $$
DECLARE f text; def text;
BEGIN
  -- telas da portaria: quem só dá saída também enxerga a lista, a leitura e o kit/caixa da saída
  FOREACH f IN ARRAY ARRAY['portaria_board__all', 'portaria_identify__all', 'portaria_face_match', 'portaria_face_coverage',
                           'job_kit_board', 'job_kit', 'kit_gate_ok', 'job_register', 'job_leave_requests', 'job_exit_outcomes',
                           'job_training_status', 'verify_qr_token'] LOOP
    def := pg_get_functiondef(f::regproc);
    IF def !~ 'company_can\(([a-z_.]+), ''portaria''\)' THEN RAISE EXCEPTION '%: trecho não encontrado', f; END IF;
    def := regexp_replace(def, '(public\.)?company_can\(([a-z_.]+), ''portaria''\)',
                          '(public.company_can(\2, ''portaria'') OR public.company_can(\2, ''saida''))', 'g');
    EXECUTE def;
  END LOOP;

  def := pg_get_functiondef('public.portaria_events__all'::regproc);
  IF position('OR public.company_can(j.company_id, ''listas''))' in def) = 0 THEN RAISE EXCEPTION 'portaria_events__all: trecho não encontrado'; END IF;
  def := replace(def, 'OR public.company_can(j.company_id, ''listas''))',
                      'OR public.company_can(j.company_id, ''listas'') OR public.company_can(j.company_id, ''saida''))');
  EXECUTE def;

  -- registrar saída e saída antes do fim: só quem tem "Registrar saída" (dono sempre)
  def := pg_get_functiondef('public.manual_check_out'::regproc);
  IF position('NOT public.company_can(b.company_id, ''portaria'')' in def) = 0 THEN RAISE EXCEPTION 'manual_check_out: trecho não encontrado'; END IF;
  def := replace(def, 'NOT public.company_can(b.company_id, ''portaria'')', 'NOT public.company_can(b.company_id, ''saida'')');
  EXECUTE def;

  def := pg_get_functiondef('public.end_work_early'::regproc);
  IF position('NOT (public.company_can(b.company_id, ''vagas'') OR public.company_can(b.company_id, ''portaria''))' in def) = 0 THEN RAISE EXCEPTION 'end_work_early: trecho não encontrado'; END IF;
  def := replace(def, 'NOT (public.company_can(b.company_id, ''vagas'') OR public.company_can(b.company_id, ''portaria''))',
                      'NOT public.company_can(b.company_id, ''saida'')');
  EXECUTE def;

  -- pagamento: segue a escolha da empresa
  def := pg_get_functiondef('public.generate_payment_list'::regproc);
  IF position('and (b.checked_out_at is not null or b.closed_at is not null or j.ends_at <= now())' in def) = 0 THEN RAISE EXCEPTION 'generate_payment_list: trecho não encontrado'; END IF;
  def := replace(def, 'and (b.checked_out_at is not null or b.closed_at is not null or j.ends_at <= now())', 'and public.exit_ready(b.id)');
  EXECUTE def;

  def := pg_get_functiondef('public.payment_for_booking'::regproc);
  IF position('if b.checked_out_at is null and b.closed_at is null and j.ends_at > now() then' in def) = 0 THEN RAISE EXCEPTION 'payment_for_booking: trecho não encontrado'; END IF;
  def := replace(def, 'if b.checked_out_at is null and b.closed_at is null and j.ends_at > now() then
    raise exception ''Esta pessoa ainda está trabalhando: o pagamento fica pronto quando você registrar a saída ou quando o evento terminar'';',
    'if not public.exit_ready(b.id) then
    raise exception ''%'', CASE WHEN (SELECT pay_requires_exit FROM public.companies WHERE id = j.company_id)
      THEN ''Falta registrar a saída desta pessoa: o pagamento é liberado depois da saída''
      ELSE ''Esta pessoa ainda está trabalhando: o pagamento fica pronto quando você registrar a saída ou quando o evento terminar'' END;');
  IF position('public.exit_ready(b.id)' in def) = 0 THEN RAISE EXCEPTION 'payment_for_booking: troca não aplicada'; END IF;
  EXECUTE def;

  -- quadro de pagamentos: avisa quem ainda espera a saída
  def := pg_get_functiondef('public.job_payment_board'::regproc);
  IF position('b.exit_outcome, b.exit_note,' in def) = 0 THEN RAISE EXCEPTION 'job_payment_board: trecho não encontrado'; END IF;
  def := replace(def, 'b.exit_outcome, b.exit_note,',
    'b.exit_outcome, b.exit_note, (pay.id IS NULL AND b.checked_in_at IS NOT NULL AND NOT public.exit_ready(b.id)) AS exit_pending, coalesce(b.auto_checkout, false) AS auto_exit,');
  EXECUTE def;
END $$;

-- Saída pela portaria depois de identificar a pessoa (QR, código ou rosto).
CREATE OR REPLACE FUNCTION public.portaria_check_out(_booking uuid, _method text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE b public.bookings;
BEGIN
  SELECT * INTO b FROM public.bookings WHERE id = _booking;
  IF NOT FOUND OR NOT public.company_can(b.company_id, 'saida') THEN RAISE EXCEPTION 'Sem permissão para registrar saída'; END IF;
  IF _method NOT IN ('qr', 'codigo', 'rosto') THEN RAISE EXCEPTION 'Identifique a pessoa pelo QR, código ou rosto'; END IF;
  PERFORM public.manual_check_out(_booking, 'Saída pela portaria · ' || CASE _method WHEN 'qr' THEN 'QR Code' WHEN 'codigo' THEN 'código' ELSE 'rosto' END);
END $function$;
REVOKE ALL ON FUNCTION public.portaria_check_out(uuid, text) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.portaria_check_out(uuid, text) TO authenticated;

-- Com "esperar a saída": confirmar a saída de quem ficou sem saída (a automática do fechamento, ou registrar agora).
CREATE OR REPLACE FUNCTION public.confirm_exit(_booking uuid, _reason text DEFAULT NULL)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE b public.bookings;
BEGIN
  SELECT * INTO b FROM public.bookings WHERE id = _booking;
  IF NOT FOUND OR NOT public.company_can(b.company_id, 'saida') THEN RAISE EXCEPTION 'Sem permissão para registrar saída'; END IF;
  IF b.checked_in_at IS NULL THEN RAISE EXCEPTION 'Esta pessoa não tem entrada registrada'; END IF;
  IF b.checked_out_at IS NULL THEN
    PERFORM public.manual_check_out(_booking, 'Saída sem leitura: ' || coalesce(nullif(btrim(_reason), ''), 'confirmada no pagamento'));
  ELSE
    PERFORM set_config('girajob.trusted', 'on', true);
    UPDATE public.bookings SET exit_confirmed_at = now() WHERE id = _booking AND exit_confirmed_at IS NULL;
    PERFORM public.write_audit('exit_confirmed', 'booking', _booking, jsonb_build_object('reason', _reason));
  END IF;
END $function$;
REVOKE ALL ON FUNCTION public.confirm_exit(uuid, text) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.confirm_exit(uuid, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.set_company_pay_requires_exit(_company uuid, _on boolean)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
BEGIN
  IF NOT public.owns_company(_company) THEN RAISE EXCEPTION 'Só o dono da empresa muda esta regra'; END IF;
  UPDATE public.companies SET pay_requires_exit = coalesce(_on, false) WHERE id = _company;
  PERFORM public.write_audit('pay_requires_exit', 'company', _company, jsonb_build_object('on', _on));
END $function$;
REVOKE ALL ON FUNCTION public.set_company_pay_requires_exit(uuid, boolean) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.set_company_pay_requires_exit(uuid, boolean) TO authenticated;
