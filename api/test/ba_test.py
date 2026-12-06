#!/usr/bin/env python3
"""E2E for berita acara (apiBa*): unit check/save, data grid vs workbook, documents with numbering + revisions, print counter."""
import datetime, json, re, subprocess, sys, urllib.request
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

subprocess.run(["bash", f"{ROOT}/api/test/cleanup.sh"], capture_output=True)
LEFT_Q = "select (select count(*) from users), (select count(*) from ba_documents), (select count(*) from ba_units), (select count(*) from ba_edit_log), (select count(*) from ba_print_log)"; BASE = sql(LEFT_Q)   # counts before the test (real data), cleanup must restore them
h = subprocess.check_output(["node","--input-type=module","-e",'import b from "bcryptjs";console.log(b.hashSync("%s",10))' % PW], cwd=f"{ROOT}/api").decode().strip()
sql(f"""insert into users (nrp,nama,role,mode,password_hash,wajib_ganti_password) values
 ('TEST001','T ADMIN','ADMIN','GENERAL','{h}',false),('TEST002','T FM','FUELMAN','GENERAL','{h}',false),('TEST003','T ADM TRF','ADMIN','TRANSFER','{h}',false)""")
tok = lambda n: rpc("apiLogin", n, PW, "GENERAL")["result"]["token"]
real_log = sql("select jumlah_cetak from ba_print_log where key='PRESISI_UNIT|2026-11-01|2026-11-30'")
try:
    T = tok("TEST001"); TF = tok("TEST002"); TT = tok("TEST003")

    print("A. unit check against the master")
    c = rpc("apiBaUnitsCheck", T, [{"owner":"","code":"DA48121"}, {"owner":"XYZ","code":" da 48121 "}, {"owner":"","code":"DA4812"}, {"owner":"","code":""}, {"owner":"PPA","code":"ZZNOPE9"}])
    ok = c["result"]["ok"] if c["ok"] else []; bd = c["result"]["bad"] if c["ok"] else []
    check("known code -> ok with canonical code, owner and jenis from master, asal kept", c["ok"] and ok[0]["std"]=="DA48121" and ok[0]["owner"]=="PPA" and ok[0]["jenis"]=="DUMP TRUCK" and ok[0]["asal"]=="DA48121", c)
    check("blank row skipped; near-miss codes are 'bad' with suggestions (DA48121 first)", len(ok)==1 and len(bd)==3-0 and any(b["code"]=="DA4812" and b["recs"] and b["recs"][0]["std"]=="DA48121" for b in bd), (len(ok), len(bd), bd[:2]))
    check("owner typed by the user is kept for bad rows", any(b["code"]=="ZZNOPE9" and b["owner"]=="PPA" and b["recs"]==[] for b in bd), bd)

    print("B. unit lists")
    L1 = [{"owner":"PPA","code":"A25001","std":"A25001","jenis":"DUMP TRUCK"},{"owner":"PPA","code":"A25002","std":"A25002","jenis":"DUMP TRUCK"},{"owner":"X","code":"zz","std":"ZZ9","jenis":"LV"}]
    s = rpc("apiBaUnitsSave", T, "TESTBA-UNITS", L1); check("save returns the list in order", s["ok"] and [u["std"] for u in s["result"]]==["A25001","A25002","ZZ9"], s)
    check("apiBaUnits reads it back", rpc("apiBaUnits", T, "TESTBA-UNITS")["result"]==L1)
    s2 = rpc("apiBaUnitsSave", T, "TESTBA-UNITS", L1[:2]); check("saving again REPLACES the list (2 rows)", s2["ok"] and len(s2["result"])==2 and sql("select count(*) from ba_units where key='TESTBA-UNITS'")=="2", s2)
    rpc("apiBaUnitsSave", T, "TESTBA-OTHER", L1[:1]); check("other keys unaffected", len(rpc("apiBaUnits", T, "TESTBA-UNITS")["result"])==2 and len(rpc("apiBaUnits", T, "TESTBA-OTHER")["result"])==1)
    check("unknown key -> empty list", rpc("apiBaUnits", T, "TESTBA-NONE")["result"]==[])
    for who, tk in (("fuelman", TF), ("admin in TRANSFER mode", TT)):
        r = rpc("apiBaUnitsSave", tk, "TESTBA-UNITS", []); check(f"{who} cannot save unit list", not r["ok"] and "Mode General" in r["error"], r)
    check("list untouched after the refused saves", len(rpc("apiBaUnits", T, "TESTBA-UNITS")["result"])==2)

    print("C. BA data (SS6 vs SAP per unit per day) vs workbook _REKAP_UNIT")
    wb = openpyxl.load_workbook(f"{ROOT}/source/MASTER DATA SAP SS6 TAHUN 2026.xlsx", read_only=True, data_only=True)
    ref = {}
    for i, r in enumerate(wb["_REKAP_UNIT"].iter_rows(values_only=True)):
        if i and r[0] and str(r[1]).strip() in ("A25001","A25002") and "2026-11-01" <= str(r[0])[:10] <= "2026-11-03": ref[(str(r[1]).strip(), str(r[0])[:10])] = (float(r[2] or 0), float(r[3] or 0))
    d = rpc("apiBaData", T, ["A25001","A25002","NOT-A-UNIT"], "2026-11-01", "2026-11-03", "PRESISI")
    got = {(u, day): (x["s"], x["a"]) for u, days in d["result"]["grid"].items() for day, x in days.items()} if d["ok"] else {}
    check(f"grid identical to _REKAP_UNIT ({len(ref)} unit-days), unknown std ignored, no trx in PRESISI mode", d["ok"] and got.keys()==ref.keys() and all(abs(got[k][0]-ref[k][0])<.5 and abs(got[k][1]-ref[k][1])<.5 for k in ref) and d["result"]["trx"]==[] and "NOT-A-UNIT" not in d["result"]["grid"], (len(got), len(ref)))
    sd = rpc("apiBaData", T, ["A25001"], "2026-11-01", "2026-11-03", "SARANA")["result"]
    s6 = sum(v[0] for k, v in ref.items() if k[0]=="A25001")
    check("SARANA mode adds raw SS6 transactions that add up to the grid", len(sd["trx"])>0 and abs(sum(t["vol"] for t in sd["trx"])-s6)<.5 and set(sd["trx"][0])=={"d","unit","vol","hm","shift","time","trx"} and sd["trx"][0]["unit"]=="A25001", sd["trx"][:1])
    check("bad range / empty list -> empty result, no error", rpc("apiBaData", T, [], "2026-11-01", "2026-11-03", "")["result"]=={"grid":{},"trx":[]} and rpc("apiBaData", T, ["A25001"], "x", "y", "")["result"]=={"grid":{},"trx":[]})

    print("D. documents: numbering, revisions")
    wita = datetime.datetime.now(datetime.timezone.utc) + datetime.timedelta(hours=8)
    ROMAN = ["I","II","III","IV","V","VI","VII","VIII","IX","X","XI","XII"][wita.month-1]
    n0 = int(sql("select count(*) from ba_documents where to_char(created_at at time zone 'Asia/Makassar','YYYY-MM') = '%s'" % wita.strftime("%Y-%m")))
    base = {"key":"TESTBA-DOC","mode":"PRESISI","from":"2026-11-01","to":"2026-11-30","owner":"PPA","title":"Judul awal","rows":[[1,"A25001",100.5]]}
    d1 = rpc("apiBaDocSave", T, dict(base), None); r1 = d1["result"] if d1["ok"] else {}
    check("new BA: automatic number NN/FUEL/PPA-SITE/<roman month>/<year>, rev 0, creator, empty edits, empty updatedAt", d1["ok"] and r1["nomor"]==f"{n0+1:02d}/FUEL/PPA-SITE/{ROMAN}/{wita.year}" and r1["rev"]==0 and r1["createdBy"]=="T ADMIN" and r1["edits"]==[] and r1["updatedAt"]=="" and re.fullmatch(r"\d{4}-\d\d-\d\d \d\d:\d\d:\d\d", r1["createdAt"]) and len(r1["id"])==36, d1)
    check("body fields round-trip (title, rows, owner, from/to)", r1.get("title")=="Judul awal" and r1.get("rows")==[[1,"A25001",100.5]] and r1.get("owner")=="PPA" and r1.get("from")=="2026-11-01" and r1.get("to")=="2026-11-30", r1)
    d2 = rpc("apiBaDocSave", T, {**base, "title":"Kedua"}, None); r2 = d2["result"]
    check("second BA gets the next number", r2["nomor"].startswith(f"{n0+2:02d}/FUEL/"), r2["nomor"])
    L = rpc("apiBaDocs", T, "TESTBA-DOC")["result"]
    check("apiBaDocs: only this key, newest first", [x["title"] for x in L]==["Kedua","Judul awal"] and rpc("apiBaDocs", T, "TESTBA-NONE")["result"]==[], [x["title"] for x in L])
    e0 = rpc("apiBaDocSave", T, {**r1, "title":"Diubah"}, None); check("edit without reason -> refused", not e0["ok"] and "pengganti" in e0["error"], e0)
    e1 = rpc("apiBaDocSave", T, {**r1, "title":"Diubah"}, {"pengganti":"Budi","alasan":"","gl":"GL A"}); check("edit with a missing field -> refused", not e1["ok"], e1)
    ed = {"pengganti":"Budi","alasan":"Salah ketik","gl":"GL A"}
    e2 = rpc("apiBaDocSave", T, {**r1, "title":"Diubah", "rows":[[1,"A25001",200]]}, ed); x2 = e2["result"] if e2["ok"] else {}
    check("edit: same number, rev 1, updatedBy, one edit entry with who/why/GL", e2["ok"] and x2["nomor"]==r1["nomor"] and x2["rev"]==1 and x2["updatedBy"]=="T ADMIN" and x2["createdAt"]==r1["createdAt"] and len(x2["edits"])==1 and x2["edits"][0]["pengganti"]=="Budi" and x2["edits"][0]["gl"]=="GL A" and x2["edits"][0]["rev"]==1 and x2["edits"][0]["user"]=="T ADMIN", e2)
    check("edited body persisted; list still 2 docs; edit log row written", rpc("apiBaDocs", T, "TESTBA-DOC")["result"][1]["title"]=="Diubah" and len(rpc("apiBaDocs", T, "TESTBA-DOC")["result"])==2 and sql("select count(*) from ba_edit_log where ba_nomor='%s' and pengganti='Budi' and rev=1" % r1["nomor"])=="1")
    e3 = rpc("apiBaDocSave", T, {**x2, "title":"Lagi"}, {**ed, "alasan":"Revisi lagi"}); check("second edit -> rev 2, two entries, client cannot fake rev/nomor", e3["ok"] and e3["result"]["rev"]==2 and len(e3["result"]["edits"])==2, e3)
    fake = rpc("apiBaDocSave", T, {**e3["result"], "rev": 99, "nomor": "99/FAKE", "edits": []}, ed); check("forged rev/nomor/edits in the payload are ignored", fake["ok"] and fake["result"]["rev"]==3 and fake["result"]["nomor"]==r1["nomor"] and len(fake["result"]["edits"])==3, fake)
    check("unknown / malformed id -> 'BA tidak ditemukan'", all((not (r:=rpc("apiBaDocSave", T, {**base, "id": i}, ed))["ok"]) and "tidak ditemukan" in r["error"] for i in ("00000000-0000-4000-8000-000000000000", "bukan-uuid")))
    check("bad date refused", not rpc("apiBaDocSave", T, {**base, "from":"xx"}, None)["ok"])
    check("oversize body refused (readable message)", (lambda r: (not r["ok"]) and "terlalu besar" in r["error"])(rpc("apiBaDocSave", T, {**base, "blob":"x"*2_100_000}, None)))
    for who, tk in (("fuelman", TF), ("admin in TRANSFER mode", TT)):
        r = rpc("apiBaDocSave", tk, dict(base), None); check(f"{who} cannot save BA", not r["ok"] and "Mode General" in r["error"], r)
    check("fuelman can still READ BA lists/docs (not restricted)", rpc("apiBaDocs", TF, "TESTBA-DOC")["ok"] and rpc("apiBaUnits", TF, "TESTBA-UNITS")["ok"])

    print("E. print counter")
    k = ("TESTBA", "2030-01-01", "2030-01-31")
    ns = [rpc("apiBaNomor", T, *k)["result"]["n"] for _ in range(3)]
    check("counts 1, 2, 3 for the same type+range", ns==[1,2,3], ns)
    check("another range starts again at 1", rpc("apiBaNomor", T, "TESTBA", "2030-02-01", "2030-02-28")["result"]["n"]==1)
    check("doc-print key works (BADOC|id)", rpc("apiBaNomor", T, "TESTBA", "x", "y")["ok"])
    check("fuelman cannot bump the counter", not rpc("apiBaNomor", TF, *k)["ok"] and rpc("apiBaNomor", T, *k)["result"]["n"]==4)
    check("real migrated counter (PRESISI_UNIT Nov, printed twice by AHMAD ZAENAL MUNTAHA) untouched", sql("select jumlah_cetak||'|'||terakhir_oleh from ba_print_log where key='PRESISI_UNIT|2026-11-01|2026-11-30'")==f"{real_log}|AHMAD ZAENAL MUNTAHA" and real_log=="2", real_log)
finally:
    subprocess.run(["bash", f"{ROOT}/api/test/cleanup.sh"], capture_output=True)
    left = sql("select (select count(*) from users), (select count(*) from ba_documents), (select count(*) from ba_units), (select count(*) from ba_edit_log), (select count(*) from ba_print_log)")
    check(f"cleanup restores users|ba_documents|ba_units|ba_edit_log|ba_print_log = {BASE}", left == BASE, left)
print("\nFAILED: " + ", ".join(fails) if fails else "\nALL PASSED"); sys.exit(1 if fails else 0)
