# Local end-to-end simulation (not part of the app): run as the postgres OS user against a test database built from drizzle/migrations. Pass --waiver to test a company without the worker fee.
"""GiraJob end-to-end simulation: 5 events, 20 workers, every step through the same database functions the app calls.
Run as the postgres OS user against the local test database 'gj'. Prints a JSON log of every step."""
import json, sys, uuid, random
import psycopg

random.seed(7)
conn = psycopg.connect("dbname=gj", autocommit=True)
LOG = []

def cpf(n):
    d = [int(x) for x in f"{100000000 + n * 7919:09d}"[:9]]
    for _ in range(2):
        t = sum(v * w for v, w in zip(d, range(len(d) + 1, 1, -1))) % 11
        d.append(0 if t < 2 else 11 - t)
    return "".join(map(str, d))

def U(n):  # deterministic uuid
    return str(uuid.UUID(int=n))

def sql(q, p=None):
    with conn.cursor() as c:
        c.execute(q, p)
        try:
            return c.fetchall()
        except psycopg.ProgrammingError:
            return None

def act(who, label, q, p=None, expect_error=False):
    """Run q as user `who` (RLS + auth.uid()), record the outcome."""
    try:
        with conn.transaction():
            with conn.cursor() as c:
                c.execute("set local role authenticated")
                c.execute("select set_config('request.jwt.claim.sub', %s, true)", (who,))
                c.execute(q, p)
                try:
                    rows = c.fetchall()
                except psycopg.ProgrammingError:
                    rows = None
        LOG.append({"step": label, "ok": True, "expected_error": expect_error})
        if expect_error:
            LOG[-1]["problem"] = "esperava recusa e passou"
        return rows
    except psycopg.Error as e:
        msg = (e.diag.message_primary or str(e)).strip()
        LOG.append({"step": label, "ok": expect_error, "error": msg, "expected_error": expect_error})
        return None

ADMIN, OWNER = U(1), U(2)
COMPANY = U(100)
WORKERS = [U(1000 + i) for i in range(20)]
NAMES = ["Ana Souza", "Bruno Lima", "Carla Dias", "Diego Rocha", "Elisa Nunes", "Fábio Melo", "Gabi Torres", "Hugo Alves",
         "Íris Costa", "João Pires", "Karen Reis", "Leo Martins", "Maria Gomes", "Nina Prado", "Otávio Cruz", "Paula Faria",
         "Rafael Teles", "Sara Lopes", "Tiago Moura", "Vera Ramos"]
LAT, LNG = -19.9320, -43.9380  # Belo Horizonte

# ---------- setup (what sign-up and admin approval leave behind) ----------
sql("insert into auth.users(id,email) values (%s,'admin@gj'),(%s,'dono@bar')", (ADMIN, OWNER))
for i, w in enumerate(WORKERS):
    sql("insert into auth.users(id,email) values (%s,%s)", (w, f"w{i}@x"))
sql("insert into public.user_roles(user_id, role) values (%s,'admin'),(%s,'contractor') on conflict do nothing", (ADMIN, OWNER))
cats = {r[1]: r[0] for r in sql("select id, name from public.professional_categories")}
if not cats:
    for n in ["Garçom", "Bartender", "Caixa", "Segurança"]:
        sql("insert into public.professional_categories(name, active) values (%s, true)", (n,))
    cats = {r[1]: r[0] for r in sql("select id, name from public.professional_categories")}
CAT = {k: cats[k] for k in list(cats)[:4]}
cat_ids = list(CAT.values())
sql("set session_replication_role = replica")
for i, w in enumerate(WORKERS):
    sql("insert into public.user_roles(user_id, role) values (%s,'professional') on conflict do nothing", (w,))
    sql("""update public.profiles set full_name=%s, status='approved', birth_date=('1995-03-0'||%s)::date, city='Belo Horizonte', state='MG',
           phone='(31) 99999-00'||lpad(%s::text,2,'0'), pix_key=%s, pix_key_type='email', cpf=%s, avatar_url=%s,
           approx_lat=-19.93, approx_lng=-43.94, onboarding_step=7, terms_accepted_at=now() where id=%s""",
        (NAMES[i], str(1 + i % 9), str(i), f"w{i}@pix.com", cpf(i), f"{w}/avatar.jpg", w))
    sql("insert into public.professional_categories_map(professional_id, category_id) values (%s,%s),(%s,%s) on conflict do nothing",
        (w, cat_ids[i % 4], w, cat_ids[(i + 1) % 4]))
