-- "Mudar para profissional" also for accounts without a type (shown as "—" in Usuários): only professional accounts are refused.
DO $$
DECLARE def text; a text := 'WHERE id = _user AND account_type = ''contractor'')';
BEGIN
  def := pg_get_functiondef('public.account_switch_blockers(uuid)'::regprocedure);
  IF position(a IN def) = 0 THEN RAISE EXCEPTION 'account_switch_blockers: trecho não encontrado'; END IF;
  def := replace(def, a, 'WHERE id = _user AND coalesce(account_type::text, '''') <> ''professional'')');
  def := replace(def, '''Esta conta não é de contratante.''', '''Esta conta já é de profissional.''');
  EXECUTE def;
END $$;
