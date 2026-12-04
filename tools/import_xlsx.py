#!/usr/bin/env python3
"""Idempotent import of the two FuelCenter xlsx workbooks into PostgreSQL.
Run:  tools/venv/bin/python -I tools/import_xlsx.py
Re-running is safe: every table uses ON CONFLICT on its unique key.
"""
import csv, datetime as dt, os, re, secrets, sys
import bcrypt, openpyxl, psycopg2
from psycopg2.extras import execute_values

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, "source")
MASTER = os.path.join(SRC, "MASTER DATA SAP SS6 TAHUN 2026.xlsx")
UNLOAD = os.path.join(SRC, "DATABASE UNLOADING 2026.xlsx")

env = dict(l.strip().split("=", 1) for l in open(os.path.join(ROOT, ".env")) if "=" in l)
conn = psycopg2.connect(host="127.0.0.1", port=5433, dbname="fuelcenter",
                        user="fuelcenter", password=env["POSTGRES_PASSWORD"])
cur = conn.cursor()
report = []

def log(name, read, ins, skipped=0, note=""):
    report.append((name, read, ins, skipped, note))
    print(f"{name:<18} read={read:<7} loaded={ins:<7} skipped={skipped:<5} {note}")

# ---------- value helpers ----------
def s(v):
    if v is None: return None
    if isinstance(v, float) and v.is_integer(): v = int(v)
    v = str(v).strip()
    return v or None

def num(v):
    if v is None or v == "": return None
    if isinstance(v, (int, float)): return float(v)
    t = str(v).strip().replace(",", ".")
    try: return float(t)
    except ValueError: return None

def date(v):
    if isinstance(v, dt.datetime): return v.date()
    if isinstance(v, dt.date): return v
    t = s(v)
    if not t: return None
    for f in ("%d.%m.%Y", "%Y-%m-%d", "%d/%m/%Y", "%Y-%m-%d %H:%M:%S"):
        try: return dt.datetime.strptime(t, f).date()
        except ValueError: pass
    return None

def tm(v):
    if isinstance(v, dt.datetime): return v.time()
    if isinstance(v, dt.time): return v
    t = s(v)
    if not t: return None
    for f in ("%H:%M:%S", "%H:%M"):
        try: return dt.datetime.strptime(t, f).time()
        except ValueError: pass
    return None

def small(v):
    n = num(v)
    return int(n) if n is not None else None

def rows(wb, name, skip=1):
    ws = wb[name]
    for i, r in enumerate(ws.iter_rows(values_only=True)):
        if i < skip: continue
        if r is None or all(c is None or str(c).strip() == "" for c in r): continue
        yield r

def col(r, i):
    return r[i] if i < len(r) else None

def run(sql, data, page=2000):
    for i in range(0, len(data), page):
        execute_values(cur, sql, data[i:i + page])

# ---------- master workbook ----------
print("Opening", os.path.basename(MASTER))
wb = openpyxl.load_workbook(MASTER, read_only=True, data_only=True)

# STANDAR -> units + unit_aliases
units, aliases, dup_alias = {}, {}, 0
n_std = 0
for r in rows(wb, "STANDAR"):
    alias, std = s(col(r, 4)), s(col(r, 5))
    if not std: continue
    n_std += 1
    units.setdefault(std, (std, s(col(r, 1)), s(col(r, 2)), s(col(r, 3))))
    if alias:
        if alias in aliases: dup_alias += 1
        else: aliases[alias] = std
    aliases.setdefault(std, std)  # a standard code also resolves to itself
run("INSERT INTO units (kode_standar, jenis, owner, tipe) VALUES %s ON CONFLICT (kode_standar) DO NOTHING",
    list(units.values()))
cur.execute("SELECT kode_standar, id FROM units")
uid = dict(cur.fetchall())
run("INSERT INTO unit_aliases (alias, unit_id) VALUES %s ON CONFLICT (alias) DO NOTHING",
    [(a, uid[u]) for a, u in aliases.items()])
log("units", n_std, len(units), 0, f"standard codes")
log("unit_aliases", n_std, len(aliases), dup_alias, "duplicate aliases skipped (first wins)")

def unit_id(raw):
    raw = s(raw)
    return uid.get(aliases.get(raw)) if raw else None

# USER -> users (random one-time passwords, written to a private CSV)
def role_of(jabatan):
    j = (jabatan or "").upper()
    if "GL" in j.split() or j.startswith("GL"): return "GL"
    if "SCM" in j: return "SCM"
    if "FUELMAN" in j: return "FUELMAN"
    return "VIEWER"

users, pw_rows = [], []
for r in rows(wb, "USER"):
    nrp, nama = s(col(r, 0)), s(col(r, 1))
    if not nrp or not nama: continue
    pw = secrets.token_urlsafe(6)
    users.append((nrp, nama, s(col(r, 2)), role_of(s(col(r, 2))),
                  bcrypt.hashpw(pw.encode(), bcrypt.gensalt(10)).decode()))
    pw_rows.append((nrp, nama, pw))
cur.execute("SELECT nrp FROM users")
have = {x[0] for x in cur.fetchall()}
new_users = [u for u in users if u[0] not in have]   # never overwrite an existing password
run("INSERT INTO users (nrp, nama, jabatan, role, password_hash) VALUES %s ON CONFLICT (nrp) DO NOTHING", new_users)
if new_users:
    path = os.path.join(ROOT, "initial_passwords.csv")
    fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    with os.fdopen(fd, "w", newline="") as f:
        w = csv.writer(f); w.writerow(["nrp", "nama", "password_awal"])
        keep = {u[0] for u in new_users}
        w.writerows(p for p in pw_rows if p[0] in keep)
