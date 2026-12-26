"""GiraJob: saída na portaria e liberação do pagamento nos dois modos da empresa (0270): "No fim do evento" e "Só depois da saída". Entrada no horário e atrasada, check-in fora do horário, saída pelo QR e pelo código, saída sem leitura pelo gerente, login só de entrada tentando dar saída, saída antes do fim sem pagamento, falta, saída automática do fechamento e confirmação da saída. Roda como postgres numa cópia local com todas as migrações. Imprime JSON; qualquer achado é regressão."""
import json, uuid, traceback
import psycopg

conn = psycopg.connect("dbname=gj", autocommit=True)
STEPS, FINDINGS = [], []

def U(n): return str(uuid.UUID(int=n))
def _s(v): return str(v) if isinstance(v, uuid.UUID) else v
def _rows(rows): return [tuple(_s(x) for x in r) for r in rows]
def sql(q, p=None):
    with conn.cursor() as c:
        c.execute(q, p)
        try: return _rows(c.fetchall())
        except psycopg.ProgrammingError: return None
def raw(q, p=None):
    sql("set session_replication_role = replica"); r = sql(q, p); sql("set session_replication_role = origin"); return r

def act(who, label, q, p=None, expect="ok", area="", note=""):
    """expect: 'ok' (should pass) or 'erro' (should be refused)."""
    res, err = None, None
    try:
        with conn.transaction():
            with conn.cursor() as c:
                c.execute("set local role authenticated")
                c.execute("select set_config('request.jwt.claim.sub', %s, true)", (who,))
                c.execute(q, p)
                try: res = _rows(c.fetchall())
                except psycopg.ProgrammingError: res = None
    except psycopg.Error as e:
        err = (e.diag.message_primary or str(e)).strip()
    got = "erro" if err else "ok"
    STEPS.append({"area": area, "passo": label, "esperado": expect, "deu": got, "msg": err})
    if got != expect:
        FINDINGS.append({"area": area, "passo": label, "esperado": expect, "deu": got, "msg": err, "nota": note})
    return res

def check(area, label, cond, note):
    STEPS.append({"area": area, "passo": label, "esperado": "ok", "deu": "ok" if cond else "falhou"})
    if not cond: FINDINGS.append({"area": area, "passo": label, "esperado": "verdadeiro", "deu": "falso", "nota": note})

# ---------------- people ----------------
ADMIN, OWNER, GATE, OWNER2 = U(1), U(2), U(3), U(4)
C, C2 = U(100), U(101)
BH = (-19.932, -43.938); BELEM = (-1.456, -48.490); SP = (-23.55, -46.63)
W = {n: U(1000 + i) for i, n in enumerate(["ana", "bia", "caio", "duda", "edu", "fabi", "gil", "hugo", "ivo", "julia",
                                            "belem", "pendente", "taxa", "suspenso", "bloqueado", "menor", "sp"])}
for i, (k, v) in enumerate(W.items()):
    sql("insert into auth.users(id,email) values (%s,%s) on conflict do nothing", (v, f"{k}@x"))
for v in (ADMIN, OWNER, GATE, OWNER2):
    sql("insert into auth.users(id,email) values (%s,%s) on conflict do nothing", (v, f"{v[-4:]}@x"))
sql("insert into public.user_roles(user_id, role) values (%s,'admin'),(%s,'contractor'),(%s,'contractor') on conflict do nothing", (ADMIN, OWNER, OWNER2))
cat = sql("select id from public.professional_categories where active limit 1")
if not cat:
    sql("insert into public.professional_categories(name, slug, active) values ('Caixa','caixa',true)")
    cat = sql("select id from public.professional_categories where active limit 1")
CAT = cat[0][0]
raw("select 1")
sql("set session_replication_role = replica")
for k, v in W.items():
    lat, lng = {"belem": BELEM, "sp": SP}.get(k, BH)
    status = {"pendente": "pending_verification"}.get(k, "approved")
    sql("insert into public.user_roles(user_id, role) values (%s,'professional') on conflict do nothing", (v,))
    sql("""update public.profiles set full_name=%s, status=%s, birth_date='1995-01-01', city=%s, state=%s, approx_lat=%s, approx_lng=%s,
           pix_key=%s, pix_key_type='email', avatar_url=%s, phone='31999990000' where id=%s""",
        (k.capitalize(), status, "Belém" if k == "belem" else "São Paulo" if k == "sp" else "Belo Horizonte", "PA" if k == "belem" else "SP" if k == "sp" else "MG",
         lat, lng, f"{k}@pix", f"{v}/a.jpg", v))
    sql("insert into public.professional_categories_map(professional_id, category_id) values (%s,%s) on conflict do nothing", (v, CAT))
