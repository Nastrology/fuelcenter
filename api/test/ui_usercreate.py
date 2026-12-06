#!/usr/bin/env python3
"""Real-browser test (Playwright + system Chrome, desktop viewport) of the
PENGGUNA screen's "Tambah Pengguna" form: the button opens the form, the
"Boleh input penerimaan" tick is only enabled for FUELMAN, submitting creates
the account, the one-time initial password is shown once, and the new user
appears in the table. Screenshots: dist/usercreate-screens/{1-users,2-form,3-created}.png
Runs on the live DB like the other suites: TEST00x users only, removed by cleanup.sh.
"""
import os, subprocess, sys
from playwright.sync_api import sync_playwright
from _testenv import TEST_USER_PASSWORD as PW, TEST_NEW_PASSWORD as NEW_PW
A = "http://localhost:3100"
ROOT = __file__.rsplit("/api/test/", 1)[0]; fails = []
SHOTS = f"{ROOT}/dist/usercreate-screens"; os.makedirs(SHOTS, exist_ok=True)
def sql(q): return subprocess.check_output(["docker", "exec", "fuelcenter-db", "psql", "-U", "fuelcenter", "-d", "fuelcenter", "-Atc", q]).decode().strip()
def check(name, cond, detail=""):
    print(("  ok   " if cond else "  FAIL ") + name + (f"   [{str(detail)[:300]}]" if (detail != "" and not cond) else ""))
    if not cond: fails.append(name)
subprocess.run(["bash", f"{ROOT}/api/test/cleanup.sh"], capture_output=True)
BEFORE = sql("select count(*) from users")
h = subprocess.check_output(["node", "--input-type=module", "-e", 'import b from "bcryptjs";console.log(b.hashSync("%s",10))' % PW], cwd=f"{ROOT}/api").decode().strip()
sql(f"""insert into users (nrp,nama,role,mode,password_hash,wajib_ganti_password) values
 ('TEST001','T ADMIN','ADMIN','GENERAL','{h}',false)""")
errs = []
try:
    with sync_playwright() as p:
        b = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox"])
        ctx = b.new_context(viewport={"width": 1280, "height": 800}, bypass_csp=True)
        pg = ctx.new_page()
        pg.on("pageerror", lambda e: errs.append(str(e)))
        pg.on("console", lambda m: m.type == "error" and "401" not in m.text and "403" not in m.text and "400" not in m.text and "Failed to load resource" not in m.text and errs.append(m.text))
        pg.goto(A + "/")
        pg.wait_for_selector("#loginWrap:not(.hidden)", state="attached", timeout=8000)
        pg.fill("#lu", "TEST001"); pg.fill("#lp", PW); pg.click("#lbtn")
        pg.wait_for_selector("button[data-go='fu-users']", timeout=15000)
        check("admin logs in and the dashboard shows the PENGGUNA shortcut", pg.locator("button[data-go='fu-users']").count() == 1)
        pg.click("button[data-go='fu-users']")
        pg.wait_for_selector("#usQ", timeout=8000)
        pg.wait_for_selector("#usTbl tbody tr", timeout=8000)
        check("PENGGUNA screen loads: search, 5 filter segments, user table, no JS errors",
              pg.locator("#usQ").count() == 1 and pg.locator("#usSeg button").count() == 5
              and pg.locator("#usTbl tbody tr").count() >= 1 and not errs, errs)
        pg.screenshot(path=f"{SHOTS}/1-users.png")

        print("A. the form")
        check("Tambah Pengguna button is in the toolbar", pg.locator("#usAdd").count() == 1 and pg.locator("#usAdd").inner_text() == "+ Tambah Pengguna")
        pg.click("#usAdd")
        pg.wait_for_selector("#uNrp", timeout=5000)
        check("form opens with NRP, Nama, Jabatan, Role, Mode and the penerimaan tick",
              all(pg.locator(s).count() == 1 for s in ("#uNrp", "#uNama", "#uJab", "#uRole", "#uMode", "#uTerima")))
        check("defaults: Role FUELMAN, Mode GENERAL, tick enabled",
              pg.input_value("#uRole") == "FUELMAN" and pg.input_value("#uMode") == "GENERAL" and pg.locator("#uTerima").is_enabled())
        pg.select_option("#uRole", "GL")
        check("Role GL: tick is unchecked and disabled, note explains why",
              not pg.locator("#uTerima").is_checked() and not pg.locator("#uTerima").is_enabled()
              and "Hanya untuk akun FUELMAN" in pg.text_content("#uTerimaNote"))
        pg.select_option("#uRole", "FUELMAN")
        check("back to FUELMAN: tick is enabled again", pg.locator("#uTerima").is_enabled())
        pg.screenshot(path=f"{SHOTS}/2-form.png")

        print("B. submit creates the account")
        pg.fill("#uNrp", "TEST009"); pg.fill("#uNama", "T UI Baru"); pg.fill("#uJab", "Operator")
        pg.check("#uTerima")
        pg.click("#uSave")
        pg.wait_for_selector("#rsPw", timeout=8000)
        pw = pg.text_content("#rsPw").strip()
        check("one-time initial password is shown once in the PASSWORD AWAL modal", len(pw) >= 6, pw[:2] + "…")
        pg.screenshot(path=f"{SHOTS}/3-created.png")
        pg.click("#modalRoot [data-close]")
        pg.wait_for_selector("#usTbl tbody tr", timeout=8000)
        check("new user appears in the table after reload",
              pg.locator("#usTbl tbody tr", has_text="TEST009").count() == 1 and pg.locator("#usTbl tbody tr", has_text="T UI Baru").count() == 1)
        check("stored as created: FUELMAN, boleh_terima, must change password",
              sql("select role||'|'||boleh_terima||'|'||wajib_ganti_password||'|'||aktif from users where nrp='TEST009'") == "FUELMAN|true|true|true")
        check("no JS errors or failed console errors during the whole flow", not errs, errs)
        b.close()
finally:
    subprocess.run(["bash", f"{ROOT}/api/test/cleanup.sh"], capture_output=True)

check("cleanup restores user count", sql("select count(*) from users") == BEFORE)
print(f"\n{'ALL PASSED' if not fails else 'FAILURES: ' + ', '.join(fails)}")
sys.exit(1 if fails else 0)
