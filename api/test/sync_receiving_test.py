#!/usr/bin/env python3
"""E2E fase 2: event /sync tipe "receiving" — foto 2 slot, JWT di event, kontrak statuses (T1),
kirim ulang event gagal (T1c), urutan + berhenti per jalur (M4/T2), revisi flow sah (T3),
pencabutan + N-B1 lewat /sync (sisa 1.4), uji foto + kuota (2.5), konsumen dashboard/laporan (§3.8, U1).
Runs on the live DB like the other suites: TEST00x users, TESTJALUR 96, truck TS1234TR, PO-TEST-RC;
field rows use REAL dates (today WITA) and are removed by cleanup.sh through created_by = TEST user.
Foto yang tersimpan dihapus eksplisit di finally (cleanup.sh tidak menghapus data/photos/<tahun>/<bulan>)."""
import base64, datetime, json, os, random, subprocess, sys, urllib.request, urllib.error
from _testenv import TEST_USER_PASSWORD as PW, TEST_NEW_PASSWORD as NEW_PW
A = "http://localhost:3100"
ROOT = __file__.rsplit("/api/test/", 1)[0]
ENV = dict(l.strip().split("=", 1) for l in open(f"{ROOT}/.env") if "=" in l)
KEY = ENV["SYNC_KEYS"].split(",")[0]
JWT_SECRET = ENV["JWT_SECRET"]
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
        with urllib.request.urlopen(req) as r: return r.status, json.loads(r.read() or b"null")
    except urllib.error.HTTPError as e:
        raw = e.read()
        try: j = json.loads(raw or b"null")
        except ValueError: j = raw.decode(errors="replace")
        return e.code, j
def rpc(fn, *args):
    req = urllib.request.Request(f"{A}/rpc/{fn}", json.dumps({"args": list(args)}).encode(), {"content-type": "application/json"})
    return json.load(urllib.request.urlopen(req))
def login(nrp, mode="GENERAL"):
    s, j = call("POST", "/api/auth/login", None, {"nrp": nrp, "password": PW, "mode": mode}); return j if s == 200 else {"error": j}
def post_sync(body, ip=None):
    data = json.dumps({"key": KEY, **body}).encode()
    h = {"Content-Type": "text/plain;charset=utf-8"}
    if ip: h["cf-connecting-ip"] = ip
    try:
        with urllib.request.urlopen(urllib.request.Request(A + "/sync", data, h)) as r: return json.load(r)
    except urllib.error.HTTPError as e: return json.load(e)
def send(events, **kw): return post_sync({"events": events, "ask": [], "device": "TEST-HP2"}, **kw)
def ev(eid, rec, token, photos, created_at=None):
    e = {"eid": eid, "type": "receiving", "record": rec}
    if created_at: e["createdAt"] = created_at
    if photos is not None: e["photos"] = photos
    if token: e["fcJwt"] = token
    return e
err = lambda j: (j or {}).get("error", "") if isinstance(j, dict) else str(j)

TODAY = (datetime.datetime.now(datetime.timezone.utc) + datetime.timedelta(hours=8)).strftime("%Y-%m-%d")
MONTH = TODAY[:7]
JPEG1 = base64.b64encode(b"\xff\xd8\xff\xe0" + b"\x00"*300 + b"\xff\xd9").decode()
JPEG2 = base64.b64encode(b"\xff\xd8\xff\xe0" + b"\x01"*300 + b"\xff\xd9").decode()
BROKEN = base64.b64encode(b"hello world, not an image" * 20).decode()
BIG = base64.b64encode(b"\xff\xd8\xff\xe0" + b"\x00"*(6*1024*1024+1)).decode()
PHOTOS = [JPEG1, JPEG2]