sql("insert into public.companies(id, owner_id, name, approval, publish_trusted, city, state) values (%s,%s,'Bar BH','aprovada',true,'Belo Horizonte','MG')", (C, OWNER))
sql("insert into public.companies(id, owner_id, name, approval, publish_trusted, city, state) values (%s,%s,'Bar Novo','aprovada',false,'Belo Horizonte','MG')", (C2, OWNER2))
sql("insert into public.company_members(company_id,user_id,name,perms,status,created_by) values (%s,%s,'Portaria João','{portaria,saida}','ativo',%s)", (C, GATE, OWNER))
sql("set session_replication_role = origin")
plan = sql("select id from public.plans where kind='cortesia' limit 1")
for comp in (C, C2):
    if plan: act(ADMIN, "admin dá Cortesia", "select public.admin_set_company_plan(%s,%s,null,null,null,10,null,false)", (comp, plan[0][0]), area="setup")

# suspended / open fee / blocked
act(OWNER, "empresa bloqueia 'bloqueado' (precisa ter se candidatado antes)", "select public.block_professional(%s,%s,'teste')", (C, W["bloqueado"]), expect="erro", area="setup",
    note="bloquear exige candidatura prévia: ok")

def hhmm(ts): return sql("select to_char(%s::timestamptz at time zone 'America/Sao_Paulo','HH24:MI')", (ts,))[0][0]

def new_job(n, title, start_h, dur_h, positions=3, owner=OWNER, comp=C, where=BH, city="Belo Horizonte", state="MG", publish=True, area="publicação", payer="company"):
    jid = U(5000 + n)
    starts = sql("select now() + make_interval(secs => %s)", (start_h * 3600,))[0][0]
    ends = sql("select %s::timestamptz + make_interval(hours => %s)", (starts, dur_h))[0][0]
    act(owner, f"{title}: empresa cria", """insert into public.jobs(id, company_id, title, venue_name, city, state, starts_at, ends_at, pay_amount, positions,
        description, created_by, status, checkin_methods, payer) values (%s,%s,%s,'Local',%s,%s,%s,%s,150,%s,'Teste de cenário',%s,'draft','{qr,codigo}',%s)""",
        (jid, comp, title, city, state, starts, ends, positions, owner, payer), area=area)
    roles = [{"label": "Caixa", "category_id": CAT, "positions": positions, "pay_amount": 150, "entry_time": hhmm(starts)}]
    act(owner, f"{title}: função", "select public.sync_job_roles(%s, %s::jsonb)", (jid, json.dumps(roles)), area=area)
    act(owner, f"{title}: local no mapa", "select public.set_job_location(%s,%s::numeric,%s::numeric)", (jid, where[0], where[1]), area=area)
    if publish:
        act(owner, f"{title}: publica", "update public.jobs set status='published' where id=%s", (jid,), area=area)
    role = sql("select id from public.job_roles where job_id=%s", (jid,))
    return jid, (role[0][0] if role else None)

def shift(jid, hours):
    """Move the event 'hours' into the past (time passes)."""
    raw("update public.jobs set starts_at=starts_at-make_interval(secs=>%s), ends_at=ends_at-make_interval(secs=>%s) where id=%s", (hours*3600, hours*3600, jid))
    raw("update public.job_roles set entry_time=entry_time-make_interval(secs=>%s) where job_id=%s", (hours*3600, jid))
    raw("update public.bookings set starts_at=starts_at-make_interval(secs=>%s), ends_at=ends_at-make_interval(secs=>%s), confirm_deadline=confirm_deadline-make_interval(secs=>%s), created_at=created_at-make_interval(secs=>%s) where job_id=%s", (hours*3600, hours*3600, hours*3600, hours*3600, jid))

def app_of(jid, w): r = sql("select id from public.applications where job_id=%s and professional_id=%s and status<>'withdrawn'", (jid, w)); return r[0][0] if r else None
def booking_of(jid, w): r = sql("select id from public.bookings where job_id=%s and professional_id=%s and status<>'cancelled'", (jid, w)); return r[0][0] if r else None
def notes(who, since="1 minute"): return [r[0] for r in sql("select title from public.notifications where user_id=%s and created_at > now() - %s::interval order by created_at", (who, since))]

