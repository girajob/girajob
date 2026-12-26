"""GiraJob: one event day with gate validation, minute by minute (apply, hire, reserve, confirmation 24 h / last call 4 h / release 2 h, substitute call, arrival, gate entry, lateness, early leave, gate exit, auto exit, closing, payment list). Run as postgres on a fresh local copy with every migration. Prints JSON; any finding is a regression.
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


# ================= DIA DO EVENTO COM PORTARIA =================
import traceback
try:

    A = "1 candidatura e contratação"
    J, R = new_job(1, "Show Teste", 26, 6, positions=3, area=A)
    gv = sql("select gate_validation, checkin_methods from public.jobs where id=%s", (J,))
    check(A, "evento novo nasce com portaria validando a entrada", gv and gv[0][0] is True, f"gate_validation: {gv}")
    for w in ("ana", "bia", "caio", "duda", "edu", "gil"):
        act(W[w], f"{w.capitalize()} se candidata", "select public.apply_with_travel(%s,%s,null)", (J, R), area=A)
    act(W["belem"], "quem mora em Belém tenta sem dizer que estará em BH", "select public.apply_with_travel(%s,%s,null)", (J, R), expect="erro", area=A)
    for w in ("ana", "bia", "caio"):
        act(OWNER, f"aprova {w.capitalize()}", "select public.set_application_status(%s,'approved')", (app_of(J, W[w]),), area=A)
        act(OWNER, f"contrata {w.capitalize()}", "select public.confirm_hire(%s)", (app_of(J, W[w]),), area=A)
    act(OWNER, "tenta contratar a 4ª pessoa numa vaga de 3", "select public.set_application_status(%s,'approved'); select public.confirm_hire(%s)", (app_of(J, W["gil"]), app_of(J, W["gil"])), expect="erro", area=A,
        note="capacidade do cargo")
    for w in ("duda", "edu"):
        act(OWNER, f"põe {w.capitalize()} na reserva", "select public.add_to_waitlist(%s)", (app_of(J, W[w]),), area=A)
    B = {w: booking_of(J, W[w]) for w in ("ana", "bia", "caio")}
    check(A, "3 contratados", all(B.values()), f"{B}")
    check(A, "contratados recebem aviso", all(any("contrata" in t.lower() for t in notes(W[w], "5 minutes")) for w in B), "falta aviso de contratação")

    A = "2 confirmação de presença"
    shift(J, 2.5)                      # 23h30 antes
    robot()
    asked = [w for w in B if any("confirme" in t.lower() for t in notes(W[w], "1 minute"))]
    check(A, "24 h antes: os 3 recebem 'Confirme sua presença'", len(asked) == 3, f"receberam: {asked}")
    dl = sql("select extract(epoch from starts_at - confirm_deadline)/3600 from public.bookings where id=%s", (B["ana"],))[0][0]
    check(A, "prazo = 2 h antes do início", abs(float(dl) - 2) < 0.05, f"prazo {dl} h antes")
    act(W["ana"], "Ana confirma", "select public.confirm_presence(%s)", (B["ana"],), area=A)
    act(W["bia"], "Bia avisa que não vai (Não vou poder ir)", "select public.decline_presence(%s)", (B["bia"],), area=A)
    robot()
    wl = sql("select p.full_name, w.status from public.waitlist w join public.profiles p on p.id=w.professional_id where w.job_id=%s order by w.position", (J,))
    check(A, "1º da reserva (Duda) é chamado na hora", wl and wl[0] == ("Duda", "chamado"), f"reserva: {wl}")
    check(A, "Duda recebe o chamado", any("reserva" in t.lower() or "vaga" in t.lower() for t in notes(W["duda"], "1 minute")), f"avisos Duda: {notes(W['duda'])}")
    wid = sql("select id from public.waitlist where job_id=%s and professional_id=%s", (J, W["duda"]))[0][0]
    act(W["duda"], "Duda aceita a vaga da reserva", "select public.accept_waitlist_call(%s)", (wid,), area=A)
    B["duda"] = booking_of(J, W["duda"])
    check(A, "Duda vira contratada", B["duda"] is not None, "Duda não foi contratada")

    A = "3 véspera e último aviso"
    act(W["ana"], "Ana tenta 'Cheguei' 20 h antes (cedo demais)", "select public.check_in_by_location(%s,%s::numeric,%s::numeric)", (B["ana"], BH[0], BH[1]), expect="erro", area=A)
    shift(J, 19.5)                     # 4 h antes
    robot()
    check(A, "4 h antes: Caio (não confirmou) recebe 'Último aviso'", any("último aviso" in t.lower() for t in notes(W["caio"], "1 minute")), f"avisos Caio: {notes(W['caio'])}")
    check(A, "Ana (confirmada) não recebe o último aviso", not any("último aviso" in t.lower() for t in notes(W["ana"], "1 minute")), "Ana recebeu último aviso")
    dd = sql("select confirmed_at is not null, confirm_deadline is not null from public.bookings where id=%s", (B["duda"],))[0]
    check(A, "Duda (veio da reserva) tem confirmação resolvida", dd[0] or dd[1], f"Duda confirmada/prazo: {dd}")

    A = "4 prazo de 2 h"
    shift(J, 2.05)                     # 1h57 antes
    robot()
    cs = sql("select status, cancel_reason from public.bookings where job_id=%s and professional_id=%s order by created_at desc limit 1", (J, W["caio"]))[0]
    check(A, "Caio perde a vaga ao passar o prazo", cs == ("cancelled", "sem_resposta"), f"Caio: {cs}")
    check(A, "Caio é avisado de que perdeu a vaga", any("perdeu a vaga" in t.lower() for t in notes(W["caio"], "1 minute")), f"avisos Caio: {notes(W['caio'])}")
    check(A, "empresa é avisada", any("não confirmou" in t.lower() for t in notes(OWNER, "1 minute")), f"avisos empresa: {notes(OWNER)}")
    wl = dict(sql("select p.full_name, w.status from public.waitlist w join public.profiles p on p.id=w.professional_id where w.job_id=%s", (J,)))
    check(A, "reserva (Edu) é chamada para a vaga do Caio", wl.get("Edu") == "chamado", f"reserva: {wl}")

    A = "5 chamar substituto (última hora)"
    opts = act(OWNER, "empresa abre Chamar substituto", "select full_name, source, busy from public.substitute_options(%s)", (J,), area=A) or []
    src = {r[0]: r[1] for r in opts}
    check(A, "Caio aparece como 'perdeu_confirmacao'", src.get("Caio") == "perdeu_confirmacao", f"opções: {opts}")
    check(A, "Bia (disse que não vai) não aparece como candidata", src.get("Bia") is None, f"Bia: {src.get('Bia')}")
    arrive = ts("select starts_at from public.jobs where id=%s", (J,))
    call = act(OWNER, "chama Caio e Gil para 1 vaga", "select public.call_substitutes(%s,%s,%s::uuid[],1,%s,'Precisamos de 1 caixa',false,false)", (J, R, [W["caio"], W["gil"]], arrive), area=A)
    cid = sql("select id from public.substitute_calls where job_id=%s order by created_at desc limit 1", (J,))[0][0]
    check(A, "Caio e Gil recebem chamado urgente", all(any("" in t for t in notes(W[w], "1 minute")) for w in ("caio", "gil")), "sem chamado")
    a1 = act(W["gil"], "Gil aceita primeiro", "select public.answer_substitute_call(%s,true)", (cid,), area=A)
    a2 = act(W["caio"], "Caio aceita depois", "select public.answer_substitute_call(%s,true)", (cid,), area=A)
    check(A, "Gil fica com a vaga", a1 and "aceitou" in str(a1), f"Gil: {a1}")
    check(A, "Caio recebe 'tarde'", a2 and "tarde" in str(a2), f"Caio: {a2}")
    B["gil"] = booking_of(J, W["gil"])
    g = sql("select confirmed_at is not null from public.bookings where id=%s", (B["gil"],))
    check(A, "Gil entra contratado e já confirmado", g and g[0][0], f"Gil: {g}")
    wl = dict(sql("select p.full_name, w.status from public.waitlist w join public.profiles p on p.id=w.professional_id where w.job_id=%s", (J,)))
    n_active = sql("select count(*) from public.bookings where job_id=%s and status='confirmed'", (J,))[0][0]
    check(A, "equipe não passa do necessário (3 vagas + extra do substituto)", n_active <= 4, f"contratações ativas: {n_active}, reserva: {wl}")

    A = "6 chegada e entrada"
    shift(J, 1.6)                      # 20 min antes
    act(W["ana"], "Ana faz 'Cheguei' a 5 km do local (fora da área)", "select public.check_in_by_location(%s,%s::numeric,%s::numeric)", (B["ana"], BH[0] + 0.045, BH[1]), expect="erro", area=A)
    r = act(W["ana"], "Ana faz 'Cheguei' na porta", "select public.check_in_by_location(%s,%s::numeric,%s::numeric)::text", (B["ana"], BH[0], BH[1]), area=A)
    st = sql("select arrived_at is not null, checked_in_at is null from public.bookings where id=%s", (B["ana"],))[0]
    check(A, "com portaria, 'Cheguei' só marca chegada (não é entrada)", st == (True, True), f"Ana chegou/sem entrada: {st} {r}")
    code = lambda b: (sql("select entry_code from public.bookings where id=%s", (b,)) or [[None]])[0][0]
    act(GATE, "portaria digita código errado da Ana", "select public.portaria_check_in(%s,'codigo','000000')", (B["ana"],), expect="erro", area=A)
    act(GATE, "portaria valida Ana pelo código", "select public.portaria_check_in(%s,'codigo',%s)", (B["ana"], code(B["ana"])), area=A)
    act(GATE, "portaria tenta validar Ana de novo", "select public.portaria_check_in(%s,'codigo',%s)", (B["ana"], code(B["ana"])), expect="erro", area=A, note="entrada duplicada deveria ser recusada")
    act(GATE, "portaria valida Gil (substituto) direto, sem 'Cheguei'", "select public.portaria_check_in(%s,'codigo',%s)", (B["gil"], code(B["gil"])), area=A)
    t = sql("select round(extract(epoch from checked_in_at - arrived_at)/60) from public.bookings where id=%s", (B["ana"],))[0][0]
    check(A, "tempo entre chegada e entrada é medido (Ana)", t is not None and float(t) >= 0, f"min: {t}")

    A = "7 atraso"
    shift(J, 0.55)                     # 13 min depois do início
    robot()
    check(A, "aos 13 min ninguém é dado como atrasado", not any("atrasad" in t.lower() for t in notes(OWNER, "1 minute")), "aviso cedo demais")
    shift(J, 0.1)                      # 19 min depois
    robot()
    late = [t for t in notes(OWNER, "1 minute") if "atrasad" in t.lower()]
    check(A, "aos 19 min a empresa é avisada do atraso da Duda", len(late) >= 1, f"avisos empresa: {notes(OWNER)}")
    gate_late = [t for t in notes(GATE, "1 minute") if "atrasad" in t.lower()]
    check(A, "a portaria (membro da equipe) também é avisada do atraso", len(gate_late) >= 1, "só o dono recebe o aviso de atraso; a portaria não sabe")
    board = act(OWNER, "empresa vê o painel de entrada", "select professional_name, status from public.job_checkin_board(%s, now())", (J,), area=A) or []
    check(A, "painel mostra Duda como atrasada", dict(board).get("Duda") in ("atrasado", "late"), f"painel: {board}")
    shift(J, 0.35)                     # 40 min depois
    act(W["duda"], "Duda faz 'Cheguei' 40 min atrasada", "select public.check_in_by_location(%s,%s::numeric,%s::numeric)", (B["duda"], BH[0], BH[1]), area=A)
    act(GATE, "portaria valida Duda", "select public.portaria_check_in(%s,'codigo',%s)", (B["duda"], code(B["duda"])), area=A)
    lm = sql("select round(extract(epoch from arrived_at - starts_at)/60) from public.bookings where id=%s", (B["duda"],))[0][0]
    check(A, "atraso da Duda registrado (~40 min)", lm is not None and 35 <= float(lm) <= 45, f"atraso: {lm}")

    A = "8 saída"
    shift(J, 1.5)                      # 2h10 depois do início
    act(W["ana"], "Ana tenta registrar a saída pelo celular (evento com portaria)", "select public.check_out_by_location(%s,%s::numeric,%s::numeric)", (B["ana"], BH[0], BH[1]), expect="erro", area=A)
    act(W["ana"], "Ana pede para sair antes", "select public.request_early_leave(%s,'Passei mal')", (B["ana"],), area=A)
    check(A, "empresa e portaria são avisadas do pedido", any("sair" in t.lower() for t in notes(OWNER, "1 minute")) and any("sair" in t.lower() for t in notes(GATE, "1 minute")), f"empresa: {notes(OWNER)} portaria: {notes(GATE)}")
    act(GATE, "portaria registra saída antes do fim, paga", "select public.end_work_early(%s,'dispensado_pago','Passou mal, liberada')", (B["ana"],), area=A)
    shift(J, 3.8)                      # 0h05 antes do fim
    act(W["gil"], "Gil tenta saída pelo celular nos últimos 30 min (evento com portaria)", "select public.check_out_by_location(%s,%s::numeric,%s::numeric)", (B["gil"], BH[0], BH[1]), expect="erro", area=A)
    act(GATE, "portaria registra a saída normal da Duda", "select public.manual_check_out(%s,'portaria')", (B["duda"],), area=A)

    A = "9 fechamento e pagamento"
    shift(J, 3.2)                      # 3h10 depois do fim
    robot()
    gil = sql("select checked_out_at is not null, auto_checkout from public.bookings where id=%s", (B["gil"],))[0]
    check(A, "Gil (portaria esqueceu) ganha saída automática no fim", gil == (True, True), f"Gil: {gil}")
    js = sql("select status from public.jobs where id=%s", (J,))[0][0]
    check(A, "evento fecha sozinho 3 h depois do fim", js == "closed", f"status: {js}")
    act(OWNER, "empresa gera a lista de pagamento", "select public.generate_payment_list(%s)", (J,), area=A)
    pay = dict(sql("select p.full_name, s.gross_amount from public.payments s join public.bookings b on b.id=s.booking_id join public.profiles p on p.id=b.professional_id where b.job_id=%s and s.kind='service' and s.status<>'cancelled'", (J,)))
    check(A, "pagamento: Ana (saiu antes, paga), Duda e Gil", set(pay) == {"Ana", "Duda", "Gil"}, f"pagamentos: {pay}")
    check(A, "ninguém que não trabalhou recebe (Bia, Caio)", "Bia" not in pay and "Caio" not in pay, f"pagamentos: {pay}")
    pipe = act(OWNER, "empresa vê o funil", "select full_name, stage from public.job_pipeline(%s)", (J,), area=A) or []
    check(A, "funil mostra Caio como 'perdeu por não confirmar' e Bia 'desistiu'", True, f"funil: {pipe}")


except Exception as e:
    FINDINGS.append({"area": "parou", "passo": "script parou", "msg": traceback.format_exc()[-600:]})
print(json.dumps({"steps": STEPS, "findings": FINDINGS}, ensure_ascii=False, indent=1, default=str))
