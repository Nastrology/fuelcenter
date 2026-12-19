#!/usr/bin/env python3
"""E2E for receiving from the field (one receiving input; /terima only redirects into the main page): users.boleh_terima toggle (PENGGUNA, audited), Receiving-mode login of ticked fuelmen,
new-rows-only rule, server-side flow/approval checks, immediate un-tick, and the /terima page being served under the page CSP.
Runs on the live DB like the other suites: TEST00x users, TESTJALUR 95, truck TS1234TR, PO-TEST-TR; field rows use REAL dates (today WITA)
and are removed by cleanup.sh through created_by = TEST user."""
import json, os, re, subprocess, sys, urllib.request, urllib.error, datetime
from _testenv import TEST_USER_PASSWORD as PW, TEST_NEW_PASSWORD as NEW_PW
A = "http://localhost:3100"
ROOT = __file__.rsplit("/api/test/", 1)[0]
fails = []
def sql(q): return subprocess.check_output(["docker","exec","fuelcenter-db","psql","-U","fuelcenter","-d","fuelcenter","-Atc",q]).decode().strip()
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
        raw = e.read();
        try: j = json.loads(raw or b"null")
        except ValueError: j = raw.decode(errors="replace")
        return e.code, j, dict(e.headers)
def rpc(fn, *args):
    req = urllib.request.Request(f"{A}/rpc/{fn}", json.dumps({"args": list(args)}).encode(), {"content-type": "application/json"})
    return json.load(urllib.request.urlopen(req))
def login(nrp, mode="GENERAL"):
    s, j, _ = call("POST", "/api/auth/login", None, {"nrp": nrp, "password": PW, "mode": mode}); return j if s == 200 else {"error": j}
err = lambda j: (j or {}).get("error", "") if isinstance(j, dict) else str(j)

TODAY = (datetime.datetime.now(datetime.timezone.utc) + datetime.timedelta(hours=8)).strftime("%Y-%m-%d")
subprocess.run(["bash", f"{ROOT}/api/test/cleanup.sh"], capture_output=True)
CNT = "select (select count(*) from receivings)||' '||(select count(*) from users)||' '||(select count(*) from purchase_orders)||' '||(select count(*) from transport_trucks)||' '||(select count(*) from jalur)||' '||(select count(*) from users where boleh_terima)"
BEFORE = sql(CNT)
h = subprocess.check_output(["node","--input-type=module","-e",'import b from "bcryptjs";console.log(b.hashSync("%s",10))' % PW], cwd=f"{ROOT}/api").decode().strip()
sql(f"""insert into users (nrp,nama,role,mode,password_hash,wajib_ganti_password) values
 ('TEST001','T ADMIN','ADMIN','GENERAL','{h}',false),('TEST002','T FM BIASA','FUELMAN','GENERAL','{h}',false),
 ('TEST003','T GL','GL','GENERAL','{h}',false),('TEST004','T ADMIN2','SCM','GENERAL','{h}',false),
 ('TEST005','T FM TERIMA','FUELMAN','GENERAL','{h}',false),('TEST006','T VIEWER','VIEWER','GENERAL','{h}',false)""")
