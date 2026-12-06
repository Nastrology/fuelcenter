#!/usr/bin/env python3
"""E2E for the admin settings: jalur + tandon CRUD, enforcement on transfers/receipts, tandon driving the stock ledger,
kode_tera, dashboard capacity, permissions. Restores/cleans everything it touches."""
import json, subprocess, sys, urllib.request
from _testenv import TEST_USER_PASSWORD as PW, TEST_NEW_PASSWORD as NEW_PW
A = "http://localhost:3100"; D = "2030-01-01"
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

prev_dash = sql("select value::text from settings where key='DASH_CFG'")
jalur_before = sql("select string_agg(kode||':'||aktif::text||':'||coalesce(tandon_default,''), ',' order by kode) from jalur")
subprocess.run(["bash", f"{ROOT}/api/test/cleanup.sh"], capture_output=True)
LEFT_Q = "select (select count(*) from users), (select count(*) from jalur), (select count(*) from storages where jenis='MAINTANK'), (select count(*) from settings), (select count(*) from transport_trucks)"; BASE = sql(LEFT_Q)   # counts before the test (real data), cleanup must restore them
h = subprocess.check_output(["node","--input-type=module","-e",'import b from "bcryptjs";console.log(b.hashSync("%s",10))' % PW], cwd=f"{ROOT}/api").decode().strip()
sql(f"""insert into users (nrp,nama,role,mode,password_hash,wajib_ganti_password) values
 ('TEST001','T ADMIN','ADMIN','GENERAL','{h}',false),('TEST002','T FM','FUELMAN','GENERAL','{h}',false),
 ('TEST003','T ADM TRF','ADMIN','TRANSFER','{h}',false),('TEST005','T GL','GL','GENERAL','{h}',false)""")
