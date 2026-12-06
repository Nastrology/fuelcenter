#!/usr/bin/env python3
"""E2E for the read-only database browser (/api/dbview): permissions, hidden secrets, paging, search, sort, CSV, injection attempts."""
import json, subprocess, sys, urllib.request, urllib.error, urllib.parse
from _testenv import TEST_USER_PASSWORD as PW, TEST_NEW_PASSWORD as NEW_PW
A = "http://localhost:3100"; ROOT = __file__.rsplit("/api/test/", 1)[0]; fails = []
def sql(q): return subprocess.check_output(["docker","exec","fuelcenter-db","psql","-U","fuelcenter","-d","fuelcenter","-Atc",q]).decode().strip()
def call(path, tok=None, raw=False):
    req = urllib.request.Request(A + path, headers={"authorization": "Bearer " + tok} if tok else {})
    try: r = urllib.request.urlopen(req); d = r.read(); return r.status, (d if raw else json.loads(d))
    except urllib.error.HTTPError as e: d = e.read(); return e.code, (d if raw else json.loads(d or b"{}"))
def check(name, cond, detail=""):
    print(("  ok   " if cond else "  FAIL ") + name + (f"   [{str(detail)[:300]}]" if (detail != "" and not cond) else ""))
    if not cond: fails.append(name)
subprocess.run(["bash", f"{ROOT}/api/test/cleanup.sh"], capture_output=True)
USERS0 = sql("select count(*) from users")
h = subprocess.check_output(["node","--input-type=module","-e",'import b from "bcryptjs";console.log(b.hashSync("%s",10))' % PW], cwd=f"{ROOT}/api").decode().strip()
sql(f"insert into users (nrp,nama,role,mode,password_hash,wajib_ganti_password) values ('TEST001','T ADMIN','ADMIN','GENERAL','{h}',false),('TEST002','T FM','FUELMAN','GENERAL','{h}',false),('TEST004','T ADM TRF','ADMIN','TRANSFER','{h}',false)")
def login(n, m="GENERAL"):
    req = urllib.request.Request(A + "/api/auth/login", json.dumps({"nrp": n, "password": PW, "mode": m}).encode(), {"content-type": "application/json"})
    return json.load(urllib.request.urlopen(req))["token"]
try:
    TA, TF, TT = login("TEST001"), login("TEST002"), login("TEST004", "TRANSFER")
    print("A. permissions")
    check("no token -> 401", call("/api/dbview/tables")[0] == 401)
    check("fuelman -> 403", call("/api/dbview/tables", TF)[0] == 403)
    check("admin in Transfer mode -> 403", call("/api/dbview/tables", TT)[0] == 403)
    print("B. content")
    c, T = call("/api/dbview/tables", TA); names = [t["name"] for t in T]
    check("lists the real tables", c == 200 and {"users", "transfers", "ft_reports", "tera_points", "ss6_transactions"} <= set(names), names)
    ucols = [x["name"] for x in next(t for t in T if t["name"] == "users")["columns"]]
    check("password_hash is never listed", "password_hash" not in ucols, ucols)
    c, r = call("/api/dbview/table/users?q=TEST00&limit=500", TA)
    check("search finds the 3 test users, rows carry no password_hash", c == 200 and r["total"] == 3 and all("password_hash" not in x for x in r["rows"]), r.get("total"))
    c, r = call("/api/dbview/table/tera_points?limit=5&offset=10&sort=liter&dir=asc", TA)
    check("paging + sort", c == 200 and len(r["rows"]) == 5 and r["offset"] == 10 and r["sort"] == "liter" and r["rows"][0]["liter"] <= r["rows"][-1]["liter"], r.get("sort"))
    check("limit is capped at 500", call("/api/dbview/table/tera_points?limit=99999", TA)[1]["limit"] == 500)
    c, b = call("/api/dbview/table/users?format=csv&q=TEST00", TA, raw=True)
    lines = b.decode("utf-8-sig").strip().split("\r\n")
    check("CSV export: header + 3 rows, no password", c == 200 and len(lines) == 4 and "password_hash" not in lines[0] and "nrp" in lines[0], lines[:2])
    print("C. abuse")
    check("unknown table -> 404", call("/api/dbview/table/pg_shadow", TA)[0] == 404)
    check("injection in table name -> 404", call("/api/dbview/table/" + urllib.parse.quote('users; drop table users'), TA)[0] == 404)
    c, r = call("/api/dbview/table/users?sort=" + urllib.parse.quote("nrp; delete from users") + "&q=TEST00", TA)
    check("injection in sort is ignored (falls back to first column)", c == 200 and r["sort"] != "nrp; delete from users", r.get("sort"))
    c, r = call("/api/dbview/table/users?q=" + urllib.parse.quote("%' or 1=1 --"), TA)
    check("search text is a literal (no matches, no error)", c == 200 and r["total"] == 0, r)
    check("users table intact", sql("select count(*) from users where nrp like 'TEST00%'") == "3")
finally:
    subprocess.run(["bash", f"{ROOT}/api/test/cleanup.sh"], capture_output=True)
check(f"cleanup back to {USERS0} users", sql("select count(*) from users") == USERS0)
print("\nFAILED: " + ", ".join(fails) if fails else "\nALL PASSED"); sys.exit(1 if fails else 0)
