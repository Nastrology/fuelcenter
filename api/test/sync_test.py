#!/usr/bin/env python3
"""E2E for the field-app sync (/sync). Payloads are built exactly like the app's bundle does (fuel-web app.js v9.5): text/plain JSON
{key, events:[{eid,type,record,photoB64?}], ask, device} and {key, action:"config", ft}. Cleans up after itself."""
import base64, glob, json, os, subprocess, sys, urllib.request, urllib.error
from _testenv import TEST_USER_PASSWORD as PW, TEST_NEW_PASSWORD as NEW_PW
A = "http://localhost:3100"
ROOT = __file__.rsplit("/api/test/", 1)[0]
KEY = dict(l.strip().split("=", 1) for l in open(f"{ROOT}/.env") if "=" in l)["SYNC_KEYS"].split(",")[0]
fails = []
def sql(q): return subprocess.check_output(["docker","exec","fuelcenter-db","psql","-U","fuelcenter","-d","fuelcenter","-Atc",q]).decode().strip()
def post(body, ip=None, key=KEY, ctype="text/plain;charset=utf-8", raw=None):
    data = raw if raw is not None else json.dumps({"key": key, **body} if key is not None else body).encode()
    h = {"Content-Type": ctype}
    if ip: h["cf-connecting-ip"] = ip
    try:
        r = urllib.request.urlopen(urllib.request.Request(A + "/sync", data, h)); return json.load(r), dict(r.headers)
    except urllib.error.HTTPError as e: return json.load(e), dict(e.headers)
def ev(eid, typ, rec, photo=None):
    e = {"eid": eid, "type": typ, "record": rec}
    if photo: e["photoB64"] = photo
    return e
def send(events, device="TEST-HP1", **kw): return post({"events": events, "ask": [], "device": device}, **kw)[0]
def check(name, cond, detail=""):
    print(("  ok   " if cond else "  FAIL ") + name + (f"   [{str(detail)[:300]}]" if (detail != "" and not cond) else ""))
    if not cond: fails.append(name)
def tr(rid, **o):   # a transfer record as the app builds it
    r = {"waktu":"2030-01-02 08:30:00","site":"BIB","nrp":"TEST002","nama":"T FM","ft":"2505","jalur":"TESTJALUR 3","tandon":"FS11","tangkiTera":"FS11","fmAwal":0,"fmAkhir":100,
         "volFm":100,"teraAwal":None,"teraAkhir":None,"teraAwalL":"","teraAkhirL":"","volTera":"","selisih":"","selisihPct":"","lat":-2.1234,"lon":115.5678,"akurasi":12.5,
         "id":rid,"device":"TEST-HP1","appVersion":"9.5"}
    r.update(o); return r
JPEG = base64.b64encode(b"\xff\xd8\xff\xe0" + b"\x00"*300 + b"\xff\xd9").decode()

prev_cfg = sql("select value::text from settings where key='APP_CFG'")
subprocess.run(["bash", f"{ROOT}/api/test/cleanup.sh"], capture_output=True)
LEFT_Q = "select (select count(*) from users), (select count(*) from transfers), (select count(*) from flowmeter_readings), (select count(*) from sync_events), (select count(*) from devices), (select count(*) from refuel_mirror), (select count(*) from ft_reports)"; BASE = sql(LEFT_Q)   # counts before the test (real data), cleanup must restore them
sql("insert into settings (key,value) values ('APP_CFG', '{\"maksMajuJam\": 1000000}'::jsonb) on conflict (key) do update set value = settings.value || '{\"maksMajuJam\": 1000000}'::jsonb")   # tests use 2030 dates: relax the phone-clock check
h = subprocess.check_output(["node","--input-type=module","-e",'import b from "bcryptjs";console.log(b.hashSync("%s",10))' % PW], cwd=f"{ROOT}/api").decode().strip()
sql(f"""insert into users (nrp,nama,role,mode,password_hash,wajib_ganti_password) values
 ('TEST001','T ADMIN','ADMIN','GENERAL','{h}',false),('TEST002','T FM','FUELMAN','GENERAL','{h}',false)""")
