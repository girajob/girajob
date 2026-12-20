-- Cálculos internos: só as rotinas do banco (que já conferem permissão) podem chamar.
REVOKE ALL ON FUNCTION public.booking_sales_total(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.booking_commission_pct(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.booking_sales_total(uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.booking_commission_pct(uuid) TO service_role;

-- Código de entrada: sorteio com fonte criptográfica (gen_random_uuid) em vez de random().
ALTER TABLE public.bookings ALTER COLUMN entry_code
  SET DEFAULT lpad(((('x' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 8))::bit(32)::bigint % 1000000))::text, 6, '0');

NOTIFY pgrst, 'reload schema';