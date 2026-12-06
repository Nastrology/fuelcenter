#!/usr/bin/env python3
"""Real-browser test (Playwright + system Chrome, phone viewport 375px, real page CSP) of the ONE receiving input: /terima is only a redirect to
"/?terima=1" (main page, login offers Receiving mode only); refusal of an unticked fuelman, forced password change, a ticked fuelman lands directly on the
receiving page with the form open, draft kept over a reload, offline save keeps the form, save of one receiving (TEST markers: TEST005 user, DO-TEST-UI-*,
truck TS1234UI, TESTJALUR 96, PO-TEST-UI), "penerimaan saya", next entry continues the flow, duplicate refused, logout.
Screenshots: dist/terima-screens/{1-login,2-form,3-saved}.png"""
import os, subprocess, sys, time
from playwright.sync_api import sync_playwright
from _testenv import TEST_USER_PASSWORD as PW, TEST_NEW_PASSWORD as NEW_PW
A = "http://localhost:3100"; ROOT = __file__.rsplit("/api/test/", 1)[0]; fails = []
SHOTS = f"{ROOT}/dist/terima-screens"; os.makedirs(SHOTS, exist_ok=True)
def sql(q): return subprocess.check_output(["docker","exec","fuelcenter-db","psql","-U","fuelcenter","-d","fuelcenter","-Atc",q]).decode().strip()
def check(name, cond, detail=""):
    print(("  ok   " if cond else "  FAIL ") + name + (f"   [{str(detail)[:300]}]" if (detail != "" and not cond) else ""))
    if not cond: fails.append(name)
subprocess.run(["bash", f"{ROOT}/api/test/cleanup.sh"], capture_output=True)
BEFORE = sql("select (select count(*) from receivings)||' '||(select count(*) from users)")
h = subprocess.check_output(["node","--input-type=module","-e",'import b from "bcryptjs";console.log(b.hashSync("%s",10))' % PW], cwd=f"{ROOT}/api").decode().strip()
sql(f"""insert into users (nrp,nama,role,mode,password_hash,wajib_ganti_password,boleh_terima) values
 ('TEST001','T ADMIN','ADMIN','GENERAL','{h}',false,false),('TEST002','T FM BIASA','FUELMAN','GENERAL','{h}',false,false),
 ('TEST005','T FM TERIMA','FUELMAN','GENERAL','{h}',true,true)""")
sql("insert into jalur (kode,nama,aktif,urut,transfer,bongkar) values ('TESTJALUR 96','TESTJALUR 96',true,996,false,true) on conflict do nothing")
sql("insert into transport_trucks (nopol,no_lambung,t2_depan,t2_belakang,kepekaan_depan,kepekaan_belakang,masa_valid) values ('TS1234UI','UI-TEST',170,170,0.2,0.25,'2030-12-31')")
errs = []
def toast_has(pg, rx, t=10000): pg.wait_for_function("/%s/.test(document.querySelector('#toast').textContent)" % rx, timeout=t)
def login(pg, nrp, pw):
    pg.fill("#lu", nrp); pg.fill("#lp", pw); pg.click("#lbtn")
