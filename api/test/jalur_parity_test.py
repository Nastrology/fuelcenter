#!/usr/bin/env python3
"""E2E for jalur active/inactive parity: the admin's JALUR & TANDON setting (jalur.aktif / transfer / bongkar, written through apiSettingJalurSave)
is the single source of truth. For a TEST jalur (TESTJALUR 90) every state of (aktif, transfer, bongkar) is checked against EVERY place that offers or
accepts a jalur: /api/fuel/init + admin settings, the page lists (web TRANSFER form, PENERIMAAN form incl. the unified one, Transfer-mode login), web transfer
save, web receiving save, ticked-fuelman receiving, transfer-prep (Transfer-mode login), field-app config + sync event, jalur-last, reports/dashboard rows.
Everything is restored/removed afterwards (TESTJALUR 90, TEST users, TS-PAR-* rows)."""
import json, os, subprocess, sys, urllib.request, urllib.error, urllib.parse, datetime
from _testenv import TEST_USER_PASSWORD as PW, TEST_NEW_PASSWORD as NEW_PW
A = "http://localhost:3100"; ROOT = __file__.rsplit("/api/test/", 1)[0]
KEY = dict(l.strip().split("=", 1) for l in open(f"{ROOT}/.env") if "=" in l)["SYNC_KEYS"].split(",")[0]
fails = []; J = "TESTJALUR 90"
def sql(q): return subprocess.check_output(["docker","exec","fuelcenter-db","psql","-U","fuelcenter","-d","fuelcenter","-Atc",q]).decode().strip()
def call(method, path, token=None, body=None):
    h = {"content-type": "application/json"}
    if token: h["authorization"] = "Bearer " + token
    req = urllib.request.Request(A + path, None if body is None else json.dumps(body).encode(), h, method=method)
    try:
        with urllib.request.urlopen(req) as r: return r.status, json.loads(r.read() or b"null")
    except urllib.error.HTTPError as e:
        raw = e.read()
        try: return e.code, json.loads(raw or b"null")
        except ValueError: return e.code, raw.decode(errors="replace")
def rpc(fn, *args):
    req = urllib.request.Request(f"{A}/rpc/{fn}", json.dumps({"args": list(args)}).encode(), {"content-type": "application/json"})
    return json.load(urllib.request.urlopen(req))
def sync(body):
    req = urllib.request.Request(A + "/sync", json.dumps({"key": KEY, **body}).encode(), {"Content-Type": "text/plain;charset=utf-8"})
    return json.load(urllib.request.urlopen(req))
def check(name, cond, detail=""):
    print(("  ok   " if cond else "  FAIL ") + name + (f"   [{str(detail)[:300]}]" if (detail != "" and not cond) else ""))
    if not cond: fails.append(name)
err = lambda j: (j or {}).get("error", "") if isinstance(j, dict) else str(j)
TODAY = (datetime.datetime.now(datetime.timezone.utc) + datetime.timedelta(hours=8)).strftime("%Y-%m-%d")

def page_lists(init, mode):
    """what the page's own code (fc-admin.js applyJalur + helpers) offers in each list, for this server answer"""
    js = r'''const fs=require("fs");const src=fs.readFileSync(process.argv[1],"utf8"),J=process.argv[2];const [init,mode]=JSON.parse(fs.readFileSync(0,"utf8"));
const body="var S={mode:"+JSON.stringify(mode)+"}, JALUR_ALL=['Jalur 1'], JALUR_TRF=JALUR_ALL, JALUR_RCV=JALUR_ALL;"+src+";applyJalur(arguments[2]);return {TRF:JALUR_TRF,RCV:JALUR_RCV,REP:FCjalurRep(''),SHOW0:FCjalurShow(arguments[3],0),SHOW1:FCjalurShow(arguments[3],1),OPT:FCjalurOpts(JALUR_TRF,'')};";
console.log(JSON.stringify(new Function("esc","n0",body)(String,String,init,J)));'''
    out = subprocess.run(["node", "-e", js, f"{ROOT}/api/public/fc-admin.js", J], input=json.dumps([init, mode]).encode(), capture_output=True)
    if out.returncode: print(out.stderr.decode()[:500])
    return json.loads(out.stdout.decode() or "{}")

prev_cfg = sql("select value::text from settings where key='APP_CFG'")
subprocess.run(["bash", f"{ROOT}/api/test/cleanup.sh"], capture_output=True)
LEFT_Q = "select (select count(*) from users), (select count(*) from jalur), (select count(*) from transfers), (select count(*) from receivings), (select count(*) from transport_trucks), (select count(*) from sync_events), (select count(*) from settings)"
BASE = sql(LEFT_Q); real_before = sql("select string_agg(kode||':'||aktif||':'||transfer||':'||bongkar||':'||coalesce(tandon_default,''), ',' order by kode) from jalur where kode !~* '^TEST'")
sql("insert into settings (key,value) values ('APP_CFG', '{\"maksMajuJam\": 1000000}'::jsonb) on conflict (key) do update set value = settings.value || '{\"maksMajuJam\": 1000000}'::jsonb")
h = subprocess.check_output(["node","--input-type=module","-e",'import b from "bcryptjs";console.log(b.hashSync("%s",10))' % PW], cwd=f"{ROOT}/api").decode().strip()
sql(f"""insert into users (nrp,nama,role,mode,password_hash,wajib_ganti_password,boleh_terima) values
 ('TEST001','T ADMIN','ADMIN','GENERAL','{h}',false,false),('TEST002','T FM TRF','FUELMAN','GENERAL','{h}',false,false),('TEST005','T FM TERIMA','FUELMAN','GENERAL','{h}',false,true)""")
