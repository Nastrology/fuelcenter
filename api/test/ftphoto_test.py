#!/usr/bin/env python3
"""E2E for FT flowmeter photos: upload awal/akhir, status, fetch back, validation, permissions."""
import json, os, subprocess, sys, urllib.request, urllib.error, base64
from _testenv import TEST_USER_PASSWORD as PW, TEST_NEW_PASSWORD as NEW_PW
A = "http://localhost:3100"
ROOT = __file__.rsplit("/api/test/", 1)[0]
fails = []
def sql(q): return subprocess.check_output(["docker","exec","fuelcenter-db","psql","-U","fuelcenter","-d","fuelcenter","-Atc",q]).decode().strip()
def call(method, path, tok=None, body=None, raw=False):
    req = urllib.request.Request(A + path, None if body is None else json.dumps(body).encode(), {"content-type": "application/json", **({"authorization": "Bearer " + tok} if tok else {})}, method=method)
    try:
        r = urllib.request.urlopen(req); d = r.read(); return r.status, (d if raw else json.loads(d or b"{}"))
    except urllib.error.HTTPError as e:
        d = e.read(); return e.code, (d if raw else json.loads(d or b"{}"))
def check(name, cond, detail=""):
    print(("  ok   " if cond else "  FAIL ") + name + (f"   [{str(detail)[:300]}]" if (detail != "" and not cond) else ""))
    if not cond: fails.append(name)
subprocess.run(["bash", f"{ROOT}/api/test/cleanup.sh"], capture_output=True)
h = subprocess.check_output(["node","--input-type=module","-e",'import b from "bcryptjs";console.log(b.hashSync("%s",10))' % PW], cwd=f"{ROOT}/api").decode().strip()
sql(f"""insert into users (nrp,nama,role,mode,password_hash,wajib_ganti_password) values
 ('TEST001','T ADMIN','ADMIN','GENERAL','{h}',false),('TEST002','T FM','FUELMAN','GENERAL','{h}',false),('TEST003','T RECV','GL','RECEIVING','{h}',false)""")