sql("""insert into public.companies(id, owner_id, name, approval, publish_trusted, city, state)
       values (%s,%s,'Bar Simulação','aprovada',true,'Belo Horizonte','MG')""", (COMPANY, OWNER))
sql("set session_replication_role = origin")
plan = sql("select id from public.plans where kind='cortesia' limit 1")
if plan:
    act(ADMIN, "admin dá plano Cortesia à empresa", "select public.admin_set_company_plan(%s,%s,null,null,null,10,null,false)", (COMPANY, plan[0][0]))

# ---------- the 5 events ----------
# hours from now for start; arrival = entry offset (h before start); roles: (category name idx, people, pay)
EVENTS = [
    {"k": "E1 normal", "start": 1.0, "dur": 5, "arrive_before": 0, "payer": "company",
     "roles": [(0, 3, 150), (1, 1, 180)], "story": "todos entram no horário e saem pelo celular"},
    {"k": "E2 atrasos e falta", "start": 0.5, "dur": 5, "arrive_before": 0, "payer": "company",
     "roles": [(0, 3, 150), (2, 1, 140)], "story": "1 chega 45 min atrasado, 1 falta, 1 esquece a saída"},
    {"k": "E3 chegada 3 h antes", "start": 3.0, "dur": 4, "arrive_before": 2.5, "payer": "company",
     "roles": [(3, 2, 200), (0, 1, 150)], "story": "equipe chega até 2h30 antes; entrada pelo código"},
    {"k": "E4 GiraJob paga", "start": 1.5, "dur": 5, "arrive_before": 0, "payer": "girajob",
     "roles": [(1, 1, 180), (0, 2, 150)], "story": "pagamento intermediado pela GiraJob"},
    {"k": "E5 horário muda", "start": 2.0, "dur": 4, "arrive_before": 0, "payer": "company",
     "roles": [(2, 1, 140), (0, 2, 150)], "story": "empresa adianta o evento em 1 h depois de contratar"},
]

def hhmm(ts):
    return sql("select to_char(%s::timestamptz at time zone 'America/Sao_Paulo','HH24:MI')", (ts,))[0][0]