sql("insert into transport_trucks (nopol,no_lambung,t2_depan,t2_belakang,kepekaan_depan,kepekaan_belakang,masa_valid) values ('TS1234PA','PA-TEST',170,170,0.2,0.25,'2030-12-31')")
sql(f"insert into jalur (kode,nama,aktif,urut,transfer,bongkar,tandon_default) values ('{J}','{J}',true,990,true,true,'FS11')")
n = [0]
try:
    login = lambda nrp, mode: call("POST", "/api/auth/login", None, {"nrp": nrp, "password": PW, "mode": mode})[1]["token"]
    TA = login("TEST001", "GENERAL"); TR = login("TEST005", "RECEIVING"); TF0 = login("TEST002", "TRANSFER")
    s, sf = call("POST", "/api/auth/ft", TF0, {"ft": "2505"}); TF = sf["token"]
    set_j = lambda **k: rpc("apiSettingJalurSave", TA, {"kode": J, **{a: str(int(b)) for a, b in k.items()}})
    last_end = [0]

    def state(act, trf, bon):
        r = set_j(aktif=act, transfer=trf, bongkar=bon); assert r["ok"], r
        tag = f"[aktif={int(act)} transfer={int(trf)} bongkar={int(bon)}]"
        n[0] += 1; i = n[0]
        # 1. what the server offers: apiFuelInit (forms, via rpc) / REST init / admin settings screen
        init = rpc("apiFuelInit", TA)["result"]; fj = {x["kode"]: x for x in init["jalur"]}[J]
        check(f"{tag} apiFuelInit carries the flags", (fj["aktif"], fj["transfer"], fj["bongkar"]) == (act, trf, bon), fj)
        sj = {x["kode"]: x for x in rpc("apiSettingGet", TA)["result"]["jalur"]}[J]
        check(f"{tag} admin screen (apiSettingGet) agrees", (sj["aktif"], sj["transfer"], sj["bongkar"]) == (act, trf, bon), sj)
        s, ri = call("GET", "/api/fuel/init", TA); rj = {x["kode"]: x for x in ri["jalur"]}[J]
        check(f"{tag} REST /api/fuel/init agrees", (rj["aktif"], rj["transfer"], rj["bongkar"]) == (act, trf, bon), rj)
        # 2. the page's own lists
        for mode in ("GENERAL", "TRANSFER"):
            L = page_lists(init, mode)
            want_t = act and trf and (mode == "GENERAL" or True)    # FS11 is an active maintank, so the Transfer-mode tandon rule passes too
            check(f"{tag} page lists ({mode}): web TRANSFER form offers it iff active+transfer; PENERIMAAN form iff active+bongkar", (J in L["TRF"]) == want_t and (J in L["RCV"]) == (act and bon), L)
            check(f"{tag} page ({mode}): report/dashboard rows hide an inactive jalur without data and show it with data", L["SHOW0"] == act and L["SHOW1"] is True and ((J in L["REP"]) == act), L)
        # 3. web transfer save (admin)
        base = {"TANGGAL": "2030-01-05", "SHIFT": 1, "PENGISIAN": 1, "DARI": "FS11", "KE": "2505", "JALUR": J}
        t = rpc("apiFuelSave", TA, "TRANSFER", [{**base, "START_FLOW": last_end[0], "END_FLOW": last_end[0] + 10}])
        if act and trf: check(f"{tag} web transfer save accepted", t["ok"], t); last_end[0] += 10 if t["ok"] else 0
        else: check(f"{tag} web transfer save refused ({'dinonaktifkan' if not act else 'tidak dipakai untuk transfer'})", not t["ok"] and ("dinonaktifkan" in err(t) if not act else "tidak dipakai untuk transfer" in err(t)), t)
        # 4. web receiving save (admin), then a ticked fuelman's dry run (same server rule, plus the field checks)
        rec = {"tanggal": "2030-01-05", "shift": 1, "storage": "FS11", "jalur": J, "nopol": "TS1234PA", "no_po": "PO-TEST-PAR", "kapasitas": 8000, "visual": "BERSIH", "no_dokumen": f"DO-TEST-PAR-{i}"}
        s, j = call("POST", "/api/fuel/PENERIMAAN", TA, {**rec, "flow_awal": 0, "flow_akhir": 8000})
        if act and bon: check(f"{tag} web receiving save accepted", s == 200, (s, j))
        else: check(f"{tag} web receiving save refused", s == 400 and ("dinonaktifkan" in err(j) if not act else "tidak dipakai untuk bongkar" in err(j)), (s, j))
        s, j = call("POST", "/api/fuel/PENERIMAAN?cek=1", TR, {**rec, "tanggal": TODAY, "no_dokumen": f"DO-TEST-PAR-F{i}"})
        check(f"{tag} ticked fuelman receiving (dry run): {'accepted' if act and bon else 'refused'} like the admin", (s == 200) == (act and bon) and (act and bon or s == 400), (s, j))
        # 5. Transfer-mode login: transfer-prep
        s, j = call("GET", f"/api/fuel/transfer-prep?jalur={urllib.parse.quote(J)}", TF)
        check(f"{tag} transfer-prep (Transfer-mode login) {'accepted' if act and trf else 'refused'}", (s == 200) == (act and trf), (s, j))
        # 6. field app: config + sync event
        cfg = sync({"action": "config", "ft": "2505"}); lst = {x["jalur"]: x for x in cfg["jalur"]}
        check(f"{tag} app config lists it iff active+transfer (and flags it aktif:true)", (J in lst) == (act and trf) and (J not in lst or lst[J]["aktif"] is True), list(lst))
        rid = f"TS-PAR-{i}"
        rec_ev = {"waktu": "2030-01-06 08:30:00", "site": "BIB", "nrp": "TEST002", "nama": "T FM", "ft": "2505", "jalur": J, "tandon": "FS11", "tangkiTera": "FS11", "fmAwal": 1000 + i * 100, "fmAkhir": 1050 + i * 100,
                  "volFm": 50, "teraAwal": None, "teraAkhir": None, "teraAwalL": "", "teraAkhirL": "", "volTera": "", "selisih": "", "selisihPct": "", "lat": None, "lon": None, "akurasi": None, "id": rid, "device": "TEST-HP1", "appVersion": "9.5"}
        out = sync({"events": [{"eid": f"t:{rid}", "type": "transfer", "record": rec_ev}], "ask": [], "device": "TEST-HP1"})
        stored = sql(f"select count(*) from transfers where client_id='{rid}'") == "1"; er = sql(f"select coalesce(error,'') from sync_events where eid='t:{rid}'")
        check(f"{tag} sync event: {'applied' if act and trf else 'refused with the same reason as the web'}", out["done"] == [f"t:{rid}"] and stored == (act and trf) and (not (act and trf) and (("dinonaktifkan" in er) if not act else ("tidak dipakai untuk transfer" in er)) or (act and trf and er == "")), (out, er))
        # 7. jalur-last: history stays readable for editing an old row (also when inactive), carries aktif; unregistered names have no chain
        s, jl = call("GET", f"/api/fuel/jalur-last?jalur={urllib.parse.quote(J)}&tanggal=2030-02-01&shift=2", TA)
        check(f"{tag} jalur-last: history of the jalur with its aktif flag", s == 200 and jl and jl["aktif"] is act and jl["end"] > 0, (s, jl))
    s, jl = call("GET", "/api/fuel/jalur-last?jalur=" + urllib.parse.quote("Nope 90") + "&tanggal=2030-02-01", TA)
    check("jalur-last: an unregistered jalur name has no chain (null)", s == 200 and jl is None, (s, jl))

    print("A. active, transfer + bongkar")
    state(True, True, True)
    print("B. switched off by the admin")
    state(False, True, True)
    print("C. back on, transfer only (not bongkar)")
    state(True, True, False)
    print("D. bongkar only (not transfer)")
    state(True, False, True)
    print("E. inactive and not even flagged (every flag off)")
    state(False, False, False)
    print("F. restored active again: everything offers it again")
    state(True, True, True)

    print("G. an old row keeps its jalur when the admin switches it off (editing stays possible, new use refused)")
    set_j(aktif=False)
    row = sql(f"select id from transfers where jalur='{J}' and tanggal='2030-01-05' order by flow_awal limit 1")
    s, ed = call("POST", "/api/fuel/TRANSFER", TA, {"id": row, "tanggal": "2030-01-05", "shift": 1, "pengisian": 1, "dari": "FS11", "ke": "2505", "jalur": J, "flow_awal": 0, "flow_akhir": 11, "keterangan": "edit"})
    check("editing an old transfer on the now inactive jalur is still allowed (value unchanged)", s == 200, (s, ed))
    set_j(aktif=True)
finally:
    subprocess.run(["bash", f"{ROOT}/api/test/cleanup.sh"], capture_output=True)
    if prev_cfg: sql("update settings set value=$q$%s$q$::jsonb where key='APP_CFG'" % prev_cfg)
    else: sql("delete from settings where key='APP_CFG'")
    check("TESTJALUR removed, counts restored (users jalur transfers receivings trucks sync_events settings)", sql(LEFT_Q) == BASE, (sql(LEFT_Q), BASE))
    check("real jalur untouched (flags and default tandon)", sql("select string_agg(kode||':'||aktif||':'||transfer||':'||bongkar||':'||coalesce(tandon_default,''), ',' order by kode) from jalur where kode !~* '^TEST'") == real_before)
print("\nFAILED: " + ", ".join(fails) if fails else "\nALL PASSED"); sys.exit(1 if fails else 0)
