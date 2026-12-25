-- A linha de pagamento só nasce quando a saída é registrada ou quando o evento termina (antes nascia na entrada:
-- quem saísse por imprevisto já aparecia "a pagar"). A cobrança da GiraJob à empresa só depois do fim do evento.
DO $$
DECLARE def text;
BEGIN
  def := pg_get_functiondef('public.generate_payment_list(uuid)'::regprocedure);
  IF position('and (not multi or b.closed_at is not null)' in def) = 0 THEN RAISE EXCEPTION 'generate_payment_list: trecho não encontrado'; END IF;
  def := replace(def, 'and (not multi or b.closed_at is not null)',
    'and (not multi or b.closed_at is not null)
      and (b.checked_out_at is not null or b.closed_at is not null or j.ends_at <= now())');
  EXECUTE def;

  def := pg_get_functiondef('public.payment_for_booking(uuid)'::regprocedure);
  IF position('  con_pct := public.contractor_fee_pct();' in def) = 0 THEN RAISE EXCEPTION 'payment_for_booking: trecho não encontrado'; END IF;
  def := replace(def, '  con_pct := public.contractor_fee_pct();',
    '  if b.checked_out_at is null and b.closed_at is null and j.ends_at > now() then
    raise exception ''Esta pessoa ainda está trabalhando: o pagamento fica pronto quando você registrar a saída ou quando o evento terminar'';
  end if;
  con_pct := public.contractor_fee_pct();');
  EXECUTE def;

  def := pg_get_functiondef('public.request_payout(uuid)'::regprocedure);
  IF position('IF v_job.payer <> ''girajob'' THEN RAISE EXCEPTION ''job_not_girajob_paid''; END IF;' in def) = 0 THEN RAISE EXCEPTION 'request_payout: trecho não encontrado'; END IF;
  def := replace(def, 'IF v_job.payer <> ''girajob'' THEN RAISE EXCEPTION ''job_not_girajob_paid''; END IF;',
    'IF v_job.payer <> ''girajob'' THEN RAISE EXCEPTION ''job_not_girajob_paid''; END IF;
  IF v_job.ends_at > now() AND v_job.status <> ''closed'' THEN
    RAISE EXCEPTION ''O evento ainda não terminou: a cobrança da GiraJob é gerada depois do fim do evento'';
  END IF;');
  EXECUTE def;
END $$;