tok = lambda n: rpc("apiLogin", n, PW, "GENERAL")["result"]["token"]
try:
    T = tok("TEST001"); TF = tok("TEST002"); TT = tok("TEST003"); TG = tok("TEST005")

    print("A. reading the settings")
    g = rpc("apiSettingGet", T); gr = g["result"] if g["ok"] else {}
    jal = {j["kode"]: j for j in gr.get("jalur", [])}
    # the admin may have changed the flags of the real jalur since they were seeded: compare with the DB, not with the seed
    dbj = dict((r.split("|")[0], (r.split("|")[1] == "t", r.split("|")[2] == "t")) for r in sql("select kode, transfer, bongkar from jalur where kode ~ '^Jalur [1-7]$'").split("\n"))
    check("7 seeded jalur listed with their transfer/bongkar flags as stored", len(jal)>=7 and len(dbj)==7 and all((jal[k]["transfer"], jal[k]["bongkar"]) == v for k, v in dbj.items()), (list(jal), dbj))
    tan = {t["kode"]: t for t in gr.get("tandon", [])}
    check("5 tandon FS11-FS15 with default capacity 545000 and imported tera tables", set(tan)>={"FS11","FS12","FS13","FS14","FS15"} and tan["FS11"]["kapasitas"]==545000 and tan["FS11"]["tera_titik"]>1000, tan.get("FS11"))
    check("any logged-in user (fuelman) can read; apiFuelInit carries the jalur list and active tandon", rpc("apiSettingGet", TF)["ok"] and (lambda i: i["ok"] and len(i["result"]["jalur"])>=7 and "FS11" in i["result"]["maintank"])(rpc("apiFuelInit", T)))

    print("B. permissions")
    for who, tk in (("fuelman", TF), ("admin in TRANSFER mode", TT)):
        r1 = rpc("apiSettingJalurSave", tk, {"kode":"TESTJALUR 8"}); r2 = rpc("apiSettingTandonSave", tk, {"kode":"TSTT1"})
        check(f"{who} cannot change jalur or tandon", not r1["ok"] and not r2["ok"] and ("izin" in err(r1) or "Mode General" in err(r1)), (r1, r2))
    check("GL in General mode can", rpc("apiSettingJalurSave", TG, {"kode":"TESTJALUR 8","transfer":1,"bongkar":0})["ok"])

    print("C. tandon")
    c = rpc("apiSettingTandonSave", T, {"kode":" tstt1 ","keterangan":"Tandon uji","kapasitas":"123.000"}); cr = c["result"] if c["ok"] else {}
    check("create: code normalised, jenis MAINTANK, capacity kept, no tera table yet", c["ok"] and cr["kode"]=="TSTT1" and cr["kapasitas"]==123000 and cr["tera_titik"]==0 and cr["aktif"] is True and sql("select jenis from storages where kode='TSTT1'")=="MAINTANK", c)
    check("it appears in apiFuelInit.maintank (forms offer it) and in the dashboard capacity config", "TSTT1" in rpc("apiFuelInit", T)["result"]["maintank"] and rpc("apiDashboard", T, D, D)["result"]["cfg"]["cap"].get("TSTT1")==123000)
    check("sorted after the existing tandon (urut)", sql("select kode from storages where jenis='MAINTANK' order by urut, kode desc limit 10").split("\n")[-1]=="TSTT1")
    check("bad code refused", all(not rpc("apiSettingTandonSave", T, {"kode": k})["ok"] for k in ("", "x", "AB CD!", "WAYTOOLONGCODE123")))
    for k, why in (("2505", "FT"), ("FS10", "FS10")):
        r = rpc("apiSettingTandonSave", T, {"kode": k}); check(f"{k} is a {why}, not a tandon -> refused", not r["ok"] and "bukan tandon" in err(r), r)
    e = rpc("apiSettingTandonSave", T, {"kode":"TSTT1","keterangan":"Diubah","kapasitas":"150000","urut":"7"}); er = e["result"] if e["ok"] else {}
    check("edit: description, capacity and order change; code stays", e["ok"] and er["keterangan"]=="Diubah" and er["kapasitas"]==150000 and er["urut"]==7, e)
    check("negative capacity refused", not rpc("apiSettingTandonSave", T, {"kode":"TSTT1","kapasitas":"-5"})["ok"])

    print("D. jalur")
    j = rpc("apiSettingJalurSave", T, {"kode":" testjalur   8 ","nama":"Jalur uji 8","tandon":"tstt1","transfer":"1","bongkar":"0","urut":"908"}); jr = j["result"] if j["ok"] else {}
    check("update existing (GL created it with no tandon): code unchanged, tandon default set, name/flags saved", j["ok"] and jr["kode"]=="TESTJALUR 8" and jr["tandon"]=="TSTT1" and jr["nama"]=="Jalur uji 8" and jr["transfer"] is True and jr["bongkar"] is False, j)
    check("creating a jalur with an unknown tandon is refused", not rpc("apiSettingJalurSave", T, {"kode":"TESTJALUR 9","tandon":"NOPE"})["ok"] and sql("select count(*) from jalur where kode='TESTJALUR 9'")=="0")
    check("a FT is not accepted as default tandon", not rpc("apiSettingJalurSave", T, {"kode":"TESTJALUR 9","tandon":"2505"})["ok"])
    check("bad jalur code refused", not rpc("apiSettingJalurSave", T, {"kode":"@"})["ok"])
    gi = {x["kode"]: x for x in rpc("apiFuelInit", T)["result"]["jalur"]}
    rpc("apiSettingJalurSave", T, {"kode": "TESTJALUR 8", "keterangan": "catatan uji"})
    pj = rpc("apiSettingJalurSave", T, {"kode": "TESTJALUR 8", "aktif": 1})["result"]
    check("a partial update keeps the stored default tandon, note and flags (never wipes what was not sent)", pj["tandon"] == "TSTT1" and pj["keterangan"] == "catatan uji" and pj["transfer"] is True and pj["bongkar"] is False, pj)
    check("apiFuelInit lists it with tandon default and flags", gi["TESTJALUR 8"]["tandon"]=="TSTT1" and gi["TESTJALUR 8"]["transfer"] and not gi["TESTJALUR 8"]["bongkar"] and gi["TESTJALUR 8"]["aktif"], gi.get("TESTJALUR 8"))
    d = rpc("apiSettingTandonSave", T, {"kode":"TSTT1","aktif":0}); check("tandon still the default of an active jalur cannot be deactivated (names the jalur)", not d["ok"] and "TESTJALUR 8" in err(d), d)

    print("E. admin's jalur list is enforced when saving")
    base = {"TANGGAL":D,"SHIFT":1,"PENGISIAN":1,"DARI":"FS11","KE":"2505","START_FLOW":0,"END_FLOW":100}
    s1 = rpc("apiFuelSave", T, "TRANSFER", [{**base, "JALUR":"testjalur 8"}]); row = s1["result"][0] if s1["ok"] else {}
    check("transfer on the registered jalur: saved with the canonical code", s1["ok"] and row["JALUR"]=="TESTJALUR 8", s1)
    u = rpc("apiFuelSave", T, "TRANSFER", [{**base, "PENGISIAN":2, "JALUR":"TESTJALUR 99"}]); check("unregistered jalur refused with a pointer to the admin menu", not u["ok"] and "belum terdaftar" in err(u) and "Jalur & Tandon" in err(u), u)
    check("transfer without any jalur is still allowed", rpc("apiFuelSave", T, "TRANSFER", [{**base, "PENGISIAN":2, "START_FLOW":100, "END_FLOW":150}])["ok"])
    rpc("apiUnitSave", T, {"NOPOL":"TS 1234 ZZ","NO_LAMBUNG":"FT-TEST","T2_DEPAN":170.3,"T2_BELAKANG":170.7,"KEP_DEPAN":0.2,"KEP_BELAKANG":0.25})
    rc = rpc("apiFuelSave", T, "PENERIMAAN", [{"TANGGAL":D,"SHIFT":1,"NOPOL":"TS1234ZZ","STORAGE":"FS11","NO_DOKUMEN":"DO-SET-1","JALUR":"TESTJALUR 8"}])
    check("receipt on a transfer-only jalur refused", not rc["ok"] and "tidak dipakai untuk bongkar" in err(rc), rc)
    ok_b = rpc("apiFuelSave", T, "PENERIMAAN", [{"TANGGAL":D,"SHIFT":1,"NOPOL":"TS1234ZZ","STORAGE":"FS11","NO_DOKUMEN":"DO-SET-2","JALUR":"Jalur 6"}]); check("receipt on a bongkar jalur (Jalur 6) works", ok_b["ok"], ok_b)
    check("deactivate jalur -> new transfers refused (readable), existing row can still be edited", rpc("apiSettingJalurSave", T, {"kode":"TESTJALUR 8","aktif":0})["ok"]
          and "dinonaktifkan" in err(rpc("apiFuelSave", T, "TRANSFER", [{**base, "PENGISIAN":2, "START_FLOW":150, "END_FLOW":160, "JALUR":"TESTJALUR 8"}]))
          and rpc("apiFuelSave", T, "TRANSFER", [{"ID":row["ID"], **base, "END_FLOW":120, "JALUR":"TESTJALUR 8"}])["ok"])
    check("an inactive jalur still shows in the init list (for the jalur report) flagged aktif=false", {x["kode"]: x for x in rpc("apiFuelInit", T)["result"]["jalur"]}["TESTJALUR 8"]["aktif"] is False)
    check("tandon can now be deactivated (no active jalur uses it)", rpc("apiSettingTandonSave", T, {"kode":"TSTT1","aktif":0})["ok"] and "TSTT1" not in rpc("apiFuelInit", T)["result"]["maintank"])
    check("an inactive tandon cannot become a jalur default", not rpc("apiSettingJalurSave", T, {"kode":"TESTJALUR 9","tandon":"TSTT1"})["ok"])
    rpc("apiSettingTandonSave", T, {"kode":"TSTT1","aktif":1})

    print("F. a tandon created by the admin drives the stock ledger and the reports")
    sa = rpc("apiFuelSave", T, "STOCK_AWAL", [{"STORAGE":"TSTT1","TANGGAL":D,"QTY":7000,"KETERANGAN":"TEST"}, {"STORAGE":"2505","TANGGAL":D,"QTY":0,"KETERANGAN":"TEST"}])
    rpc("apiSettingJalurSave", T, {"kode":"TESTJALUR 8","aktif":1})
    tr = rpc("apiFuelSave", T, "TRANSFER", [{"TANGGAL":D,"SHIFT":2,"PENGISIAN":1,"DARI":"TSTT1","KE":"2505","START_FLOW":0,"END_FLOW":500,"JALUR":"TESTJALUR 8"}])
    check("stock awal + transfer from the new tandon saved", sa["ok"] and tr["ok"], (sa, tr))
    dy = rpc("apiFuelDaily", T, D)["result"]["groups"]
    mt = {x["kode"]: x for x in dy["MAINTANK"]}
    check("daily report lists TSTT1 under MAINTANK (not FT): opening 7000, out 500, closing 6500", "TSTT1" in mt and (mt["TSTT1"]["awal"], mt["TSTT1"]["keluar"], mt["TSTT1"]["akhir"])==(7000,500,6500) and all(x["kode"]!="TSTT1" for x in dy["FT"]), mt.get("TSTT1"))
    ft = {x["kode"]: x for x in dy["FT"]}
    check("the receiving FT counts it as 'received from a tank': 500 from TSTT1 + 120 and 50 from the FS11 transfers saved in section E = 670", ft["2505"]["terima"]==670, ft.get("2505"))
    check("closing report has the row too", any(r["kode"]=="TSTT1" and r["jenis"]=="MAINTANK" for r in rpc("apiFuelClosing", T, D)["result"]["shifts"][1]["rows"]))
    sql("insert into sap_movements (material_document, doc_item, sloc, qty, doc_date, posting_date, unit_raw, mvt_type) values ('TESTDOC9','1','TSTT1',-100,'2030-01-03','2030-01-03','','202')")
    h3 = [x for x in rpc("apiMonthData", T, "2030-01")["result"]["har"] if x[0]==3]
    check("SAP rows on the new tandon count as MAINTANK in the presisi daily rekap (not as non-maintank)", h3 and h3[0][4]==100 and h3[0][3]==0, h3)
    dc = rpc("apiDashCfgSave", T, {"cap":{"TSTT1":"200.000","XX":9}}); check("dashboard capacity accepts the new tandon and still ignores unknown codes", dc["ok"] and dc["result"]["cap"]["TSTT1"]==200000 and "XX" not in dc["result"]["cap"], dc)
    dsh = rpc("apiDashboard", T, D, D)["result"]; check("dashboard movement table has TSTT1 with its capacity", any(m["kode"]=="TSTT1" for m in dsh["mov"]) and dsh["cfg"]["cap"]["TSTT1"]==200000)

    print("G. kode_tera set by the admin is used for sounding -> liters")
    sql("insert into tera_points values ('TST9T',0.2,4567) on conflict do nothing")
    rpc("apiSettingTandonSave", T, {"kode":"TSTT1","kode_tera":"tst9t"})
    sn = rpc("apiFuelSave", T, "SOUNDING", [{"TANGGAL":D,"SHIFT":1,"STORAGE":"TSTT1","SOUNDING":0.2}])
    check("sounding on the new tandon is converted through its kode_tera table (0.2 cm -> 4567 L)", sn["ok"] and sn["result"][0]["QTY"]==4567, sn)
    tt = rpc("apiFuelTera", T, "TSTT1")["result"]; check("tera table endpoint follows kode_tera too", tt["tera"]=="TST9T" and tt["vals"]==[None, None, 4567] or tt["vals"]==[None,None,4567], tt)
    check("tandon list shows tera status for it", {t["kode"]: t for t in rpc("apiSettingGet", T)["result"]["tandon"]}["TSTT1"]["tera_titik"]==1)

    print("H. the last usable jalur of a kind cannot be switched off")
    # Jalur 1/2/3 = transfer only; Jalur 5/6/7 = bongkar only (receiving).  Scenario 1: active {1, 5}: switching 5 off would leave no bongkar jalur
    sql("update jalur set aktif=false where kode not in ('Jalur 1','Jalur 5')")
    r5 = rpc("apiSettingJalurSave", T, {"kode":"Jalur 5","aktif":0})
    check("cannot deactivate the only active BONGKAR jalur (a transfer jalur remains)", not r5["ok"] and "bongkar" in err(r5) and "satu jalur aktif" in err(r5), err(r5))
    check("...and the refused change was rolled back (both still active)", sql("select count(*) from jalur where kode in ('Jalur 1','Jalur 5') and aktif")=="2")
    # Scenario 2: active {1} only: it is the only transfer jalur
    sql("update jalur set aktif=false where kode='Jalur 5'")
    r1 = rpc("apiSettingJalurSave", T, {"kode":"Jalur 1","aktif":0})
    check("cannot deactivate the only active TRANSFER jalur either", not r1["ok"] and "transfer" in err(r1), err(r1))
    check("...rolled back too (Jalur 1 still active)", sql("select aktif from jalur where kode='Jalur 1'")=="t")
    # and switching one jalur off is fine while another active one covers the same kind
    sql("update jalur set aktif=true where kode in ('Jalur 1','Jalur 2','Jalur 5','Jalur 6')")
    check("deactivating a transfer jalur is fine while another active one covers transfer", rpc("apiSettingJalurSave", T, {"kode":"Jalur 1","aktif":0})["ok"] is True)
    check("deactivating a bongkar jalur is fine while another active one covers bongkar", rpc("apiSettingJalurSave", T, {"kode":"Jalur 5","aktif":0})["ok"] is True)
finally:
    sql("update jalur set aktif=true where kode like 'Jalur %'")      # undo the temporary switch-off (the real seven were all active)
    for k, prev in (("DASH_CFG", prev_dash),):
        if prev: sql(f"insert into settings (key,value) values ('{k}', '{prev}'::jsonb) on conflict (key) do update set value=excluded.value")
        else: sql(f"delete from settings where key='{k}'")
    subprocess.run(["bash", f"{ROOT}/api/test/cleanup.sh"], capture_output=True)
    after = sql("select string_agg(kode||':'||aktif::text||':'||coalesce(tandon_default,''), ',' order by kode) from jalur")
    left = sql("select (select count(*) from users), (select count(*) from jalur), (select count(*) from storages where jenis='MAINTANK'), (select count(*) from settings), (select count(*) from transport_trucks)")
    check(f"cleanup restores users|jalur|tandon|settings|trucks = {BASE}; jalur identical to before", left == BASE and after == jalur_before, (left, after == jalur_before))
print("\nFAILED: " + ", ".join(fails) if fails else "\nALL PASSED"); sys.exit(1 if fails else 0)
