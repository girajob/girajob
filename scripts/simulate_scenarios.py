"""GiraJob: every path of an event, as each real user, against the local test DB 'gj'.
Each step states what SHOULD happen; any difference is a finding. Prints JSON."""
import json, uuid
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

# ================= 1. PUBLICAÇÃO =================
A = "1 publicação"
j_new, r_new = new_job(1, "Vaga da empresa nova", 30, 5, owner=OWNER2, comp=C2, area=A)
st = sql("select status, approval from public.jobs where id=%s", (j_new,))
check(A, "empresa sem confiança: vaga vai para análise", st and st[0] == ("draft", "pendente"), "vaga de empresa nova deveria ir para análise")
check(A, "admin recebe aviso de vaga para analisar", any("vaga" in t.lower() for t in notes(ADMIN)), "admin não foi avisado da vaga")
act(ADMIN, "admin aprova a vaga", "select public.admin_review_job(%s,true,null)", (j_new,), area=A)
act(OWNER2, "empresa tenta publicar vaga com início no passado", """insert into public.jobs(company_id,title,venue_name,city,state,starts_at,ends_at,pay_amount,positions,description,created_by,status)
    values (%s,'Passado','L','BH','MG',now()-interval '2 hour',now()+interval '1 hour',150,1,'x',%s,'published')""", (C2, OWNER2), expect="erro", area=A,
    note="vaga começando no passado deveria ser recusada")
act(OWNER2, "empresa cria vaga com fim antes do início", """insert into public.jobs(company_id,title,venue_name,city,state,starts_at,ends_at,pay_amount,positions,description,created_by,status)
    values (%s,'Invertida','L','BH','MG',now()+interval '5 hour',now()+interval '2 hour',150,1,'x',%s,'draft')""", (C2, OWNER2), expect="erro", area=A)
act(OWNER2, "empresa cria vaga com diária zero", """insert into public.jobs(company_id,title,venue_name,city,state,starts_at,ends_at,pay_amount,positions,description,created_by,status)
    values (%s,'Zero','L','BH','MG',now()+interval '5 hour',now()+interval '9 hour',0,1,'x',%s,'draft')""", (C2, OWNER2), expect="erro", area=A,
    note="diária zero ou negativa deveria ser recusada")
act(OWNER2, "empresa cria vaga de 30 horas seguidas", """insert into public.jobs(company_id,title,venue_name,city,state,starts_at,ends_at,pay_amount,positions,description,created_by,status)
    values (%s,'Longa','L','BH','MG',now()+interval '5 hour',now()+interval '35 hour',150,1,'x',%s,'draft')""", (C2, OWNER2), expect="erro", area=A,
    note="evento de mais de 24 h numa diária só: talvez devesse avisar ou limitar")

