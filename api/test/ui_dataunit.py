#!/usr/bin/env python3
"""Real-browser test (Playwright + system Chrome, desktop viewport) of the
UPLOAD DATA BASE "DATA UNIT" card: the card renders with the other five,
the Template button downloads an xlsx with the 9 headers, a file missing
NO_POLISI is blocked client-side, and a file with 2 valid rows + 1 row the
server rejects (T2 "1.234.567" passes the client number check but fails the
server's toNum) saves the 2 trucks and reports the bad row.
Runs on the live DB like the other suites: TS1234* test trucks only,
removed by cleanup.sh + an explicit delete. Screenshots:
dist/dataunit-screens/{1-upload,2-blocked,3-saved}.png
"""
import datetime
import os
import subprocess
import sys

from playwright.sync_api import sync_playwright

from _testenv import TEST_USER_PASSWORD as PW, TEST_NEW_PASSWORD as NEW_PW
A = "http://localhost:3100"
ROOT = __file__.rsplit("/api/test/", 1)[0]; fails = []
SHOTS = f"{ROOT}/dist/dataunit-screens"; os.makedirs(SHOTS, exist_ok=True)
TMP = "/tmp/dataunit-test"; os.makedirs(TMP, exist_ok=True)


def sql(q):
    return subprocess.check_output(["docker", "exec", "fuelcenter-db", "psql",
                                    "-U", "fuelcenter", "-d", "fuelcenter", "-Atc", q]).decode().strip()


def check(name, cond, detail=""):
    print(("  ok   " if cond else "  FAIL ") + name + (f"   [{str(detail)[:300]}]" if (detail != "" and not cond) else ""))
    if not cond:
        fails.append(name)


def make_xlsx(path, rows):
    import openpyxl
    wb = openpyxl.Workbook(); ws = wb.active
    ws.append(["NO_LAMBUNG", "UNIT", "NO_POLISI", "T2_DEPAN", "T2_BELAKANG",
               "KEPEKAAN_DEPAN", "KEPEKAAN_BELAKANG", "TGL_KALIBRASI", "MASA_VALID"])
    for r in rows:
        ws.append(r)
    wb.save(path)


GOOD = f"{TMP}/good.xlsx"
make_xlsx(GOOD, [
    # FT-TEST1: TGL_KALIBRASI as a real Excel date (serial -> fuDateKey), MASA_VALID as text
    ["FT-TEST1", "FT016", "TS1234AA", 10.5, 12.5, 1.2, 1.3, datetime.datetime(2026, 1, 15), "2027-01-15"],
    ["FT-TEST2", "FT017", "TS1234BB", 9, 11, 1.1, 1.4, "2026-02-01", datetime.datetime(2027, 2, 1)],
    # row 4 (Excel): T2_DEPAN "1.234.567" passes the client number check but the server toNum rejects it
    ["FT-TEST3", "FT018", "TS1234CC", "1.234.567", 12, 1.2, 1.3, "", ""],
])
BAD = f"{TMP}/bad.xlsx"
make_xlsx(BAD, [["FT-TEST9", "FT019", "", 10, 12, 1.2, 1.3, "", ""]])  # NO_POLISI missing

subprocess.run(["bash", f"{ROOT}/api/test/cleanup.sh"], capture_output=True)
BEFORE = sql("select count(*) from transport_trucks")
h = subprocess.check_output(["node", "--input-type=module", "-e",
                             'import b from "bcryptjs";console.log(b.hashSync("%s",10))' % PW],
                            cwd=f"{ROOT}/api").decode().strip()
sql(f"""insert into users (nrp,nama,role,mode,password_hash,wajib_ganti_password) values
 ('TEST001','T ADMIN','ADMIN','GENERAL','{h}',false)""")
