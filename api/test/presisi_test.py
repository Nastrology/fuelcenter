#!/usr/bin/env python3
"""E2E for presisi + dashboard: compares apiMonthData for 2026-11 with the old workbook's _REKAP_* sheets, then tests
staged upload, master edits, periode, permissions and the dashboard. Restores/cleans everything it touches."""
import json, subprocess, sys, urllib.request
import openpyxl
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

prev_periode = sql("select value::text from settings where key='PERIODE'")
prev_dash = sql("select value::text from settings where key='DASH_CFG'")
subprocess.run(["bash", f"{ROOT}/api/test/cleanup.sh"], capture_output=True)
LEFT_Q = "select (select count(*) from users), (select count(*) from ss6_transactions), (select count(*) from sap_movements), (select count(*) from units), (select count(*) from unit_aliases), (select count(*) from upload_staging), (select count(*) from upload_batches where status='OPEN')"; BASE = sql(LEFT_Q)   # counts before the test (real data), cleanup must restore them
h = subprocess.check_output(["node","--input-type=module","-e",'import b from "bcryptjs";console.log(b.hashSync("%s",10))' % PW], cwd=f"{ROOT}/api").decode().strip()
sql(f"""insert into users (nrp,nama,role,mode,password_hash,wajib_ganti_password) values
 ('TEST001','T ADMIN','ADMIN','GENERAL','{h}',false),('TEST002','T FM','FUELMAN','GENERAL','{h}',false),('TEST003','T ADM TRF','ADMIN','TRANSFER','{h}',false)""")