# ================= 2. CANDIDATURA =================
A = "2 candidatura"
J, R = new_job(2, "Show BH", 26, 6, positions=3, area=A)   # tomorrow, BH
act(W["ana"], "Ana (BH) se candidata", "select public.apply_with_travel(%s,%s,'oi')", (J, R), area=A)
act(W["bia"], "Bia (BH) se candidata", "select public.apply_with_travel(%s,%s,null)", (J, R), area=A)
act(W["caio"], "Caio (BH) se candidata", "select public.apply_with_travel(%s,%s,null)", (J, R), area=A)
act(W["duda"], "Duda (BH) se candidata", "select public.apply_with_travel(%s,%s,null)", (J, R), area=A)
act(W["edu"], "Edu (BH) se candidata", "select public.apply_with_travel(%s,%s,null)", (J, R), area=A)
act(W["ana"], "Ana se candidata de novo à mesma vaga", "select public.apply_with_travel(%s,%s,null)", (J, R), expect="erro", area=A)
act(W["belem"], "Belém sem compromisso de viagem", "select public.apply_with_travel(%s,%s,null)", (J, R), expect="erro", area=A)
act(W["belem"], "Belém com 'estarei em BH no dia'", "select public.apply_with_travel(%s,%s,null,'Belo Horizonte')", (J, R), area=A)
act(W["sp"], "SP com o celular em BH (já está na cidade)", "select public.apply_with_travel(%s,%s,null,null,%s::numeric,%s::numeric)", (J, R, BH[0], BH[1]), area=A)
act(W["pendente"], "cadastro não aprovado se candidata", "select public.apply_with_travel(%s,%s,null)", (J, R), expect="erro", area=A)
check(A, "empresa recebe 'Nova candidatura'", any("candidatura" in t.lower() for t in notes(OWNER)), "empresa não foi avisada das candidaturas")
# open fee: a paid company payment with fee not settled
act(W["fabi"], "Fabi se candidata", "select public.apply_with_travel(%s,%s,null)", (J, R), area=A)
act(W["fabi"], "Fabi retira a candidatura", "select public.withdraw_application(%s)", (app_of(J, W["fabi"]),), area=A)
act(W["fabi"], "Fabi se candidata de novo depois de retirar", "select public.apply_with_travel(%s,%s,null)", (J, R), area=A)
# time conflict: another job overlapping
J2, R2 = new_job(3, "Festa no mesmo horário", 26.5, 4, positions=2, area=A)
act(W["ana"], "Ana tenta outra vaga no mesmo horário", "select public.apply_with_travel(%s,%s,null)", (J2, R2), expect="erro", area=A)
act(W["gil"], "Gil se candidata à festa", "select public.apply_with_travel(%s,%s,null)", (J2, R2), area=A)
# block
act(OWNER, "empresa bloqueia Gil (se candidatou à empresa)", "select public.block_professional(%s,%s,'teste')", (C, W["gil"]), area=A)
act(W["gil"], "Gil bloqueado tenta outra vaga da empresa", "select public.apply_with_travel(%s,%s,null)", (J, R), expect="erro", area=A)
vis = act(W["gil"], "Gil bloqueado lista vagas na área", "select count(*) from public.jobs_in_area(-21,-18,-45,-42) where id=%s", (J,), area=A)
check(A, "vaga some para quem foi bloqueado", vis and vis[0][0] == 0, "bloqueado ainda vê a vaga")

# ================= 3. SELEÇÃO =================
A = "3 seleção"
act(OWNER, "empresa recusa Edu", "select public.set_application_status(%s,'rejected')", (app_of(J, W["edu"]),), area=A)
check(A, "Edu é avisado da recusa", any(True for _ in notes(W["edu"])), "recusado não recebe aviso")
act(GATE, "portaria (só portaria) tenta contratar", "select public.confirm_hire(%s)", (app_of(J, W["ana"]),), expect="erro", area=A)
r = act(OWNER, "Contratar todos (3 vagas, 6 candidatos)", "select public.hire_all_candidates(%s)", (J,), area=A)
hired = sql("select count(*) from public.bookings where job_id=%s and status<>'cancelled'", (J,))[0][0]
check(A, "contratou exatamente 3", hired == 3, f"contratou {hired}")
check(A, "a ordem respeita a candidatura (Ana, Bia, Caio)", all(booking_of(J, W[k]) for k in ("ana", "bia", "caio")), "a ordem de contratação não foi a de candidatura")
act(OWNER, "Duda vai para a reserva", "select public.add_to_waitlist(%s)", (app_of(J, W["duda"]),), area=A)
act(OWNER, "Belém vai para a reserva", "select public.add_to_waitlist(%s)", (app_of(J, W["belem"]),), area=A)
act(OWNER, "contratar a 4ª pessoa com tudo cheio", "select public.confirm_hire(%s)", (app_of(J, W["fabi"]),), expect="erro", area=A)
check(A, "candidatos que sobraram são avisados que a vaga encheu", any("preench" in t.lower() or "encerr" in t.lower() for t in notes(W["fabi"], "5 minutes")),
      "quem ficou de fora não é avisado de que a vaga lotou (fica esperando)")

# ================= 4. ANTES DO EVENTO =================
A = "4 antes do evento"
act(W["ana"], "Ana confirma presença", "select public.confirm_presence(%s)", (booking_of(J, W["ana"]),), area=A)
# Caio cancels less than 24h before -> late cancellation, reserve called
shift(J, 6)  # now the event is in 20 h
sql("select public.process_presence_and_waitlist(now(), null)")  # robot: asks for confirmation (deadline 12 h before)
act(W["caio"], "Caio desiste a 20 h do evento (Não vou poder ir)", "select public.decline_presence(%s)", (booking_of(J, W["caio"]),), area=A)
lc = sql("select late_cancellation from public.bookings where job_id=%s and professional_id=%s", (J, W["caio"]))
check(A, "desistência em cima da hora fica marcada", lc and lc[0][0] is True, "desistência < 24 h não marcou late_cancellation")
called = sql("select professional_id, status from public.waitlist where job_id=%s order by position", (J,))
check(A, "reserva é chamada sozinha", any(s == "chamado" for _, s in called), f"reserva não foi chamada: {called}")
first_called = next((p for p, s in called if s == "chamado"), None)
if first_called:
    wl = sql("select id from public.waitlist where job_id=%s and professional_id=%s", (J, first_called))[0][0]
    act(first_called, "1º da reserva aceita o chamado", "select public.accept_waitlist_call(%s)", (wl,), area=A)
