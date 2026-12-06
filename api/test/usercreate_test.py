#!/usr/bin/env python3
"""E2E for creating a user account (POST /api/setting/users/create + rpc apiUserCreate):
the PENGGUNA screen's "Tambah Pengguna" form. A new account gets a random one-time
initial password (wajib_ganti_password), is active at once, and is audited as
tambah_pengguna. Runs on the live DB like the other suites: TEST00x users only,
removed by cleanup.sh.
"""
import json, subprocess, sys, urllib.request, urllib.error
from _testenv import TEST_USER_PASSWORD as PW, TEST_NEW_PASSWORD as NEW_PW
A = "http://localhost:3100"
ROOT = __file__.rsplit("/api/test/", 1)[0]
fails = []
def sql(q): return subprocess.check_output(["docker", "exec", "fuelcenter-db", "psql", "-U", "fuelcenter", "-d", "fuelcenter", "-Atc", q]).decode().strip()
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
def rpc(fn, *args):
    req = urllib.request.Request(f"{A}/rpc/{fn}", json.dumps({"args": list(args)}).encode(), {"content-type": "application/json"})
    return json.load(urllib.request.urlopen(req))
def login(nrp, password=PW, mode="GENERAL"):
    s, j, _ = call("POST", "/api/auth/login", None, {"nrp": nrp, "password": password, "mode": mode}); return j if s == 200 else {"error": j}
err = lambda j: (j or {}).get("error", "") if isinstance(j, dict) else str(j)
def get_text(path):
    req = urllib.request.Request(A + path)
    try:
        with urllib.request.urlopen(req) as r: return r.status, r.read().decode(errors="replace")
    except urllib.error.HTTPError as e:
        return e.code, e.read().decode(errors="replace")

subprocess.run(["bash", f"{ROOT}/api/test/cleanup.sh"], capture_output=True)
BASE_USERS = sql("select count(*) from users")
h = subprocess.check_output(["node", "--input-type=module", "-e", 'import b from "bcryptjs";console.log(b.hashSync("%s",10))' % PW], cwd=f"{ROOT}/api").decode().strip()
sql(f"""insert into users (nrp,nama,role,mode,password_hash,wajib_ganti_password) values
 ('TEST001','T ADMIN','ADMIN','GENERAL','{h}',false),('TEST002','T FM','FUELMAN','GENERAL','{h}',false),
 ('TEST003','T ADM TRF','ADMIN','TRANSFER','{h}',false),('TEST004','T SCM','SCM','GENERAL','{h}',false),
 ('TEST005','T GL','GL','GENERAL','{h}',false)""")
