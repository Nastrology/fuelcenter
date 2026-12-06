#!/usr/bin/env python3
"""End-to-end test of the web adapter (/rpc) the way the browser uses it. Cleans up after itself."""
import json, subprocess, sys, urllib.request, urllib.error
from _testenv import TEST_USER_PASSWORD as PW, TEST_NEW_PASSWORD as NEW_PW
A = "http://localhost:3100"; D = "2030-01-01"
ROOT = __file__.rsplit("/api/test/", 1)[0]
fails = []

def sql(q): return subprocess.check_output(["docker","exec","fuelcenter-db","psql","-U","fuelcenter","-d","fuelcenter","-Atc",q]).decode().strip()
def rpc(fn, *args):
    req = urllib.request.Request(f"{A}/rpc/{fn}", json.dumps({"args": list(args)}).encode(), {"content-type": "application/json"})
    return json.load(urllib.request.urlopen(req))
def http(path):
    r = urllib.request.urlopen(A + path); return r.status, r.read(), dict(r.headers)
def check(name, cond, detail=""):
    print(("  ok   " if cond else "  FAIL ") + name + (f"   [{detail}]" if (detail and not cond) else ""))
    if not cond: fails.append(name)

subprocess.run(["bash", f"{ROOT}/api/test/cleanup.sh"], capture_output=True)
BASE = sql("select (select count(*) from users), (select count(*) from receivings), (select count(*) from transport_trucks), (select count(*) from ft_reports), (select count(*) from ft_locations)")
h = subprocess.check_output(["node","--input-type=module","-e",'import b from "bcryptjs";console.log(b.hashSync("%s",10))' % PW], cwd=f"{ROOT}/api").decode().strip()
sql(f"""insert into users (nrp,nama,role,mode,password_hash,wajib_ganti_password) values
 ('TEST001','T ADMIN','ADMIN','GENERAL','{h}',false),('TEST002','T FM','FUELMAN','GENERAL','{h}',false),
 ('TEST003','T BARU','FUELMAN','GENERAL','{h}',true),('TEST004','T RECV','SCM','RECEIVING','{h}',false),
 ('TEST005','T GL','GL','GENERAL','{h}',false)""")
sql("insert into jalur (kode,nama,aktif,urut,transfer,bongkar) values ('TESTJALUR 1','TESTJALUR 1',true,901,true,true),('TESTJALUR 3','TESTJALUR 3',true,903,true,false),('TESTJALUR 4','TESTJALUR 4',true,904,true,true),('TESTJALUR1','TESTJALUR1',true,905,true,true) on conflict do nothing")

print("page + assets")
st, body, hd = http("/"); html = body.decode()
check("index served with CSP + no framing", st == 200 and "frame-ancestors 'none'" in hd.get("Content-Security-Policy","") and hd.get("X-Frame-Options") == "DENY")
check("index patched (adapter, self-hosted SheetJS, no Apps Script base)", "FCRPC.call" in html and '/vendor/xlsx.full.min.js' in html and '<base target="_top">' not in html and "cdnjs.cloudflare.com" not in html)
check("adapter + SheetJS 0.20.3 served", http("/fc-adapter.js")[0] == 200 and len(http("/vendor/xlsx.full.min.js")[1]) > 900000)

print("login: mode chosen at login, can only restrict")
a = rpc("apiLogin","TEST001",PW,"GENERAL")["result"]
check("admin: role shown as ADMIN, mode GENERAL, has token", a["role"]=="ADMIN" and a["mode"]=="GENERAL" and len(a["token"])>50, a)
t2 = rpc("apiLogin","TEST002",PW,"TRANSFER")["result"]
check("fuelman chooses TRANSFER at login", t2["mode"]=="TRANSFER" and t2["role"]=="FUELMAN" and t2["name"]=="T FM", t2)
check("fuelman asking for GENERAL is forced to TRANSFER", rpc("apiLogin","TEST002",PW,"GENERAL")["result"]["mode"]=="TRANSFER")
g2 = rpc("apiLogin","TEST005",PW)["result"]
check("staff (GL), no mode -> GENERAL (mode is per session, not per user)", g2["mode"]=="GENERAL" and g2["role"]=="ADMIN")
check("staff can choose TRANSFER for a session", rpc("apiLogin","TEST005",PW,"TRANSFER")["result"]["mode"]=="TRANSFER")
check("junk mode -> GENERAL", rpc("apiLogin","TEST005",PW,"ADMIN")["result"]["mode"]=="GENERAL")
r4 = rpc("apiLogin","TEST004",PW,"GENERAL")["result"]
check("account forced to RECEIVING cannot pick GENERAL", r4["mode"]=="RECEIVING", r4)
bad = rpc("apiLogin","TEST002","salah","GENERAL")
check("wrong password -> Indonesian message, not SESSION_EXPIRED", (not bad["ok"]) and "salah" in bad["error"] and "SESSION" not in bad["error"], bad)
check("apiCheck returns session user incl. mode", rpc("apiCheck",t2["token"])["result"]["mode"]=="TRANSFER")