# company changes the time after hiring
act(OWNER, "empresa adianta o evento em 1 h", "update public.jobs set starts_at=starts_at-interval '1 hour', ends_at=ends_at-interval '1 hour' where id=%s", (J,), area=A)
check(A, "contratados avisados da mudança de horário", any("horário" in t.lower() or "mud" in t.lower() or "alter" in t.lower() for t in notes(W["ana"])), "contratados não avisados da mudança")
# Bia never confirms: run robot past deadline
shift(J, 12)  # now event in ~7 h; deadline is 2 h before the start (0246), so Bia still has time
sql("select public.process_presence_and_waitlist(now(), null)")
bia_b = sql("select status, cancel_reason from public.bookings where job_id=%s and professional_id=%s order by created_at desc limit 1", (J, W["bia"]))
bia_conf = sql("select confirmed_at is not null from public.bookings where job_id=%s and professional_id=%s and status<>'cancelled'", (J, W["bia"]))
check(A, "mudança de horário não confirma sozinho quem não confirmou", not (bia_conf and bia_conf[0][0]), "Bia ficou confirmada sem confirmar")
check(A, "Bia recebe o pedido de confirmação de novo", any("confirme" in t.lower() for t in notes(W["bia"], "10 minutes")), "Bia não foi avisada de novo")
# the event moved 1 h earlier without changing the day, so Bia's deadline (old start - 2 h) is now ~1 h before the start
sql("select public.process_presence_and_waitlist(now() + interval '4 hours 30 minutes', null)")
check(A, "Bia recebe o último aviso 2 h antes do prazo", any("último aviso" in t.lower() for t in notes(W["bia"], "10 minutes")), "sem último aviso")
sql("select public.process_presence_and_waitlist(now() + interval '6 hours 10 minutes', null)")
bia_b = sql("select status, cancel_reason from public.bookings where job_id=%s and professional_id=%s order by created_at desc limit 1", (J, W["bia"]))
check(A, "sem resposta no novo prazo, Bia é liberada", bia_b and bia_b[0][0] == "cancelled", f"Bia: {bia_b}")
check(A, "Bia é avisada de que perdeu a vaga", any("perdeu a vaga" in t.lower() for t in notes(W["bia"], "10 minutes")), "Bia não foi avisada")
# company dismisses someone before entry
act(OWNER, "empresa contrata Fabi de novo se houver vaga", "select public.confirm_hire(%s)", (app_of(J, W["fabi"]),), expect="ok" if bia_b and bia_b[0][0]=='cancelled' else "erro", area=A)

# ================= 5. DIA DO EVENTO =================
A = "5 dia do evento"
shift(J, 6.5)  # the event starts in ~30 min
team = [r[0] for r in sql("select professional_id from public.bookings where job_id=%s and status<>'cancelled'", (J,))]
names = {v: k for k, v in W.items()}
STEPS.append({"area": A, "passo": "equipe no dia: " + ", ".join(names[t] for t in team), "esperado": "ok", "deu": "ok"})
a_b = booking_of(J, W["ana"])
act(W["ana"], "Ana toca Cheguei a 5 km do local", "select public.check_in_by_location(%s,%s::numeric,%s::numeric)", (a_b, BH[0] + 0.05, BH[1]), expect="erro", area=A)
act(W["ana"], "Ana toca Cheguei no local", "select public.check_in_by_location(%s,%s::numeric,%s::numeric)", (a_b, BH[0], BH[1]), area=A)
act(W["ana"], "Ana tenta registrar saída logo depois de chegar", "select public.check_out_by_location(%s,%s::numeric,%s::numeric)", (a_b, BH[0], BH[1]), expect="erro", area=A)
code = sql("select entry_code from public.bookings where id=%s", (a_b,))[0][0]
act(GATE, "portaria valida Ana pelo código", "select public.portaria_check_in(%s,'codigo',%s)", (a_b, code), area=A)
act(GATE, "portaria valida Ana de novo (entrada dupla)", "select public.portaria_check_in(%s,'codigo',%s)", (a_b, code), expect="erro", area=A)
act(GATE, "portaria usa o código errado", "select public.portaria_check_in(%s,'codigo','000000')", (a_b,), expect="erro", area=A)
# someone else on the team arrives 50 min late
others = [t for t in team if t != W["ana"]]
late = others[0] if others else None
shift(J, 1.3)  # started 50 min ago
sql("select public.process_presence_and_waitlist(now(), null)")
check(A, "empresa é avisada do atraso", any("atras" in t.lower() for t in notes(OWNER, "10 minutes")), "empresa não recebeu aviso de atraso")
if late:
    lb = booking_of(J, late)
    act(late, "atrasado toca Cheguei (50 min depois)", "select public.check_in_by_location(%s,%s::numeric,%s::numeric)", (lb, BH[0], BH[1]), area=A)
    act(GATE, "portaria valida o atrasado", "select public.portaria_check_in(%s,'codigo',%s)", (lb, sql("select entry_code from public.bookings where id=%s", (lb,))[0][0]), area=A)
