#!/usr/bin/env python3
"""Account admin for FuelCenter (run on the VPS).
  tools/venv/bin/python -I tools/user_admin.py status                 accounts that are locked or have failed attempts
  tools/venv/bin/python -I tools/user_admin.py unlock <nrp|all>       clear lock + failure counter (password unchanged)
  tools/venv/bin/python -I tools/user_admin.py reset <nrp>            new random one-time password (printed ONCE), must be changed at first login, unlocks
"""
import os, secrets, sys
import bcrypt, psycopg2
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
env = dict(l.strip().split("=", 1) for l in open(os.path.join(ROOT, ".env")) if "=" in l)
conn = psycopg2.connect(host="127.0.0.1", port=5433, dbname="fuelcenter", user="fuelcenter", password=env["POSTGRES_PASSWORD"]); cur = conn.cursor()
cmd = sys.argv[1] if len(sys.argv) > 1 else ""
arg = sys.argv[2] if len(sys.argv) > 2 else ""
if cmd == "status":
    cur.execute("select nrp, nama, role, failed_logins, locked_until, wajib_ganti_password from users where failed_logins>0 or locked_until is not null order by locked_until nulls last, nrp")
    rows = cur.fetchall()
    print(f"{len(rows)} account(s) with failures/lock" if rows else "no locked accounts, no failed attempts")
    for r in rows: print("  ", r)
elif cmd == "unlock" and arg:
    if arg == "all": cur.execute("update users set failed_logins=0, locked_until=null where failed_logins>0 or locked_until is not null")
    else: cur.execute("update users set failed_logins=0, locked_until=null where nrp=%s", (arg,))
    print("unlocked:", cur.rowcount); conn.commit()
elif cmd == "reset" and arg:
    pw = secrets.token_urlsafe(6)
    cur.execute("update users set password_hash=%s, wajib_ganti_password=true, failed_logins=0, locked_until=null where nrp=%s returning nama",
                (bcrypt.hashpw(pw.encode(), bcrypt.gensalt(10)).decode(), arg))
    r = cur.fetchone()
    if not r: sys.exit(f"NRP {arg} not found")
    cur.execute("insert into audit_log (aksi, tabel, record_id, data) values ('reset_password','users',%s,%s)", (arg, '{"by":"vps-admin"}'))
    conn.commit(); print(f"{arg} {r[0]}: one-time password = {pw}   (must be changed at first login)")
else:
    sys.exit(__doc__)