errs = []
try:
    with sync_playwright() as p:
        b = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox"])
        ctx = b.new_context(viewport={"width": 1280, "height": 800}, bypass_csp=True, accept_downloads=True)
        pg = ctx.new_page()
        pg.on("pageerror", lambda e: errs.append(str(e)))
        pg.on("console", lambda m: m.type == "error" and "401" not in m.text and "403" not in m.text
              and "400" not in m.text and "Failed to load resource" not in m.text and errs.append(m.text))
        pg.goto(A + "/")
        pg.wait_for_selector("#loginWrap:not(.hidden)", state="attached", timeout=8000)
        pg.fill("#lu", "TEST001"); pg.fill("#lp", PW); pg.click("#lbtn")
        pg.wait_for_selector("button[data-p='upload']", timeout=15000)
        pg.click("button[data-p='upload']")
        pg.wait_for_selector("#ftplUNT", timeout=8000)

        print("A. the card renders with the other five")
        check("DATA UNIT card exists next to the five existing cards",
              pg.locator("#ftplUNT").count() == 1
              and all(pg.locator(s).count() == 1 for s in
                      ("#ftplPEN", "#ftplTRF", "#ftplAWL", "#ftplFM", "#ftplSND"))
              and "DATA UNIT" in pg.locator("#fgoUNT").inner_text())
        pg.screenshot(path=f"{SHOTS}/1-upload.png")

        print("B. template download")
        with pg.expect_download(timeout=8000) as dl:
            pg.click("#ftplUNT")
        dl_path = f"{TMP}/template.xlsx"
        dl.value.save_as(dl_path)
        import openpyxl
        twb = openpyxl.load_workbook(dl_path)
        thead = [c.value for c in twb[twb.sheetnames[0]][1]]
        check("template has the 9 headers on the first sheet",
              thead == ["NO_LAMBUNG", "UNIT", "NO_POLISI", "T2_DEPAN", "T2_BELAKANG",
                        "KEPEKAAN_DEPAN", "KEPEKAAN_BELAKANG", "TGL_KALIBRASI", "MASA_VALID"], thead)
        check("template has a PETUNJUK sheet", "PETUNJUK" in twb.sheetnames, twb.sheetnames)

        print("C. file missing NO_POLISI is blocked client-side")
        pg.set_input_files("#ffileUNT", BAD)
        pg.wait_for_function("document.querySelector('#finfoUNT').textContent.includes('NO_POLISI')",
                             timeout=8000)
        check("missing NO_POLISI blocks the upload with a clear message",
              "NO_POLISI" in pg.text_content("#finfoUNT") and not pg.locator("#fgoUNT").is_enabled(),
              pg.text_content("#finfoUNT"))
        pg.screenshot(path=f"{SHOTS}/2-blocked.png")

        print("D. 2 valid rows save, 1 server-invalid row is reported")
        pg.set_input_files("#ffileUNT", GOOD)
        pg.wait_for_function("document.querySelector('#fgoUNT').disabled === false", timeout=8000)
        check("valid file enables the upload button",
              "3 baris" in pg.text_content("#finfoUNT"), pg.text_content("#finfoUNT"))
        pg.click("#fgoUNT")
        pg.wait_for_function("document.querySelector('#finfoUNT').textContent.includes('data tersimpan')",
                             timeout=30000)
        info = pg.text_content("#finfoUNT")
        check("2 trucks saved, bad row 4 reported with the server message",
              "2 data tersimpan" in info and "Baris 4" in info and "Angka tidak valid" in info, info)
        pg.screenshot(path=f"{SHOTS}/3-saved.png")
        check("TS1234AA stored with FT-TEST1 and converted dates",
              sql("select no_lambung||'|'||unit||'|'||tgl_kalibrasi||'|'||masa_valid from transport_trucks where nopol='TS1234AA'")
              == "FT-TEST1|FT016|2026-01-15|2027-01-15")
        check("TS1234BB stored with FT-TEST2 and converted dates",
              sql("select no_lambung||'|'||unit||'|'||tgl_kalibrasi||'|'||masa_valid from transport_trucks where nopol='TS1234BB'")
              == "FT-TEST2|FT017|2026-02-01|2027-02-01")
        check("server-rejected row did not create a truck",
              sql("select count(*) from transport_trucks where nopol='TS1234CC'") == "0")
        check("no JS errors or failed console errors during the whole flow", not errs, errs)
        b.close()
finally:
    sql("delete from transport_trucks where nopol like 'TS1234%'")
    subprocess.run(["bash", f"{ROOT}/api/test/cleanup.sh"], capture_output=True)

check("cleanup restores truck count", sql("select count(*) from transport_trucks") == BEFORE)
print(f"\n{'ALL PASSED' if not fails else 'FAILURES: ' + ', '.join(fails)}")
sys.exit(1 if fails else 0)
