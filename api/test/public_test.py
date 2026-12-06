#!/usr/bin/env python3
"""Smoke test of the PUBLIC link (through Cloudflare): page, login with a TEST user, forced password change, data call, logout-by-expiry."""
import json, subprocess, sys, urllib.request, urllib.error
from _testenv import TEST_USER_PASSWORD as PW, TEST_NEW_PASSWORD as NEW_PW
U = "https://fuel.nastrology.my.id"
ROOT = __file__.rsplit("/api/test/", 1)[0]
fails = []
def sql(q): return subprocess.check_output(["docker","exec","fuelcenter-db","psql","-U","fuelcenter","-d","fuelcenter","-Atc",q]).decode().strip()
UA = {"User-Agent": "Mozilla/5.0 (FuelCenter public smoke test)"}   # Cloudflare blocks the default Python-urllib agent as a bot
def get(path):
    for _ in range(6):       # a stale edge may answer 404 for a moment after DNS changes; the link has been stable since
        try: r = urllib.request.urlopen(urllib.request.Request(U + path, headers=UA), timeout=20); return r.status, r.read(), {k.lower(): v for k, v in r.headers.items()}   # header names are case-insensitive; HTTP/2 lower-cases them
        except urllib.error.HTTPError as e:
            if e.code != 404: raise
    raise SystemExit("public link keeps answering 404")
def rpc(fn, *args):
    req = urllib.request.Request(f"{U}/rpc/{fn}", json.dumps({"args": list(args)}).encode(), {"content-type": "application/json", **UA})
    return json.load(urllib.request.urlopen(req, timeout=30))
def check(name, cond, detail=""):
    print(("  ok   " if cond else "  FAIL ") + name + (f"   [{str(detail)[:250]}]" if (detail != "" and not cond) else ""))
    if not cond: fails.append(name)
subprocess.run(["bash", f"{ROOT}/api/test/cleanup.sh"], capture_output=True)
USERS0 = sql("select count(*) from users")
h = subprocess.check_output(["node","--input-type=module","-e",'import b from "bcryptjs";console.log(b.hashSync("%s",10))' % PW], cwd=f"{ROOT}/api").decode().strip()
sql(f"insert into users (nrp,nama,role,mode,password_hash,wajib_ganti_password) values ('TEST001','T ADMIN','ADMIN','GENERAL','{h}',false),('TEST003','T BARU','GL','GENERAL','{h}',true)")
try:
    st, body, hd = get("/")
    check("page over HTTPS: 200, HSTS, CSP, no framing", st==200 and "max-age" in hd.get("strict-transport-security","") and "frame-ancestors 'none'" in hd.get("content-security-policy","") and hd.get("x-frame-options")=="DENY", hd)
    check("page is the patched FuelCenter (adapter + hint text)", b"FCRPC.call" in body and b"aplikasi Fuel SS6" in body)
    check("self-hosted SheetJS served", len(get("/vendor/xlsx.full.min.js")[1]) > 900000)
    w = rpc("apiLogin", "TEST001", "salah", "GENERAL"); check("wrong password -> message explains initial passwords are not the NRP", (not w["ok"]) and "bukan NRP" in w["error"], w)
    a = rpc("apiLogin", "TEST001", PW, "GENERAL"); check("login over the public link", a["ok"] and a["result"]["role"]=="ADMIN" and a["result"]["mode"]=="GENERAL", a)
    t = a["result"]["token"]
    m = rpc("apiMonthData", t, "2026-11"); check("dashboard data over the public link (real November data)", m["ok"] and m["result"]["month"]=="2026-11" and len(m["result"]["units"])==1652, m.get("error"))
    n = rpc("apiLogin", "TEST003", PW, "GENERAL")["result"]; check("one-time-password account must change it first", n["wajib_ganti_password"] is True and not rpc("apiFuelInit", n["token"])["ok"])
    c = rpc("apiChangePassword", n["token"], PW, NEW_PW); check("change password over the public link", c["ok"], c)
    check("new password works, old one does not", rpc("apiLogin", "TEST003", NEW_PW, "GENERAL")["ok"] and not rpc("apiLogin", "TEST003", PW, "GENERAL")["ok"])
    check("bad token -> session expired", rpc("apiFuelInit", "x")["error"]=="SESSION_EXPIRED")
finally:
    subprocess.run(["bash", f"{ROOT}/api/test/cleanup.sh"], capture_output=True)
    check(f"cleanup restores the user count ({USERS0})", sql("select count(*) from users") == USERS0)
print("\nFAILED: " + ", ".join(fails) if fails else "\nALL PASSED"); sys.exit(1 if fails else 0)
