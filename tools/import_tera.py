#!/usr/bin/env python3
"""Import the HITUNG TERA 2026 workbook into tera_points / tera_coefficients.
Usage: tools/venv/bin/python -I tools/import_tera.py "source/HITUNG TERA 2026.xlsx"
Format (same as the old Apps Script read it):
  sheet "Tera Tangki" or "TERA": row 1 = header (dip in cm per column); column A = tank code; columns B.. = liters
  sheet "Hitung Tera": column B = tank code, column F = coefficient (rows 1-200)
Re-running is safe (upsert).
"""
import os, sys
import openpyxl, psycopg2
from psycopg2.extras import execute_values

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
path = sys.argv[1] if len(sys.argv) > 1 else os.path.join(ROOT, "source", "HITUNG TERA 2026.xlsx")
env = dict(l.strip().split("=", 1) for l in open(os.path.join(ROOT, ".env")) if "=" in l)
conn = psycopg2.connect(host="127.0.0.1", port=5433, dbname="fuelcenter", user="fuelcenter", password=env["POSTGRES_PASSWORD"])
cur = conn.cursor()
wb = openpyxl.load_workbook(path, read_only=True, data_only=True)
SHEET = next((n for n in ("Tera Tangki", "TERA") if n in wb.sheetnames), None)
if not SHEET: sys.exit(f'No tera sheet found ("Tera Tangki" or "TERA"). Sheets: {wb.sheetnames}')

def num(v):
    try: return float(v)
    except (TypeError, ValueError): return None

points, tanks, dips, anomalies = [], {}, None, []
for i, r in enumerate(wb[SHEET].iter_rows(values_only=True)):
    if i == 0:   # header row: dip (cm) per column; fall back to position/10 when a header is not a number
        dips = [num(h) if num(h) is not None else idx / 10 for idx, h in enumerate(r[1:])]
        continue
    if not r or r[0] is None or str(r[0]).strip() == "": continue
    code = str(r[0]).strip().upper()
    n, prev = 0, None
    for idx, v in enumerate(r[1:]):
        x = num(v)
        if x is None: continue            # gaps stay gaps (the web returns '' for them)
        if prev is not None and x < prev: anomalies.append((code, dips[idx], prev, x))
        prev = x
        points.append((code, round(dips[idx], 1), round(x))); n += 1
    tanks[code] = n

koef = {}
if "Hitung Tera" in wb.sheetnames:
    for i, r in enumerate(wb["Hitung Tera"].iter_rows(min_row=1, max_row=200, values_only=True)):
        if len(r) < 6 or r[1] is None: continue
        k, f = str(r[1]).strip().upper(), num(r[5])
        if k and f: koef[k] = f

for i in range(0, len(points), 5000):
    execute_values(cur, "INSERT INTO tera_points (kode_tera, dip_cm, liter) VALUES %s ON CONFLICT (kode_tera, dip_cm) DO UPDATE SET liter=EXCLUDED.liter", points[i:i+5000])
if koef:
    execute_values(cur, "INSERT INTO tera_coefficients (kode_tera, koefisien) VALUES %s ON CONFLICT (kode_tera) DO UPDATE SET koefisien=EXCLUDED.koefisien", list(koef.items()))
conn.commit()
print(f"tanks={len(tanks)} points={len(points)} coefficients={len(koef)}")
for k, n in sorted(tanks.items()): print(f"  {k:<8} {n:>6} points" + (f"  koef={koef[k]}" if k in koef else ""))
if anomalies:
    print(f"WARNING {len(anomalies)} readings where liters DROP as dip rises (kept as-is):")
    for a in anomalies[:10]: print("   tank %s dip %.1f: %s -> %s" % a)
missing = [k for k in koef if k not in tanks]
if missing: print("WARNING coefficient without table:", missing)
