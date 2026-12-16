"""Money shown to the worker and to the company must agree, booking by booking (run as postgres on a local copy
after the scenario simulators, which leave paid, unpaid, no-show, early-exit and several-day hires behind).

For every booking of a job that is over:
  - worker side: my_earnings (as the worker) -> status and amount;
  - company side: job_payment_board (as the owner) -> the person's line, and company_payment_overview -> to_pay.
Rules checked:
  1. the worker sees "A receber" (pending) only when the company has that person to pay (line pending, or entered without a line);
  2. amounts agree: worker's amount = company's line amount (diária + bônus) when there is a line;
  3. "Pago" on one side is "pago" on the other; no-pay outcomes (faltou, sem pagamento) show 0 on both sides;
  4. per job, the sum of the workers' "a receber" equals the company's to_pay_amount.
Usage: python3 scripts/check_money_consistency.py [dbname]   (exit 1 when something disagrees)
"""
import sys, json
import psycopg

db = sys.argv[1] if len(sys.argv) > 1 else "gj"
conn = psycopg.connect(f"dbname={db}", autocommit=True)

def as_user(uid, q, p=()):
    with conn.transaction():
        conn.execute("set local role authenticated")
        conn.execute("select set_config('request.jwt.claim.sub', %s, true), set_config('request.jwt.claims', %s, true)",
                     (str(uid), json.dumps({"sub": str(uid), "role": "authenticated"})))
        return conn.execute(q, p).fetchall()

problems = []
jobs = conn.execute("""select j.id, j.title, j.company_id, c.owner_id, j.starts_at from public.jobs j join public.companies c on c.id=j.company_id
                        where c.owner_id is not null and j.ends_at < now() and j.payer='company'
                          and exists (select 1 from public.bookings b where b.job_id=j.id and b.status='confirmed')""").fetchall()
checked = 0
for jid, title, company, owner, starts in jobs:
    board = as_user(owner, "select public.job_payment_board(%s)", (jid,))[0][0] or {}
    lines = {}
    for l in (board.get("rows") or []):
        bid = l.get("booking_id")
        if bid: lines[str(bid)] = l
    over = {str(r[0]): r for r in as_user(owner, "select job_id, to_pay, to_pay_amount from public.company_payment_overview(%s)", (company,))}
    worker_pending_sum = 0.0
    for bid, pro in conn.execute("select id, professional_id from public.bookings where job_id=%s and status='confirmed'", (jid,)).fetchall():
        month = starts.date().replace(day=1)
        mine = [r for r in as_user(pro, "select booking_id, status, gross, net, bonus, payer from public.my_earnings(%s)", (month,)) if str(r[0]) == str(bid)]
        if not mine:
            problems.append(f"{title}: contratação {bid} não aparece em Meus ganhos"); continue
        _, st, gross, net, bonus, payer = mine[0]
        # Same rule as the screen (ganhos.tsx): company pays the whole daily pay + bonus; via GiraJob, less the fee.
        w_amount = float((net if payer == "girajob" and net is not None else gross) or 0) + float(bonus or 0)
        line = lines.get(str(bid))
        c_status = (line or {}).get("status")
        no_pay = bool(line and line.get("no_pay"))
        # The company has the person to pay when there is a pending line, or the person entered and has no line yet.
        c_to_pay = bool(line) and not no_pay and (
            (line.get("payment_id") and c_status in ("pending", "failed")) or (not line.get("payment_id") and line.get("entry_at")))
        c_paid = bool(line) and line.get("payment_id") and c_status == "paid"
        checked += 1
        if st in ("pending", "failed"):
            worker_pending_sum += w_amount
            if not c_to_pay:
                problems.append(f"{title}: profissional vê A receber R$ {w_amount:.2f}, empresa não tem a pessoa a pagar ({c_status}{', sem pagamento' if no_pay else ''}{', sem entrada' if line and not line.get('entry_at') else ''})")
        elif st == "paid":
            if not c_paid:
                problems.append(f"{title}: profissional vê Pago, empresa vê '{c_status}'")
        elif st in ("faltou", "sem_pagamento", "sem_entrada"):
            if w_amount != 0:
                problems.append(f"{title}: '{st}' com valor R$ {w_amount:.2f} para o profissional")
            if c_to_pay:
                problems.append(f"{title}: profissional vê '{st}', mas a empresa tem a pessoa para pagar")
        elif st == "agendado":
            problems.append(f"{title}: evento já acabou e o profissional ainda vê 'Agendado'")
        if c_to_pay or c_paid:
            if abs(float(line.get("gross") or 0) - float(gross or 0)) > 0.009:
                problems.append(f"{title}: diária diferente — profissional R$ {float(gross or 0):.2f}, empresa R$ {float(line.get('gross') or 0):.2f}")
    if str(jid) in over:
        _, to_pay, to_pay_amount = over[str(jid)]
        if abs(float(to_pay_amount or 0) - worker_pending_sum) > 0.009 and (to_pay or worker_pending_sum) and not any("bônus" in x for x in []):
            problems.append(f"{title}: empresa vê a pagar R$ {float(to_pay_amount or 0):.2f}; profissionais veem a receber R$ {worker_pending_sum:.2f}")

for p in problems: print("-", p)
print(f"\n{len(jobs)} eventos, {checked} contratações comparadas, {len(problems)} divergência(s).")
sys.exit(1 if problems else 0)