subprocess.run(["bash", f"{ROOT}/api/test/cleanup.sh"], capture_output=True)
CNT = "select (select count(*) from receivings)||' '||(select count(*) from users)||' '||(select count(*) from purchase_orders)||' '||(select count(*) from transport_trucks)||' '||(select count(*) from jalur)||' '||(select count(*) from receiving_photos)||' '||(select count(*) from sync_events)"
BEFORE = sql(CNT)
h = subprocess.check_output(["node","--input-type=module","-e",'import b from "bcryptjs";console.log(b.hashSync("%s",10))' % PW], cwd=f"{ROOT}/api").decode().strip()
sql(f"""insert into users (nrp,nama,role,mode,password_hash,wajib_ganti_password) values
 ('TEST001','T ADMIN','ADMIN','GENERAL','{h}',false),('TEST002','T FM BIASA','FUELMAN','GENERAL','{h}',false),
 ('TEST003','T GL','GL','GENERAL','{h}',false),('TEST004','T ADMIN2','SCM','GENERAL','{h}',false),
 ('TEST005','T FM TERIMA','FUELMAN','GENERAL','{h}',false),('TEST006','T VIEWER','VIEWER','GENERAL','{h}',false)""")
sql("insert into jalur (kode,nama,aktif,urut,transfer,bongkar) values ('TESTJALUR 96','TESTJALUR 96',true,996,false,true) on conflict do nothing")
try:
    TA = login("TEST001")["token"]
    call("POST", "/api/units", TA, {"nopol": "TS 1234 TR", "no_lambung": "TR-TEST", "t2_depan": 170, "t2_belakang": 170, "kepekaan_depan": 0.2, "kepekaan_belakang": 0.25, "masa_valid": "2030-12-31"})
    rpc("apiUserTerima", TA, "TEST005", 1)
    T5 = login("TEST005", "RECEIVING")["token"]
    TSCM = login("TEST004")["token"]; TGL = login("TEST003")["token"]; T2 = login("TEST002", "RECEIVING")["token"]
    REC = lambda **k: {"tanggal": TODAY, "shift": 1, "storage": "FS11", "jalur": "TESTJALUR 96", "nopol": "TS1234TR", "no_po": "PO-TEST-RC", "kapasitas": 8000, "visual": "BERSIH", **k}
    uid, tv = sql("select id||'|'||token_version from users where nrp='TEST005'").split("|")
    env2 = {**os.environ, "JWT_SECRET": JWT_SECRET, "EX_SUB": uid, "EX_TV": tv}
    expired = subprocess.check_output(["node","--input-type=module","-e",
      'import jwt from "jsonwebtoken"; console.log(jwt.sign({sub:process.env.EX_SUB,nrp:"TEST005",role:"FUELMAN",mode:"RECEIVING",tv:+process.env.EX_TV,exp:Math.floor(Date.now()/1000)-3600}, process.env.JWT_SECRET))'],
      cwd=f"{ROOT}/api", env=env2).decode().strip()

    print("A. auth + foto wajib (2.3)")
    r = send([ev("recv:TS-A1", REC(no_dokumen="DO-TEST-RC-A1", flow_awal=1000, flow_akhir=9000), None, PHOTOS)])
    check("tanpa fcJwt -> ditolak, statuses ok:false, tetap di done", r["statuses"]["recv:TS-A1"]["ok"] is False and "Sesi FuelCenter" in r["statuses"]["recv:TS-A1"]["error"] and "recv:TS-A1" in r["done"], r)
    check("...dan tidak ada baris receivings", sql("select count(*) from receivings where no_dokumen='DO-TEST-RC-A1'") == "0")
    check("...dan sync_events.error terisi", sql("select coalesce(error,'-') from sync_events where eid='recv:TS-A1'") != "-")
    r = send([ev("recv:TS-A2", REC(no_dokumen="DO-TEST-RC-A2", flow_awal=1000, flow_akhir=9000), "token-palsu", PHOTOS)])
    check("fcJwt palsu -> ditolak", r["statuses"]["recv:TS-A2"]["ok"] is False and "Sesi FuelCenter" in r["statuses"]["recv:TS-A2"]["error"], r)
    r = send([ev("recv:TS-A3", REC(no_dokumen="DO-TEST-RC-A3", flow_awal=1000, flow_akhir=9000), expired, PHOTOS)])
    check("fcJwt kedaluwarsa -> ditolak", r["statuses"]["recv:TS-A3"]["ok"] is False and "kedaluwarsa" in r["statuses"]["recv:TS-A3"]["error"], r)
    r = send([ev("recv:TS-A4", {**REC(no_dokumen="DO-TEST-RC-A4", flow_awal=1000, flow_akhir=9000), "nrp": "TEST005"}, None, PHOTOS)])
    check("NRP saja (tanpa JWT) -> ditolak", r["statuses"]["recv:TS-A4"]["ok"] is False, r)
    for tag, ph in (("tanpa foto 1", [None, JPEG2]), ("tanpa foto 2", [JPEG1, None]), ("tanpa kedua foto", [])):
        eid = "recv:TS-A5-" + tag.split()[-1]
        r = send([ev(eid, REC(no_dokumen="DO-TEST-RC-A5", flow_awal=1000, flow_akhir=9000), T5, ph)])
        check(f"{tag} -> ditolak (B2)", r["statuses"][eid]["ok"] is False and "Foto penerimaan wajib" in r["statuses"][eid]["error"], r)
    check("...ketiga percobaan tanpa foto tidak menyimpan apa pun", sql("select count(*) from receivings where no_dokumen='DO-TEST-RC-A5'") == "0")
    r = send([ev("recv:TS-A6", REC(no_dokumen="DO-TEST-RC-A6", flow_awal=1000, flow_akhir=9000), T5, PHOTOS, "2026-12-04T01:00:00Z")])
    check("JWT valid + 2 foto -> tersimpan, statuses ok:true", r["statuses"]["recv:TS-A6"] == {"ok": True} and "recv:TS-A6" in r["done"], r)
    check("baris tersimpan: source WEB, client_id=eid, qty 8000", sql("select source||'|'||client_id||'|'||qty_flow from receivings where no_dokumen='DO-TEST-RC-A6'") == "WEB|recv:TS-A6|8000")
    check("2 baris receiving_photos slot 1+2", sql("select string_agg(slot::text,',' order by slot) from receiving_photos where receiving_id=(select id from receivings where no_dokumen='DO-TEST-RC-A6')") == "1,2")
    fp1 = sql("select foto_path from receiving_photos where receiving_id=(select id from receivings where no_dokumen='DO-TEST-RC-A6') and slot=1")
    check("file foto slot 1 ada di disk", fp1 != "" and os.path.exists(f"/home/ubuntu/fuelcenter/data/photos/{fp1}"), fp1)
    check("sync_events.foto_path = foto slot 1", sql("select foto_path from sync_events where eid='recv:TS-A6'") == fp1)
    check("sync_events.error NULL setelah sukses", sql("select coalesce(error,'NULL') from sync_events where eid='recv:TS-A6'") == "NULL")
    check("audit TAMBAH oleh fuelman", sql("select count(*) from audit_log a join users u on u.id=a.user_id where u.nrp='TEST005' and a.aksi='TAMBAH' and a.tabel='receivings'") == "1")
    s, j = call("GET", f"/api/fuel/PENERIMAAN?from={TODAY}&to={TODAY}", T5)
    mine = [x for x in j["rows"] if x.get("no_dokumen") == "DO-TEST-RC-A6"]
    check("GET /PENERIMAAN: foto_ada true, foto_path tidak ada", bool(mine) and mine[0].get("foto_ada") is True and "foto_path" not in mine[0], mine)
    r = send([ev("recv:TS-A6", REC(no_dokumen="DO-TEST-RC-A6", flow_awal=1000, flow_akhir=9000), T5, PHOTOS)])
    check("replay eid sama -> repeat, tetap 1 baris + 2 foto", r["statuses"]["recv:TS-A6"] == {"ok": True, "repeat": True} and sql("select count(*) from receivings where client_id='recv:TS-A6'") == "1" and sql("select count(*) from receiving_photos where receiving_id=(select id from receivings where client_id='recv:TS-A6')") == "2", r)

    print("B. replay + flow-chain (2.4)")
    e1 = ev("recv:TS-B1", REC(no_dokumen="DO-TEST-RC-B1", flow_awal=9000, flow_akhir=17000), T5, PHOTOS, "2026-12-04T02:00:00Z")
    e2 = ev("recv:TS-B2", REC(no_dokumen="DO-TEST-RC-B2", flow_awal=17500, flow_akhir=25500), T5, PHOTOS, "2026-12-04T03:00:00Z")
    e3 = ev("recv:TS-B3", REC(no_dokumen="DO-TEST-RC-B3", flow_awal=25500, flow_akhir=33500), T5, PHOTOS, "2026-12-04T04:00:00Z")
    r = send([e1, e2, e3])
    check("batch 3: yang ke-1 tersimpan", r["statuses"]["recv:TS-B1"] == {"ok": True}, r)
    check("batch 3: yang ke-2 gagal flow (pesan flow)", r["statuses"]["recv:TS-B2"]["ok"] is False and "beda dengan flow akhir sebelumnya" in r["statuses"]["recv:TS-B2"]["error"], r)
    check("batch 3: yang ke-3 tidak tersimpan (GAGAL, pesan flow putus)", r["statuses"]["recv:TS-B3"]["ok"] is False and "flow putus" in r["statuses"]["recv:TS-B3"]["error"], r)
    check("...hanya 1 baris baru dari batch itu", sql("select count(*) from receivings where no_dokumen in ('DO-TEST-RC-B1','DO-TEST-RC-B2','DO-TEST-RC-B3')") == "1")
    check("...yang ke-2 dan ke-3 tercatat GAGAL di sync_events", sql("select count(*) from sync_events where eid in ('recv:TS-B2','recv:TS-B3') and error is not null") == "2")
    e1b = ev("recv:TS-B1b", REC(no_dokumen="DO-TEST-RC-B1b", flow_awal=17000, flow_akhir=25000), T5, PHOTOS, "2026-12-04T05:00:00Z")
    e2b = ev("recv:TS-B2b", REC(no_dokumen="DO-TEST-RC-B2b", flow_awal=25500, flow_akhir=33500), T5, PHOTOS, "2026-12-04T06:00:00Z")
    e3b = ev("recv:TS-B3b", REC(no_dokumen="DO-TEST-RC-B3b", flow_awal=33500, flow_akhir=41500), T5, PHOTOS, "2026-12-04T07:00:00Z")
    r = send([e3b, e2b, e1b])   # array terbalik, createdAt tetap urut
    check("createdAt terbalik di wire -> server mengurutkan dulu (hasil sama)", r["statuses"]["recv:TS-B1b"] == {"ok": True} and r["statuses"]["recv:TS-B2b"]["ok"] is False and r["statuses"]["recv:TS-B3b"]["ok"] is False, r)
    r = send([ev("recv:TS-B2", REC(no_dokumen="DO-TEST-RC-B2", flow_awal=25000, flow_akhir=33000), T5, PHOTOS, "2026-12-04T03:00:00Z")])
    check("T1c: kirim ulang event gagal yang diperbaiki -> tersimpan (bukan repeat)", r["statuses"]["recv:TS-B2"] == {"ok": True}, r)
    check("...tetap 1 baris untuk eid itu, error sync_events kini NULL", sql("select count(*) from receivings where client_id='recv:TS-B2'") == "1" and sql("select coalesce(error,'NULL') from sync_events where eid='recv:TS-B2'") == "NULL")

    print("C. revisi flow yang sah (T3)")
    r = send([ev("recv:TS-C1", REC(no_dokumen="DO-TEST-RC-C1", flow_awal=34000, flow_akhir=42000), T5, PHOTOS)])
    check("flow putus tanpa revisi -> gagal", r["statuses"]["recv:TS-C1"]["ok"] is False and "beda dengan flow akhir sebelumnya" in r["statuses"]["recv:TS-C1"]["error"], r)
    r = send([ev("recv:TS-C1", REC(no_dokumen="DO-TEST-RC-C1", flow_awal=34000, flow_akhir=42000, rev_alasan="meter diganti", rev_gl="T GL"), T5, PHOTOS)])
    check("T3: flow putus + rev_alasan + rev_gl GL aktif -> tersimpan", r["statuses"]["recv:TS-C1"] == {"ok": True}, r)

    print("D. pencabutan + N-B1 lewat /sync (sisa 1.4)")
    rpc("apiUserTerima", TA, "TEST005", 0)
    l5x = login("TEST005", "RECEIVING")
    check("setelah dicabut: login Receiving jadi TRANSFER", l5x["user"]["mode"] == "TRANSFER", l5x)
    r = send([ev("recv:TS-D1", REC(no_dokumen="DO-TEST-RC-D1", flow_awal=42000, flow_akhir=50000), l5x["token"], PHOTOS)])
    check("...simpan lewat /sync -> ditolak (refuse)", r["statuses"]["recv:TS-D1"]["ok"] is False and "belum diizinkan" in r["statuses"]["recv:TS-D1"]["error"], r)
    check("...tidak ada baris", sql("select count(*) from receivings where no_dokumen='DO-TEST-RC-D1'") == "0")
    rpc("apiUserTerima", TA, "TEST005", 1)
    T5 = login("TEST005", "RECEIVING")["token"]
    r = send([ev("recv:TS-D2", REC(no_dokumen="DO-TEST-RC-D2", flow_awal=42000, flow_akhir=50000), TSCM, PHOTOS)])
    check("N-B1: JWT SCM GENERAL -> ditolak", r["statuses"]["recv:TS-D2"]["ok"] is False and "tidak boleh input" in r["statuses"]["recv:TS-D2"]["error"], r)
    r = send([ev("recv:TS-D3", REC(no_dokumen="DO-TEST-RC-D3", flow_awal=42000, flow_akhir=50000), TGL, PHOTOS)])
    check("N-B1: JWT GL GENERAL -> ditolak", r["statuses"]["recv:TS-D3"]["ok"] is False and "tidak boleh input" in r["statuses"]["recv:TS-D3"]["error"], r)
    r = send([ev("recv:TS-D4", REC(no_dokumen="DO-TEST-RC-D4", flow_awal=42000, flow_akhir=50000), T5, PHOTOS)])
    check("N-B1: JWT FUELMAN dicentang -> sukses", r["statuses"]["recv:TS-D4"] == {"ok": True}, r)

    print("E. foto + kuota (2.5)")
    r = send([ev("recv:TS-E1", REC(no_dokumen="DO-TEST-RC-E1", flow_awal=50000, flow_akhir=58000), T5, [BIG, JPEG2])])
    check("foto > 6 MB -> ditolak, record tidak tersimpan", r["statuses"]["recv:TS-E1"]["ok"] is False and "terlalu besar" in r["statuses"]["recv:TS-E1"]["error"] and sql("select count(*) from receivings where no_dokumen='DO-TEST-RC-E1'") == "0", r)
    r = send([ev("recv:TS-E2", REC(no_dokumen="DO-TEST-RC-E2", flow_awal=50000, flow_akhir=58000), T5, [JPEG1, BROKEN])])
    check("foto rusak -> ditolak, record tidak tersimpan", r["statuses"]["recv:TS-E2"]["ok"] is False and "Foto bukan JPEG/PNG" in r["statuses"]["recv:TS-E2"]["error"] and sql("select count(*) from receivings where no_dokumen='DO-TEST-RC-E2'") == "0", r)
    ip_fresh = "198.51.100.%d" % random.randint(20, 250)
    r = send([{"eid": f"m:TS-{i}", "type": "master", "record": {}} for i in range(100)], ip=ip_fresh)
    check("resync massal 100 event -> semua di-ack, tanpa pesan kuota", len(r.get("done", [])) == 100 and "Terlalu banyak" not in str(r), r)

    print("F. konsumen dashboard/laporan (2.4, §3.8)")
    def dash(token):
        s, j = call("GET", f"/api/presisi/dashboard?from={TODAY}&to={TODAY}", token); return j
    def rep_get(path, token):
        s, j = call("GET", path, token); return j
    s, j = call("POST", "/api/fuel/PENERIMAAN", TA, REC(no_dokumen="DO-TEST-RC-ADM", flow_awal=50000, flow_akhir=58000))
    check("baris pembanding admin (POST) tersimpan", s == 200, (s, j))
    d0 = dash(TSCM)
    inDay0 = d0["inDay"][0]; mov0 = next((m["terima"] for m in d0["mov"] if m["kode"] == "FS11"), None)
    daily0 = rep_get(f"/api/reports/daily?day={TODAY}", TSCM)
    dMT0 = next((x["terima"] for x in daily0["groups"]["MAINTANK"] if x["kode"] == "FS11"), None)
    close0 = rep_get(f"/api/reports/closing?day={TODAY}", TSCM)
    cMT0 = next((x["inn"] for sh in close0["shifts"] if sh["shift"] == 1 for x in sh["rows"] if x["kode"] == "FS11"), None)
    stock0 = rep_get(f"/api/reports/stock?code=FS11&month={MONTH}", TSCM)
    sMT0 = next((x["terima"] for x in stock0["days"] if x["d"] == TODAY), None)
    mon0 = rep_get(f"/api/reports/monthly?month={MONTH}", TSCM)
    mMT0 = next((x["terima"] for x in mon0["rows"] if x["d"] == TODAY), None)
    jl0 = call("GET", "/api/fuel/jalur-last?jalur=TESTJALUR%2096", TSCM)[1]
    check("jalur-last sebelum F1 = 58000 (baris admin)", jl0 and jl0.get("end") == 58000, jl0)
    r = send([ev("recv:TS-F1", REC(no_dokumen="DO-TEST-RC-F1", flow_awal=58000, flow_akhir=66000), T5, PHOTOS)])
    check("receiving konsumen tersimpan via /sync", r["statuses"]["recv:TS-F1"] == {"ok": True}, r)
    d1 = dash(TSCM)
    check("dashboard pen berisi baris baru", any(x.get("NO_DOKUMEN") == "DO-TEST-RC-F1" for x in d1["pen"]), d1["pen"][:2])
    check("dashboard inDay hari itu naik 8000", d1["inDay"][0] - inDay0 == 8000, (inDay0, d1["inDay"][0]))
    check("dashboard mov FS11 terima naik 8000", next((m["terima"] for m in d1["mov"] if m["kode"] == "FS11"), None) - mov0 == 8000, (mov0, d1["mov"]))
    daily1 = rep_get(f"/api/reports/daily?day={TODAY}", TSCM)
    dMT1 = next((x["terima"] for x in daily1["groups"]["MAINTANK"] if x["kode"] == "FS11"), None)
    check("Daily Report FS11 terima naik 8000", dMT1 - dMT0 == 8000, (dMT0, dMT1))
    close1 = rep_get(f"/api/reports/closing?day={TODAY}", TSCM)
    cMT1 = next((x["inn"] for sh in close1["shifts"] if sh["shift"] == 1 for x in sh["rows"] if x["kode"] == "FS11"), None)
    check("Closing Stock FS11 shift 1 naik 8000", cMT1 - cMT0 == 8000, (cMT0, cMT1))
    stock1 = rep_get(f"/api/reports/stock?code=FS11&month={MONTH}", TSCM)
    sMT1 = next((x["terima"] for x in stock1["days"] if x["d"] == TODAY), None)
    check("Stock Tanki FS11 hari itu naik 8000", sMT1 - sMT0 == 8000, (sMT0, sMT1))
    mon1 = rep_get(f"/api/reports/monthly?month={MONTH}", TSCM)
    mMT1 = next((x["terima"] for x in mon1["rows"] if x["d"] == TODAY), None)
    check("Monthly Report hari itu naik 8000", mMT1 - mMT0 == 8000, (mMT0, mMT1))
    jl1 = call("GET", "/api/fuel/jalur-last?jalur=TESTJALUR%2096", TSCM)[1]
    check("jalur-last setelah F1 = 66000", jl1 and jl1.get("end") == 66000, jl1)
    fl = rpc("apiFuelList", T5, "PENERIMAAN", TODAY, TODAY)["result"]
    mine = [x for x in fl if x.get("NO_DOKUMEN") == "DO-TEST-RC-F1"]
    check("apiFuelList fuelman: baris muncul + FOTO_ADA true + tanpa FOTO_PATH", bool(mine) and mine[0].get("FOTO_ADA") is True and "FOTO_PATH" not in mine[0], mine)
    check("apiFuelList fuelman: tidak ada baris admin", not any(x.get("NO_DOKUMEN") == "DO-TEST-RC-ADM" for x in fl), fl)
    fl_scm = rpc("apiFuelList", TSCM, "PENERIMAAN", TODAY, TODAY)["result"]
    check("apiFuelList SCM: baris admin + baris fuelman tampil", any(x.get("NO_DOKUMEN") == "DO-TEST-RC-ADM" for x in fl_scm) and any(x.get("NO_DOKUMEN") == "DO-TEST-RC-F1" for x in fl_scm), fl_scm)
    own_total = float(sql(f"select coalesce(sum(flow_akhir-flow_awal),0) from receivings where created_by=(select id from users where nrp='TEST005') and tanggal='{TODAY}' and deleted_at is null"))
    df = dash(T5)
    check("dashboard fuelman (U1): semua pen miliknya sendiri", len(df["pen"]) > 0 and all(x.get("CREATED_BY") == "T FM TERIMA" for x in df["pen"]), df["pen"][:3])
    check("dashboard fuelman (U1): tidak ada DO admin", not any(x.get("NO_DOKUMEN") == "DO-TEST-RC-ADM" for x in df["pen"]))
    check("dashboard fuelman (U1): inDay penerimaan = miliknya saja", df["inDay"][0] == own_total, (df["inDay"][0], own_total))
    check("dashboard fuelman (U1): mov FS11 terima tetap global (sama seperti SCM)", next((m["terima"] for m in df["mov"] if m["kode"] == "FS11"), None) == next((m["terima"] for m in d1["mov"] if m["kode"] == "FS11"), None))
    check("dashboard SCM: pen berisi baris admin + fuelman", any(x.get("NO_DOKUMEN") == "DO-TEST-RC-ADM" for x in d1["pen"]) and any(x.get("NO_DOKUMEN") == "DO-TEST-RC-F1" for x in d1["pen"]))
    TV = login("TEST006")["token"]
    dv = dash(TV)
    check("dashboard VIEWER (V4): pen berisi semua baris (seperti STAFF)", any(x.get("NO_DOKUMEN") == "DO-TEST-RC-ADM" for x in dv["pen"]) and any(x.get("NO_DOKUMEN") == "DO-TEST-RC-F1" for x in dv["pen"]), dv["pen"][:2])
    fl_v = rpc("apiFuelList", TV, "PENERIMAAN", TODAY, TODAY)["result"]
    check("apiFuelList VIEWER (V4): baris admin + fuelman tampil", any(x.get("NO_DOKUMEN") == "DO-TEST-RC-ADM" for x in fl_v) and any(x.get("NO_DOKUMEN") == "DO-TEST-RC-F1" for x in fl_v), fl_v)
    s, j = call("GET", f"/api/fuel/PENERIMAAN?from={TODAY}&to={TODAY}", TSCM)
    check("GET /PENERIMAAN SCM: foto_path tidak pernah muncul di respons mana pun", not any("foto_path" in x for x in j["rows"]), j["rows"][:1])

finally:
    paths = sql("select foto_path from receiving_photos where receiving_id in (select id from receivings where created_by in (select id from users where nrp like 'TEST00%'))")
    for pth in paths.splitlines():
        try: os.remove(f"/home/ubuntu/fuelcenter/data/photos/{pth}")
        except OSError: pass
    subprocess.run(["bash", f"{ROOT}/api/test/cleanup.sh"], capture_output=True)
    check("cleanup restores counts (receivings users po trucks jalur photos sync_events)", sql(CNT) == BEFORE, (BEFORE, sql(CNT)))
    check("tidak ada baris TEST tersisa", sql("select count(*) from receivings where no_dokumen like 'DO-TEST-RC%'") == "0" and sql("select count(*) from receiving_photos") == "0")
    print()
    if fails:
        print("FAILED: " + "; ".join(fails)); sys.exit(1)
    print("ALL PASSED")