def ts(q, p=None): return sql(q, p)[0][0]
def shift_days(jid, hours):
    """Time passes for a several-day event: everything (days included) moves 'hours' into the past."""
    s = hours * 3600
    raw("update public.jobs set starts_at=starts_at-make_interval(secs=>%s), ends_at=ends_at-make_interval(secs=>%s) where id=%s", (s, s, jid))
    raw("update public.job_days set starts_at=starts_at-make_interval(secs=>%s), ends_at=ends_at-make_interval(secs=>%s) where job_id=%s", (s, s, jid))
    raw("update public.job_roles set entry_time=entry_time-make_interval(secs=>%s) where job_id=%s", (s, jid))
    raw("""update public.bookings set starts_at=starts_at-make_interval(secs=>%s), ends_at=ends_at-make_interval(secs=>%s),
           day_ends_at=day_ends_at-make_interval(secs=>%s), confirm_deadline=confirm_deadline-make_interval(secs=>%s),
           created_at=created_at-make_interval(secs=>%s) where job_id=%s""", (s, s, s, s, s, jid))
    raw("""update public.booking_days set starts_at=starts_at-make_interval(secs=>%s), ends_at=ends_at-make_interval(secs=>%s),
           arrived_at=arrived_at-make_interval(secs=>%s), checked_in_at=checked_in_at-make_interval(secs=>%s), checked_out_at=checked_out_at-make_interval(secs=>%s)
           where booking_id in (select id from public.bookings where job_id=%s)""", (s, s, s, s, s, jid))
    # what already happened moves with the clock too
    raw("""update public.bookings set checked_in_at=checked_in_at-make_interval(secs=>%s), arrived_at=arrived_at-make_interval(secs=>%s),
           checked_out_at=checked_out_at-make_interval(secs=>%s), confirmed_at=confirmed_at-make_interval(secs=>%s) where job_id=%s""", (s, s, s, s, jid))
    raw("update public.checkins set at=at-make_interval(secs=>%s) where booking_id in (select id from public.bookings where job_id=%s)", (s, jid))
def robot(): sql("select public.process_presence_and_waitlist(now(), null)")

CAT2 = sql("insert into public.professional_categories(name, slug, active) values ('Garçom','garcom',true) on conflict do nothing returning id")
CAT2 = (CAT2 or sql("select id from public.professional_categories where slug='garcom'"))[0][0]
CAT3 = sql("insert into public.professional_categories(name, slug, active) values ('Segurança','seguranca',true) on conflict do nothing returning id")
CAT3 = (CAT3 or sql("select id from public.professional_categories where slug='seguranca'"))[0][0]
raw("insert into public.professional_categories_map(professional_id, category_id) select id, c from public.profiles, unnest(array[%s::uuid,%s::uuid]) c where id = any(%s::uuid[]) on conflict do nothing",
    (CAT2, CAT3, list(W.values())))


GIN, GOUT, MGR, GIN2, GOUT2, MGR2 = U(11), U(12), U(13), U(14), U(15), U(16)
for v in (GIN, GOUT, MGR, GIN2, GOUT2, MGR2):
    sql("insert into auth.users(id,email) values (%s,%s) on conflict do nothing", (v, f"{v[-4:]}@x"))
raw("update public.companies set publish_trusted=true where id=%s", (C2,))
for comp, owner, (gin, gout, mgr) in ((C, OWNER, (GIN, GOUT, MGR)), (C2, OWNER2, (GIN2, GOUT2, MGR2))):
    raw("""insert into public.company_members(company_id,user_id,name,perms,status,created_by) values
           (%s,%s,'Só entrada','{portaria}','ativo',%s), (%s,%s,'Só saída','{saida}','ativo',%s),
           (%s,%s,'Gerente','{portaria,saida,listas,vagas,ocorrencias}','ativo',%s)""",
        (comp, gin, owner, comp, gout, owner, comp, mgr, owner))
act(OWNER2, "empresa 2 liga 'Só depois da saída registrada'", "select public.set_company_pay_requires_exit(%s,true)", (C2,), area="setup")
act(MGR2, "gerente tenta mudar a regra de pagamento (só o dono pode)", "select public.set_company_pay_requires_exit(%s,false)", (C2,), expect="erro", area="setup")
rule = sql("select id, pay_requires_exit from public.companies where id in (%s,%s) order by id", (C, C2))
check("setup", "empresa 1 = fim do evento; empresa 2 = só depois da saída", dict(rule) == {C: False, C2: True}, f"regras: {rule}")