print("TRANSFER session (fuelman rights) + sheet-style transfer saved by an admin")
tt = t2["token"]
# Transfer mode: FT/LOKASI rows only for the FT picked after login (apiSetFt), dated today/yesterday WITA.
# Those are REAL dates, so use an FT with no rows at all on those days (never touch real data); cleanup.sh deletes rows created by TEST users.
TODAY = sql("select (now() at time zone 'Asia/Makassar')::date")
FTT = sql(f"""select s.kode from storages s where s.jenis = 'FT' and s.aktif
  and not exists (select 1 from ft_reports r where r.ft=s.kode and r.tanggal >= date '{TODAY}' - 1)
  and not exists (select 1 from ft_locations l where l.ft=s.kode and l.tanggal >= date '{TODAY}' - 1) order by s.kode desc limit 1""")
nf = rpc("apiFuelSave", tt, "FT", [{"TANGGAL":TODAY,"SHIFT":1,"PENGISIAN":1,"FT":FTT,"FLOW_AWAL":0,"FLOW_AKHIR":10}])
check("Transfer mode without a picked FT cannot save FT rows", (not nf["ok"]) and "Pilih FT" in nf["error"], nf)
sf = rpc("apiSetFt", tt, FTT); check(f"fuelman picks FT {FTT} (new token)", sf["ok"] and sf["result"]["ft"]==FTT, sf)
tt = sf["result"]["token"] if sf["ok"] else tt
ok_ft = rpc("apiFuelSave", tt, "FT", [{"TANGGAL":TODAY,"SHIFT":1,"PENGISIAN":1,"FT":FTT,"FLOW_AWAL":0,"FLOW_AKHIR":10}])
ok_lok = rpc("apiFuelSave", tt, "LOKASI", [{"TANGGAL":TODAY,"SHIFT":1,"FT":FTT,"LOKASI":"TESTLOK"}])
check("fuelman CAN save flowmeter (FT report + FT location) for the picked FT today", ok_ft["ok"] and ok_ft["result"][0]["FLOW_AKHIR"]==10 and ok_lok["ok"], (ok_ft, ok_lok))
e = rpc("apiFuelSave", tt, "FT", [{"TANGGAL":D,"SHIFT":1,"PENGISIAN":1,"FT":FTT,"FLOW_AWAL":0,"FLOW_AKHIR":10}])
check("Transfer mode cannot save an FT row for another date", (not e["ok"]) and "hari ini atau kemarin" in e["error"], e)
oth = sql(f"select kode from storages where jenis <> 'MAINTANK' and aktif and kode <> '{FTT}' order by kode limit 1")
e = rpc("apiFuelSave", tt, "LOKASI", [{"TANGGAL":TODAY,"SHIFT":2,"FT":oth,"LOKASI":"TESTLOK"}])
check("Transfer mode cannot save for another FT than the picked one", (not e["ok"]) and FTT in e["error"], e)
for tbl, rec in (("PENERIMAAN", {"TANGGAL":D,"SHIFT":1,"NOPOL":"X","STORAGE":"FS11"}), ("SOUNDING", {"TANGGAL":D,"SHIFT":1,"STORAGE":"FS11"}),
                 ("STOCK_AWAL", {"STORAGE":"FS11","TANGGAL":D,"QTY":1}), ("STORAGE", {"KODE":"ZZ9","JENIS":"FT"}), ("PO", {"NO_PO":"X","SUPPLIER":"PPN"})):
    e = rpc("apiFuelSave", tt, tbl, [rec]); check(f"fuelman cannot save {tbl}", (not e["ok"]) and ("fuelman" in e["error"] or "tidak boleh" in e["error"] or "tidak bisa" in e["error"] or "belum diizinkan" in e["error"]), e)   # PENERIMAAN: unticked fuelman (boleh_terima)