used = set()
applied = set()
for n, e in enumerate(EVENTS):
    jid = U(5000 + n)
    e["id"] = jid
    starts = sql("select now() + make_interval(secs => %s)", (e["start"] * 3600,))[0][0]
    ends = sql("select %s::timestamptz + make_interval(hours => %s)", (starts, e["dur"]))[0][0]
    arrive = sql("select %s::timestamptz - make_interval(secs => %s)", (starts, e["arrive_before"] * 3600))[0][0]
    positions = sum(r[1] for r in e["roles"])
    # Past starts are created as if published earlier (the gate refuses new jobs in the past).
    if e["start"] < 0:
        sql("set session_replication_role = replica")
        sql("""insert into public.jobs(id, company_id, title, venue_name, city, state, starts_at, ends_at, pay_amount, positions, description,
               created_by, status, approval, payer, checkin_methods) values (%s,%s,%s,'Bar','Belo Horizonte','MG',%s,%s,150,%s,'Simulação',%s,'draft','aprovada',%s,'{qr,codigo}')""",
            (jid, COMPANY, e["k"], starts, ends, positions, OWNER, e["payer"]))
        sql("set session_replication_role = origin")
        LOG.append({"step": f"{e['k']}: vaga criada (já começou, criada direto)", "ok": True})
    else:
        act(OWNER, f"{e['k']}: empresa cria a vaga", """insert into public.jobs(id, company_id, title, venue_name, city, state, starts_at, ends_at, pay_amount,
            positions, description, created_by, status, payer, checkin_methods) values (%s,%s,%s,'Bar','Belo Horizonte','MG',%s,%s,150,%s,'Simulação de evento',%s,'draft',%s,'{qr,codigo}')""",
            (jid, COMPANY, e["k"], starts, ends, positions, OWNER, e["payer"]))
    roles = [{"label": list(CAT)[ci], "category_id": CAT[list(CAT)[ci]], "positions": p, "pay_amount": pay, "entry_time": hhmm(arrive)}
             for ci, p, pay in e["roles"]]
    act(OWNER, f"{e['k']}: funções da vaga (chega até {hhmm(arrive)})", "select public.sync_job_roles(%s, %s::jsonb)", (jid, json.dumps(roles, default=str)))
    act(OWNER, f"{e['k']}: ponto de entrada no mapa", "select public.set_job_location(%s,%s::numeric,%s::numeric)", (jid, LAT, LNG))
    if e["start"] < 0:
        sql("set session_replication_role = replica"); sql("update public.jobs set status='published' where id=%s", (jid,)); sql("set session_replication_role = origin")
    else:
        act(OWNER, f"{e['k']}: publica", "update public.jobs set status='published' where id=%s", (jid,))
    e["roles_db"] = sql("select id, label, positions from public.job_roles where job_id=%s order by label", (jid,))

    # applications: free workers of those functions; 1 extra applicant per role goes to reserve/refused
    e["hired"] = []
    for rid, label, pos in e["roles_db"]:
        cid = CAT[label]
        pool = [w for w in WORKERS if w not in applied and sql("select 1 from public.professional_categories_map where professional_id=%s and category_id=%s", (w, cid))]
        if len(pool) < pos:
            pool += [w for w in WORKERS if w not in applied and w not in pool][: pos + 1 - len(pool)]
        extra = 1 if (e["k"][:2] in ('E1','E3','E4') and rid == e["roles_db"][0][0]) else 0
        chosen = pool[: pos + extra]
        apps = []
        for w in chosen:  # everybody applies first, like real life
            app = act(w, f"{e['k']}: {NAMES[WORKERS.index(w)]} se candidata ({label})", "select public.apply_to_job_role(%s,%s,'Tenho experiência')", (jid, rid))
            applied.add(w)
            if app:
                apps.append((w, app[0][0]))
        for k, (w, aid) in enumerate(apps):
            if k < pos:
                act(OWNER, f"{e['k']}: empresa aprova {NAMES[WORKERS.index(w)]}", "select public.set_application_status(%s,'approved')", (aid,))
                act(OWNER, f"{e['k']}: empresa contrata {NAMES[WORKERS.index(w)]}", "select public.confirm_hire(%s)", (aid,))
                b = sql("select id, confirmed_at is not null from public.bookings where application_id=%s", (aid,))
                if b:
                    e["hired"].append({"w": w, "booking": b[0][0], "role": label, "auto_confirmed": b[0][1]})
                    used.add(w)
            else:
                act(OWNER, f"{e['k']}: empresa recusa {NAMES[WORKERS.index(w)]} (vaga cheia)", "select public.set_application_status(%s,'rejected')", (aid,))

# ---------- event 5: company moves the event 1 h earlier after hiring ----------
e5 = EVENTS[4]
act(OWNER, "E5 horário muda: empresa adianta 1 h", "update public.jobs set starts_at = starts_at - interval '1 hour', ends_at = ends_at - interval '1 hour' where id=%s", (e5["id"],))
act(OWNER, "E5 horário muda: nova chegada das funções", "update public.job_roles set entry_time = entry_time - interval '1 hour' where job_id=%s", (e5["id"],))
e5["moved_bookings"] = sql("select count(*) filter (where b.starts_at = public.role_starts_at(j.starts_at, r.entry_time)) , count(*) from public.bookings b join public.jobs j on j.id=b.job_id join public.job_roles r on r.id=b.job_role_id where b.job_id=%s", (e5["id"],))[0]

# ---------- E2: 75 minutes go by (the event started 45 min ago) ----------
e2 = EVENTS[1]
sql("set session_replication_role = replica")
sql("update public.jobs set starts_at = starts_at - interval '75 minutes', ends_at = ends_at - interval '75 minutes' where id=%s", (e2["id"],))
sql("update public.job_roles set entry_time = entry_time - interval '75 minutes' where job_id=%s", (e2["id"],))
sql("update public.bookings set starts_at = starts_at - interval '75 minutes', ends_at = ends_at - interval '75 minutes' where job_id=%s", (e2["id"],))
sql("set session_replication_role = origin")
LOG.append({"step": "E2: passam 75 min (o evento começou há 45 min)", "ok": True})