PEOPLE = ("ana", "bia", "caio", "duda", "edu", "fabi")
def paid_names(jid):
    return sorted(r[0] for r in sql("""select p.full_name from public.payments s join public.bookings b on b.id=s.booking_id
        join public.profiles p on p.id=b.professional_id where b.job_id=%s and s.kind='service' and s.status<>'cancelled'""", (jid,)))
def board_rows(owner, jid):
    r = act(owner, "empresa abre Pagamentos do evento", "select public.job_payment_board(%s)::text", (jid,), area=A) or [[None]]
    return {x["name"]: x for x in json.loads(r[0][0] or '{"rows": []}')["rows"]}

def run(mode, n, comp, owner, gin, gout, mgr, start_h):
    global A
    tag = f"[{mode}] "
    A = tag + "1 contratação"
    J, R = new_job(n, f"Teste {mode}", start_h, 6, positions=6, owner=owner, comp=comp, area=A)
    for w in PEOPLE:
        act(W[w], f"{tag}{w.capitalize()} se candidata", "select public.apply_with_travel(%s,%s,null)", (J, R), area=A)
        act(owner, f"{tag}aprova {w.capitalize()}", "select public.set_application_status(%s,'approved')", (app_of(J, W[w]),), area=A)
        act(owner, f"{tag}contrata {w.capitalize()}", "select public.confirm_hire(%s)", (app_of(J, W[w]),), area=A)
    B = {w: booking_of(J, W[w]) for w in PEOPLE}
    check(A, tag + "6 contratados", all(B.values()), f"{B}")
    for w in PEOPLE:
        act(W[w], f"{tag}{w.capitalize()} confirma presença", "select public.confirm_presence(%s)", (B[w],), area=A)
    code = lambda b: (sql("select entry_code from public.bookings where id=%s", (b,)) or [[None]])[0][0]

    A = tag + "2 entrada"
    act(gin, tag + "portaria tenta dar entrada 24 h antes (fora do horário)", "select public.portaria_check_in(%s,'codigo',%s)", (B["ana"], code(B["ana"])), expect="erro", area=A,
        note="entrada muito antes do evento deveria ser recusada")
    act(W["ana"], tag + "Ana tenta 'Cheguei' 24 h antes", "select public.check_in_by_location(%s,%s::numeric,%s::numeric)", (B["ana"], BH[0], BH[1]), expect="erro", area=A)
    shift(J, start_h - 0.3)            # 18 min antes do início
    for w in ("ana", "caio", "edu", "fabi"):
        act(gin, f"{tag}entrada no horário: {w.capitalize()} (login só de entrada, pelo código)", "select public.portaria_check_in(%s,'codigo',%s)", (B[w], code(B[w])), area=A)
    act(gout, tag + "login só de saída tenta dar entrada", "select public.portaria_check_in(%s,'codigo',%s)", (B["bia"], code(B["bia"])), expect="erro", area=A,
        note="'Só saída' não deveria registrar entrada")
    act(gout, tag + "login só de saída vê a lista da portaria", "select count(*) from public.portaria_board(%s)", (J,), area=A)
    ok_ana = sql("select checked_in_at <= starts_at from public.bookings where id=%s", (B["ana"],))[0][0]
    check(A, tag + "Ana entrou antes do horário (sem atraso)", ok_ana, "Ana aparece atrasada")
    shift(J, 0.95)                     # 39 min depois do início
    robot()
    act(gin, tag + "entrada atrasada: Bia (39 min)", "select public.portaria_check_in(%s,'codigo',%s)", (B["bia"], code(B["bia"])), area=A)
    lm = sql("select round(extract(epoch from checked_in_at - starts_at)/60) from public.bookings where id=%s", (B["bia"],))[0][0]
    check(A, tag + "atraso da Bia registrado (~39 min)", lm is not None and 35 <= float(lm) <= 45, f"atraso: {lm}")

    A = tag + "3 saída"
    shift(J, 1.0)                      # 1h39 depois do início
    act(gin, tag + "login só de entrada tenta saída antes do fim (Edu)", "select public.end_work_early(%s,'liberado_sem_pagamento','teste')", (B["edu"],), expect="erro", area=A)
    act(mgr, tag + "gerente: Edu sai antes do fim sem pagamento", "select public.end_work_early(%s,'liberado_sem_pagamento','Pediu para ir embora')", (B["edu"],), area=A)
    act(owner, tag + "empresa gera a lista durante o evento", "select public.generate_payment_list(%s)", (J,), area=A)
    check(A, tag + "durante o evento ninguém entra no pagamento (ninguém com saída paga)", paid_names(J) == [], f"pagamentos: {paid_names(J)}")
    shift(J, 4.0)                      # 0h21 antes do fim
    act(gin, tag + "login só de entrada tenta saída pelo QR (Ana)", "select public.portaria_check_out(%s,'qr')", (B["ana"],), expect="erro", area=A)
    act(gout, tag + "saída pelo QR: Ana (login só de saída)", "select public.portaria_check_out(%s,'qr')", (B["ana"],), area=A)
    act(gout, tag + "saída repetida da Ana é recusada", "select public.portaria_check_out(%s,'qr')", (B["ana"],), expect="erro", area=A)
    act(gout, tag + "saída pelo código: Fabi", "select public.portaria_check_out(%s,'codigo')", (B["fabi"],), area=A)
    act(gout, tag + "saída de quem não entrou (Duda) é recusada", "select public.portaria_check_out(%s,'qr')", (B["duda"],), expect="erro", area=A)
    act(mgr, tag + "gerente: saída sem leitura da Bia, com motivo", "select public.manual_check_out(%s,'Saída sem leitura: celular descarregado')", (B["bia"],), area=A)
    act(owner, tag + "empresa gera a lista com o evento quase no fim", "select public.generate_payment_list(%s)", (J,), area=A)
    check(A, tag + "quem tem saída já entra no pagamento (Ana, Bia, Fabi)", paid_names(J) == ["Ana", "Bia", "Fabi"], f"pagamentos: {paid_names(J)}")
    act(owner, tag + "pagar o Caio na mão antes do fim (ainda dentro)", "select public.payment_for_booking(%s)", (B["caio"],), expect="erro", area=A)
    return J, B