e = rpc("apiUnitSave", tt, {"NOPOL":"ZZ 1 ZZ","NO_LAMBUNG":"X","T2_DEPAN":1,"T2_BELAKANG":1,"KEP_DEPAN":1,"KEP_BELAKANG":1}); check("fuelman cannot change DATA UNIT", not e["ok"], e)
check("fuelman cannot delete flowmeter rows either", not rpc("apiFuelDelete", tt, "FT", ok_ft["result"][0]["ID"])["ok"])
s = rpc("apiFuelSave", a["token"], "TRANSFER", [{"TANGGAL":D,"SHIFT":1,"PENGISIAN":1,"DARI":"fs11","KE":"2505","START_FLOW":"0","END_FLOW":"100","JALUR":"TESTJALUR 3"}])
row = s["result"][0] if s["ok"] else {}
check("transfer saved (General mode, explicit fields); sheet keys back (START_FLOW/END_FLOW/ID/CREATED_BY)", s["ok"] and row.get("START_FLOW")==0 and row.get("END_FLOW")==100 and row.get("DARI")=="FS11" and row.get("CREATED_BY")=="T ADMIN" and len(row.get("ID",""))==36, s)
TID = row.get("ID")
jl = rpc("apiJalurLast", tt, "TESTJALUR 3", D, 2, "")["result"]
check("jalur-last returns previous flow akhir", jl and jl["end"]==100 and jl["ref"].startswith("Transfer FS11 > 2505"), jl)
check("jalur-last excludes the row being edited", rpc("apiJalurLast", tt, "TESTJALUR 3", D, 2, TID)["result"] is None)
check("jalur-last: other jalur -> null", rpc("apiJalurLast", tt, "TESTJALUR 7", D, 2, "")["result"] is None)
d = rpc("apiFuelDelete", tt, "TRANSFER", TID)
check("TRANSFER session cannot delete", (not d["ok"]) and "Mode General" in d["error"], d)

print("GENERAL admin: init, lists, units, receiving")
at = a["token"]
init = rpc("apiFuelInit", at)["result"]
check("apiFuelInit shape (user, 30 storages, suppliers, today)", len(init["storages"])==30 and init["suppliers"]==["PPN","SADP","PPI","BIB"] and len(init["today"])==10 and init["user"]["role"]=="ADMIN" and init["storages"][0]["kode"]=="FS11", init["user"])
lst = rpc("apiFuelList", at, "TRANSFER", D, D)["result"]
check("apiFuelList TRANSFER in range", len(lst)==1 and lst[0]["ID"]==TID and lst[0]["START_FLOW"]==0, lst)
sto = rpc("apiFuelList", at, "STORAGE")["result"]
check("STORAGE list: AKTIF as YA/TIDAK", len(sto)==30 and sto[0]["AKTIF"]=="YA" and "KODE" in sto[0], sto[:1])
u = rpc("apiUnitSave", at, {"NOPOL":"TS 1234 ZZ","NO_LAMBUNG":"ft-test","T2_DEPAN":"170,3","T2_BELAKANG":170.7,"KEP_DEPAN":0.2,"KEP_BELAKANG":0.25,"MASA_VALID":"2030-12-31"})
mine = [x for x in (u["result"] if u["ok"] else []) if x["NOPOL"]=="TS1234ZZ"]
check("apiUnitSave returns list incl. new truck (sheet keys, _row id)", u["ok"] and len(mine)==1 and mine[0]["NO_LAMBUNG"]=="FT-TEST" and mine[0]["STATUS"]=="TERKALIBRASI" and len(mine[0]["_row"])==36, u)
rv = rpc("apiFuelSave", at, "PENERIMAAN", [{"TANGGAL":D,"SHIFT":1,"NOPOL":"ts 1234 zz","NO_DOKUMEN":"DO-TEST-9","STORAGE":"fs11","KAPASITAS":32000,"TERA_DEPAN":170.5,"TERA_BELAKANG":170.6,"START_FLOW":100,"END_FLOW":32100,"JALUR":"TESTJALUR 4","JAM_START":"7.30"}])
rrow = rv["result"][0] if rv["ok"] else {}
check("PENERIMAAN: computed fields in sheet keys", rv["ok"] and abs(rrow["VOL_TERA"]-32006)<1e-6 and rrow["QTY_FLOW"]==32000 and abs(rrow["DEV_ACT"]-6)<1e-6 and rrow["QTY_DO"]==32000 and rrow["NOPOL"]=="TS1234ZZ" and rrow["NO_LAMBUNG"]=="FT-TEST" and rrow["JAM_START"]=="07:30" and rrow["CREATED_BY"]=="T ADMIN", rv)
check("jalur-last sees the receipt as 'Bongkar ...'", (rpc("apiJalurLast", at, "TESTJALUR 4", D, 2, "")["result"] or {}).get("ref","").startswith("Bongkar TS1234ZZ"))
check("PENERIMAAN list has TERA/flow keys", rpc("apiFuelList", at, "PENERIMAAN", D, D)["result"][0]["END_FLOW"]==32100)
unreg = rpc("apiFuelSave", at, "PENERIMAAN", [{"TANGGAL":D,"SHIFT":1,"NOPOL":"ZZ 9 ZZ","STORAGE":"FS11"}])
check("unregistered nopol -> readable error", (not unreg["ok"]) and "belum terdaftar" in unreg["error"], unreg)
check("SOUNDING with tera auto-fill via rpc (FS11 12.34 cm)", rpc("apiFuelSave", at, "SOUNDING", [{"TANGGAL":D,"SHIFT":1,"STORAGE":"FS11","SOUNDING":12.34,"TEMP":30}])["result"][0]["QTY"] is not None)