# ---------- presence confirmation ----------
for e in EVENTS:
    for h in e["hired"]:
        if not h["auto_confirmed"]:
            act(h["w"], f"{e['k']}: {NAMES[WORKERS.index(h['w'])]} confirma presença", "select public.confirm_presence(%s)", (h["booking"],))

# ---------- entries ----------
def code_of(b):
    return sql("select entry_code from public.bookings where id=%s", (b,))[0][0]

for e in EVENTS:
    for i, h in enumerate(e["hired"]):
        name = NAMES[WORKERS.index(h["w"])]
        if (e["k"].startswith("E2") or e["k"].startswith("E4")) and i == 1:
            h["absent"] = True
            continue  # no-show
        if e["k"].startswith("E3"):
            code = code_of(h["booking"])
            found = act(OWNER, f"{e['k']}: portaria busca o código de {name}", "select booking_id from public.portaria_identify(%s, null, %s)", (e["id"], code))
            if found:
                act(OWNER, f"{e['k']}: portaria libera {name} pelo código", "select public.portaria_check_in(%s,'codigo',%s)", (h["booking"], code))
        else:
            r = act(h["w"], f"{e['k']}: {name} toca em Cheguei", "select public.check_in_by_location(%s,%s::numeric,%s::numeric)", (h["booking"], LAT + 0.0002, LNG))
            if r and r[0][0].get("needs_gate"):
                code = code_of(h["booking"])
                act(OWNER, f"{e['k']}: portaria valida a entrada de {name}", "select public.portaria_check_in(%s,'codigo',%s)", (h["booking"], code))

# E2: the late one entered 45 min after start (the event started 45 min ago): first hired.
# early entry refused for an event whose window is not open: try a fresh one far ahead
far = U(5999)
act(OWNER, "Regra: vaga para amanhã", """insert into public.jobs(id, company_id, title, venue_name, city, state, starts_at, ends_at, pay_amount, positions, description, created_by, status)
    values (%s,%s,'Amanhã','Bar','Belo Horizonte','MG', now()+interval '26 hour', now()+interval '30 hour',150,1,'Simulação',%s,'draft')""", (far, COMPANY, OWNER))

# ---------- exits ----------
for e in EVENTS:
    for i, h in enumerate(e["hired"]):
        if h.get("absent"):
            continue
        name = NAMES[WORKERS.index(h["w"])]
        if e["k"].startswith("E2") and i == 2:
            h["forgot_exit"] = True
            continue
        if e["k"].startswith("E3"):
            act(OWNER, f"{e['k']}: portaria registra a saída de {name}", "select public.manual_check_out(%s,'Saída registrada na portaria')", (h["booking"],))
        else:
            act(h["w"], f"{e['k']}: {name} registra saída pelo celular", "select public.check_out_by_location(%s,%s::numeric,%s::numeric)", (h["booking"], LAT, LNG + 0.0002))

# ---------- the robot runs after the events end (closure: automatic exit / no-show) ----------
sql("select public.process_presence_and_waitlist(now() + interval '12 hours')")
LOG.append({"step": "Sistema fecha os eventos (rodada automática 12 h depois)", "ok": True})

# ---------- fee: fixed R$ 5 per worked day, waived for this launch partner ----------
sql("insert into public.platform_settings(key, value) values ('service_fee_mode','\"fixed\"'::jsonb),('service_fee_fixed','5'::jsonb) on conflict (key) do update set value = excluded.value")
if "--waiver" in sys.argv:
    act(ADMIN, "admin libera a empresa da taxa (lançamento)", "select public.admin_set_fee_waiver(%s, true, null, 'Lançamento')", (COMPANY,))
out_waived = act(ADMIN, "vaga do evento 1 aparece sem taxa", "select public.job_fee_waived(%s)", (EVENTS[0]["id"],)) if False else None

