-- Same as 0196, once more: Pix codes made while the server was still in test mode (before the last publish)
-- would be shown again for 24 hours. Retire every open one; the next "Pagar com Pix" is made in production.
UPDATE public.mp_charges SET status = 'substituido', updated_at = now() WHERE status IN ('criando', 'aguardando');