print("reports through rpc + not-yet-ported + errors")
dy = rpc("apiFuelDaily", at, D); check("apiFuelDaily", dy["ok"] and "groups" in dy["result"], dy)
mo = rpc("apiFuelMonthly", at, "2026-11"); check("apiFuelMonthly (real data): 30 days, day1 usage 685967", mo["ok"] and len(mo["result"]["rows"])==30 and mo["result"]["rows"][0]["totKeluar"]==685967, mo.get("error"))
fl = rpc("apiFuelFlowRange", at, "2026-11-01", "2026-11-15"); check("apiFuelFlowRange", fl["ok"] and any(r["ft"]=="2505" and r["ss6"]==397138 for r in fl["result"]["rows"]))
import re as _re
called = set(_re.findall(r"run[C]?\('(api[A-Za-z_]+)'", html))                      # static check: never CALL them (many write data)
handled = set(_re.findall(r"async (api[A-Za-z]+)\(", open(f"{ROOT}/api/src/rpc.js").read()))
missing = sorted(called - handled)
check(f"every function the page calls ({len(called)}) has an adapter handler", not missing and len(called)==39, missing)
md = rpc("apiMonthData", at, ""); check("apiMonthData now ported (dashboard data)", md["ok"] and "ud" in md["result"] and md["result"]["user"]["role"]=="ADMIN")
check("unknown function", not rpc("apiNope", at)["ok"])
ex = rpc("apiFuelInit", "bukan-token"); check("bad token -> SESSION_EXPIRED", (not ex["ok"]) and ex["error"]=="SESSION_EXPIRED", ex)
dl = rpc("apiFuelDelete", at, "TRANSFER", TID); check("General can delete", dl["ok"] and dl["result"] is True, dl)

print("forced password change")
n3 = rpc("apiLogin","TEST003",PW,"GENERAL")["result"]
check("login flags wajib_ganti_password", n3["wajib_ganti_password"] is True)
blk = rpc("apiFuelInit", n3["token"]); check("app calls blocked until changed", (not blk["ok"]) and "Ganti password" in blk["error"], blk)
check("apiCheck still works and shows the flag", rpc("apiCheck", n3["token"])["result"]["wajib_ganti_password"] is True)
w = rpc("apiChangePassword", n3["token"], PW, "abc"); check("weak password rejected (Indonesian)", (not w["ok"]) and "minimal 8" in w["error"], w)
sameid = rpc("apiChangePassword", n3["token"], PW, "TEST003"); check("new password equal to NRP rejected", not sameid["ok"], sameid)
ok = rpc("apiChangePassword", n3["token"], PW, NEW_PW); check("password changed, a new session token is returned", ok["ok"] and len((ok.get("result") or {}).get("token") or "") > 50, ok)
n3t = (ok.get("result") or {}).get("token")
check("app works after change with the new token", rpc("apiFuelInit", n3t)["ok"])
old_t = rpc("apiFuelInit", n3["token"]); check("the token from before the change is revoked", (not old_t["ok"]) and old_t["error"]=="SESSION_EXPIRED", old_t)
check("old password no longer works, new one does", (not rpc("apiLogin","TEST003",PW,"GENERAL")["ok"]) and rpc("apiLogin","TEST003",NEW_PW,"GENERAL")["ok"])

subprocess.run(["bash", f"{ROOT}/api/test/cleanup.sh"], capture_output=True)
left = sql("select (select count(*) from users), (select count(*) from receivings), (select count(*) from transport_trucks), (select count(*) from ft_reports), (select count(*) from ft_locations)")
check(f"cleanup restores users/receivings/trucks/ft_reports/ft_locations counts ({BASE})", left == BASE, left)
check("no test transfers left", sql("select count(*) from transfers where tanggal='2030-01-01'") == "0")
print("\nFAILED: " + ", ".join(fails) if fails else "\nALL PASSED"); sys.exit(1 if fails else 0)
