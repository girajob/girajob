-- Moving the Mercado Pago integration from test to production: Pix codes made in test mode are still valid for
-- 24 hours and were being shown again (same items, same amount). Retire every open one, so the next "Pagar com Pix"
-- makes a new code with the production account.
UPDATE public.mp_charges SET status = 'substituido', updated_at = now() WHERE status IN ('criando', 'aguardando');