try:
    with sync_playwright() as p:
        b = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox"])
        # 1) /terima forwards to the main page under the REAL CSP (no bypass): only selector waits here
        sc = b.new_context(viewport={"width": 375, "height": 812}); sp = sc.new_page(); cspErr = []
        sp.on("console", lambda m: m.type == "error" and ("Content Security Policy" in m.text or "Refused" in m.text) and cspErr.append(m.text)); sp.on("pageerror", lambda e: cspErr.append(str(e)))
        sp.goto(A + "/terima"); sp.wait_for_url("**/?terima=1", timeout=8000); sp.wait_for_selector("#loginWrap:not(.hidden)", state="attached", timeout=8000)
        check("/terima forwards to /?terima=1 (installed 9.4.3 apps keep working)", sp.url.endswith("/?terima=1"), sp.url)
        check("login offers Receiving mode only", sp.locator('#lgMode button:visible').count() == 1 and sp.locator('#lgMode button.on[data-v="RECEIVING"]').count() == 1)
        login(sp, "TEST001", PW); sp.wait_for_selector("#rvAdd", timeout=15000)
        check("under the real CSP: admin logs in and lands on the PENERIMAAN page, no CSP violation", not cspErr and sp.locator("#rvTbl").count() == 1, cspErr)
        sc.close()
        # 2) the flow itself (test helpers use eval -> bypass_csp in this context only)
        ctx = b.new_context(viewport={"width": 375, "height": 812}, device_scale_factor=2, is_mobile=True, has_touch=True, bypass_csp=True)
        pg = ctx.new_page()
        pg.on("pageerror", lambda e: errs.append(str(e))); pg.on("console", lambda m: m.type == "error" and "401" not in m.text and "403" not in m.text and "400" not in m.text and "Failed to load resource" not in m.text and errs.append(m.text))
        pg.goto(A + "/terima"); pg.wait_for_url("**/?terima=1"); pg.wait_for_selector("#loginWrap:not(.hidden)", state="attached")
        pg.screenshot(path=f"{SHOTS}/1-login.png", full_page=True)
        check("login screen at 375px without horizontal scroll", pg.evaluate("document.documentElement.scrollWidth <= window.innerWidth + 1"))

        print("A. unticked fuelman")
        login(pg, "TEST002", "salah")
        pg.wait_for_function("document.querySelector('#lerr').textContent.length > 0", timeout=8000)
        check("wrong password: message", "salah" in pg.text_content("#lerr").lower(), pg.text_content("#lerr"))
        pg.fill("#lp", PW); pg.click("#lbtn")
        pg.wait_for_function("/belum diizinkan/.test(document.querySelector('#lerr').textContent)", timeout=8000)
        check("clear refusal text, back on the login screen", pg.text_content("#lerr") == "Akun Anda belum diizinkan input penerimaan. Minta admin mencentang di menu PENGGUNA." and pg.locator("#loginWrap:not(.hidden)").count() == 1 and pg.locator(".fc-ov").count() == 0, pg.text_content("#lerr"))

        print("B. ticked fuelman, forced password change, lands on the receiving form")
        login(pg, "TEST005", PW); pg.wait_for_selector(".fc-ov #cpNew", timeout=8000)
        pg.fill("#cpOld", PW); pg.fill("#cpNew", NEWPW); pg.fill("#cpNew2", NEWPW); pg.click(".fc-ov button[type=submit]")
        pg.wait_for_selector("#pSave", timeout=15000)
        check("password changed in the DB", sql("select wajib_ganti_password::text from users where nrp='TEST005'") == "false")
        check("receiving mode, receiving page only, form opened directly", pg.evaluate("S.mode") == "RECEIVING" and pg.evaluate("S.page") == "fu-recv" and "FORM PENERIMAAN" in pg.text_content("#modalRoot"))
        check("phone layout class set, no sidebar entries besides receiving", pg.evaluate("document.body.classList.contains('md-field') && document.body.classList.contains('md-trf')") and pg.evaluate("[...document.querySelectorAll('#tabs button[data-p]:not(.hidden)')].map(b=>b.dataset.p).join()") == "fu-recv", pg.evaluate("[...document.querySelectorAll('#tabs button[data-p]:not(.hidden)')].map(b=>b.dataset.p).join()"))
        check("jalur buttons = active bongkar jalur only (TESTJALUR 96 in, transfer-only Jalur 1 out)", pg.locator('.seg[data-for="pJL"] button[data-v="TESTJALUR 96"]').count() == 1 and pg.locator('.seg[data-for="pJL"] button[data-v="Jalur 1"]').count() == 0)
        check("date limited to today/yesterday", pg.get_attribute("#pTGL", "max") == pg.evaluate("fuToday()") and pg.get_attribute("#pTGL", "min") is not None)

        print("C. fill, draft over reload, offline")
        pg.fill("#pDOC", "DO-TEST-UI-1"); pg.fill("#pPO", "PO-TEST-UI"); pg.fill("#pDO", "8000"); pg.fill("#pTR", "TEST TRANSPORT")
        pg.fill("#pNP", "TS1234UI"); pg.fill("#pDRV", "Driver <b>TEST</b>")
        pg.wait_for_function("/UI-TEST/.test(document.querySelector('#pUi').textContent)", timeout=8000)
        check("unit info from DATA UNIT", "UI-TEST" in pg.text_content("#pUi"), pg.text_content("#pUi"))
        pg.click('.seg[data-for="pJL"] button[data-v="TESTJALUR 96"]'); pg.click('.seg[data-for="pST"] button[data-v="FS11"]')
        pg.wait_for_function("/Belum ada flow sebelumnya/.test(document.querySelector('#pFl').textContent)", timeout=8000)
        pg.fill("#pSF", "1000"); pg.fill("#pEF", "9000"); pg.fill("#pDEN", "845"); pg.fill("#pTMP", "30"); pg.fill("#pJ1", "08:00"); pg.fill("#pJ2", "08:40"); pg.fill("#pKET", "TEST UI")
        pg.reload(); pg.wait_for_selector("#pSave", timeout=15000)
        pg.wait_for_function("document.querySelector('#pDOC').value === 'DO-TEST-UI-1'", timeout=10000)
        check("after reload: still logged in, lands on the form again, draft restored (incl. jalur/tandon), banner shown", pg.input_value("#pEF") == "9000" and pg.locator('.seg[data-for="pJL"] button.on[data-v="TESTJALUR 96"]').count() == 1 and pg.locator('.seg[data-for="pST"] button.on[data-v="FS11"]').count() == 1 and "dipulihkan" in pg.text_content("#modalRoot"), pg.input_value("#pEF"))
        ctx.set_offline(True); pg.click("#pSave")
        toast_has(pg, "terhubung")
        check("offline save: clear message, form kept, nothing stored", pg.input_value("#pDOC") == "DO-TEST-UI-1" and sql("select count(*) from receivings where no_dokumen like 'DO-TEST-UI%'") == "0")
        ctx.set_offline(False)
        pg.screenshot(path=f"{SHOTS}/2-form.png", full_page=True)
        check("form at 375px without horizontal scroll", pg.evaluate("document.documentElement.scrollWidth <= window.innerWidth + 1"))
        check("live analysis shows the numbers before saving", "8.000" in pg.text_content("#pAna"), pg.text_content("#pAna"))

        print("D. save")
        pg.click("#pSave"); toast_has(pg, "Penerimaan tersimpan")
        row = sql("select r.qty_flow||'|'||r.vol_tera||'|'||r.dev_actual||'|'||r.storage||'|'||r.jalur||'|'||u.nrp||'|'||r.driver from receivings r join users u on u.id=r.created_by where r.no_dokumen='DO-TEST-UI-1'")
        check("stored once with the server's computation, by TEST005", row == "8000|8000|0|FS11|TESTJALUR 96|TEST005|Driver <b>TEST</b>", row)
        check("draft removed after the save", pg.evaluate("localStorage.getItem('fcrecv_draft:TEST005')") is None)
        pg.wait_for_function("/DO-TEST-UI-1/.test(document.querySelector('#rvMine').textContent)", timeout=8000)
        check("listed under 'penerimaan saya' with the server's numbers (text escaped); no table, no edit/delete", "8.000" in pg.text_content("#rvMine") and pg.locator("#rvMine b b").count() == 0 and pg.locator("#rvTbl").count() == 0 and pg.locator("[data-e],[data-d]").count() == 0, pg.text_content("#rvMine"))
        pg.evaluate("window.scrollTo(0,0)"); pg.screenshot(path=f"{SHOTS}/3-saved.png", full_page=True)
        pg.click("#rvAdd"); pg.wait_for_selector("#pSave")
        pg.wait_for_function("document.querySelector('#pSF').value === '9000'", timeout=8000)
        check("next receiving: last jalur/tandon preselected, flow awal 9000 from the server, read-only", pg.locator('.seg[data-for="pJL"] button.on[data-v="TESTJALUR 96"]').count() == 1 and pg.locator('.seg[data-for="pST"] button.on[data-v="FS11"]').count() == 1 and pg.get_attribute("#pSF", "readonly") is not None)

        print("E. same document again -> server message shown")
        for sel, v in (("#pDOC", "DO-TEST-UI-1"), ("#pNP", "TS1234UI"), ("#pDO", "8000"), ("#pEF", "17000")): pg.fill(sel, v)
        pg.click("#pSave"); toast_has(pg, "sudah ada", 8000)
        check("duplicate no dokumen: server message, form kept", "sudah ada" in pg.text_content("#toast") and pg.input_value("#pEF") == "17000")
        pg.click(".mf [data-close]"); pg.click("#logoutBtn"); pg.wait_for_selector("#loginWrap:not(.hidden)", state="attached")
        check("logout returns to login and drops the token", pg.evaluate("sessionStorage.getItem('tok')") is None)
        b.close()
    check("no script / CSP errors", not errs, errs)
finally:
    subprocess.run(["bash", f"{ROOT}/api/test/cleanup.sh"], capture_output=True)
    check("cleanup restores receivings/users counts", sql("select (select count(*) from receivings)||' '||(select count(*) from users)") == BEFORE)
print("\nFAILED: " + ", ".join(fails) if fails else "\nALL PASSED"); sys.exit(1 if fails else 0)