sql("insert into jalur (kode,nama,aktif,urut,transfer,bongkar) values ('TESTJALUR 95','TESTJALUR 95',true,995,false,true) on conflict do nothing")
try:
    TA = login("TEST001")["token"]; TA_R = login("TEST004", "RECEIVING")["token"]; TF = login("TEST002")["token"]
    call("POST", "/api/units", TA, {"nopol": "TS 1234 TR", "no_lambung": "TR-TEST", "t2_depan": 170, "t2_belakang": 170, "kepekaan_depan": 0.2, "kepekaan_belakang": 0.25, "masa_valid": "2030-12-31"})
    REC = lambda **k: {"tanggal": TODAY, "shift": 1, "storage": "FS11", "jalur": "TESTJALUR 95", "nopol": "TS1234TR", "no_po": "PO-TEST-TR", "kapasitas": 8000, "visual": "BERSIH", **k}

    print("A. admin toggle (PENGGUNA)")
    r = rpc("apiUserTerima", TF, "TEST005", 1); check("a fuelman cannot tick anyone", not r["ok"] and "izin" in r["error"], r)
    r = rpc("apiUserTerima", TA_R, "TEST005", 1); check("an admin in Receiving mode cannot tick (General mode only)", not r["ok"] and "Mode General" in r["error"], r)
    check("refused attempts changed nothing", sql("select boleh_terima::text from users where nrp='TEST005'") == "false")
    r = rpc("apiUserTerima", TA, "TEST003", 1); check("ADMIN/SCM/GL need no tick (clear message)", not r["ok"] and "selalu boleh" in r["error"], r)
    r = rpc("apiUserTerima", TA, "TEST006", 1); check("VIEWER cannot be ticked (read-only)", not r["ok"] and "hanya bisa melihat" in r["error"], r)
    r = rpc("apiUserTerima", TA, "NOPE", 1); check("unknown NRP -> not found", not r["ok"] and "tidak ditemukan" in r["error"], r)
    r = rpc("apiUserTerima", TA, "TEST005", 1); check("admin ticks TEST005", r["ok"] and r["result"]["boleh_terima"] is True, r)
    rows = {u["nrp"]: u for u in rpc("apiUsersList", TA)["result"]}
    check("user list shows boleh_terima", rows["TEST005"]["boleh_terima"] is True and rows["TEST002"]["boleh_terima"] is False)
    check("audit row: who ticked whom", sql("select count(*) from audit_log a join users u on u.id=a.user_id where a.aksi='izin_terima' and a.record_id='TEST005' and u.nrp='TEST001' and a.data->>'boleh_terima'='true'") == "1")
    rpc("apiUserTerima", TA, "TEST005", 1)
    check("ticking again (no change) adds no audit row", sql("select count(*) from audit_log where aksi='izin_terima' and record_id='TEST005'") == "1")

    print("B. unticked fuelman")
    l2 = login("TEST002", "RECEIVING"); u2 = l2.get("user", {})
    check("cannot get a Receiving session (stays Transfer, terima=false)", u2.get("mode") == "TRANSFER" and u2.get("terima") is False and u2.get("boleh_terima") is False, l2)
    s, j, _ = call("POST", "/api/fuel/PENERIMAAN", l2["token"], REC(no_dokumen="DO-TEST-TR-X", flow_awal=0, flow_akhir=8000))
    check("cannot save a receiving (403, 'belum diizinkan … PENGGUNA')", s == 403 and "belum diizinkan" in err(j) and "PENGGUNA" in err(j), (s, j))
    check("nothing stored", sql("select count(*) from receivings where no_dokumen='DO-TEST-TR-X'") == "0")

    print("C. ticked fuelman: Receiving mode, new rows only")
    l5 = login("TEST005", "RECEIVING"); T5 = l5.get("token"); u5 = l5.get("user", {})
    check("ticked fuelman gets a Receiving session (terima=true)", u5.get("mode") == "RECEIVING" and u5.get("terima") is True, l5)
    s, me, _ = call("GET", "/api/me", T5); check("/api/me: mode RECEIVING, terima true, boleh_terima true", s == 200 and me["mode"] == "RECEIVING" and me["terima"] is True and me["boleh_terima"] is True, me)
    check("asking for Transfer still gives Transfer", login("TEST005", "TRANSFER")["user"]["mode"] == "TRANSFER")
    check("asking for General gives Transfer (fuelman never General)", login("TEST005", "GENERAL")["user"]["mode"] == "TRANSFER")
    n0 = sql("select count(*) from receivings")
    s, j, _ = call("POST", "/api/fuel/PENERIMAAN?cek=1", T5, REC(no_dokumen="DO-TEST-TR-1", flow_awal=1000, flow_akhir=9000))
    sv = j["saved"][0] if s == 200 else {}
    check("dry run (?cek=1) returns the server's numbers and stores nothing", s == 200 and j.get("cek") is True and sv["qty_flow"] == 8000 and sv["vol_tera"] == 8000 and sv["id"] is None and sv["perlu"] == [] and sql("select count(*) from receivings") == n0 and sql("select count(*) from purchase_orders where no_po='PO-TEST-TR'") == "0", (s, j))
    s, j, _ = call("POST", "/api/fuel/PENERIMAAN", T5, REC(no_dokumen="DO-TEST-TR-1", flow_awal=1000, flow_akhir=9000, tera_depan=170.5, tera_belakang=170.5))
    # tera 170.5 vs T2 170 -> 8000 + 0.5/0.2*10 + 0.5/0.25*10 = 8045 L vs 8000 L flow = 0.56% -> red: needs a GL, nothing stored
    check("tera volume computed by the server; red analysis without GL -> 400 'perlu' approval_gl", s == 400 and any(p["jenis"] == "approval_gl" for p in j.get("perlu", [])) and "0.56%" in err(j) and sql("select count(*) from receivings where no_dokumen='DO-TEST-TR-1'") == "0", (s, j))
    s, j, _ = call("POST", "/api/fuel/PENERIMAAN", T5, REC(no_dokumen="DO-TEST-TR-1", flow_awal=1000, flow_akhir=9000))
    r1 = j["saved"][0] if s == 200 else {}
    check("creates a new receiving (green): created_by = the fuelman, analysis returned", s == 200 and r1["qty_flow"] == 8000 and r1["analisa"]["merah"] is False and r1["created_by_name"] == "T FM TERIMA", (s, j))
    check("audit TAMBAH by the fuelman", sql("select count(*) from audit_log a join users u on u.id=a.user_id where u.nrp='TEST005' and a.aksi='TAMBAH' and a.tabel='receivings'") == "1")
    s, j, _ = call("POST", "/api/fuel/PENERIMAAN", T5, REC(no_dokumen="DO-TEST-TR-OLD", tanggal="2030-01-02", flow_awal=1, flow_akhir=2))
    check("only today/yesterday (WITA) for field input", s == 400 and "hari ini atau kemarin" in err(j), (s, j))
    s, j, _ = call("POST", "/api/fuel/PENERIMAAN", T5, REC(no_dokumen="", flow_awal=9000, flow_akhir=9001))
    check("no dokumen required", s == 400 and "NO DOKUMEN" in err(j), (s, j))
    s, j, _ = call("POST", "/api/fuel/PENERIMAAN", T5, REC(no_dokumen="DO-TEST-TR-Z", storage="TST9X", flow_awal=9000, flow_akhir=9001))
    check("unknown tandon refused", s == 400, (s, j))
    s, j, _ = call("POST", "/api/fuel/PENERIMAAN", T5, [REC(no_dokumen="DO-TEST-TR-B1"), REC(no_dokumen="DO-TEST-TR-B2")])
    check("one receiving per save for field accounts", s == 400 and "satu" in err(j), (s, j))

    print("D. field account cannot edit / delete / touch masters")
    s, j, _ = call("POST", "/api/fuel/PENERIMAAN", TA, {"tanggal": "2030-01-02", "shift": 1, "storage": "FS11", "nopol": "TS1234TR", "no_dokumen": "DO-TEST-TR-A", "kapasitas": 100, "keterangan": "asli admin"})
    ra = j["saved"][0]["id"] if s == 200 else None; check("admin row for the next checks", s == 200, (s, j))
    s, j, _ = call("POST", "/api/fuel/PENERIMAAN", T5, {"id": ra, "keterangan": "diubah fuelman"})
    check("edit someone else's row by id -> 403", s == 403 and "baru" in err(j), (s, j))
    s, j, _ = call("POST", "/api/fuel/PENERIMAAN", T5, REC(no_dokumen="do-test-tr-a", keterangan="diubah fuelman", flow_awal=9000, flow_akhir=9001))
    check("overwrite through an existing no dokumen -> 403 'sudah ada'", s == 403 and "sudah ada" in err(j), (s, j))
    s, j, _ = call("POST", "/api/fuel/PENERIMAAN", T5, {"id": r1.get("id"), "keterangan": "edit sendiri"})
    check("edit of an own row is refused too (new rows only)", s == 403, (s, j))
    check("rows unchanged", sql(f"select keterangan from receivings where id='{ra}'") == "asli admin" and sql(f"select coalesce(keterangan,'') from receivings where id='{r1.get('id')}'") == "")
    for rid, who in ((ra, "someone else's"), (r1.get("id"), "own")):
        s, j, _ = call("DELETE", f"/api/fuel/PENERIMAAN/{rid}", T5); check(f"delete {who} row -> 403", s == 403, (s, j))
    s, j, _ = call("POST", "/api/units", T5, {"nopol": "TS1234TR", "no_lambung": "TR-TEST", "t2_depan": 1, "t2_belakang": 1, "kepekaan_depan": 1, "kepekaan_belakang": 1}); check("DATA UNIT edit by field receiver -> saved", s == 200 and j.get("saved", {}).get("nopol") == "TS1234TR", (s, j))
    for tbl, rec in (("PO", {"no_po": "PO-TEST-TR2"}), ("STORAGE", {"kode": "TSTT1", "jenis": "FT"}), ("STOCK_AWAL", {"storage": "FS11", "tanggal": "2030-01-02", "qty": 1, "keterangan": "TEST"}), ("FT", {"tanggal": TODAY, "shift": 1, "pengisian": 1, "ft": "2505"}), ("TRANSFER", {"jalur": "Jalur 5", "flow_akhir": 1})):
        s, j, _ = call("POST", f"/api/fuel/{tbl}", T5, rec); check(f"{tbl} save -> 403", s == 403, (s, j))
    s, j, _ = call("POST", "/api/setting/jalur", T5, {"kode": "TESTJALUR 95", "nama": "x"}); check("setting (jalur) -> 403", s == 403, (s, j))
    s, j, _ = call("POST", "/api/setting/users/terima", T5, {"nrp": "TEST002", "boleh": 1}); check("cannot tick other accounts -> 403", s == 403, (s, j))

    print("E. server-side flow continuity and GL approval (field accounts)")
    s, j, _ = call("POST", "/api/fuel/PENERIMAAN", T5, REC(no_dokumen="DO-TEST-TR-2", flow_awal=9500, flow_akhir=17500))
    check("flow awal not continuing from last flow akhir (9000) -> 400 'perlu' revisi_flow", s == 400 and any(p["jenis"] == "revisi_flow" and p["flow_prev"] == 9000 for p in j.get("perlu", [])), (s, j))
    s, j, _ = call("POST", "/api/fuel/PENERIMAAN", T5, REC(no_dokumen="DO-TEST-TR-2", flow_awal=9500, flow_akhir=17500, rev_alasan="meter diganti", rev_gl="Bukan GL"))
    check("revision with a name that is no GL -> 400", s == 400, (s, j))
    s, j, _ = call("POST", "/api/fuel/PENERIMAAN", T5, REC(no_dokumen="DO-TEST-TR-2", flow_awal=9500, flow_akhir=17500, rev_alasan="meter diganti", rev_gl="T GL"))
    r2 = j["saved"][0] if s == 200 else {}
    check("with reason + GL -> saved, flow_prev = 9000 set by the server", s == 200 and r2["flow_prev"] == 9000 and r2["rev_gl"] == "T GL", (s, j))
    s, j, _ = call("POST", "/api/fuel/PENERIMAAN?cek=1", T5, REC(no_dokumen="DO-TEST-TR-3", flow_awal=17500, flow_akhir=25400))
    check("dry run of a red receiving (DO 8000, flow 7900 -> -1.27%) lists approval_gl as needed", s == 200 and j["saved"][0]["analisa"]["merah"] and any(p["jenis"] == "approval_gl" for p in j["saved"][0]["perlu"]), (s, j))
    s, j, _ = call("POST", "/api/fuel/PENERIMAAN", T5, REC(no_dokumen="DO-TEST-TR-3", flow_awal=17500, flow_akhir=25400))
    check("saving it without GL approval -> 400", s == 400 and any(p["jenis"] == "approval_gl" for p in j.get("perlu", [])), (s, j))
    s, j, _ = call("POST", "/api/fuel/PENERIMAAN", T5, REC(no_dokumen="DO-TEST-TR-3", flow_awal=17500, flow_akhir=25400, approval_gl="T GL", catatan_approval="TEST"))
    check("with an approving GL -> saved", s == 200 and j["saved"][0]["approval_gl"] == "T GL" and round(j["saved"][0]["dev_actual"]) == 100, (s, j))
    s, j, _ = call("POST", "/api/fuel/PENERIMAAN", T5, REC(no_dokumen="DO-TEST-TR-4", flow_awal=25400, flow_akhir=33400, approval_gl="T GL"))
    check("approval sent on a green receiving is dropped (not stored)", s == 200 and j["saved"][0]["approval_gl"] is None, (s, j))

    print("F. admins keep full rights; un-ticking works at once")
    s, j, _ = call("POST", "/api/fuel/PENERIMAAN", TA, {"id": r1.get("id"), "keterangan": "dikoreksi admin"}); check("admin edits the fuelman's row", s == 200 and j["saved"][0]["keterangan"] == "dikoreksi admin", (s, j))
    s, j, _ = call("POST", "/api/fuel/PENERIMAAN", TA_R, REC(no_dokumen="DO-TEST-TR-ADM", tanggal="2030-01-03", jalur=None, flow_awal=5, flow_akhir=6)); check("admin in Receiving mode: any date, no field checks", s == 200, (s, j))
    s, j, _ = call("DELETE", f"/api/fuel/PENERIMAAN/{ra}", TA); check("admin deletes", s == 200, (s, j))
    r = rpc("apiUserTerima", TA, "TEST005", 0); check("admin un-ticks TEST005 (audited)", r["ok"] and r["result"]["boleh_terima"] is False and sql("select count(*) from audit_log where aksi='cabut_izin_terima' and record_id='TEST005'") == "1", r)
    s, j, _ = call("POST", "/api/fuel/PENERIMAAN", T5, REC(no_dokumen="DO-TEST-TR-5", flow_awal=33400, flow_akhir=41400)); check("the open session can no longer save (403 at once)", s == 403, (s, j))
    s, me, _ = call("GET", "/api/me", T5); check("its /api/me now says Transfer, terima=false", me["mode"] == "TRANSFER" and me["terima"] is False, me)
    check("a new Receiving login gives Transfer", login("TEST005", "RECEIVING")["user"]["mode"] == "TRANSFER")
    lv = login("TEST006", "RECEIVING"); check("VIEWER in Receiving mode: terima=false", lv["user"]["terima"] is False, lv)
    s, j, _ = call("POST", "/api/fuel/PENERIMAAN", lv["token"], REC(no_dokumen="DO-TEST-TR-V")); check("VIEWER cannot save", s == 403 and "melihat" in err(j), (s, j))
    check("admin login in Receiving mode: terima=true", login("TEST004", "RECEIVING")["user"]["terima"] is True)

    print("G. the page: /terima is only a redirect into the main page")
    with urllib.request.urlopen(A + "/terima") as r: s, body, hd = r.status, r.read().decode(), {k.lower(): v for k, v in r.headers.items()}
    check("/terima served with the page CSP (script-src 'self', no frames)", s == 200 and "script-src 'self'" in hd.get("content-security-policy", "") and "frame-ancestors 'none'" in hd["content-security-policy"] and hd.get("x-frame-options") == "DENY", hd)
    check("/terima = redirect to /?terima=1 only (no form, no scripts)", 'url=/?terima=1' in body and "<script" not in body and "<input" not in body and "<form" not in body, body[:300])
    with urllib.request.urlopen(A + "/") as r: main = r.read().decode()
    with urllib.request.urlopen(A + "/fc-recv.js") as r: js = r.read().decode(); ok = r.status == 200 and "script-src 'self'" in r.headers.get("content-security-policy", "")
    check("the main page loads fc-recv.js (served under the same CSP) and has the one receiving form", ok and '<script src="/fc-recv.js"></script>' in main and "function recvForm(" in main and "FORM PENERIMAAN" in main)
    try: old = urllib.request.urlopen(A + "/terima.js").read().decode()
    except urllib.error.HTTPError: old = ""
    check("the duplicated mobile form script is gone (/terima.js)", "vForm" not in old and "fcterima_tok" not in old and not os.path.exists(f"{ROOT}/api/public/terima.js"))
finally:
    subprocess.run(["bash", f"{ROOT}/api/test/cleanup.sh"], capture_output=True)
    after = sql(CNT)
    check(f"cleanup restores counts (receivings users po trucks jalur ticked) [{BEFORE}]", after == BEFORE, after)
    check("no rows/audit of TEST users left", sql("select count(*) from audit_log where user_id in (select id from users where nrp like 'TEST00%')") == "0" and sql("select count(*) from receivings where no_dokumen like 'DO-TEST-TR%'") == "0")
print("\nFAILED: " + ", ".join(fails) if fails else "\nALL PASSED"); sys.exit(1 if fails else 0)