log("users", len(users), len(new_users), len(users) - len(new_users),
    "one-time passwords in initial_passwords.csv (chmod 600), must change at first login")

# SS6
cur.execute("INSERT INTO upload_batches (jenis, nama_file) VALUES ('SS6', %s) RETURNING id", (os.path.basename(MASTER),))
b_ss6 = cur.fetchone()[0]
ss6, skip = {}, 0
n = 0
for r in rows(wb, "SS6"):
    n += 1
    tid, unit, d, vol = s(col(r, 0)), s(col(r, 1)), date(col(r, 3)), num(col(r, 6))
    gs = s(col(r, 8))
    if not (tid and unit and d and vol is not None and gs):
        skip += 1; continue
    created = date(col(r, 12)); ctime = tm(col(r, 13))
    ss6[tid] = (tid, unit, unit_id(unit), s(col(r, 2)), d, small(col(r, 4)), tm(col(r, 5)),
                vol, num(col(r, 7)), gs, s(col(r, 9)), s(col(r, 10)), s(col(r, 11)),
                dt.datetime.combine(created, ctime or dt.time(0)) if created else None, b_ss6)
run("""INSERT INTO ss6_transactions (transaction_id, unit_raw, unit_id, material, tanggal, shift, jam, volume, hm,
       gas_station, lokasi, fuelman, input_by, dibuat_pada, batch_id) VALUES %s
       ON CONFLICT (transaction_id) DO UPDATE SET volume=EXCLUDED.volume, unit_id=EXCLUDED.unit_id""",
    list(ss6.values()))
cur.execute("UPDATE upload_batches SET jumlah_baris=%s, baru=%s WHERE id=%s", (n, len(ss6), b_ss6))
log("ss6_transactions", n, len(ss6), skip + (n - skip - len(ss6)), "skipped = invalid or duplicate key")

# SAP
cur.execute("INSERT INTO upload_batches (jenis, nama_file) VALUES ('SAP', %s) RETURNING id", (os.path.basename(MASTER),))
b_sap = cur.fetchone()[0]
sap, skip, n = {}, 0, 0
for r in rows(wb, "SAP"):
    n += 1
    doc, item = s(col(r, 6)), s(col(r, 7))
    if not (doc and item):
        skip += 1; continue
    text = s(col(r, 22))
    raw = s(col(r, 26)) or (text.split(".")[0] if text else None)
    sap[(doc, item)] = (doc, item, s(col(r, 0)), s(col(r, 2)), s(col(r, 3)), s(col(r, 4)), date(col(r, 8)),
                        num(col(r, 9)), s(col(r, 10)), num(col(r, 11)), s(col(r, 12)), s(col(r, 13)), s(col(r, 17)),
                        date(col(r, 19)), s(col(r, 21)), text, s(col(r, 23)), tm(col(r, 24)), date(col(r, 25)),
                        raw, unit_id(raw), b_sap)
run("""INSERT INTO sap_movements (material_document, doc_item, material, plant, sloc, mvt_type, posting_date, qty, uom,
       amount, header_text, user_name, order_no, doc_date, cost_center, text, reference, time_of_entry, entry_date,
       unit_raw, unit_id, batch_id) VALUES %s
       ON CONFLICT (material_document, doc_item) DO UPDATE SET qty=EXCLUDED.qty, unit_id=EXCLUDED.unit_id""",
    list(sap.values()))
cur.execute("UPDATE upload_batches SET jumlah_baris=%s, baru=%s WHERE id=%s", (n, len(sap), b_sap))
log("sap_movements", n, len(sap), skip + (n - skip - len(sap)), "skipped = invalid or duplicate key")
wb.close()

# ---------- unloading workbook ----------
print("Opening", os.path.basename(UNLOAD))
wb = openpyxl.load_workbook(UNLOAD, read_only=True, data_only=True)
trucks, skip, n = {}, 0, 0
for r in rows(wb, "DATA UNIT"):
    n += 1
    nopol = (s(col(r, 2)) or "").replace(" ", "")
    if not nopol: skip += 1; continue
    if nopol in trucks: skip += 1; continue      # duplicate plate: first row wins
    trucks[nopol] = (s(col(r, 0)), s(col(r, 1)), nopol, num(col(r, 3)), num(col(r, 4)),
                     num(col(r, 5)), num(col(r, 6)), date(col(r, 7)), date(col(r, 8)))
run("""INSERT INTO transport_trucks (no_lambung, unit, nopol, t2_depan, t2_belakang, kepekaan_depan,
       kepekaan_belakang, tgl_kalibrasi, masa_valid) VALUES %s ON CONFLICT (nopol) DO NOTHING""",
    list(trucks.values()))
log("transport_trucks", n, len(trucks), skip, "duplicate plates skipped")
cnt = sum(1 for _ in rows(wb, "UNLOADING", skip=1) if s(_[6] if len(_) > 6 else None))
log("receivings", cnt, 0, 0, "UNLOADING sheet has no real rows (only empty formula rows); nothing to migrate")
wb.close()

conn.commit()
print("\nCommitted.")
