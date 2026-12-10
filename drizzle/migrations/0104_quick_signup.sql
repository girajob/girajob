-- Quick sign-up for workers (4 steps) with identity required.
--   * Finishing the sign-up (status -> 'pending_verification') now requires a profile photo (the selfie)
--     and an ID document uploaded to 'documents' at <uid>/documento-…
--   * identity_checks keeps the browser's comparison of the selfie with the ID photo (distance; null when
--     it could not compare, e.g. a PDF). It is a hint for the admin, who still sees both pictures.

CREATE TABLE IF NOT EXISTS public.identity_checks (
  professional_id uuid PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
  selfie_doc_distance real,
  checked_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.identity_checks ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.identity_checks FROM anon, authenticated;

CREATE OR REPLACE FUNCTION public.set_identity_check(_distance real)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE me uuid := auth.uid();
BEGIN
  IF me IS NULL THEN RAISE EXCEPTION 'Entre na sua conta'; END IF;
  IF _distance IS NOT NULL AND (_distance < 0 OR _distance > 3) THEN RAISE EXCEPTION 'Valor inválido'; END IF;
  INSERT INTO public.identity_checks (professional_id, selfie_doc_distance, checked_at) VALUES (me, _distance, now())
  ON CONFLICT (professional_id) DO UPDATE SET selfie_doc_distance = excluded.selfie_doc_distance, checked_at = now();
END $$;

-- Admin: the comparison for the people in the review queue.
CREATE OR REPLACE FUNCTION public.admin_identity_checks(_ids uuid[])
RETURNS TABLE(professional_id uuid, selfie_doc_distance real, checked_at timestamptz)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public AS $$
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin') THEN RAISE EXCEPTION 'Sem permissão'; END IF;
  RETURN QUERY SELECT c.professional_id, c.selfie_doc_distance, c.checked_at FROM public.identity_checks c WHERE c.professional_id = ANY (_ids);
END $$;

-- Finishing the sign-up needs the selfie and the ID document.
CREATE OR REPLACE FUNCTION public.profiles_require_identity()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
BEGIN
  IF NEW.status = 'pending_verification' AND OLD.status IS DISTINCT FROM 'pending_verification' THEN
    IF nullif(btrim(NEW.avatar_url), '') IS NULL THEN
      RAISE EXCEPTION 'Tire a selfie para concluir o cadastro' USING DETAIL = 'falta_selfie';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM storage.objects o WHERE o.bucket_id = 'documents' AND o.name LIKE NEW.id::text || '/documento-%') THEN
      RAISE EXCEPTION 'Envie a foto do RG ou da CNH para concluir o cadastro' USING DETAIL = 'falta_documento';
    END IF;
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS profiles_require_identity ON public.profiles;
CREATE TRIGGER profiles_require_identity BEFORE UPDATE OF status ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.profiles_require_identity();

REVOKE ALL ON FUNCTION public.set_identity_check(real) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.admin_identity_checks(uuid[]) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.profiles_require_identity() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.set_identity_check(real) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_identity_checks(uuid[]) TO authenticated;