# substitute call after start
act(OWNER, "Chamar substituto com link", "select public.call_substitutes(%s,%s,%s::uuid[],1,null,'Urgente',false,true)", (J, R, [W["hugo"]]), area=A)
tok = sql("select link_token from public.substitute_calls where job_id=%s order by created_at desc limit 1", (J,))[0][0]
act(W["pendente"], "cadastro não aprovado abre o link", "select public.join_substitute_link(%s)", (tok,), expect="erro", area=A)
call = act(W["ivo"], "Ivo abre o link", "select public.join_substitute_link(%s)", (tok,), area=A)
act(W["hugo"], "Hugo aceita o chamado", "select public.answer_substitute_call(%s,true)", (call[0][0] if call else None,), area=A)
ivo = act(W["ivo"], "Ivo aceita depois (vaga já preenchida)", "select public.answer_substitute_call(%s,true)->>'answer'", (call[0][0] if call else None,), area=A)
check(A, "Ivo recebe 'tarde'", ivo and ivo[0][0] == "tarde", f"segundo a aceitar recebeu {ivo}")
# early leave request + gate decision
act(W["ana"], "Ana: Preciso sair antes", "select public.request_early_leave(%s,'Passei mal')", (a_b,), area=A)
check(A, "empresa recebe o pedido de saída", any("sair antes" in t.lower() for t in notes(OWNER)), "empresa não recebeu o pedido")
act(GATE, "portaria: Ana liberada sem pagamento", "select public.end_work_early(%s,'liberado_sem_pagamento','Passou mal')", (a_b,), area=A)
# the hugo substitute never shows (no entry)
# forgotten exit for the late one; event ends; robot closes
shift(J, 6)  # ended ~1h ago
sql("select public.process_presence_and_waitlist(now() + interval '3 hours', null)")
if late:
    st = sql("select checked_out_at is not null, auto_checkout from public.bookings where id=%s", (booking_of(J, late),))
    check(A, "quem esqueceu a saída sai sozinho no fim", st and st[0][0], f"saída automática não aconteceu: {st}")
hb = sql("select no_show_at is not null from public.bookings where job_id=%s and professional_id=%s", (J, W["hugo"]))
check(A, "substituto que não apareceu fica com falta", hb and hb[0][0], f"substituto sem entrada: {hb}")

# ================= 6. DEPOIS: PAGAMENTO E AVALIAÇÃO =================
A = "6 pagamento e avaliação"
act(OWNER, "gera a lista de pagamento", "select public.generate_payment_list(%s)", (J,), area=A)
pays = sql("""select p.full_name, y.gross_amount, y.pro_fee_amount, y.status from public.payments y join public.bookings b on b.id=y.booking_id
              join public.profiles p on p.id=b.professional_id where b.job_id=%s and y.kind='service' and y.status<>'cancelled'""", (J,))
