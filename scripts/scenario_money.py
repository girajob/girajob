# Scenario for scripts/check_money_consistency.py: one finished event with every money situation (run as postgres on a fresh local copy).
# Builds a finished event with every money situation, using the real functions where they exist.
import psycopg, json, uuid
conn = psycopg.connect("dbname=gj", autocommit=True)
def U(n): return str(uuid.UUID(int=n))
def q(sql, p=()): return conn.execute(sql, p).fetchall() if conn.execute(sql, p).description else None
def ex(sql, p=()): conn.execute(sql, p)
def as_user(uid, sql, p=()):
    with conn.transaction():
        conn.execute("set local role authenticated")
        conn.execute("select set_config('request.jwt.claim.sub', %s, true), set_config('request.jwt.claims', %s, true)", (uid, json.dumps({"sub": uid, "role": "authenticated"})))
        cur = conn.execute(sql, p)
        return cur.fetchall() if cur.description else None
OWNER, COMP, JOB, CAT = U(0xA100), U(0xC100), U(0xF100), U(0xCA100)
cases = ["sem_linha", "linha_pendente", "pago_pix", "faltou", "chegou_sem_validar", "liberado_sem_pag", "dispensado_pago", "com_bonus"]
W = {c: U(0xB100 + i) for i, c in enumerate(cases)}
ex("insert into auth.users(id,email) values (%s,'dono100@x')", (OWNER,))
for c, w in W.items(): ex("insert into auth.users(id,email) values (%s,%s)", (w, f"{c}@x"))
ex("update public.profiles set status='approved', full_name=initcap(replace(email_prefix,'_',' ')) from (select id, split_part(email,'@',1) email_prefix from auth.users) u where u.id=profiles.id and profiles.id = any(%s::uuid[])", (list(W.values()),))
ex("insert into public.professional_categories(id,name,slug,active) values (%s,'Cat 100','cat-100',true)", (CAT,))
ex("insert into public.companies(id,owner_id,name,approval,publish_trusted) values (%s,%s,'Empresa Dinheiro','aprovada',true)", (COMP, OWNER))
ex("set session_replication_role = replica")
ex("""insert into public.jobs(id,company_id,title,venue_name,city,state,starts_at,ends_at,pay_amount,positions,description,created_by,status,approval,payer)
      values (%s,%s,'Evento do dinheiro','Local','BH','MG', now()-interval '30 hour', now()-interval '24 hour', 150, 8, 'd', %s, 'published','aprovada','company')""", (JOB, COMP, OWNER))
ex("insert into public.job_roles(id,job_id,category_id,label,positions,pay_amount,entry_time) values (%s,%s,%s,'Bar',8,150,null)", (U(0xE100), JOB, CAT))
for i, (c, w) in enumerate(W.items()):
    a, b = U(0xAA00 + i), U(0xBB00 + i)
    ex("insert into public.applications(id,job_id,job_role_id,professional_id,status) values (%s,%s,%s,%s,'hired')", (a, JOB, U(0xE100), w))
    entered = c not in ("faltou", "chegou_sem_validar")
    ex("""insert into public.bookings(id,job_id,application_id,professional_id,company_id,job_role_id,status,starts_at,ends_at,pay_amount,checked_in_at,checked_out_at,arrived_at,confirmed_at)
          values (%s,%s,%s,%s,%s,%s,'confirmed', now()-interval '30 hour', now()-interval '24 hour',150, %s, %s, %s, now()-interval '40 hour')""",
       (b, JOB, a, w, COMP, U(0xE100), "now()" if False else None, None, None))
    if entered: ex("update public.bookings set checked_in_at = now()-interval '30 hour', arrived_at = now()-interval '31 hour', checked_out_at = now()-interval '24 hour' where id=%s", (b,))
    if c == "chegou_sem_validar": ex("update public.bookings set arrived_at = now()-interval '30 hour' where id=%s", (b,))
ex("set session_replication_role = origin")
B = {c: U(0xBB00 + i) for i, c in enumerate(cases)}
# Early exits with the real function (owner), before the robot closes things.
as_user(OWNER, "select public.end_work_early(%s, 'liberado_sem_pagamento', 'pediu para sair')", (B["liberado_sem_pag"],))
as_user(OWNER, "select public.end_work_early(%s, 'dispensado_pago', 'acabou cedo')", (B["dispensado_pago"],))
ex("select public.process_presence_and_waitlist(now(), null)")
# Bonus, payment lines, one paid.
as_user(OWNER, "select public.set_booking_bonus(%s, 40, null, 'meta batida')", (B["com_bonus"],))
for c in ("linha_pendente", "pago_pix", "dispensado_pago", "com_bonus"):
    as_user(OWNER, "select public.payment_for_booking(%s)", (B[c],))
pid = q("select id from public.payments where booking_id=%s and kind='service'", (B["pago_pix"],))[0][0]
as_user(OWNER, "select public.mark_payments_paid(array[%s]::uuid[], 'pix')", (pid,))
print("cenários:", ", ".join(cases))
for c in cases:
    r = q("select checked_in_at is not null, closed_at is not null, no_show_at is not null, exit_outcome from public.bookings where id=%s", (B[c],))[0]
    print(f"  {c:20s} entrou={r[0]} fechado={r[1]} faltou={r[2]} saída={r[3]}")
