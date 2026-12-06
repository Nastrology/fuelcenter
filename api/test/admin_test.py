#!/usr/bin/env python3
"""E2E for the admin menu: dashboard overview (needs attention) and user management (list, reset password, unlock, activate)."""
import json, subprocess, sys, urllib.request
from _testenv import TEST_USER_PASSWORD as PW, TEST_NEW_PASSWORD as NEW_PW
A = "http://localhost:3100"
ROOT = __file__.rsplit("/api/test/", 1)[0]
fails = []
def sql(q): return subprocess.check_output(["docker","exec","fuelcenter-db","psql","-U","fuelcenter","-d","fuelcenter","-Atc",q]).decode().strip()
def rpc(fn, *args):
    req = urllib.request.Request(f"{A}/rpc/{fn}", json.dumps({"args": list(args)}).encode(), {"content-type": "application/json"})
    return json.load(urllib.request.urlopen(req))
def check(name, cond, detail=""):
    print(("  ok   " if cond else "  FAIL ") + name + (f"   [{str(detail)[:300]}]" if (detail != "" and not cond) else ""))
    if not cond: fails.append(name)
err = lambda r: (r.get("error") or "") if not r["ok"] else ""
subprocess.run(["bash", f"{ROOT}/api/test/cleanup.sh"], capture_output=True)
USERS0 = sql("select count(*) from users")
h = subprocess.check_output(["node","--input-type=module","-e",'import b from "bcryptjs";console.log(b.hashSync("%s",10))' % PW], cwd=f"{ROOT}/api").decode().strip()
sql(f"""insert into users (nrp,nama,role,mode,password_hash,wajib_ganti_password) values
 ('TEST001','T ADMIN','ADMIN','GENERAL','{h}',false),('TEST002','T FM','FUELMAN','GENERAL','{h}',false),
 ('TEST003','T TARGET','GL','GENERAL','{h}',false),('TEST004','T ADM TRF','ADMIN','TRANSFER','{h}',false)""")