JPEG = b"\xff\xd8\xff\xe0" + os.urandom(400) + b"\xff\xd9"
B64 = base64.b64encode(JPEG).decode()
try:
    tok = lambda n, m="GENERAL": call("POST", "/api/auth/login", None, {"nrp": n, "password": PW, "mode": m})[1]["token"]
    TA, TF, TR = tok("TEST001"), tok("TEST002", "TRANSFER"), tok("TEST003", "RECEIVING")
    st, r = call("POST", "/api/fuel/FT", TA, [{"tanggal": "2029-03-01", "shift": 1, "pengisian": 1, "ft": "2505", "flow_awal": 100, "flow_akhir": 200}])
    fid = r["saved"][0]["id"]
    print("A. upload and read back")
    check("no photo yet", call("GET", f"/api/ft-photo/status?ids={fid}", TA)[1][fid] == {"awal": False, "akhir": False})
    check("GET before upload is 404", call("GET", f"/api/ft-photo/{fid}/awal", TA, raw=True)[0] == 404)
    check("upload awal ok", call("POST", f"/api/ft-photo/{fid}/awal", TA, {"image": "data:image/jpeg;base64," + B64})[0] == 200)
    check("upload akhir ok", call("POST", f"/api/ft-photo/{fid}/akhir", TA, {"image": B64})[0] == 200)
    check("status shows both", call("GET", f"/api/ft-photo/status?ids={fid}", TA)[1][fid] == {"awal": True, "akhir": True})
    c, body = call("GET", f"/api/ft-photo/{fid}/awal", TA, raw=True)
    check("bytes come back identical", c == 200 and body == JPEG)
    path = sql(f"select foto_awal from ft_reports where id='{fid}'")
    check("stored under ft/2029/03/", path == f"ft/2029/03/{fid}-awal.jpg" and os.path.exists(f"{ROOT}/data/photos/{path}"), path)
    check("replace works", call("POST", f"/api/ft-photo/{fid}/awal", TA, {"image": base64.b64encode(JPEG + b"x").decode()})[0] == 200)
    print("B. validation and permissions")
    check("no token -> 401", call("GET", f"/api/ft-photo/{fid}/awal")[0] == 401)
    check("receiving mode refused", call("POST", f"/api/ft-photo/{fid}/awal", TR, {"image": B64})[0] == 403)
    check("bad slot -> 400", call("POST", f"/api/ft-photo/{fid}/tengah", TA, {"image": B64})[0] == 400)
    check("bad id -> 400", call("POST", "/api/ft-photo/not-a-uuid/awal", TA, {"image": B64})[0] == 400)
    check("png/garbage -> 400", call("POST", f"/api/ft-photo/{fid}/awal", TA, {"image": base64.b64encode(b"\x89PNG" + os.urandom(300)).decode()})[0] == 400)
    check("too small -> 400", call("POST", f"/api/ft-photo/{fid}/awal", TA, {"image": "AAAA"})[0] == 400)
    check("over 6 MB -> 413", call("POST", f"/api/ft-photo/{fid}/awal", TA, {"image": base64.b64encode(b"\xff\xd8" + os.urandom(6 * 1024 * 1024)).decode()})[0] == 413)
    check("unknown report -> 404", call("POST", "/api/ft-photo/00000000-0000-4000-8000-000000000000/awal", TA, {"image": B64})[0] == 404)
    check("path traversal impossible: stored path unchanged by refused calls", sql(f"select foto_awal from ft_reports where id='{fid}'") == path)
    print("C. fuelman in Transfer mode: only the FT picked after login, report of today/yesterday (WITA), own or ownerless report")
    # real dates: use an FT with no report/location on those days (never touches real data); cleanup.sh deletes TEST-created rows + their photos
    TODAY = sql("select (now() at time zone 'Asia/Makassar')::date")
    FTT = sql(f"""select s.kode from storages s where s.jenis = 'FT' and s.aktif
      and not exists (select 1 from ft_reports r where r.ft=s.kode and r.tanggal >= date '{TODAY}' - 1)
      and not exists (select 1 from ft_locations l where l.ft=s.kode and l.tanggal >= date '{TODAY}' - 1) order by s.kode desc limit 1""")
    check("fuelman without a picked FT refused", call("POST", f"/api/ft-photo/{fid}/akhir", TF, {"image": B64})[0] == 400)
    st, r = call("POST", "/api/auth/ft", TF, {"ft": FTT}); TFF = r.get("token")
    check(f"fuelman picks FT {FTT}", st == 200 and TFF, r)
    st, r = call("POST", "/api/fuel/FT", TFF, [{"tanggal": TODAY, "shift": 1, "pengisian": 1, "ft": FTT, "flow_awal": 100, "flow_akhir": 200}])
    check("fuelman saves today's FT report", st == 200, r); own = r["saved"][0]["id"] if st == 200 else None
    st, r = call("POST", "/api/fuel/FT", TA, [{"tanggal": TODAY, "shift": 1, "pengisian": 2, "ft": FTT, "flow_awal": 200, "flow_akhir": 300}])
    other = r["saved"][0]["id"] if st == 200 else None
    check("upload by fuelman on own report of today ok", own and call("POST", f"/api/ft-photo/{own}/akhir", TFF, {"image": B64})[0] == 200)
    p2 = sql(f"select foto_akhir from ft_reports where id='{own}'")
    check(f"stored under ft/{TODAY[:4]}/{TODAY[5:7]}/", p2 == f"ft/{TODAY[:4]}/{TODAY[5:7]}/{own}-akhir.jpg" and os.path.exists(f"{ROOT}/data/photos/{p2}"), p2)
    check("fuelman on another user's report (same FT, today) refused", other and call("POST", f"/api/ft-photo/{other}/awal", TFF, {"image": B64})[0] == 403)
    check("fuelman on a report of another date/FT refused", call("POST", f"/api/ft-photo/{fid}/akhir", TFF, {"image": B64})[0] == 403)
    sql(f"update ft_reports set created_by=null where id='{other}'")   # ownerless (e.g. imported) report of the picked FT today
    check("fuelman on an ownerless report of the picked FT today ok", call("POST", f"/api/ft-photo/{other}/awal", TFF, {"image": B64})[0] == 200)
    sql(f"update ft_reports set created_by=(select id from users where nrp='TEST001') where id='{other}'")   # back to TEST so cleanup finds it
    real_files = [f"{ROOT}/data/photos/{p2}", f"{ROOT}/data/photos/ft/{TODAY[:4]}/{TODAY[5:7]}/{other}-awal.jpg"]
finally:
    subprocess.run(["bash", f"{ROOT}/api/test/cleanup.sh"], capture_output=True)
left = sql("select count(*) from ft_reports where tanggal>='2029-01-01'")
check("cleanup leaves nothing", left == "0" and not os.path.exists(f"{ROOT}/data/photos/ft/2029"), left)
check("cleanup removes TEST reports on real dates and their photo files", sql("select count(*) from ft_reports where created_by in (select id from users where nrp like 'TEST00%')") == "0"
      and not any(os.path.exists(f) for f in globals().get("real_files", [])), globals().get("real_files"))
print("\nFAILED: " + ", ".join(fails) if fails else "\nALL PASSED"); sys.exit(1 if fails else 0)