sql("insert into jalur (kode,nama,aktif,urut,transfer,bongkar,tandon_default) values ('TESTJALUR 3','TESTJALUR 3',true,903,true,false,'FS11'),('TESTJALUR 5','TESTJALUR 5',true,905,false,true,'FS11') on conflict do nothing")
try:
    print("A. protocol basics, auth, CORS")
    j, hd = post({}, raw=b"", key=None); check("empty request -> readable error, not a crash", j["ok"] is False, j)
    check("wrong key -> {ok:false,error:'Kode rahasia salah'}", post({"events": []}, key="salah")[0] == {"ok": False, "error": "Kode rahasia salah"})
    check("the old public key <SHEETS_SCRIPT_KEY> is refused (only the new secret works)", post({"events": []}, key="<SHEETS_SCRIPT_KEY>")[0]["ok"] is False and post({"events": []})[0]["ok"] is True)
    check("no key at all is refused", post({"events": []}, key=None)[0]["ok"] is False)
    j, hd = post({"events": []}); check("CORS header present (iPhone web build is on another origin); text/plain works", hd.get("Access-Control-Allow-Origin") == "*" and j == {"ok": True, "done": [], "statuses": {}}, (hd, j))
    pre = urllib.request.Request(A + "/sync", method="OPTIONS", headers={"Origin": "https://dl.nastrology.my.id", "Access-Control-Request-Method": "POST"})
    r = urllib.request.urlopen(pre); check("OPTIONS preflight answered 204 with CORS", r.status == 204 and r.headers["Access-Control-Allow-Origin"] == "*")
    j, _ = post({"events": []}, ctype="application/json"); check("application/json also accepted", j["ok"] is True)
    check("broken JSON -> readable error", post({}, raw=b"{not json")[0]["ok"] is False)
    check("status action -> ok, no statuses (no bridge mode)", post({"action":"status","ids":["x"]})[0] == {"ok": True, "statuses": {}})
    for a in ("relayPull", "loginReq", "loginPoll"):
        r = post({"action": a})[0]; check(f"{a} (password relay) is refused with an explanation", r["ok"] is False and "tidak didukung" in r["error"], r)
    check("unknown action -> error", post({"action": "dropEverything"})[0]["ok"] is False)
    check(">100 events in one request -> refused", post({"events": [ev(f"x:{i}", "master", {}) for i in range(101)]})[0]["ok"] is False)
    import random; ip_bad = "198.51.100.%d" % random.randint(20, 250)          # the limiter lives in the server's memory: a fresh address per run
    codes = [post({"events": []}, ip=ip_bad, key=f"bad{i}")[0]["error"] for i in range(32)]
    check("30 wrong keys from one address, then blocked with a clear message", codes[0] == "Kode rahasia salah" and "Terlalu banyak" in codes[31], (codes[0], codes[31]))
    check("...but a different address with the right key still works", post({"events": []}, ip="198.51.100.11")[0]["ok"] is True)

    print("B. config the way the app reads it (action:'config')")
    c = post({"action": "config", "ft": "2505"})[0]
    jl = {x["jalur"]: x for x in c["jalur"]}
    check("shape: ok, jalur[], tera{}, teraWide{}, toleransi, satuanTera, jedaKembar, blokirKembar, master{}, lastHm{}, title, version", c["ok"] and all(k in c for k in ("jalur","tera","teraWide","toleransi","satuanTera","jedaKembar","blokirKembar","master","lastHm","title","version")) and c["satuanTera"] == "cm" and c["toleransi"] == 0.5 and c["jedaKembar"] == 5 and c["blokirKembar"] is False, {k: c[k] for k in c if k not in ("jalur","teraWide")})
    check("only usable jalur are offered: transfer + active + with a tandon (real Jalur 1-7 have none yet; bongkar-only jalur excluded)", "TESTJALUR 3" in jl and "TESTJALUR 5" not in jl and not any(k.startswith("Jalur ") for k in jl), list(jl))
    check("entry fields the app reads: jalur, aktif, tandon, tangkiTera, fmAwal (0 before any flow)", jl["TESTJALUR 3"] == {"jalur":"TESTJALUR 3","aktif":True,"tandon":"FS11","tangkiTera":"FS11","fmAwal":0}, jl["TESTJALUR 3"])
    tw = c["teraWide"]; fs = tw.get("FS11", {})
    check("teraWide has the tandon and the requested FT as {s,d,v}; FS11 has 7718 points, step 0.1 cm", set(tw) >= {"FS11", "2505"} and fs.get("d") == 0.1 and fs.get("s") == 0 and len(fs.get("v", [])) == 7718 and all(isinstance(x, (int, type(None))) for x in fs["v"]), {k: (v["s"], v["d"], len(v["v"])) for k, v in tw.items()})
    chk = sql("select liter from tera_points where kode_tera='FS11' and dip_cm=12.3")
    check("a liters value in the array matches the database table (cm 12.3 -> index 123)", fs["v"][123] == round(float(chk)), (fs["v"][123], chk))
    check("unknown FT in the request is simply not included (no error)", "ZZ9" not in post({"action":"config","ft":"ZZ9"})[0]["teraWide"])

    print("C. transfers: mapping, shift/date rules, idempotency")
    r1 = send([ev("t:TS-A1", "transfer", tr("TS-A1"))]); check("first transfer acknowledged (T1: statuses terisi per event)", r1 == {"ok": True, "done": ["t:TS-A1"], "statuses": {"t:TS-A1": {"ok": True}}}, r1)
    row = sql("select tanggal,shift,pengisian,dari,ke,jalur,flow_awal,flow_akhir,source,client_id,lat,lon,akurasi_gps from transfers where client_id='TS-A1'")
    check("stored: date/shift from waktu, FS11 -> 2505, jalur, flows, source APK, GPS", row == "2030-01-02|1|1|FS11|2505|TESTJALUR 3|0.00|100.00|APK|TS-A1|-2.123400|115.567800|12.5", row)
    check("created_by is the real user matched by NRP; device registered", sql("select u.nrp from transfers t join users u on u.id=t.created_by where client_id='TS-A1'") == "TEST002" and sql("select count(*) from devices where kode_hp='TEST-HP1'") == "1")
    check("the phone's own clock is kept as the input time (waktu_input, WITA)", sql("select to_char(waktu_input at time zone 'Asia/Makassar','YYYY-MM-DD HH24:MI:SS') from transfers where client_id='TS-A1'") == "2030-01-02 08:30:00")
    check("app note kept in keterangan ([APK v9.5])", sql("select keterangan from transfers where client_id='TS-A1'").startswith("[APK v9.5]"))
    check("resending the same eid is acknowledged and does not duplicate", send([ev("t:TS-A1", "transfer", tr("TS-A1"))])["done"] == ["t:TS-A1"] and sql("select count(*) from transfers where client_id='TS-A1'") == "1")
    check("same record id under another eid does not duplicate either", send([ev("t:TS-A1-bis", "transfer", tr("TS-A1"))])["done"] == ["t:TS-A1-bis"] and sql("select count(*) from transfers where client_id='TS-A1'") == "1")
    send([ev("t:TS-A2", "transfer", tr("TS-A2", waktu="2030-01-02 10:10:00", fmAwal=100, fmAkhir=220))])
    send([ev("t:TS-A3", "transfer", tr("TS-A3", waktu="2030-01-02 11:00:00", fmAwal=220, fmAkhir=300))])
    pg = sql("select string_agg(pengisian::text, ',' order by flow_awal) from transfers where client_id in ('TS-A1','TS-A2','TS-A3')")
    check("fill number counts transfers into the same FT in the shift: 1, 2, then 2 with a warning for the third", pg == "1,2,2" and "pengisian ke-3" in sql("select keterangan from transfers where client_id='TS-A3'"), pg)
    cases = [("2030-01-02 04:59:59", "2030-01-01", 2), ("2030-01-02 05:00:00", "2030-01-02", 1), ("2030-01-02 16:59:59", "2030-01-02", 1), ("2030-01-02 17:00:00", "2030-01-02", 2),
             ("2030-01-02 23:59:59", "2030-01-02", 2), ("2030-01-03 00:00:00", "2030-01-02", 2), ("2030-01-03 02:15:00", "2030-01-02", 2), ("2030-01-03 04:59:59", "2030-01-02", 2), ("2030-01-03 05:00:01", "2030-01-03", 1)]
    base = 300; got = []
    for i, (w, d, s) in enumerate(cases):
        send([ev(f"t:TS-S{i}", "transfer", tr(f"TS-S{i}", waktu=w, ft="2506", fmAwal=base, fmAkhir=base + 10))]); base += 10
        got.append(sql(f"select tanggal||'|'||shift from transfers where client_id='TS-S{i}'") == f"{d}|{s}")
    check("shift rules: 05:00-16:59 = shift 1, 17:00-04:59 = shift 2, after-midnight rows dated to the previous day (proven on the real SS6 data)", all(got), got)
    send([ev("t:TS-E1", "transfer", tr("TS-E1", waktu="2030-01-04 09:00:00", ft="2506", fmAwal=500, fmAkhir=620, tangkiTera="2506", teraAwal=12.3, teraAkhir=15.4, teraAwalL="1800.5", teraAkhirL="2400"))])
    check("sounding taken in the destination FT is stored as snd/qty awal+akhir", sql("select snd_awal||'|'||qty_awal||'|'||snd_akhir||'|'||qty_akhir from transfers where client_id='TS-E1'") == "12.30|1800.50|15.40|2400.00")
    send([ev("t:TS-E2", "transfer", tr("TS-E2", waktu="2030-01-04 12:00:00", ft="2506", fmAwal=620, fmAkhir=700, tangkiTera="FS11", teraAwal=100.5, teraAkhir=98, teraAwalL="9000", teraAkhirL="8900"))])
    e2 = sql("select coalesce(snd_awal::text,'-')||'|'||keterangan from transfers where client_id='TS-E2'")
    check("sounding taken in the TANDON is not mixed into the FT deviation fields; kept as a note", e2.startswith("-|") and "sounding tandon FS11: 100.5 -> 98 cm" in e2, e2)
    send([ev("t:TS-U1", "transfer", tr("TS-U1", waktu="2030-01-04 14:00:00", ft="2506", fmAwal=700, fmAkhir=760, nrp="9999999", nama="ORANG BARU"))])
    u1 = sql("select u.nrp||'|'||u.aktif||'|'||t.keterangan from transfers t join users u on u.id=t.created_by where t.client_id='TS-U1'")
    e1 = sql("select coalesce(error,'-') from sync_events where eid='t:TS-U1'")
    check("unknown NRP: refused (stored with the reason, acknowledged), no transfer row", u1 == "" and "NRP 9999999 tidak terdaftar" in e1, (u1, e1))

    print("D. bad data is acknowledged (retrying cannot fix it), kept for the admin, and never applied")
    bad = [("TS-B1", dict(jalur="Jalur 99"), "belum terdaftar"), ("TS-B2", dict(tandon="NOPE"), "Tandon NOPE belum terdaftar"), ("TS-B3", dict(ft="ZZ9"), "FT ZZ9 belum terdaftar"),
           ("TS-B4", dict(fmAwal=500, fmAkhir=400), "lebih kecil"), ("TS-B5", dict(ft="FS11"), "sama"), ("TS-B6", dict(waktu="kemarin"), "Waktu tidak valid"),
           ("TS-B7", dict(fmAkhir="abc"), "bukan angka"), ("TS-B8", dict(fmAkhir=""), "FM akhir kosong"), ("TS-B9", dict(tandon=""), "tanpa tandon"), ("TS-B10", dict(jalur="TESTJALUR 5"), "tidak dipakai untuk transfer")]
    out = send([ev(f"t:{rid}", "transfer", tr(rid, **{**dict(waktu="2030-01-05 09:00:00", fmAwal=900 + n, fmAkhir=950 + n), **o})) for n, (rid, o, _) in enumerate(bad)])
    check("all bad events acknowledged in one response", out["ok"] and sorted(out["done"]) == sorted(f"t:{r}" for r, _, _ in bad), out)
    for rid, _, msg in bad:
        er = sql(f"select coalesce(error,'') from sync_events where eid='t:{rid}'")
        check(f"{rid}: recorded as error containing '{msg}', no transfer row", msg in er and sql(f"select count(*) from transfers where client_id='{rid}'") == "0", er)
    send([ev("t:TS-D1", "transfer", tr("TS-D1", waktu="2030-01-06 09:00:00", ft="2506", fmAwal=1000, fmAkhir=1010))])
    send([ev("t:TS-D2", "transfer", tr("TS-D2", waktu="2030-01-06 09:30:00", ft="2506", fmAwal=1000, fmAkhir=1020))])
    check("same tandon+day+flow awal as an existing transfer is flagged as a duplicate (maybe entered by hand), not inserted", "Duplikat" in sql("select coalesce(error,'') from sync_events where eid='t:TS-D2'") and sql("select count(*) from transfers where client_id='TS-D2'") == "0")
    mixed = send([ev("t:TS-M1", "transfer", tr("TS-M1", waktu="2030-01-06 10:00:00", ft="2506", fmAwal=1020, fmAkhir=1030)), {"type": "transfer"}, ev("t:TS-M2", "transfer", tr("TS-M2", jalur="Jalur 99"))])
    check("a batch with one malformed (no eid) and one bad-data event: good one applied, bad-data acked, malformed ignored", mixed["done"] == ["t:TS-M1", "t:TS-M2"] and sql("select count(*) from transfers where client_id='TS-M1'") == "1", mixed)

    print("E. config follows what was stored")
    jl2 = {x["jalur"]: x for x in post({"action": "config", "ft": "2505"})[0]["jalur"]}
    last = sql("select flow_akhir from transfers where jalur='TESTJALUR 3' and deleted_at is null order by tanggal desc, shift desc, flow_akhir desc limit 1")
    check("fmAwal of the jalur = the last flow akhir stored (the next transfer starts where the last ended)", jl2["TESTJALUR 3"]["fmAwal"] == float(last) and jl2["TESTJALUR 3"]["fmAwal"] > 0, (jl2["TESTJALUR 3"], last))

    print("F. the data reaches the web side")
    tok = lambda n: json.load(urllib.request.urlopen(urllib.request.Request(A + "/rpc/apiLogin", json.dumps({"args": [n, PW, "GENERAL"]}).encode(), {"content-type": "application/json"})))["result"]["token"]
    def rpc(fn, *a): return json.load(urllib.request.urlopen(urllib.request.Request(f"{A}/rpc/{fn}", json.dumps({"args": list(a)}).encode(), {"content-type": "application/json"})))
    T = tok("TEST001")
    lst = rpc("apiFuelList", T, "TRANSFER", "2030-01-02", "2030-01-02")["result"]
    mine = [x for x in lst if str(x.get("KETERANGAN", "")).startswith("[APK")]
    check("apiFuelList shows the app's transfers with START_FLOW/END_FLOW/JALUR and the creator's name", len(mine) >= 3 and all(x["DARI"] == "FS11" for x in mine if x["KE"] == "2505") and any(x["CREATED_BY"] == "T FM" for x in mine), mine[:1])
    dy = rpc("apiFuelDaily", T, "2030-01-02")["result"]["groups"]
    exp_keluar = float(sql("select coalesce(sum(flow_akhir-flow_awal),0) from transfers where tanggal='2030-01-02' and dari='FS11' and deleted_at is null"))
    mt = {x["kode"]: x for x in dy["MAINTANK"]}
    check("the stock report counts them: FS11 keluar on 2030-01-02 equals the stored transfers", abs(mt["FS11"]["keluar"] - exp_keluar) < 0.01 and exp_keluar > 0, (mt["FS11"], exp_keluar))

    print("G. FM akhir with photo")
    f1 = send([ev("f:TS-F1", "fm", {"waktu":"2030-01-08 09:00:00","site":"BIB","nrp":"TEST002","nama":"T FM","ft":"2505","fmAkhir":12345.6,"keterangan":"akhir shift","lat":-2.1,"lon":115.5,"akurasi":9,"id":"TS-F1","device":"TEST-HP1","appVersion":"9.5"}, photo=JPEG)])
    check("FM event with photo acknowledged", f1["done"] == ["f:TS-F1"], f1)
    fr = sql("select ft, fm_akhir, keterangan, foto_path, ft_report_id is not null from flowmeter_readings where client_id='TS-F1'")
    check("reading stored with the photo path (yyyy/mm/id.jpg) and linked to a laporan FT slot", fr == "2505|12345.60|akhir shift|2030/01/TS-F1.jpg|t", fr)
    pf = f"{ROOT}/data/photos/2030/01/TS-F1.jpg"
    check("the photo file exists on disk and is the same bytes", os.path.exists(pf) and open(pf, "rb").read() == base64.b64decode(JPEG), pf)
    check("a laporan FT slot was created with flow akhir (flow awal is left for the web)", sql("select flow_akhir||'|'||coalesce(flow_awal::text,'-') from ft_reports where ft='2505' and tanggal='2030-01-08' and shift=1") == "12345.60|-")
    f2 = send([ev("f:TS-F2", "fm", {"waktu":"2030-01-08 10:00:00","nrp":"TEST002","ft":"2505","fmAkhir":12999,"id":"TS-F2","device":"TEST-HP1"})])
    check("a second reading for a slot that already has a flow akhir is stored but never overwrites it (noted)", f2["done"] == ["f:TS-F2"] and sql("select flow_akhir from ft_reports where ft='2505' and tanggal='2030-01-08' and shift=1") == "12345.60" and "tidak ditimpa" in sql("select coalesce(catatan,'') from sync_events where eid='f:TS-F2'") and sql("select count(*) from flowmeter_readings where ft='2505' and waktu::date='2030-01-08'") == "2")
    sql("insert into ft_reports (tanggal, shift, pengisian, ft, flow_awal, created_by) select '2030-01-09', 1, 1, '2506', 5000, id from users where nrp='TEST001'")
    send([ev("f:TS-F3", "fm", {"waktu":"2030-01-09 15:00:00","nrp":"TEST002","ft":"2506","fmAkhir":5400,"id":"TS-F3","device":"TEST-HP1"})])
    check("a web-created slot with flow awal but no flow akhir gets filled by the app's FM akhir (so qty flow becomes computable)", sql("select flow_awal||'|'||flow_akhir from ft_reports where ft='2506' and tanggal='2030-01-09'") == "5000.00|5400.00")
    check("resending the FM event is idempotent", send([ev("f:TS-F1", "fm", {"waktu":"2030-01-08 09:00:00","nrp":"TEST002","ft":"2505","fmAkhir":12345.6,"id":"TS-F1","device":"TEST-HP1"}, photo=JPEG)])["done"] == ["f:TS-F1"] and sql("select count(*) from flowmeter_readings where client_id='TS-F1'") == "1")
    for name, photo, msg in (("not an image", base64.b64encode(b"hello world " * 20).decode(), "bukan JPEG/PNG"), ("too small", base64.b64encode(b"\xff\xd8\xff").decode(), "terlalu kecil")):
        out = send([ev(f"f:TS-X{name[:3]}", "fm", {"waktu":"2030-01-10 09:00:00","nrp":"TEST002","ft":"2505","fmAkhir":1,"id":f"TS-X{name[:3]}","device":"TEST-HP1"}, photo=photo)])
        check(f"photo {name}: acknowledged but rejected with a reason, reading not stored", out["done"] == [f"f:TS-X{name[:3]}"] and msg in sql(f"select coalesce(error,'') from sync_events where eid='f:TS-X{name[:3]}'") and sql(f"select count(*) from flowmeter_readings where client_id='TS-X{name[:3]}'") == "0")
    send([ev("f:TS-F4", "fm", {"waktu":"2030-01-11 09:00:00","nrp":"TEST002","ft":"2505","fmAkhir":777,"keterangan":"foto hilang di HP","id":"TS-F4","device":"TEST-HP1"})])
    check("an FM akhir without a photo (photo lost on the phone) is still accepted", sql("select foto_path is null from flowmeter_readings where client_id='TS-F4'") == "t")
    check("FM for an unknown FT -> acknowledged, error recorded", send([ev("f:TS-F5", "fm", {"waktu":"2030-01-11 09:00:00","nrp":"TEST002","ft":"ZZ9","fmAkhir":1,"id":"TS-F5","device":"TEST-HP1"})])["done"] == ["f:TS-F5"] and "belum terdaftar" in sql("select coalesce(error,'') from sync_events where eid='f:TS-F5'"))

    print("H. refuel mirror and housekeeping events")
    rf = lambda status, **o: {"id":"TS-R1","waktuIsi":"2030-01-12 07:00:00","site":"BIB","jaringan":"Public","nrp":"TEST002","nama":"T FM","ft":"2505","cn":"GD7507","lokasi":"B12","hm":18005.4,"volume":210,"status":status,"keterangan":"","percobaan":1,"cara":"","lat":"","lon":"", **o}
    send([ev("p:TS-R1", "pending", rf("BELUM TERKIRIM"))]); s1 = sql("select status from refuel_mirror where client_id='TS-R1'")
    send([ev("r:TS-R1:TERINPUT", "refuel", rf("TERINPUT", cara="Resync otomatis aplikasi"))]); s2 = sql("select status||'|'||cara_kirim from refuel_mirror where client_id='TS-R1'")
    send([ev("h:TS-R1", "hapus", rf("DIHAPUS DI HP"))]); s3 = sql("select status from refuel_mirror where client_id='TS-R1'")
    check("refuel status follows the app: BELUM TERKIRIM -> TERINPUT (+cara) -> DIHAPUS DI HP; one row", (s1, s2, s3) == ("BELUM TERKIRIM", "TERINPUT|Resync otomatis aplikasi", "DIHAPUS DI HP") and sql("select count(*) from refuel_mirror where client_id='TS-R1'") == "1", (s1, s2, s3))
    check("master and unknown event types are acknowledged (never block the queue)", send([ev("m:TS-site:abc", "master", {"site": "BIB", "jenis": "unit", "items": ["A"]}), ev("z:TS-1", "wat", {})])["done"] == ["m:TS-site:abc", "z:TS-1"])

    print("I. admin visibility of problems")
    pr = sql("select count(*) from sync_events where error is not null and eid ~ ':TS-'")
    check("events that could not be applied are kept with their reason (for the admin list)", int(pr) >= 14, pr)
    print("J. admin card: connection info, behaviour settings, problem list")
    TF = tok("TEST002")
    check("fuelman cannot read the sync info (it contains the secret) nor change settings", not rpc("apiSettingSyncGet", TF)["ok"] and not rpc("apiSettingAppSave", TF, {"toleransi": 1})["ok"])
    gi = rpc("apiSettingSyncGet", T); gr = gi["result"] if gi["ok"] else {}
    check("admin sees URL (ends /sync), the secret key, defaults, and statistics", gi["ok"] and gr["url"].endswith("/sync") and gr["key"] == KEY and {k: v for k, v in gr["cfg"].items() if k != "maksMajuJam"} == {"toleransi": 0.5, "jedaKembar": 5, "blokirKembar": False, "shift": {"s1": "05:00", "s2": "17:00"}} and gr["stats"]["events"] > 20 and gr["stats"]["errors"] >= 14 and gr["stats"]["devices"] >= 1, gr.get("stats"))
    pb = [p for p in gr.get("problems", []) if p["eid"] == "t:TS-B1"]
    check("problem list names the officer, FT, jalur and the reason", pb and pb[0]["nrp"] == "TEST002" and pb[0]["ft"] == "2505" and "belum terdaftar" in pb[0]["error"], pb)
    for label, rec in (("shift 1 not before shift 2", {"shift": {"s1": "17:00", "s2": "05:00"}}), ("bad time format", {"shift": {"s1": "5pm", "s2": "17:00"}}), ("hour 25", {"shift": {"s1": "05:00", "s2": "25:00"}}),
                       ("tolerance 0", {"toleransi": 0}), ("tolerance 50", {"toleransi": 50}), ("jeda 500", {"jedaKembar": 500})):
        check(f"invalid setting refused: {label}", not rpc("apiSettingAppSave", T, rec)["ok"])
    check("...and refused saves left the settings untouched", rpc("apiSettingSyncGet", T)["result"]["cfg"]["toleransi"] == 0.5)
    sv = rpc("apiSettingAppSave", T, {"toleransi": "0,8", "jedaKembar": 10, "blokirKembar": 1, "shift": {"s1": "06:00", "s2": "16:00"}})
    check("valid save (decimal comma accepted) returns the merged settings", sv["ok"] and {k: v for k, v in sv["result"].items() if k != "maksMajuJam"} == {"toleransi": 0.8, "jedaKembar": 10, "blokirKembar": True, "shift": {"s1": "06:00", "s2": "16:00"}}, sv)
    check("saving the app card keeps APP_CFG keys the form does not show (maksMajuJam clock limit)", sv["ok"] and sv["result"].get("maksMajuJam") == 1000000, sv)
    c2 = post({"action": "config", "ft": "2505"})[0]
    check("the app's config now carries them (toleransi 0.8, jeda 10, blokir true)", (c2["toleransi"], c2["jedaKembar"], c2["blokirKembar"]) == (0.8, 10, True), c2["toleransi"])
    send([ev("t:TS-J1", "transfer", tr("TS-J1", waktu="2030-01-15 16:30:00", fmAwal=3000, fmAkhir=3010)), ev("t:TS-J2", "transfer", tr("TS-J2", waktu="2030-01-15 05:30:00", fmAwal=3010, fmAkhir=3020))])
    check("changed shift hours are used for new events (16:30 is now shift 2; 05:30 is before the 06:00 start so shift 2 of the previous day)", sql("select tanggal||'|'||shift from transfers where client_id='TS-J1'") == "2030-01-15|2" and sql("select tanggal||'|'||shift from transfers where client_id='TS-J2'") == "2030-01-14|2")
    rpc("apiSettingAppSave", T, {"toleransi": 0.5, "jedaKembar": 5, "blokirKembar": 0, "shift": {"s1": "05:00", "s2": "17:00"}})
    sql("insert into settings (key,value) values ('APP_CFG', '{\"maksMajuJam\": 1000000}'::jsonb) on conflict (key) do update set value = settings.value || '{\"maksMajuJam\": 1000000}'::jsonb")   # tests use 2030 dates: relax the phone-clock check
    check("settings restored to the defaults", rpc("apiSettingSyncGet", T)["result"]["cfg"]["shift"] == {"s1": "05:00", "s2": "17:00"})
finally:
    sql(f"insert into settings (key,value) values ('APP_CFG', '{prev_cfg}'::jsonb) on conflict (key) do update set value=excluded.value") if prev_cfg else sql("delete from settings where key='APP_CFG'")
    for f in glob.glob(f"{ROOT}/data/photos/2030/**/TS-*", recursive=True): os.remove(f)
    subprocess.run(["bash", f"{ROOT}/api/test/cleanup.sh"], capture_output=True)
    left = sql("select (select count(*) from users), (select count(*) from transfers), (select count(*) from flowmeter_readings), (select count(*) from sync_events), (select count(*) from devices), (select count(*) from refuel_mirror), (select count(*) from ft_reports)")
    check(f"cleanup restores users|transfers|flowmeter|sync_events|devices|refuel|ft_reports = {BASE}", left == BASE, left)
print("\nFAILED: " + ", ".join(fails) if fails else "\nALL PASSED"); sys.exit(1 if fails else 0)