sql("insert into jalur (kode,nama,aktif,urut,transfer,bongkar) values ('TESTJALUR 1','TESTJALUR 1',true,901,true,true),('TESTJALUR 3','TESTJALUR 3',true,903,true,false),('TESTJALUR 4','TESTJALUR 4',true,904,true,true),('TESTJALUR1','TESTJALUR1',true,905,true,true) on conflict do nothing")
tok = lambda n: rpc("apiLogin", n, PW, "GENERAL")["result"]["token"]
try:
    T = tok("TEST001"); TF = tok("TEST002"); TT = tok("TEST003")

    print("A. apiMonthData(2026-11) vs old workbook sheets (_REKAP_UNIT / _REKAP_HARIAN / _REKAP_FT / _REKAP_BELUM)")
    m = rpc("apiMonthData", T, "2026-11"); check("responds", m["ok"], m)
    d = m["result"]
    check("shape: month, months, periode, daysInMonth=30, maintank, units, user", d["month"]=="2026-11" and "2026-11" in d["months"] and d["daysInMonth"]==30 and d["maintank"]==["FS11","FS12","FS13","FS14","FS15"] and len(d["units"])==1652 and d["user"]["role"]=="ADMIN", {k: d[k] for k in ("month","months","periode","daysInMonth")})
    check("units keep master order (DA48121, A25021 first)", d["units"][0][0]=="DA48121" and d["units"][1][0]=="A25021", d["units"][:2])
    wb = openpyxl.load_workbook(f"{ROOT}/source/MASTER DATA SAP SS6 TAHUN 2026.xlsx", read_only=True, data_only=True)
    code = lambda v: (str(v).strip()[:-2] if str(v).strip().endswith(".0") else str(v).strip())
    def rows(name): return [r for i, r in enumerate(wb[name].iter_rows(values_only=True)) if i and r and r[0]]
    ref_u = {(int(str(r[0])[8:10]), code(r[1]).upper()): (float(r[2] or 0), float(r[3] or 0)) for r in rows("_REKAP_UNIT")}
    got_u = {(x[1], d["units"][x[0]][0].upper()): (x[2], x[3]) for x in d["ud"]}
    bad = [k for k in ref_u if k not in got_u or abs(ref_u[k][0]-got_u[k][0])>0.5 or abs(ref_u[k][1]-got_u[k][1])>0.5]
    extra = [k for k in got_u if k not in ref_u and (abs(got_u[k][0])>0.5 or abs(got_u[k][1])>0.5)]
    check(f"_REKAP_UNIT: {len(ref_u)} unit-day rows identical (ss6 + sap)", not bad and not extra, (len(bad), bad[:3], len(extra), extra[:3]))
    ref_h = {int(str(r[0])[8:10]): [float(x or 0) for x in r[1:5]] for r in rows("_REKAP_HARIAN")}
    got_h = {x[0]: x[1:] for x in d["har"]}
    badh = [k for k in ref_h if k not in got_h or any(abs(a-b)>0.5 for a, b in zip(ref_h[k], got_h[k]))]
    check(f"_REKAP_HARIAN: {len(ref_h)} days identical (trx, SS6, SAP non-maintank, SAP maintank)", not badh and set(got_h)==set(ref_h), (badh[:3], sorted(set(got_h)^set(ref_h))))
    ref_f = {(int(str(r[0])[8:10]), code(r[1]).upper()): (float(r[2] or 0), float(r[3] or 0)) for r in rows("_REKAP_FT")}
    got_f = {(x[1], x[0].upper()): (x[2], x[3]) for x in d["fd"]}
    badf = [k for k in ref_f if k not in got_f or abs(ref_f[k][0]-got_f[k][0])>0.5 or abs(ref_f[k][1]-got_f[k][1])>0.5]
    check(f"_REKAP_FT: {len(ref_f)} gas-station-day rows identical", not badf, badf[:3])
    check("_REKAP_BELUM empty in workbook and here", len(rows("_REKAP_BELUM"))==0 and d["belum"]==[], d["belum"][:3])
    check("default month (no arg) = active period", rpc("apiMonthData", T, "")["result"]["month"]=="2026-11")

    print("B. transactions, master, recommend")
    tr = rpc("apiTransactions", T, "A25001", "2026-11-01")["result"]
    check("apiTransactions: ss6 and sap rows for one unit/day", len(tr["ss6"])>0 and len(tr["sap"])>0 and abs(sum(x[4] for x in tr["ss6"])-ref_u[(1,"A25001")][0])<0.5 and abs(sum(x[7] for x in tr["sap"])-ref_u[(1,"A25001")][1])<0.5, tr["ss6"][:1])
    ms = rpc("apiMaster", T)["result"]; check("apiMaster: 2193 alias rows [row,jenis,owner,type,alias,std,note]", len(ms)==2193 and len(ms[0])==7, ms[:1])
    rc = rpc("apiRecommend", T, "DA4812"); check("apiRecommend suggests DA48121", rc["ok"] and any(x["std"]=="DA48121" for x in rc["result"]), rc)

    print("C. permissions")
    for who, tk, fn_args in (("fuelman", TF, ("apiRebuild",)), ("fuelman", TF, ("apiUploadStart","SS6",1)), ("admin in TRANSFER mode", TT, ("apiSetPeriode","2030-01")), ("fuelman", TF, ("apiSaveUnit",{"alias":"x","std":"y"}))):
        r = rpc(fn_args[0], tk, *fn_args[1:]); check(f"{who} cannot {fn_args[0]}", not r["ok"] and ("izin" in r["error"] or "Mode General" in r["error"]), r)
    check("fuelman CAN read month data and dashboard", rpc("apiMonthData", TF, "2026-11")["ok"] and rpc("apiDashboard", TF, "2026-11-01", "2026-11-02")["ok"])

    print("D. master edit (apiSaveUnit)")
    units_before = sql("select count(*) from units")
    s1 = rpc("apiSaveUnit", T, {"alias":"TESTALIAS1","std":"teststd1","jenis":"dump truck","owner":"ppa","type":"T"}); check("new alias saved as new row", s1["ok"] and s1["result"]["isNew"] is True, s1)
    row = s1["result"]["row"] if s1["ok"] else 0
    ms2 = rpc("apiMaster", T)["result"]; mine = [x for x in ms2 if x[4]=="TESTALIAS1"]
    check("master lists it (std upper-cased, jenis/owner upper-cased, note defaulted)", len(ms2)==2194 and mine and mine[0][5]=="TESTSTD1" and mine[0][1]=="DUMP TRUCK" and mine[0][2]=="PPA" and mine[0][6]=="Nama beda, disamakan", mine)
    dup = rpc("apiSaveUnit", T, {"alias":"testalias1","std":"OTHER","row":1}); check("alias already used by another row -> error", not dup["ok"] and "sudah dipakai" in dup["error"], dup)
    s2 = rpc("apiSaveUnit", T, {"alias":"TESTALIAS1","std":"TESTSTD1","jenis":"DUMP TRUCK","owner":"PPA","type":"T2","row":row}); check("edit by row keeps one row", s2["ok"] and s2["result"]["isNew"] is False and len(rpc("apiMaster", T)["result"])==2194, s2)

    check("real units untouched by master edits (only +1 test unit)", sql("select count(*) from units")==str(int(units_before)+1), sql("select count(*) from units"))
    check("a unit without alias row (LB5801) survives master edits", sql("select count(*) from units where kode_standar='LB5801'")=="1")
    print("E. staged upload (add/update by key, old data stays)")
    cfg = rpc("apiUploadConfig", T)["result"]; check("apiUploadConfig: 14 SS6 + 26 SAP headers", len(cfg["SS6"])==14 and len(cfg["SAP"])==26 and cfg["aktif"]=="2026-11", cfg.get("aktif"))
    base6 = sql("select count(*) from ss6_transactions"); base_sap = sql("select count(*) from sap_movements")
    def ss6row(i, unit, vol): return [f"TEST/UP/{i}", unit, 1300000000, "2030-01-05", 1, "06:00:00", vol, 100, 2522, "X", "FM", "MOB", "2030-01-05", "06:00:00"]
    def saprow(doc, item, text, qty):
        r = [""]*26; r[0]=1300000000; r[3]="2522"; r[4]=261; r[6]=doc; r[7]=item; r[8]="2030-01-05"; r[9]=qty; r[19]="2030-01-05"; r[22]=text; r[24]="06:05:00"; return r
    ss6 = [ss6row(1,"GD7507","210,0"), ss6row(2,"testalias1","100"), ss6row(3,"ZZUNKNOWN1","50"), ss6row(1,"GD7507","999")]       # id 1 twice: last wins; ZZUNKNOWN1 not in master
    check("start", rpc("apiUploadStart", T, "SS6", len(ss6))["result"] is True)
    check("chunk 1 (rows 0-1)", rpc("apiUploadChunk", T, "SS6", 0, ss6[:2])["result"]==2)
    check("chunk 2 (rows 2-3)", rpc("apiUploadChunk", T, "SS6", 2, ss6[2:])["result"]==2)
    fin = rpc("apiUploadFinish", T, "SS6"); fr = fin["result"] if fin["ok"] else {}
    check("finish: 3 new rows (dup key collapsed), summary like the old one", fin["ok"] and fr["baru"]==3 and fr["diperbarui"]==0 and fr["ss6Rows"]==int(base6)+3 and "belumKode" in fr and "periode" in fr, fin)
    check("old rows untouched (22936 + 3)", sql("select count(*) from ss6_transactions")==str(int(base6)+3))
    check("duplicate key: last value won", sql("select volume from ss6_transactions where transaction_id='TEST/UP/1'")=="999.00")
    sapr = [saprow("TESTDOC1", 1, "GD7507.KM-1", -210), saprow("TESTDOC1", 2, "TESTALIAS1.KM-1", -100), saprow("TESTDOC2", 1, "ZZSAPUNKNOWN.KM-1", -30)]
    rpc("apiUploadStart", T, "SAP", len(sapr)); rpc("apiUploadChunk", T, "SAP", 0, sapr); fin2 = rpc("apiUploadFinish", T, "SAP")
    check("SAP finish: 3 new", fin2["ok"] and fin2["result"]["baru"]==3 and fin2["result"]["sapRows"]==int(base_sap)+3, fin2)
    again = rpc("apiUploadStart", T, "SS6", 3) and rpc("apiUploadChunk", T, "SS6", 0, ss6[:3]) and rpc("apiUploadFinish", T, "SS6")
    check("re-upload same rows -> 0 new, 3 updated (idempotent)", again["ok"] and again["result"]["baru"]==0 and again["result"]["diperbarui"]==3 and sql("select count(*) from ss6_transactions")==str(int(base6)+3), again)
    check("finish without start -> clear error", not rpc("apiUploadFinish", T, "SS6")["ok"])
    mj = rpc("apiMonthData", T, "2030-01")["result"]
    units = {u[0]: i for i, u in enumerate(mj["units"])}
    ud = {(x[0], x[1]): (x[2], x[3]) for x in mj["ud"]}
    check("month 2030-01 listed; GD7507 ss6=210? (re-upload set id 1 back to 210) sap=210", "2030-01" in rpc("apiMonthData", T, "")["result"]["months"] and abs(ud[(units["GD7507"],5)][0]-210)<.01 and abs(ud[(units["GD7507"],5)][1]-210)<.01, ud.get((units["GD7507"],5)))
    check("new master alias resolved (TESTSTD1 ss6=100, sap=100)", ud.get((units["TESTSTD1"],5))==(100.0,100.0), ud.get((units["TESTSTD1"],5)))
    bel = {(b[1], b[2]): b for b in mj["belum"]}
    check("unknown codes land in 'belum' (SS6 ZZUNKNOWN1 50 L, SAP ZZSAPUNKNOWN 30 L)", ("SS6","ZZUNKNOWN1") in bel and bel[("SS6","ZZUNKNOWN1")][5]==50 and ("SAP","ZZSAPUNKNOWN") in bel and bel[("SAP","ZZSAPUNKNOWN")][5]==30, mj["belum"])
    har5 = [x for x in mj["har"] if x[0]==5][0]
    check("harian day 5: 3 trx, 360 L SS6, SAP non-maintank 340", har5[1]==3 and abs(har5[2]-360)<.01 and abs(har5[3]-340)<.01, har5)
    tr2 = rpc("apiTransactions", T, "GD7507", "2030-01-05")["result"]; check("transactions for uploaded unit", len(tr2["ss6"])==1 and len(tr2["sap"])==1, tr2)
    # fix the master so ZZUNKNOWN1 becomes known -> rebuild moves it out of 'belum'
    rpc("apiSaveUnit", T, {"alias":"ZZUNKNOWN1","std":"TESTSTD1","jenis":"DUMP TRUCK","owner":"PPA","type":"T2"})
    mj2 = rpc("apiMonthData", T, "2030-01")["result"]
    check("after adding alias, unit resolved without manual rebuild; 'belum' loses it", all(b[2]!="ZZUNKNOWN1" for b in mj2["belum"]) and abs({(x[0],x[1]):x[2] for x in mj2["ud"]}[(units["TESTSTD1"],5)]-150)<.01, mj2["belum"])
    rb = rpc("apiRebuild", T); check("apiRebuild summary", rb["ok"] and rb["result"]["ss6Rows"]==int(base6)+3 and rb["result"]["periode"]=="2026-11", rb)

    print("F. periode")
    sp = rpc("apiSetPeriode", T, "2030-01"); check("apiSetPeriode switches active period", sp["ok"] and sp["result"]["periode"]=="2030-01" and rpc("apiMonthData", T, "")["result"]["month"]=="2030-01", sp)
    check("bad periode format rejected", not rpc("apiSetPeriode", T, "30-01")["ok"])
    rpc("apiSetPeriode", T, "")
    check("periode back to automatic (most rows) = 2026-11", rpc("apiMonthData", T, "")["result"]["periode"]=="2026-11")

    print("G. dashboard")
    sql("delete from audit_log where user_id in (select id from users where nrp='TEST001')")
    D0 = "2030-01-01"
    rs = [rpc("apiFuelSave", T, "STOCK_AWAL", [{"STORAGE":"FS11","TANGGAL":D0,"QTY":10000,"KETERANGAN":"TEST"}]),
          rpc("apiFuelSave", T, "SOUNDING", [{"TANGGAL":D0,"SHIFT":1,"STORAGE":"FS11","TERIMA_LAIN":5000,"QTY":13100}]),
          rpc("apiFuelSave", T, "TRANSFER", [{"TANGGAL":D0,"SHIFT":1,"PENGISIAN":1,"DARI":"FS11","KE":"2505","START_FLOW":0,"END_FLOW":2000,"JALUR":"TESTJALUR 1"}]),
          rpc("apiFuelSave", T, "FT", [{"TANGGAL":D0,"SHIFT":1,"PENGISIAN":1,"FT":"2505","FLOW_AWAL":0,"FLOW_AKHIR":1500,"SOUNDING_QTY":520}])]
    check("fuel test data saved", all(x["ok"] for x in rs), [x for x in rs if not x["ok"]])
    db = rpc("apiDashboard", T, D0, D0); check("apiDashboard responds", db["ok"], db)
    dd = db["result"]
    for k in ("today","cfg","pos","yest","out1","avg1","avg1n","snap","from","to","days","inDay","outDay","mov","perFt","pen","trf","flow","pre","expired"): 
        if k not in dd: check(f"dashboard has key {k}", False)
    check("dashboard keys all present", all(k in dd for k in ("today","cfg","pos","yest","out1","avg1","avg1n","snap","from","to","days","inDay","outDay","mov","perFt","pen","trf","flow","pre","expired")))
    mov = {x["kode"]: x for x in dd["mov"]}
    check("mov FS11: awal 10000, terima 5000, keluar 2000, akhir 13000, snd 13100, dev 100", (mov["FS11"]["awal"],mov["FS11"]["terima"],mov["FS11"]["keluar"],mov["FS11"]["akhir"],mov["FS11"]["snd"],mov["FS11"]["dev"])==(10000,5000,2000,13000,13100,100), mov.get("FS11"))
    check("mov 2505: terima 2000, keluar 1500, akhir 500, snd 520, dev 20", (mov["2505"]["terima"],mov["2505"]["keluar"],mov["2505"]["akhir"],mov["2505"]["snd"],mov["2505"]["dev"])==(2000,1500,500,520,20), mov.get("2505"))
    check("outDay [1500,0], inDay [0], perFt 2505 flow 1500, days [2030-01-01]", dd["outDay"]==[[1500,0]] and dd["inDay"]==[0] and dd["perFt"]==[{"kode":"2505","flow":1500,"ground":0}] and dd["days"]==[D0], (dd["outDay"],dd["perFt"]))
    check("trf rows in sheet keys (START_FLOW/END_FLOW/CREATED_BY)", len(dd["trf"])==1 and dd["trf"][0]["START_FLOW"]==0 and dd["trf"][0]["END_FLOW"]==2000 and dd["trf"][0]["CREATED_BY"]=="T ADMIN", dd["trf"])
    check("flow section = flowmeter report incl. SS6/SAP columns", dd["flow"] and any(r["ft"]=="2505" and r["qtyFlow"]==1500 for r in dd["flow"]["rows"]), None if not dd["flow"] else dd["flow"]["rows"][:1])
    pr = rpc("apiDashboard", T, "2026-11-01", "2026-11-15")["result"]["pre"]
    check("presisi block: 15 days, SS6 8573500 vs SAP (unit rows) with per-unit mismatch count", pr["days"]==15 and abs(pr["ss6"]-8573500)<1 and pr["nUnits"]>=0 and pr["ok"]<=15, pr)
    check("headline defaults (pos/cfg/snap)", dd["cfg"]["pakai"]==680000 and dd["cfg"]["cap"]["FS11"]==545000 and isinstance(dd["snap"], list) and dd["pos"]["s"] in (1,2))
    cs = rpc("apiDashCfgSave", T, {"pakai":"700.000","cap":{"FS11":"500.000","XX":9}}); check("apiDashCfgSave: parsed numbers, unknown storage ignored", cs["ok"] and cs["result"]["pakai"]==700000 and cs["result"]["cap"]["FS11"]==500000 and "XX" not in cs["result"]["cap"], cs)
    check("saved config is used by dashboard", rpc("apiDashboard", T, D0, D0)["result"]["cfg"]["pakai"]==700000)
    check("pakai <= 0 rejected", not rpc("apiDashCfgSave", T, {"pakai":0})["ok"])
    check("fuelman cannot save dashboard config", not rpc("apiDashCfgSave", TF, {"pakai":1})["ok"])
    check("dashboard with no dates works (defaults to today)", rpc("apiDashboard", T, "", "")["ok"])
finally:
    for name, prev in (("PERIODE", prev_periode), ("DASH_CFG", prev_dash)):
        if prev: sql(f"insert into settings (key,value) values ('{name}', '{prev}'::jsonb) on conflict (key) do update set value=excluded.value")
        else: sql(f"delete from settings where key='{name}'")
    sql("delete from settings where key='UPDATED'")      # falls back to the latest real upload time
    subprocess.run(["bash", f"{ROOT}/api/test/cleanup.sh"], capture_output=True)
    left = sql("select (select count(*) from users), (select count(*) from ss6_transactions), (select count(*) from sap_movements), (select count(*) from units), (select count(*) from unit_aliases), (select count(*) from upload_staging), (select count(*) from upload_batches where status='OPEN')")
    check(f"cleanup restores users|ss6|sap|units|aliases|staging|open batches = {BASE}", left == BASE, left)
print("\nFAILED: " + ", ".join(fails) if fails else "\nALL PASSED"); sys.exit(1 if fails else 0)