try:
    # ===== empresa 1: pagamento no fim do evento =====
    J1, B1 = run("fim do evento", 21, C, OWNER, GIN, GOUT, MGR, 26)
    A = "[fim do evento] 4 depois do fim"
    shift(J1, 0.6)                     # 15 min depois do fim
    act(OWNER, "[fim do evento] gera a lista depois do fim", "select public.generate_payment_list(%s)", (J1,), area=A)
    check(A, "[fim do evento] Caio (sem saída) entra no pagamento no fim do evento", paid_names(J1) == ["Ana", "Bia", "Caio", "Fabi"], f"pagamentos: {paid_names(J1)}")
    shift(J1, 3.0); robot()
    rows = board_rows(OWNER, J1)
    check(A, "[fim do evento] Duda (falta) e Edu (sem pagamento) fora do pagamento", "Duda" not in paid_names(J1) and "Edu" not in paid_names(J1), f"pagamentos: {paid_names(J1)}")
    check(A, "[fim do evento] ninguém aparece 'aguardando saída'", not any(r.get("exit_pending") for r in rows.values()), f"exit_pending: {[(k, v.get('exit_pending')) for k, v in rows.items()]}")
    dn = sql("select no_show_at is not null from public.bookings where id=%s", (B1["duda"],))[0][0]
    check(A, "[fim do evento] Duda fica com falta", dn, "Duda sem falta")
    g = dict(sql("select p.full_name, s.gross_amount::text from public.payments s join public.bookings b on b.id=s.booking_id join public.profiles p on p.id=b.professional_id where b.job_id=%s and s.kind='service'", (J1,)))
    check(A, "[fim do evento] valores de R$ 150", set(g.values()) <= {"150.00"}, f"valores: {g}")

    # ===== empresa 2: só depois da saída =====
    J2, B2 = run("só depois da saída", 22, C2, OWNER2, GIN2, GOUT2, MGR2, 60)
    A = "[só depois da saída] 4 depois do fim"
    shift(J2, 0.6)
    act(OWNER2, "[só depois da saída] gera a lista depois do fim", "select public.generate_payment_list(%s)", (J2,), area=A)
    check(A, "[só depois da saída] Caio (sem saída) NÃO entra no pagamento", paid_names(J2) == ["Ana", "Bia", "Fabi"], f"pagamentos: {paid_names(J2)}")
    act(OWNER2, "[só depois da saída] pagar o Caio na mão sem saída", "select public.payment_for_booking(%s)", (B2["caio"],), expect="erro", area=A)
    shift(J2, 3.0); robot()
    au = sql("select checked_out_at is not null, auto_checkout from public.bookings where id=%s", (B2["caio"],))[0]
    check(A, "[só depois da saída] fechamento põe saída automática no Caio", au == (True, True), f"Caio: {au}")
    act(OWNER2, "[só depois da saída] gera a lista depois do fechamento", "select public.generate_payment_list(%s)", (J2,), area=A)
    check(A, "[só depois da saída] saída automática não libera o pagamento", "Caio" not in paid_names(J2), f"pagamentos: {paid_names(J2)}")
    rows = board_rows(OWNER2, J2)
    cr = rows.get("Caio", {})
    check(A, "[só depois da saída] Pagamentos mostra Caio aguardando saída automática", cr.get("exit_pending") is True and cr.get("auto_exit") is True, f"Caio: {cr}")
    check(A, "[só depois da saída] só o Caio aguarda saída", [k for k, v in rows.items() if v.get("exit_pending")] == ["Caio"], f"{[(k, v.get('exit_pending')) for k, v in rows.items()]}")
    pre = act(W["caio"], "[só depois da saída] Caio vê os ganhos antes da confirmação", "select public.my_earnings(date_trunc('month', now())::date)::text", area=A)
    STEPS.append({"area": A, "passo": "ganhos do Caio antes da confirmação (informativo)", "deu": (pre or [[None]])[0][0]})
    ov = act(OWNER2, "[só depois da saída] empresa vê o resumo de pagamentos", "select to_pay, to_pay_amount::text from public.company_payment_overview(%s) where job_id=%s", (C2, J2), area=A)
    STEPS.append({"area": A, "passo": "resumo da empresa antes da confirmação (informativo)", "deu": ov})
    act(GIN2, "[só depois da saída] login só de entrada tenta confirmar a saída do Caio", "select public.confirm_exit(%s)", (B2["caio"],), expect="erro", area=A)
    act(MGR2, "[só depois da saída] gerente confirma a saída do Caio", "select public.confirm_exit(%s,'Saiu no fim, conferido')", (B2["caio"],), area=A)
    act(OWNER2, "[só depois da saída] gera a lista de novo", "select public.generate_payment_list(%s)", (J2,), area=A)
    check(A, "[só depois da saída] depois da confirmação, Caio entra no pagamento", paid_names(J2) == ["Ana", "Bia", "Caio", "Fabi"], f"pagamentos: {paid_names(J2)}")
    check(A, "[só depois da saída] Duda e Edu fora", "Duda" not in paid_names(J2) and "Edu" not in paid_names(J2), f"pagamentos: {paid_names(J2)}")
    hist = sql("select reason from public.checkins where booking_id=%s and kind='saida' order by at", (B2["bia"],))
    check(A, "[só depois da saída] saída da Bia fica registrada como 'sem leitura' com motivo", hist and "sem leitura" in (hist[-1][0] or "").lower(), f"registro: {hist}")
    qr = sql("select reason from public.checkins where booking_id=%s and kind='saida' order by at", (B2["ana"],))
    check(A, "[só depois da saída] saída da Ana fica registrada como 'pela portaria · QR Code'", qr and "qr" in (qr[-1][0] or "").lower(), f"registro: {qr}")
    me = act(W["caio"], "[só depois da saída] Caio vê os próprios ganhos", "select public.my_earnings(date_trunc('month', now())::date)::text", area=A)
    check(A, "[só depois da saída] ganhos do Caio mostram a diária depois da confirmação", me and "150" in (me[0][0] or ""), f"ganhos: {(me or [[None]])[0][0]}")
    me2 = act(W["edu"], "[só depois da saída] Edu (saiu sem pagamento) vê os ganhos", "select public.my_earnings(date_trunc('month', now())::date)::text", area=A)
    STEPS.append({"area": A, "passo": "ganhos do Edu (informativo)", "deu": (me2 or [[None]])[0][0]})
except Exception:
    FINDINGS.append({"area": "parou", "passo": "script parou", "msg": traceback.format_exc()[-900:]})
print(json.dumps({"steps": STEPS, "findings": FINDINGS}, ensure_ascii=False, indent=1, default=str))
