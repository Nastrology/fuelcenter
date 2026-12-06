#!/usr/bin/env python3
"""E2E for POST /api/auth/exchange (fase 1, §3.1 + §6.2 "Baru: exchange").
Runs on the live DB like terima_test.py; failure paths only — no real SS6 token is
available in this environment, so the success path (valid token -> JWT) is NOT tested
here; it needs a fresh SS6 token from a user login (see FASE-1-LAPORAN.md, 1.2).
Cases: dummy token -> 401 generic; unknown site -> 400; mapped-but-disabled site -> 400;
missing fields -> 400; rate limit 429 on the exchange bucket only (login still works, M6).
Caveat: the exchange failure bucket is in-memory per IP with a 10-minute window, so
re-running this file within 10 minutes of a previous rate-limit run will fail the first
check with 429 — wait for the window to clear and run again; that is not a product bug."""
import json, subprocess, sys, urllib.request, urllib.error
from _testenv import TEST_USER_PASSWORD as PW, TEST_NEW_PASSWORD as NEW_PW
A = "http://localhost:3100"
def sql(q): return subprocess.check_output(["docker", "exec", "fuelcenter-db", "psql", "-U", "fuelcenter", "-d", "fuelcenter", "-Atc", q]).decode().strip()
# TEST users only exist during a terima_test.py run (it creates them, cleanup.sh deletes
# them), so create TEST001 here for the login check and delete it at the end.
_h = subprocess.check_output(["node", "--input-type=module", "-e", 'import b from "bcryptjs";console.log(b.hashSync("%s",10))' % PW], cwd="/home/ubuntu/fuelcenter/api").decode().strip()
sql(f"insert into users (nrp,nama,role,mode,password_hash,wajib_ganti_password) values ('TEST001','T ADMIN','ADMIN','GENERAL','{_h}',false) on conflict (nrp) do nothing")
fails = []
def check(name, cond, detail=""):
    print(("  ok   " if cond else "  FAIL ") + name + (f"   [{str(detail)[:300]}]" if (detail != "" and not cond) else ""))
    if not cond: fails.append(name)
def call(method, path, token=None, body=None):
    h = {"content-type": "application/json"}
    if token: h["authorization"] = "Bearer " + token
    req = urllib.request.Request(A + path, None if body is None else json.dumps(body).encode(), h, method=method)
    try:
        with urllib.request.urlopen(req) as r: return r.status, json.loads(r.read() or b"null"), dict(r.headers)
    except urllib.error.HTTPError as e:
        raw = e.read()
        try: j = json.loads(raw or b"null")
        except ValueError: j = raw.decode(errors="replace")
        return e.code, j, dict(e.headers)
def exchange(token, site="BIB"):
    return call("POST", "/api/auth/exchange", None, {"ss6Token": token, "siteId": site})

s, j, _ = exchange("dummy-token-tidak-valid")
check("dummy SS6 token -> 401 generic", s == 401 and j.get("error") == "token SS6 tidak valid", (s, j))
check("dummy token response carries no JWT", "token" not in j, j)

s, j, _ = exchange("x", "XXX")
check("unknown site -> 400", s == 400, (s, j))
s, j, _ = exchange("x", "SKS")
check("mapped but disabled site (SKS, fase 1 BIB only) -> 400", s == 400, (s, j))
s, j, _ = call("POST", "/api/auth/exchange", None, {})
check("missing fields -> 400", s == 400, (s, j))
s, j, _ = call("POST", "/api/auth/exchange", None, {"ss6Token": "x"})
check("missing siteId -> 400", s == 400, (s, j))
s, j, _ = call("POST", "/api/auth/exchange", None, {"ss6Token": "", "siteId": "BIB"})
check("empty token -> 400 (input validation, no SS6 call)", s == 400, (s, j))

# Rate limit (M6): keep failing until 429 appears; the bucket is per-IP, 30 failures / 10 min.
got_429 = False
for i in range(35):
    s, j, _ = exchange("dummy-token-tidak-valid")
    if s == 429:
        got_429 = True
        break
    if s != 401:
        check(f"rate-limit probe #{i} stays 401 before the limit", False, (s, j))
        break
check("31st-ish failed exchange from one IP -> 429", got_429, "no 429 within 35 attempts")
# The login bucket must be untouched by exchange failures (separate bucket, M6).
s, j, _ = call("POST", "/api/auth/login", None, {"nrp": "TEST001", "password": PW, "mode": "GENERAL"})
check("password login from the same IP still works after exchange 429", s == 200 and "token" in j, (s, j))

print()
sql("delete from audit_log where user_id in (select id from users where nrp='TEST001')")
sql("delete from users where nrp='TEST001'")
if fails:
    print(f"FAILED: {len(fails)}")
    for f in fails: print(" - " + f)
    sys.exit(1)
print("ALL PASSED")
