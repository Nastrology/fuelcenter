#!/usr/bin/env python3
"""E2E for Transfer-mode input: the fuelman only picks the jalur. FT = picked after login, tandon = jalur default, flow awal = admin setting /
last flow akhir, date+time = the moment of entry, shift = automatic with a manual choice. The server decides; the browser cannot override."""
import datetime, json, subprocess, sys, urllib.request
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
def wita(): return datetime.datetime.now(datetime.timezone.utc) + datetime.timedelta(hours=8)
def rule(dt, choice=None):      # the documented rule, written independently of the server code
    m = dt.hour * 60 + dt.minute; s1, s2 = 300, 1020; d = dt.date(); y = d - datetime.timedelta(days=1)
    auto = (d, 1) if s1 <= m < s2 else (d, 2) if m >= s2 else (y, 2)
    if choice in (None, "", "auto"): return (str(auto[0]), auto[1]), False
    want = int(choice)
    if want == auto[1]: return (str(auto[0]), auto[1]), False
    return ((str(d) if (want == 1 and m >= s1) else str(y)), want), True

subprocess.run(["bash", f"{ROOT}/api/test/cleanup.sh"], capture_output=True)
BASE = sql("select (select count(*) from users), (select count(*) from transfers), (select count(*) from jalur), (select count(*) from jalur where fm_awal is not null)")
h = subprocess.check_output(["node","--input-type=module","-e",'import b from "bcryptjs";console.log(b.hashSync("%s",10))' % PW], cwd=f"{ROOT}/api").decode().strip()
sql(f"""insert into users (nrp,nama,role,mode,password_hash,wajib_ganti_password) values
 ('TEST001','T ADMIN','ADMIN','GENERAL','{h}',false),('TEST002','T FM','FUELMAN','GENERAL','{h}',false),
 ('TEST003','T FM2','FUELMAN','GENERAL','{h}',false),('TEST005','T GL','GL','GENERAL','{h}',false)""")
sql("""insert into jalur (kode,nama,aktif,urut,transfer,bongkar,tandon_default) values
 ('TESTJALUR 3','TESTJALUR 3',true,903,true,false,'FS11'),('TESTJALUR 4','TESTJALUR 4',true,904,true,false,'FS12'),
 ('TESTJALUR 5','TESTJALUR 5',true,905,true,false,null),('TESTJALUR 6','TESTJALUR 6',false,906,true,false,'FS11'),('TESTJALUR 7','TESTJALUR 7',true,907,false,true,'FS11'),
 ('TESTJALUR 8','TESTJALUR 8',true,908,true,false,'FS11')""")
