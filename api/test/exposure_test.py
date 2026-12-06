#!/usr/bin/env python3
"""Internet-exposure checks: failed-login limiter per client IP (REST and /rpc), successful logins not counted, HSTS, CSP."""
import json, subprocess, sys, urllib.request, urllib.error
from _testenv import TEST_USER_PASSWORD as PW, TEST_NEW_PASSWORD as NEW_PW
A = "http://localhost:3100"
ROOT = __file__.rsplit("/api/test/", 1)[0]
fails = []
def sql(q): return subprocess.check_output(["docker","exec","fuelcenter-db","psql","-U","fuelcenter","-d","fuelcenter","-Atc",q]).decode().strip()
def post(path, body, ip=None, extra=None):
    h = {"content-type": "application/json"}; h.update(extra or {})
    if ip: h["cf-connecting-ip"] = ip
    req = urllib.request.Request(A + path, json.dumps(body).encode(), h)
    try: r = urllib.request.urlopen(req); return r.status, json.load(r)
    except urllib.error.HTTPError as e: return e.code, json.load(e)
def check(name, cond, detail=""):
    print(("  ok   " if cond else "  FAIL ") + name + (f"   [{str(detail)[:250]}]" if (detail != "" and not cond) else ""))
    if not cond: fails.append(name)

subprocess.run(["bash", f"{ROOT}/api/test/cleanup.sh"], capture_output=True)
USERS0 = sql("select count(*) from users")
h = subprocess.check_output(["node","--input-type=module","-e",'import b from "bcryptjs";console.log(b.hashSync("%s",10))' % PW], cwd=f"{ROOT}/api").decode().strip()
sql(f"insert into users (nrp,nama,role,mode,password_hash,wajib_ganti_password) values ('TEST001','T ADMIN','ADMIN','GENERAL','{h}',false)")
try:
    import random
    B = f"198.{random.randint(18,19)}.{random.randint(0,255)}."   # fresh addresses each run (the per-address limiter remembers 10 min)
    ip1, ip2, ip3 = B+"10", B+"11", B+"12"
    codes = [post("/api/auth/login", {"nrp": f"nobody{i}", "password": "x"}, ip1)[0] for i in range(32)]
    check("30 failed logins from one address answer 401, then 429 (REST)", codes[:30]==[401]*30 and codes[30:]==[429, 429], codes)
    check("a different address is not affected", post("/api/auth/login", {"nrp": "nobody", "password": "x"}, ip2)[0]==401)
    check("the blocked address stays blocked even with a correct password", post("/api/auth/login", {"nrp": "TEST001", "password": PW}, ip1)[0]==429)
    st, j = post("/rpc/apiLogin", {"args": ["TEST001", PW, "GENERAL"]}, ip1)
    check("blocked address through the web adapter: readable Indonesian message", st==200 and j["ok"] is False and "Terlalu banyak percobaan" in j["error"], j)
    # the adapter must attribute failures to the browser's address, not to 127.0.0.1
    bad = [post("/rpc/apiLogin", {"args": [f"nobody{i}", "x", "GENERAL"]}, ip3)[1] for i in range(31)]
    check("failures through /rpc are counted per real client address (31st blocked)", all(not b["ok"] for b in bad) and "Terlalu banyak" in bad[30]["error"] and "NRP atau password salah" in bad[0]["error"], (bad[0], bad[30]))
    check("...and do not block other addresses or the server itself", post("/rpc/apiLogin", {"args": ["TEST001", PW, "GENERAL"]}, B+"50")[1]["ok"] is True and post("/api/auth/login", {"nrp": "TEST001", "password": PW})[0]==200)
    okc = [post("/api/auth/login", {"nrp": "TEST001", "password": PW}, B+"60")[0] for _ in range(45)]
    check("successful logins are NOT counted (45 in a row from one address, e.g. a whole site at shift change)", okc==[200]*45, set(okc))
    r = urllib.request.urlopen(urllib.request.Request(A + "/", headers={"x-forwarded-proto": "https"}))
    check("HSTS only when the request came over HTTPS (Cloudflare sets X-Forwarded-Proto)", "max-age=15552000" in (r.headers.get("Strict-Transport-Security") or "") and "includeSubDomains" not in (r.headers.get("Strict-Transport-Security") or ""))
    check("no HSTS on plain HTTP", urllib.request.urlopen(A + "/").headers.get("Strict-Transport-Security") is None)
    hd = urllib.request.urlopen(A + "/").headers
    check("CSP + no-framing + nosniff still present", "frame-ancestors 'none'" in hd["Content-Security-Policy"] and hd["X-Frame-Options"]=="DENY" and hd["X-Content-Type-Options"]=="nosniff")
    check("page does not leak the framework", hd.get("X-Powered-By") is None)
finally:
    subprocess.run(["bash", f"{ROOT}/api/test/cleanup.sh"], capture_output=True)
    check(f"cleanup restores the user count ({USERS0})", sql("select count(*) from users") == USERS0)
print("\nFAILED: " + ", ".join(fails) if fails else "\nALL PASSED"); sys.exit(1 if fails else 0)