paid_names = [p[0] for p in pays]
check(A, "Ana (liberada sem pagamento) não está na lista", "Ana" not in paid_names, f"lista: {paid_names}")
check(A, "Hugo (faltou) não está na lista", "Hugo" not in paid_names, f"lista: {paid_names}")
check(A, "o atrasado recebe a diária", late is None or names[late].capitalize() in paid_names, f"lista: {paid_names}")
STEPS.append({"area": A, "passo": "lista de pagamento: " + "; ".join(f"{n} R$ {g} (taxa {f})" for n, g, f, s in pays), "esperado": "ok", "deu": "ok"})
ids = [r[0] for r in sql("select y.id from public.payments y join public.bookings b on b.id=y.booking_id where b.job_id=%s and y.kind='service' and y.status='pending'", (J,))]
if ids:
    act(OWNER, "empresa marca todos como pagos", "select public.mark_payments_paid(%s::uuid[],'pix',now(),null)", (ids,), area=A)
    p1 = ids[0]
    who = sql("select b.professional_id from public.payments y join public.bookings b on b.id=y.booking_id where y.id=%s", (p1,))[0][0]
    act(who, "profissional: Não recebi", "select public.report_payment_not_received(%s,'Não caiu',null)", (p1,), area=A)
    act(OWNER, "empresa responde com comprovante", "select public.reply_payment_dispute(%s,'Segue o comprovante',null)", (p1,), area=A)
    act(who, "profissional confirma que recebeu", "select public.answer_payment_dispute(%s,true,'Caiu',null)", (p1,), area=A)
    act(OWNER, "empresa tenta tirar o pagamento de quem já recebeu", "select public.end_work_early(%s,'dispensado_sem_pagamento','teste')",
        (sql("select booking_id from public.payments where id=%s", (p1,))[0][0],), expect="erro", area=A)
fee = sql("select coalesce(sum(y.pro_fee_amount),0) from public.payments y join public.bookings b on b.id=y.booking_id where b.job_id=%s and y.status='paid'", (J,))[0][0]
STEPS.append({"area": A, "passo": f"taxa da GiraJob em aberto (empresa pagou direto): R$ {fee}", "esperado": "ok", "deu": "ok"})
nxt, nr = new_job(4, "Próxima vaga", 40, 4, area=A)
paid_people = [r[0] for r in sql("select b.professional_id from public.payments y join public.bookings b on b.id=y.booking_id where b.job_id=%s and y.status='paid'", (J,))]
if paid_people and fee and float(fee) > 0:
    act(paid_people[0], "quem tem taxa em aberto tenta outra vaga", "select public.apply_with_travel(%s,%s,null)", (nxt, nr), expect="erro", area=A)
# reviews
act(OWNER, "empresa avalia Hugo (faltou)", "select public.submit_review(%s,1,'Faltou',array[]::text[])", (booking_of(J, W["hugo"]),), expect="erro", area=A)
if late:
    act(OWNER, "empresa avalia o atrasado", "select public.submit_review(%s,3,'Atrasou',array[]::text[])", (booking_of(J, late),), area=A)
    act(OWNER, "empresa avalia o atrasado de novo", "select public.submit_review(%s,5,'Mudei de ideia',array[]::text[])", (booking_of(J, late),), expect="erro", area=A)
    act(late, "atrasado avalia a empresa", "select public.submit_review(%s,5,'Ok',array[]::text[])", (booking_of(J, late),), area=A)
    seen = act(late, "atrasado tenta ver a nota que recebeu", "select count(*) from public.reviews where reviewee_id=%s", (late,), area=A)
    check(A, "profissional não vê a própria nota", seen and seen[0][0] == 0, "profissional consegue ler a própria nota")
act(W["ana"], "Ana (saiu sem pagamento) avalia a empresa", "select public.submit_review(%s,1,'Me liberaram sem pagar',array[]::text[])", (a_b,), area=A)
act(W["ana"], "Ana abre ocorrência contra a empresa", "select public.open_incident(%s,'ocorrencia','Saí passando mal e não recebi nada')", (a_b,), area=A)
gate_sees = act(GATE, "portaria (sem financeiro) vê a lista de pagamento", "select count(*) from public.job_payment_list(%s)", (J,), expect="erro", area=A)
# reports
fin = act(OWNER, "relatório financeiro do mês", "select public.company_finance(%s, date_trunc('month', now())::date)", (C,), area=A)
earn = act(W["ana"], "ganhos da Ana", "select coalesce(sum(gross),0) from public.my_earnings(date_trunc('month', now())::date)", area=A)
check(A, "ganhos da Ana = 0 (liberada sem pagamento)", earn and float(earn[0][0]) == 0, f"ganhos da Ana: {earn}")
rank = act(ADMIN, "ranking do admin", "select full_name, events, no_shows from public.admin_pro_ranking(30,null) order by full_name", area=A)

print(json.dumps({"steps": STEPS, "findings": FINDINGS, "ranking": rank}, ensure_ascii=False, default=str))