login = lambda n, pw=PW: rpc("apiLogin", n, pw, "GENERAL")
try:
    TA = login("TEST001")["result"]["token"]; TF = login("TEST002")["result"]["token"]; TT = login("TEST004")["result"]["token"]

    print("A. permissions")
    for fn, args in (("apiSettingOverview", ()), ("apiUsersList", ()), ("apiUserReset", ("TEST003",)), ("apiUserUnlock", ("TEST003",)), ("apiUserActive", ("TEST003", 0))):
        for who, tk in (("fuelman", TF), ("admin in TRANSFER mode", TT)):
            r = rpc(fn, tk, *args); check(f"{who} cannot {fn}", not r["ok"] and ("izin" in err(r) or "Mode General" in err(r)), r)
    check("target untouched by the refused attempts", sql("select aktif::text||'|'||failed_logins from users where nrp='TEST003'") == "true|0")

    print("B. dashboard overview")
    o = rpc("apiSettingOverview", TA); ov = o["result"] if o["ok"] else {}
    check("shape: jalurNoTandon[], tandonNoTera[], users{total,locked,initial_pw,inactive}, app{errors7,last,devices,unknownNrp}", o["ok"] and isinstance(ov["jalurNoTandon"], list) and isinstance(ov["tandonNoTera"], list) and "teraAnomali" in ov and set(ov["users"]) == {"total","locked","initial_pw","inactive"} and set(ov["app"]) == {"errors7","last","devices","unknownNrp"}, o)
    tot = int(sql("select count(*) from users where nrp <> 'APK-SYNC'"))
    check("user counts match the database and exclude the APK-SYNC system account", ov["users"]["total"] == tot and ov["users"]["locked"] == 0, (ov["users"], tot))
    real = {r for r in ov["jalurNoTandon"] if r.startswith("Jalur ")}
    exp = set(sql("select string_agg(j.kode, ',') from jalur j left join storages s on s.kode=j.tandon_default and s.jenis='MAINTANK' and s.aktif where j.aktif and j.transfer and s.kode is null and j.kode like 'Jalur %'").split(",")) - {""}
    check("lists the active transfer jalur that have no usable default tandon (needs the admin)", real == exp, (real, exp))
    check("teraAnomali is a list (real data: only the known-broken A520 table, 52520)", isinstance(ov["teraAnomali"], list) and set(ov["teraAnomali"]) <= {"52520"}, ov["teraAnomali"])
    check("no active tandon is missing its tera table", ov["tandonNoTera"] == [], ov["tandonNoTera"])

    print("C. user list")
    ul = rpc("apiUsersList", TA); rows = {u["nrp"]: u for u in ul["result"]} if ul["ok"] else {}
    check("lists users (no APK-SYNC) with role, mode, status flags and last login", "TEST003" in rows and "APK-SYNC" not in rows and set(rows["TEST003"]) >= {"nrp","nama","role","mode","aktif","initial_pw","locked","failed_logins","last_login"} and rows["TEST001"]["last_login"], rows.get("TEST001"))
    check("passwords/hashes never appear in the list", "password_hash" not in json.dumps(ul["result"]))

    print("D. reset password")
    sql("update users set failed_logins=5, locked_until=now()+interval '10 minutes' where nrp='TEST003'")
    check("a locked account is shown as locked", {u["nrp"]: u for u in rpc("apiUsersList", TA)["result"]}["TEST003"]["locked"] is True)
    check("the locked account cannot log in even with the right password", not login("TEST003")["ok"])
    rs = rpc("apiUserReset", TA, "TEST003"); rr = rs["result"] if rs["ok"] else {}
    check("reset returns a one-time password (8+ chars, URL-safe) shown once", rs["ok"] and len(rr["password"]) >= 8 and rr["nrp"] == "TEST003" and rr["nama"] == "T TARGET" and all(c.isalnum() or c in "-_" for c in rr["password"]), rs)
    check("the old password no longer works", not login("TEST003")["ok"])
    ln = login("TEST003", rr["password"]); check("the new one works, is marked 'must change', and the lock is cleared", ln["ok"] and ln["result"]["wajib_ganti_password"] is True, ln)
    cp = rpc("apiChangePassword", ln["result"]["token"], rr["password"], NEW_PW); check("user changes it at first login", cp["ok"] and login("TEST003", NEW_PW)["ok"], cp)
    check("an audit row records who reset whose password (no password inside)", sql("select count(*) from audit_log where aksi='reset_password' and record_id='TEST003' and data::text not like '%%%s%%'" % rr["password"]) == "1")
    r2 = rpc("apiUserReset", TA, "TEST003"); check("a second reset gives a different password", r2["ok"] and r2["result"]["password"] != rr["password"])
    for bad in ("NOPE", "", "APK-SYNC"):
        r = rpc("apiUserReset", TA, bad); check(f"reset '{bad}' -> not found", not r["ok"] and "tidak ditemukan" in err(r), r)

    print("E. unlock and activate")
    sql("update users set failed_logins=5, locked_until=now()+interval '10 minutes' where nrp='TEST002'")
    check("unlock clears the lock and the counter; the user can log in again", rpc("apiUserUnlock", TA, "TEST002")["ok"] and sql("select failed_logins||'|'||(locked_until is null) from users where nrp='TEST002'") == "0|true" and login("TEST002")["ok"])
    d = rpc("apiUserActive", TA, "TEST002", 0); check("deactivate: ok and the account can no longer log in", d["ok"] and d["result"]["aktif"] is False and not login("TEST002")["ok"], d)
    check("an inactive account shows as inactive in the list and in the overview counter", {u["nrp"]: u for u in rpc("apiUsersList", TA)["result"]}["TEST002"]["aktif"] is False and rpc("apiSettingOverview", TA)["result"]["users"]["inactive"] >= 1)
    check("reactivate works", rpc("apiUserActive", TA, "TEST002", 1)["ok"] and login("TEST002")["ok"])
    me = rpc("apiUserActive", TA, "TEST001", 0); check("an admin cannot deactivate their own account", not me["ok"] and "sendiri" in err(me) and sql("select aktif::text from users where nrp='TEST001'") == "true", me)
    check("the admin-role counter and flags stay consistent after all of this", rpc("apiSettingOverview", TA)["result"]["users"]["locked"] == 0)
finally:
    subprocess.run(["bash", f"{ROOT}/api/test/cleanup.sh"], capture_output=True)
    check(f"cleanup restores the user count ({USERS0}); no audit rows of TEST users left", sql("select count(*) from users") == USERS0 and sql("select count(*) from audit_log where user_id in (select id from users where nrp like 'TEST00%')") == "0")
print("\nFAILED: " + ", ".join(fails) if fails else "\nALL PASSED"); sys.exit(1 if fails else 0)