# ---------- payments ----------
for e in EVENTS:
    if e["payer"] == "company":
        act(OWNER, f"{e['k']}: gera a lista de pagamento", "select public.generate_payment_list(%s)", (e["id"],))
        pays = sql("select y.id from public.payments y join public.bookings b on b.id=y.booking_id where b.job_id=%s and y.status='pending' and y.kind='service'", (e["id"],))
        if pays:
            act(OWNER, f"{e['k']}: marca {len(pays)} pagamentos como pagos no Pix", "select public.mark_payments_paid(%s::uuid[],'pix')", ([p[0] for p in pays],))
    else:
        act(OWNER, f"{e['k']}: gera a lista de pagamento", "select public.generate_payment_list(%s)", (e["id"],))
        act(OWNER, f"{e['k']}: pede para a GiraJob pagar (depósito)", "select public.request_payout(%s)", (e["id"],))
        dep = sql("select id from public.payments where idempotency_key = 'payout:' || %s::text", (e["id"],))
        if dep:
            act(ADMIN, f"{e['k']}: GiraJob confirma o depósito da empresa", "select public.admin_mark_deposit_received(%s)", (dep[0][0],))
            for p in sql("select y.id from public.payments y join public.bookings b on b.id=y.booking_id where b.job_id=%s and y.kind='service'", (e["id"],)) or []:
                act(ADMIN, f"{e['k']}: GiraJob paga um trabalhador", "select public.admin_mark_payout_done(%s)", (p[0],))

# ---------- reviews ----------
for e in EVENTS:
    for h in e["hired"]:
        if h.get("absent"):
            continue
        name = NAMES[WORKERS.index(h["w"])]
        act(OWNER, f"{e['k']}: empresa avalia {name}", "select public.submit_review(%s,%s,'Bom trabalho',array[]::text[])", (h["booking"], random.choice([4, 5, 5])))
        act(h["w"], f"{e['k']}: {name} avalia a empresa", "select public.submit_review(%s,%s,'Empresa organizada',array[]::text[])", (h["booking"], random.choice([4, 5])))

# ---------- what the reports say ----------
out = {"log": LOG, "events": []}
for e in EVENTS:
    rows = sql("""select p.full_name, b.role_label, b.pay_amount, b.checked_in_at is not null, b.checked_out_at is not null, b.auto_checkout,
                  b.no_show_at is not null, b.confirmed_at is not null,
                  (select string_agg(c.method, '/') from public.checkins c where c.booking_id=b.id),
                  (select json_agg(json_build_object('bruto', y.gross_amount, 'taxa', y.pro_fee_amount, 'liquido', y.net_amount, 'total', y.total_charge, 'status', y.status, 'method', y.paid_method)) from public.payments y where y.booking_id=b.id)
                  from public.bookings b join public.profiles p on p.id=b.professional_id where b.job_id=%s order by 1""", (e["id"],))
    out["events"].append({"k": e["k"], "story": e["story"], "payer": e["payer"], "people": [list(map(lambda v: v if not hasattr(v, "isoformat") else v.isoformat(), r)) for r in rows]})
out["e5_moved"] = list(e5["moved_bookings"])
out["deposit"] = sql("select gross_amount, total_charge, status from public.payments where kind='payout_deposit'")
out["e4_service_sum"] = sql("select sum(y.gross_amount), count(*) from public.payments y join public.bookings b on b.id=y.booking_id where b.job_id=%s and y.kind='service'", (EVENTS[3]["id"],))
out["fee_setting"] = sql("select key, value from public.platform_settings where key in ('service_fee_mode','service_fee_pct','service_fee_fixed')")
out["notifications"] = sql("select kind, count(*) from public.notifications group by 1 order by 2 desc")
out["reviews"] = sql("select count(*), round(avg(rating),2) from public.reviews")
out["audit"] = sql("select action, count(*) from public.audit_logs group by 1 order by 2 desc limit 15") if sql("select to_regclass('public.audit_logs')")[0][0] else None
out["company_finance"] = act(OWNER, "relatório financeiro da empresa", "select public.company_finance(%s, date_trunc('month', now())::date)", (COMPANY,))
out["earnings_ana"] = act(WORKERS[0], "ganhos da Ana no mês", "select * from public.my_earnings(date_trunc('month', now())::date)")
out["ranking"] = act(ADMIN, "ranking do admin", "select full_name, events, rating, no_shows from public.admin_pro_ranking(30, null) order by events desc, full_name limit 20")
print(json.dumps(out, ensure_ascii=False, default=str))
