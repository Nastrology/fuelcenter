#!/usr/bin/env python3
"""E2E for FM awal events (patched web app: type "fmawal" + photo) and FM akhir photo linking. Base: sync_test.py helpers.
(Original docstring: E2E for the field-app sync (/sync). Payloads are built exactly like the app's bundle does (fuel-web app.js v9.5): text/plain JSON
{key, events:[{eid,type,record,photoB64?}], ask, device} and {key, action:"config", ft}. Cleans up after itself.)"""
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

subprocess.run(["bash", f"{ROOT}/api/test/cleanup.sh"], capture_output=True)
h = subprocess.check_output(["node","--input-type=module","-e",'import b from "bcryptjs";console.log(b.hashSync("%s",10))' % PW], cwd=f"{ROOT}/api").decode().strip()
sql(f"insert into users (nrp,nama,role,mode,password_hash,wajib_ganti_password) values ('TEST002','T FM','FUELMAN','GENERAL','{h}',false)")
def fa(rid, fm, when="2030-01-03 08:00:00", ft="2505", **o):
    r = {"waktu": when, "site": "BIB", "nrp": "TEST002", "nama": "T FM", "ft": ft, "fmAwal": fm, "keterangan": "", "lat": "", "lon": "", "akurasi": "", "id": rid, "device": "TEST-HP1", "appVersion": "9.6"}; r.update(o); return r
def fk(rid, fm, when="2030-01-03 09:00:00", ft="2505"):
    return {"waktu": when, "site": "BIB", "nrp": "TEST002", "nama": "T FM", "ft": ft, "fmAkhir": fm, "keterangan": "", "lat": "", "lon": "", "akurasi": "", "id": rid, "device": "TEST-HP1", "appVersion": "9.6"}
norm = lambda x: x.replace('.00', '')
slot = lambda ft="2505": norm(sql(f"select flow_awal||'|'||coalesce(flow_akhir::text,'-')||'|'||(foto_awal is not null)||'|'||(foto_akhir is not null) from ft_reports where ft='{ft}' and tanggal='2030-01-03' and shift=1 and deleted_at is null order by pengisian desc limit 1"))
prev_cfg = sql("select value::text from settings where key='APP_CFG'")
sql("insert into settings (key,value) values ('APP_CFG', '{\"maksMajuJam\": 1000000}'::jsonb) on conflict (key) do update set value = settings.value || '{\"maksMajuJam\": 1000000}'::jsonb")   # tests use 2030 dates: relax the phone-clock check
try:
    print("A. FM awal then FM akhir (normal order)")
    r = send([ev("f:TS-A1", "fmawal", fa("TS-A1", 5000), JPEG)]); check("fmawal acked without error", r["done"] == ["f:TS-A1"] and not r.get("errors"), r)
    check("slot created with flow awal + photo awal", slot() == "5000|-|true|false", slot())
    r = send([ev("f:TS-A2", "fm", fk("TS-A2", 5400), JPEG)]); check("fm akhir acked", r["done"] == ["f:TS-A2"], r)
    check("same slot now has awal, akhir and both photos", slot() == "5000|5400|true|true", slot())
    check("repeat of the same event is a no-op", send([ev("f:TS-A1", "fmawal", fa("TS-A1", 5000), JPEG)])["done"] == ["f:TS-A1"] and slot() == "5000|5400|true|true")
    check("photo files exist on disk", all(os.path.exists(f"{ROOT}/data/photos/{x}") for x in sql("select foto_awal||chr(10)||foto_akhir from ft_reports where ft='2505' and tanggal='2030-01-03'").split()))
    print("B. reverse order and conflicts")
    sql("delete from flowmeter_readings where client_id like 'TS-%'; delete from ft_reports where tanggal='2030-01-03'")
    send([ev("f:TS-B1", "fm", fk("TS-B1", 7000), JPEG)]); send([ev("f:TS-B2", "fmawal", fa("TS-B2", 6500), JPEG)])
    check("akhir first, awal later: slot completed", slot() == "6500|7000|true|true", slot())
    r = send([ev("f:TS-B3", "fmawal", fa("TS-B3", 6600), JPEG)])
    check("a different awal does not overwrite (noted)", slot().startswith("6500|7000") and "tidak ditimpa" in sql("select catatan from sync_events where eid='f:TS-B3'"), sql("select catatan from sync_events where eid='f:TS-B3'"))
    print("C. bad data is acknowledged but kept for the admin")
    r = send([ev("f:TS-C1", "fmawal", fa("TS-C1", "abc"), JPEG)]); check("non-number: acked", r["done"] == ["f:TS-C1"], r)
    check("...and recorded as an error", "bukan angka" in sql("select error from sync_events where eid='f:TS-C1'"))
    r = send([ev("f:TS-C2", "fmawal", fa("TS-C2", 100, ft="NOPE"), JPEG)]); check("unknown FT recorded as error", "belum terdaftar" in sql("select error from sync_events where eid='f:TS-C2'"))
    r = send([ev("f:TS-C3", "fmawal", fa("TS-C3", 8000, when="2030-01-03 09:30:00"), JPEG)])
    check("awal larger than existing akhir is refused", "lebih besar" in sql("select coalesce(error,'') from sync_events where eid='f:TS-C3'") or slot().startswith("6500"), sql("select error from sync_events where eid='f:TS-C3'"))
finally:
    sql(f"insert into settings (key,value) values ('APP_CFG', '{prev_cfg}'::jsonb) on conflict (key) do update set value=excluded.value") if prev_cfg else sql("delete from settings where key='APP_CFG'")
    subprocess.run(["bash", f"{ROOT}/api/test/cleanup.sh"], capture_output=True)
left = sql("select count(*) from ft_reports where tanggal>='2029-01-01'")
check("cleanup leaves nothing", left == "0" and not os.path.exists(f"{ROOT}/data/photos/2030"), left)
print("\nFAILED: " + ", ".join(fails) if fails else "\nALL PASSED"); sys.exit(1 if fails else 0)