# a jalur without any history needs a flow awal set by the admin before fuelmen can save on it (TESTJALUR 8 deliberately has none)
FM3, FM4 = 1000, 500
sql(f"update jalur set fm_awal={FM3}, fm_awal_at=now() - interval '1 minute' where kode='TESTJALUR 3'; update jalur set fm_awal={FM4}, fm_awal_at=now() - interval '1 minute' where kode='TESTJALUR 4'")
login = lambda n, mode="GENERAL": rpc("apiLogin", n, PW, mode)["result"]["token"]
try:
    TA = login("TEST001"); TG = login("TEST005"); TF = login("TEST002"); TF3 = login("TEST003")

    print("A. FT is chosen after login and travels in the session")
    p0 = rpc("apiTransferPrep", TF, "TESTJALUR 3"); check("no FT yet -> 'Pilih FT dulu'", not p0["ok"] and "Pilih FT" in err(p0), p0)
    for bad, why in (("FS11", "a tandon is not an FT"), ("NOPE", "unknown"), ("", "empty")):
        r = rpc("apiSetFt", TF, bad); check(f"apiSetFt '{bad}' refused ({why})", not r["ok"], r)
    check("a General-mode session cannot pick an FT", not rpc("apiSetFt", TA, "2505")["ok"] and "Mode Transfer" in err(rpc("apiSetFt", TA, "2505")))
    sf = rpc("apiSetFt", TF, " 2505 "); T2 = sf["result"]["token"] if sf["ok"] else ""
    check("valid FT (trimmed) returns a new token carrying the FT", sf["ok"] and sf["result"]["ft"] == "2505" and len(T2) > 50, sf)
    me = rpc("apiCheck", T2)["result"]; check("apiCheck shows mode TRANSFER and ft 2505; the old token still has none", me["mode"] == "TRANSFER" and me["ft"] == "2505" and rpc("apiCheck", TF)["result"]["ft"] == "", me)
    T3 = rpc("apiSetFt", TF3, "2506")["result"]["token"]

    print("B. what the form shows (apiTransferPrep)")
    now = wita(); (exp_d, exp_s), _ = rule(now)
    p = rpc("apiTransferPrep", T2, "TESTJALUR 3"); pr = p["result"] if p["ok"] else {}
    base = pr.get("flowAwal")
    check("flow awal of a jalur without history = the admin's setting", base == FM3 and pr.get("sumber") == "setting admin", pr)
    check("FT from login, tandon from the jalur, date/shift/fill number from the clock", p["ok"] and pr["ft"] == "2505" and pr["tandon"] == "FS11" and pr["tanggal"] == exp_d and pr["shift"] == exp_s and pr["pengisian"] == 1 and pr["manual"] is False and pr["shiftOtomatis"] == exp_s, pr)
    check("input time is the current time (HH:MM within 2 minutes)", abs((int(pr["jam"][:2]) * 60 + int(pr["jam"][3:])) - (now.hour * 60 + now.minute)) <= 2, pr.get("jam"))
    for label, jl, msg in (("none chosen", "", "Pilih jalur"), ("unknown", "Jalur 99", "belum terdaftar"), ("no default tandon", "TESTJALUR 5", "belum punya tandon"), ("inactive", "TESTJALUR 6", "dinonaktifkan"), ("bongkar only", "TESTJALUR 7", "tidak dipakai untuk transfer")):
        r = rpc("apiTransferPrep", T2, jl); check(f"jalur {label} -> clear message", not r["ok"] and msg in err(r), r)

    print("C. saving: the browser sends only jalur + flow akhir; the server fills the rest")
    s1 = rpc("apiFuelSave", T2, "TRANSFER", [{"JALUR": "testjalur 3", "END_FLOW": str(base + 100)}]); r1 = s1["result"][0] if s1["ok"] else {}
    check("saved: DARI=tandon, KE=FT, START_FLOW=admin/last, today's date + automatic shift, fill 1, creator", s1["ok"] and (r1["DARI"], r1["KE"], r1["START_FLOW"], r1["END_FLOW"], r1["TANGGAL"], r1["SHIFT"], r1["PENGISIAN"], r1["JALUR"], r1["CREATED_BY"]) == ("FS11", "2505", base, base + 100, exp_d, exp_s, 1, "TESTJALUR 3", "T FM"), s1)
    check("input time recorded (JAM + WAKTU_INPUT) and no manual-shift note", len(r1.get("JAM", "")) == 5 and r1.get("WAKTU_INPUT", "").startswith(exp_d[:4]) and "manual" not in str(r1.get("KETERANGAN", "")), r1)
    ty = rpc("apiFuelSave", T2, "TRANSFER", [{"JALUR": "TESTJALUR 3", "END_FLOW": base + 250, "DARI": "FS12", "KE": "2506", "START_FLOW": 5, "TANGGAL": "2000-01-01", "PENGISIAN": 1}]); r2 = ty["result"][0] if ty["ok"] else {}
    check("tampering is ignored: DARI/KE/START_FLOW/TANGGAL/PENGISIAN sent by the client change nothing; the chain continues from the last flow akhir", ty["ok"] and (r2["DARI"], r2["KE"], r2["START_FLOW"], r2["TANGGAL"], r2["PENGISIAN"]) == ("FS11", "2505", base + 100, exp_d, 2), ty)
    for label, rec, msg in (("empty flow akhir", {"JALUR": "TESTJALUR 3", "END_FLOW": ""}, "Isi flow akhir"), ("flow akhir not above flow awal", {"JALUR": "TESTJALUR 3", "END_FLOW": base + 250}, "lebih besar dari flow awal"),
                            ("no jalur", {"END_FLOW": 99999}, "Pilih jalur"), ("jalur without tandon", {"JALUR": "TESTJALUR 5", "END_FLOW": 99999}, "belum punya tandon"), ("flow akhir text", {"JALUR": "TESTJALUR 3", "END_FLOW": "abc"}, "Isi flow akhir")):
        r = rpc("apiFuelSave", T2, "TRANSFER", [rec]); check(f"{label} -> refused: {msg}", not r["ok"] and msg in err(r), r)
    n8 = rpc("apiFuelSave", T2, "TRANSFER", [{"JALUR": "TESTJALUR 8", "END_FLOW": 99999}])
    check("jalur with no history and no admin flow awal -> refused: Flow awal ... belum diatur admin", not n8["ok"] and "Flow awal jalur TESTJALUR 8 belum diatur admin" in err(n8), n8)
    lst = rpc("apiFuelList", TA, "TRANSFER", exp_d, exp_d)["result"]; mine = [x for x in lst if x["CREATED_BY"] == "T FM"]
    check("list rows carry JAM and WAKTU_INPUT for the screen", len(mine) == 2 and all(x["JAM"] and x["WAKTU_INPUT"] for x in mine), mine[:1])

    print("D. flow awal is set by the admin")
    ps = rpc("apiSettingGet", TA)["result"]["jalur"]; jj = {j["kode"]: j for j in ps}["TESTJALUR 3"]
    check("admin list shows the effective flow awal and where it comes from", jj["fm_awal"] == FM3 and jj["fm_awal_efektif"] == base + 250 and jj["fm_awal_sumber"] == "flow akhir terakhir", jj)
    a1 = rpc("apiSettingJalurSave", TA, {"kode": "TESTJALUR 3", "fm_awal": "50.000"}); check("admin sets flow awal 50000 (Indonesian thousands accepted)", a1["ok"] and a1["result"]["fm_awal"] == 50000 and a1["result"]["fm_awal_sumber"] == "setting admin", a1)
    pa = rpc("apiTransferPrep", T2, "TESTJALUR 3")["result"]; check("the next transfer starts from the admin value", pa["flowAwal"] == 50000 and pa["sumber"] == "setting admin", pa)
    s3 = rpc("apiFuelSave", T2, "TRANSFER", [{"JALUR": "TESTJALUR 3", "END_FLOW": 50120}]); check("saved with START_FLOW 50000", s3["ok"] and s3["result"][0]["START_FLOW"] == 50000, s3)
    check("afterwards it continues from that flow akhir", rpc("apiTransferPrep", T2, "TESTJALUR 3")["result"]["flowAwal"] == 50120)
    rpc("apiSettingJalurSave", TA, {"kode": "TESTJALUR 3", "fm_awal": "50000"})
    check("re-saving the jalur form with the SAME value does not reset the chain", rpc("apiTransferPrep", T2, "TESTJALUR 3")["result"]["flowAwal"] == 50120)
    rr = rpc("apiSettingJalurSave", TA, {"kode": "TESTJALUR 3", "fm_awal": "50000", "fm_awal_reset": True})
    check("'meter direset' (fm_awal_reset) with the SAME value takes over again", rr["ok"] and rpc("apiTransferPrep", T2, "TESTJALUR 3")["result"]["flowAwal"] == 50000, rr)
    # (a second transfer from 50000 on the same day would hit the unique key tanggal+dari+jalur+flow_awal -> 409; not exercised here)
    rpc("apiSettingJalurSave", TA, {"kode": "TESTJALUR 3", "fm_awal": "50000", "fm_awal_reset": False})
    check("unticked reset + same value changes nothing (still the admin value from the reset)", rpc("apiTransferPrep", T2, "TESTJALUR 3")["result"]["flowAwal"] == 50000)
    rpc("apiSettingJalurSave", TA, {"kode": "TESTJALUR 3", "fm_awal": "9000"})
    check("changing it (meter replaced) takes over again", rpc("apiTransferPrep", T2, "TESTJALUR 3")["result"] ["flowAwal"] == 9000)
    rpc("apiSettingJalurSave", TA, {"kode": "TESTJALUR 3", "fm_awal": ""})
    check("clearing it returns to the last flow akhir", rpc("apiTransferPrep", T2, "TESTJALUR 3")["result"]["flowAwal"] == 50120)
    check("negative flow awal refused", not rpc("apiSettingJalurSave", TA, {"kode": "TESTJALUR 3", "fm_awal": "-5"})["ok"])
    cf = json.load(urllib.request.urlopen(urllib.request.Request(A + "/sync", json.dumps({"key": dict(l.strip().split("=", 1) for l in open(f"{ROOT}/.env") if "=" in l)["SYNC_KEYS"].split(",")[0], "action": "config", "ft": "2505"}).encode(), {"Content-Type": "text/plain"})))
    check("the field app's config offers the same effective flow awal for the jalur", {x["jalur"]: x for x in cf["jalur"]}["TESTJALUR 3"]["fmAwal"] == 50120)

    print("E. shift: automatic, with a manual choice")
    now = wita(); (d_auto, s_auto), _ = rule(now); other = 2 if s_auto == 1 else 1
    (d_m, s_m), manual = rule(now, other)
    pm = rpc("apiTransferPrep", T3, "TESTJALUR 4", str(other))["result"]
    check(f"choosing shift {other} instead of automatic shift {s_auto}: the most recent started occurrence ({d_m})", (pm["tanggal"], pm["shift"], pm["manual"], pm["shiftOtomatis"]) == (d_m, s_m, True, s_auto), pm)
    pc = rpc("apiTransferPrep", T3, "TESTJALUR 4", str(s_auto))["result"]; check("choosing the same shift as automatic is not 'manual'", pc["manual"] is False and (pc["tanggal"], pc["shift"]) == (d_auto, s_auto), pc)
    pz = rpc("apiTransferPrep", T3, "TESTJALUR 4", "auto")["result"]; check("'auto' / empty = automatic", pz["manual"] is False and pz["shift"] == s_auto)
    check("shift 3 refused", not rpc("apiTransferPrep", T3, "TESTJALUR 4", "3")["ok"])
    sm = rpc("apiFuelSave", T3, "TRANSFER", [{"JALUR": "TESTJALUR 4", "SHIFT": str(other), "END_FLOW": 700}]); rm = sm["result"][0] if sm["ok"] else {}
    check("saved on the chosen shift with a visible '[shift dipilih manual]' note and the REAL input time", sm["ok"] and (rm["TANGGAL"], rm["SHIFT"]) == (d_m, s_m) and rm["KETERANGAN"].startswith("[shift dipilih manual]") and rm["JAM"] and rm["START_FLOW"] == FM4, sm)
    sa = rpc("apiFuelSave", T3, "TRANSFER", [{"JALUR": "TESTJALUR 4", "SHIFT": "auto", "END_FLOW": 900}]); ra = sa["result"][0] if sa["ok"] else {}
    check("shift 'auto' saved on the clock's shift without the note", sa["ok"] and ra["SHIFT"] == s_auto and "manual" not in ra["KETERANGAN"] and ra["START_FLOW"] == 700, sa)

    print("F. editing, ownership, and the General-mode admin form")
    ed = rpc("apiFuelSave", T2, "TRANSFER", [{"ID": r1["ID"], "JALUR": "TESTJALUR 4", "DARI": "FS12", "KE": "2506", "START_FLOW": 1, "SHIFT": "2", "END_FLOW": base + 130, "KETERANGAN": "diubah"}]); re_ = ed["result"][0] if ed["ok"] else {}
    check("own transfer: only flow akhir / notes change; jalur, FT, tandon, flow awal, date and shift stay", ed["ok"] and (re_["JALUR"], re_["DARI"], re_["KE"], re_["START_FLOW"], re_["TANGGAL"], re_["SHIFT"], re_["END_FLOW"], re_["KETERANGAN"]) == ("TESTJALUR 3", "FS11", "2505", base, exp_d, exp_s, base + 130, "diubah"), ed)
    bad = rpc("apiFuelSave", T2, "TRANSFER", [{"ID": r1["ID"], "JALUR": "TESTJALUR 3", "END_FLOW": base - 5}]); check("editing flow akhir below flow awal refused", not bad["ok"] and "lebih besar" in err(bad), bad)
    ot = rpc("apiFuelSave", T3, "TRANSFER", [{"ID": r1["ID"], "JALUR": "TESTJALUR 3", "END_FLOW": base + 140}]); check("another fuelman cannot edit it", not ot["ok"] and "diinput oleh user lain" in err(ot), ot)
    adm = rpc("apiFuelSave", TG, "TRANSFER", [{"ID": r1["ID"], "TANGGAL": exp_d, "SHIFT": 1, "PENGISIAN": 1, "DARI": "FS12", "KE": "2506", "JALUR": "TESTJALUR 3", "START_FLOW": 12, "END_FLOW": 99}]); ar = adm["result"][0] if adm["ok"] else {}
    check("a General-mode admin keeps the full form: can correct route, FT and start flow (not overridden)", adm["ok"] and (ar["DARI"], ar["KE"], ar["START_FLOW"], ar["SHIFT"]) == ("FS12", "2506", 12, 1), adm)
    check("a General-mode transfer has no automatic input time (it may be a back-dated entry)", ar["JAM"] == "" or ar["JAM"] == r1["JAM"], ar)
finally:
    subprocess.run(["bash", f"{ROOT}/api/test/cleanup.sh"], capture_output=True)
    left = sql("select (select count(*) from users), (select count(*) from transfers), (select count(*) from jalur), (select count(*) from jalur where fm_awal is not null)")
    check(f"cleanup: users|transfers|jalur|jalur with fm_awal back to {BASE}", left == BASE, left)
print("\nFAILED: " + ", ".join(fails) if fails else "\nALL PASSED"); sys.exit(1 if fails else 0)