try:
    TA = login("TEST001")["token"]; T4 = login("TEST004")["token"]; T5 = login("TEST005")["token"]
    T2 = login("TEST002")["token"]; TT = login("TEST003", PW, "TRANSFER")["token"]
    stored = lambda n: sql(f"select role||'|'||mode||'|'||aktif||'|'||wajib_ganti_password||'|'||boleh_terima||'|'||coalesce(jabatan,'')||'|'||failed_logins||'|'||(locked_until is null) from users where nrp='{n}'")

    print("A. create a FUELMAN via rpc apiUserCreate")
    r = rpc("apiUserCreate", TA, {"nrp": "TEST006", "nama": "T FM Baru", "jabatan": "Operator", "role": "FUELMAN", "mode": "GENERAL", "boleh_terima": 1})
    check("create succeeds and returns nrp, nama and a one-time password", r["ok"] and r["result"]["nrp"] == "TEST006" and r["result"]["nama"] == "T FM Baru" and len(r["result"]["password"]) >= 6, r)
    check("stored: FUELMAN/GENERAL, active, must change password, boleh_terima, jabatan, no failures, not locked",
          stored("TEST006") == "FUELMAN|GENERAL|true|true|true|Operator|0|true", stored("TEST006"))
    check("new account appears in the user list", any(u["nrp"] == "TEST006" for u in rpc("apiUsersList", TA)["result"]), rpc("apiUsersList", TA))
    l = login("TEST006", r["result"]["password"])
    check("the one-time password logs in, and the account must change it at first login",
          l.get("token") and l.get("wajib_ganti_password") is True, {k: (v if k != "token" else "…") for k, v in l.items()})
    check("audit row tambah_pengguna (who, role, mode, boleh_terima)",
          sql("select count(*) from audit_log a join users u on u.id=a.user_id where a.aksi='tambah_pengguna' and a.record_id='TEST006' and u.nrp='TEST001' and a.data->>'role'='FUELMAN' and a.data->>'mode'='GENERAL' and (a.data->>'boleh_terima')::boolean") == "1")
    s, j, _ = call("POST", "/api/setting/users/create", TA, {"nrp": "TEST007", "nama": "T Viewer", "role": "VIEWER", "mode": "GENERAL"})
    check("the REST endpoint works directly too (VIEWER, no jabatan, no flag)", s == 200 and j["nrp"] == "TEST007" and j.get("password"), (s, j))
    check("VIEWER stored without boleh_terima", stored("TEST007") == "VIEWER|GENERAL|true|true|false||0|true", stored("TEST007"))

    print("B. validation")
    check("duplicate NRP refused with a readable message", not rpc("apiUserCreate", TA, {"nrp": "TEST006", "nama": "Duplikat", "role": "FUELMAN", "mode": "GENERAL"})["ok"]
          and "NRP sudah dipakai." in err(rpc("apiUserCreate", TA, {"nrp": "TEST006", "nama": "Duplikat", "role": "FUELMAN", "mode": "GENERAL"})), rpc("apiUserCreate", TA, {"nrp": "TEST006", "nama": "x", "role": "FUELMAN", "mode": "GENERAL"}))
    check("empty NRP refused", not rpc("apiUserCreate", TA, {"nrp": "  ", "nama": "x", "role": "FUELMAN", "mode": "GENERAL"})["ok"])
    check("empty nama refused", not rpc("apiUserCreate", TA, {"nrp": "TEST008", "nama": "  ", "role": "FUELMAN", "mode": "GENERAL"})["ok"])
    check("invalid role refused", not rpc("apiUserCreate", TA, {"nrp": "TEST008", "nama": "x", "role": "BOSS", "mode": "GENERAL"})["ok"])
    check("invalid mode refused", not rpc("apiUserCreate", TA, {"nrp": "TEST008", "nama": "x", "role": "FUELMAN", "mode": "BOGUS"})["ok"])
    check("the system NRP APK-SYNC cannot be created", not rpc("apiUserCreate", TA, {"nrp": "APK-SYNC", "nama": "x", "role": "FUELMAN", "mode": "GENERAL"})["ok"])
    r = rpc("apiUserCreate", TA, {"nrp": "TEST008", "nama": "T Lower", "role": "fuelman", "mode": "general"})
    check("lowercase role/mode are normalised", r["ok"] and stored("TEST008") == "FUELMAN|GENERAL|true|true|false||0|true", (r, stored("TEST008")))

    print("C. mayManage: only ADMIN creates ADMIN/SCM/GL accounts")
    check("SCM cannot create an ADMIN account", not rpc("apiUserCreate", T4, {"nrp": "TEST011", "nama": "x", "role": "ADMIN", "mode": "GENERAL"})["ok"]
          and "Hanya akun ADMIN" in err(rpc("apiUserCreate", T4, {"nrp": "TEST011", "nama": "x", "role": "ADMIN", "mode": "GENERAL"})), rpc("apiUserCreate", T4, {"nrp": "TEST011", "nama": "x", "role": "ADMIN", "mode": "GENERAL"}))
    check("SCM cannot create SCM or GL accounts either",
          not rpc("apiUserCreate", T4, {"nrp": "TEST011", "nama": "x", "role": "SCM", "mode": "GENERAL"})["ok"]
          and not rpc("apiUserCreate", T4, {"nrp": "TEST011", "nama": "x", "role": "GL", "mode": "GENERAL"})["ok"])
    check("GL cannot create an ADMIN account", not rpc("apiUserCreate", T5, {"nrp": "TEST011", "nama": "x", "role": "ADMIN", "mode": "GENERAL"})["ok"])
    check("SCM can create a FUELMAN account", rpc("apiUserCreate", T4, {"nrp": "TEST009", "nama": "T FM SCM", "role": "FUELMAN", "mode": "GENERAL"})["ok"])
    check("SCM can create a VIEWER account", rpc("apiUserCreate", T4, {"nrp": "TEST000", "nama": "T VW SCM", "role": "VIEWER", "mode": "GENERAL"})["ok"])
    check("a fuelman cannot create anyone (admin screen only)", not rpc("apiUserCreate", T2, {"nrp": "TEST011", "nama": "x", "role": "FUELMAN", "mode": "GENERAL"})["ok"])
    check("an admin in TRANSFER mode cannot (General mode only)", not rpc("apiUserCreate", TT, {"nrp": "TEST011", "nama": "x", "role": "FUELMAN", "mode": "GENERAL"})["ok"])
    check("no TEST011 row was created by any refused attempt", sql("select count(*) from users where nrp='TEST011'") == "0")

    print("D. boleh_terima only makes sense for FUELMAN")
    check("ADMIN + boleh_terima refused (always allowed, no tick needed)",
          not rpc("apiUserCreate", TA, {"nrp": "TEST012", "nama": "x", "role": "ADMIN", "mode": "GENERAL", "boleh_terima": 1})["ok"])
    check("GL + boleh_terima refused",
          not rpc("apiUserCreate", TA, {"nrp": "TEST012", "nama": "x", "role": "GL", "mode": "GENERAL", "boleh_terima": 1})["ok"])
    check("VIEWER + boleh_terima refused (read-only account)",
          not rpc("apiUserCreate", TA, {"nrp": "TEST012", "nama": "x", "role": "VIEWER", "mode": "GENERAL", "boleh_terima": 1})["ok"]
          and "hanya untuk akun FUELMAN" in err(rpc("apiUserCreate", TA, {"nrp": "TEST012", "nama": "x", "role": "VIEWER", "mode": "GENERAL", "boleh_terima": 1})), rpc("apiUserCreate", TA, {"nrp": "TEST012", "nama": "x", "role": "VIEWER", "mode": "GENERAL", "boleh_terima": 1}))
    check("FUELMAN without the flag is stored with boleh_terima=false", stored("TEST009") == "FUELMAN|GENERAL|true|true|false||0|true", stored("TEST009"))

    print("E. PENGGUNA screen serves the new form")
    s, menu = get_text("/fc-adminmenu.js")
    check("served fc-adminmenu.js has the Tambah Pengguna button, the form and the rpc call",
          s == 200 and "Tambah Pengguna" in menu and "apiUserCreate" in menu and "uNrp" in menu and "uTerima" in menu and "PASSWORD AWAL" in menu, s)
finally:
    subprocess.run(["bash", f"{ROOT}/api/test/cleanup.sh"], capture_output=True)

check("cleanup restores user count", sql("select count(*) from users") == BASE_USERS)
print(f"\n{'ALL PASSED' if not fails else 'FAILURES: ' + ', '.join(fails)}")
sys.exit(1 if fails else 0)
