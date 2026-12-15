"""Static checks between the app and the database (run as postgres against a local copy with every migration):

1. read-only: a STABLE/IMMUTABLE function the app can call must not write, directly or through what it calls,
   because PostgREST runs those in a read-only transaction ("cannot execute INSERT in a read-only transaction").
2. rpc names/args: every supabase.rpc("name", { args }) in src/ must exist with those argument names.
3. grants: every function the app calls must be executable by authenticated (or anon, for public pages).

Usage: python3 scripts/check_db_contract.py [dbname]   (exit 1 when something is wrong)
"""
import os, re, sys, glob
import psycopg

db = sys.argv[1] if len(sys.argv) > 1 else "gj"
conn = psycopg.connect(f"dbname={db}")
rows = conn.execute("""
  select p.proname, p.provolatile, p.prosrc, coalesce(p.proargnames, '{}'), p.pronargs, p.pronargdefaults,
         has_function_privilege('authenticated', p.oid, 'execute'), has_function_privilege('anon', p.oid, 'execute'),
         p.prokind
    from pg_proc p where p.pronamespace = 'public'::regnamespace""").fetchall()
funcs = {}
for name, vol, src, argnames, nargs, ndef, auth, anon, kind in rows:
    funcs.setdefault(name, []).append(dict(vol=vol, src=src or "", args=[a for a in argnames[:nargs]], nargs=nargs, ndef=ndef, auth=auth, anon=anon, kind=kind))

WRITE = re.compile(r"\b(insert\s+into|update\s+public\.|update\s+\w+\s+set|delete\s+from|perform\s+public\.(notify|write_audit|notify_admins))\b", re.I)
CALL = re.compile(r"\b(?:public\.)?([a-z_][a-z0-9_]*)\s*\(", re.I)
names = set(funcs)

def writes_direct(name):
    return any(WRITE.search(f["src"]) for f in funcs[name])

memo = {}
def writes(name, seen=()):
    if name in memo: return memo[name]
    if name in seen: return False
    res = writes_direct(name)
    if not res:
        for f in funcs[name]:
            for callee in set(m.group(1).lower() for m in CALL.finditer(f["src"])):
                if callee in names and callee != name and writes(callee, seen + (name,)):
                    res = callee; break
            if res: break
    memo[name] = res
    return res

problems = []
# 1. read-only functions that write
for name, fs in funcs.items():
    for f in fs:
        if f["vol"] in ("s", "i") and (f["auth"] or f["anon"]) and f["kind"] == "f":
            w = writes(name)
            if w:
                problems.append(f"[somente leitura] {name} é STABLE mas grava" + (f" (via {w})" if isinstance(w, str) else ""))

# 2 + 3. rpc calls in the app
src_files = [p for p in glob.glob("src/**/*.ts*", recursive=True) if ".test." not in p and "integrations/supabase/types" not in p]
RPC = re.compile(r"""\brpc\(\s*["']([a-z_0-9]+)["']\s*(?:,\s*\{([^}]*)\})?""", re.S)
seen_calls = {}
for path in src_files:
    text = open(path, encoding="utf-8").read()
    for m in RPC.finditer(text):
        fn, body = m.group(1), m.group(2)
        server = path.endswith((".server.ts", ".functions.ts")) or "/routes/api/" in path
        if body is not None and ("..." in body or "{" in body):
            body = None  # built with spreads or nested objects: TypeScript checks these, not this script
        keys = set(re.findall(r"(_[a-z0-9_]+)\s*:", body or "")) | set(re.findall(r"[{,]\s*(_[a-z0-9_]+)\s*(?=[,}])", "{" + (body or "") + "}"))
        seen_calls.setdefault(fn, []).append((path, keys if body is not None else None, server))
public_pages = ("src/routes/vaga.", "src/routes/chamado.", "src/routes/convite", "src/routes/ativar-empresa", "src/routes/contratar", "src/routes/trabalhar", "src/routes/index", "src/routes/__root", "src/components/public-plans")
for fn, calls in sorted(seen_calls.items()):
    if fn not in funcs:
        problems.append(f"[rpc inexistente] {fn} chamado em {calls[0][0]}"); continue
    for path, keys, server in calls:
        if keys is None:
            ok = True
        else:
          ok = False
          for f in funcs[fn]:
            argset = set(f["args"]); required = set(f["args"][: f["nargs"] - f["ndef"]])
            if keys <= argset and required <= keys: ok = True; break
        if not ok:
            sigs = " | ".join("(" + ", ".join(f["args"]) + ")" for f in funcs[fn])
            problems.append(f"[parâmetros] {fn}{sorted(keys)} em {path} — banco espera {sigs}")
        if not server and not any(f["auth"] for f in funcs[fn]) and not (path.startswith(public_pages) and any(f["anon"] for f in funcs[fn])):
            problems.append(f"[permissão] {fn} não pode ser executada por usuários logados (chamado em {path})")

for p in sorted(set(problems)): print(p)
print(f"\n{len(funcs)} funções, {len(seen_calls)} chamadas do app verificadas, {len(set(problems))} problema(s).")
sys.exit(1 if problems else 0)
