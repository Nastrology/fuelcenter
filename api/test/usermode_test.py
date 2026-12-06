#!/usr/bin/env python3
"""E2E for changing a user's stored login mode (POST /api/setting/users/mode):
changing the mode revokes that user's old sessions (token_version+1) so the user
must log in again; changing nothing else does not revoke. Header shows the
session mode; the PENGGUNA screen offers a mode dropdown per account.
Runs on the live DB like the other suites: TEST00x users only, removed by cleanup.sh."""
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
def login(nrp, mode="GENERAL"):
    s, j, _ = call("POST", "/api/auth/login", None, {"nrp": nrp, "password": PW, "mode": mode}); return j if s == 200 else {"error": j}
def me(token):
    s, j, _ = call("GET", "/api/me", token); return s, j
err = lambda j: (j or {}).get("error", "") if isinstance(j, dict) else str(j)

subprocess.run(["bash", f"{ROOT}/api/test/cleanup.sh"], capture_output=True)
BASE_USERS = sql("select count(*) from users")
h = subprocess.check_output(["node", "--input-type=module", "-e", 'import b from "bcryptjs";console.log(b.hashSync("%s",10))' % PW], cwd=f"{ROOT}/api").decode().strip()
sql(f"""insert into users (nrp,nama,role,mode,password_hash,wajib_ganti_password) values
 ('TEST001','T ADMIN','ADMIN','GENERAL','{h}',false),('TEST002','T FM','FUELMAN','GENERAL','{h}',false),
 ('TEST003','T ADM TRF','ADMIN','TRANSFER','{h}',false),('TEST004','T SCM','SCM','GENERAL','{h}',false),
 ('TEST005','T GL','GL','GENERAL','{h}',false)""")
try:
    TA = login("TEST001")["token"]; T5 = login("TEST005")["token"]; T2 = login("TEST002")["token"]
    TT = login("TEST003")["token"]; T4 = login("TEST004")["token"]   # TEST003 logs in with stored TRANSFER

    print("A. mode change revokes old sessions")
    tv_before = sql("select token_version from users where nrp='TEST005'")
    r = rpc("apiUserMode", TA, "TEST005", "TRANSFER")
    check("admin changes GL mode GENERAL->TRANSFER (changed:true)", r["ok"] and r["result"]["changed"] is True and r["result"]["mode"] == "TRANSFER", r)
    check("stored mode is TRANSFER and token_version bumped by 1",
          sql("select mode from users where nrp='TEST005'") == "TRANSFER" and sql("select token_version from users where nrp='TEST005'") == str(int(tv_before) + 1))
    check("audit row ubah_mode (who, old, new)", sql("select count(*) from audit_log a join users u on u.id=a.user_id where a.aksi='ubah_mode' and a.record_id='TEST005' and u.nrp='TEST001' and a.data->>'mode'='TRANSFER' and a.data->>'sebelumnya'='GENERAL'") == "1")
    s, _ = me(T5)
    check("old GL token is now 401", s == 401, s)
    l5 = login("TEST005", "GENERAL")
    check("new login asking GENERAL still gets TRANSFER (stored mode wins)", l5.get("user", {}).get("mode") == "TRANSFER", l5)
    T5 = l5["token"]
    s, j = me(T5)
    check("new token works and /api/me reports TRANSFER", s == 200 and j.get("mode") == "TRANSFER", (s, j))

    print("B. same-value change revokes nothing")
    tv2 = sql("select token_version from users where nrp='TEST005'")
    r = rpc("apiUserMode", TA, "TEST005", "TRANSFER")
    check("same mode -> changed:false", r["ok"] and r["result"]["changed"] is False, r)
    check("token_version unchanged and old token still works",
          sql("select token_version from users where nrp='TEST005'") == tv2 and me(T5)[0] == 200)
    check("no second audit row for the no-op", sql("select count(*) from audit_log where aksi='ubah_mode' and record_id='TEST005'") == "1")
    r = rpc("apiUserMode", TA, "TEST005", "GENERAL")
    check("change back GENERAL->GENERAL works and revokes again", r["ok"] and r["result"]["changed"] is True and me(T5)[0] == 401, r)
    T5 = login("TEST005", "GENERAL")["token"]
    check("re-login GENERAL gives GENERAL", login("TEST005", "GENERAL")["user"]["mode"] == "GENERAL")

    print("C. guards")
    check("invalid mode refused", not rpc("apiUserMode", TA, "TEST005", "BOGUS")["ok"])
    check("unknown NRP refused", not rpc("apiUserMode", TA, "TEST999", "GENERAL")["ok"])
    check("admin cannot change own mode", not rpc("apiUserMode", TA, "TEST001", "TRANSFER")["ok"])
    check("fuelman cannot change anyone's mode (403)", not rpc("apiUserMode", T2, "TEST005", "TRANSFER")["ok"])
    check("admin in TRANSFER mode cannot (General mode only)", not rpc("apiUserMode", TT, "TEST005", "TRANSFER")["ok"])
    check("SCM cannot change an ADMIN account's mode", not rpc("apiUserMode", T4, "TEST001", "TRANSFER")["ok"])
    check("SCM can change a FUELMAN account's mode", rpc("apiUserMode", T4, "TEST002", "TRANSFER")["ok"])
    check("fuelman token revoked by that change too", me(T2)[0] == 401)

    print("D. changing another field does not revoke")
    T2 = login("TEST002")["token"]
    r = rpc("apiUserTerima", TA, "TEST002", 1)
    check("ticking boleh_terima succeeds", r["ok"], r)
    check("fuelman token still works after the tick", me(T2)[0] == 200)
    rpc("apiUserTerima", TA, "TEST002", 0)

    print("E. header and PENGGUNA screen show the mode")
    def get_text(path):
        req = urllib.request.Request(A + path)
        try:
            with urllib.request.urlopen(req) as r: return r.status, r.read().decode(errors="replace")
        except urllib.error.HTTPError as e:
            return e.code, e.read().decode(errors="replace")
    s, page = get_text("/")
    check("served index.html shows session mode in the header", s == 200 and "S.user.mode" in page and "userInfo" in page, s)
    s, menu = get_text("/fc-adminmenu.js")
    check("served fc-adminmenu.js has the mode dropdown (data-md)", s == 200 and "data-md" in menu and "apiUserMode" in menu, s)
finally:
    subprocess.run(["bash", f"{ROOT}/api/test/cleanup.sh"], capture_output=True)

check("cleanup restores user count", sql("select count(*) from users") == BASE_USERS)
print(f"\n{'ALL PASSED' if not fails else 'FAILURES: ' + ', '.join(fails)}")
sys.exit(1 if fails else 0)
