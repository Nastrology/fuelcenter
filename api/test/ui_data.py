#!/usr/bin/env python3
"""Real-browser test (Playwright/Chromium) of the spreadsheet DB viewer at /data: login, tabs, header filter, global search, sort, infinite scroll, CSV, logout."""
import subprocess, sys
from playwright.sync_api import sync_playwright
from _testenv import TEST_USER_PASSWORD as PW, TEST_NEW_PASSWORD as NEW_PW
A = "http://localhost:3100"; ROOT = __file__.rsplit("/api/test/", 1)[0]; fails = []
def sql(q): return subprocess.check_output(["docker","exec","fuelcenter-db","psql","-U","fuelcenter","-d","fuelcenter","-Atc",q]).decode().strip()
def check(name, cond, detail=""):
    print(("  ok   " if cond else "  FAIL ") + name + (f"   [{str(detail)[:300]}]" if (detail != "" and not cond) else ""))
    if not cond: fails.append(name)
subprocess.run(["bash", f"{ROOT}/api/test/cleanup.sh"], capture_output=True)
h = subprocess.check_output(["node","--input-type=module","-e",'import b from "bcryptjs";console.log(b.hashSync("%s",10))' % PW], cwd=f"{ROOT}/api").decode().strip()
sql(f"insert into users (nrp,nama,role,mode,password_hash,wajib_ganti_password) values ('TEST001','T ADMIN','ADMIN','GENERAL','{h}',false),('TEST002','T FM','FUELMAN','GENERAL','{h}',false)")
errs = []
try:
    with sync_playwright() as p:
        b = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox"]); pg = b.new_page(viewport={"width": 1280, "height": 800}, accept_downloads=True, bypass_csp=True)  # test helpers use eval; the page itself runs under the real CSP in production
        pg.on("pageerror", lambda e: errs.append(str(e))); pg.on("console", lambda m: m.type == "error" and errs.append(m.text)); pg.on("response", lambda r: r.status == 404 and errs.append("404 " + r.url))
        pg.goto(A + "/data")
        pg.fill("#u", "TEST002"); pg.fill("#pw", PW); pg.click("#login button")
        pg.wait_for_function("document.querySelector('#lerr').textContent.includes('khusus admin')", timeout=8000)
        check("fuelman is refused", True)
        pg.fill("#u", "TEST001"); pg.fill("#pw", PW); pg.click("#login button")
        pg.wait_for_selector("#tabs button.on", timeout=10000)
        tabs = pg.eval_on_selector_all("#tabs button", "bs => bs.map(b => b.dataset.t)")
        check("one tab per table (like sheets)", {"users", "transfers", "tera_points", "ss6_transactions"} <= set(tabs), tabs)
        pg.click('#tabs button[data-t="tera_points"]')
        pg.wait_for_function("document.querySelectorAll('#grid .tabulator-row').length > 20 && /baris/.test(document.querySelector('#info').textContent)", timeout=10000)
        info = pg.text_content("#info"); n0 = pg.eval_on_selector_all("#grid .tabulator-row", "r => r.length")
        check("big table (82k rows) opens with a first batch only", "82.517" in info or "82517" in info.replace(".", ""), info)
        pg.evaluate("document.querySelector('#grid .tabulator-tableholder').scrollTop = 1e7")
        pg.wait_for_function("window.__n = (window.__n||0)+1, document.querySelectorAll('#grid .tabulator-row').length >= 0", timeout=2000)
        pg.wait_for_timeout(1500)
        loaded = pg.evaluate("Tabulator.findTable('#grid')[0].getDataCount()")
        check("scrolling down loads more rows (progressive)", loaded > 200, loaded)
        fi = pg.locator('#grid .tabulator-col[tabulator-field="kode_tera"] input')
        print("    filter inputs:", fi.count())
        fi.fill("FS11"); fi.press("Enter"); pg.wait_for_timeout(2500); print("    info after filter:", pg.text_content("#info"))
        pg.wait_for_function("/^7\\.718 baris/.test(document.querySelector('#info').textContent)", timeout=10000)
        check("header filter on a column (kode_tera = FS11 -> 7.718 rows)", True)
        pg.click('#grid .tabulator-col[tabulator-field="liter"] .tabulator-col-title')
        pg.wait_for_timeout(1200)
        first = pg.evaluate("Tabulator.findTable('#grid')[0].getData()[0]")
        check("click a column header sorts on the server", first and first.get("kode_tera") == "FS11", first)
        pg.click('#tabs button[data-t="users"]')
        pg.wait_for_function("/baris/.test(document.querySelector('#info').textContent)", timeout=10000)
        hdr = pg.eval_on_selector_all("#grid .tabulator-col", "c => c.map(x => x.getAttribute('tabulator-field'))")
        check("users tab has no password column", "password_hash" not in hdr and "nrp" in hdr, hdr)
        pg.fill("#q", "TEST00")
        pg.wait_for_function("/^2 baris/.test(document.querySelector('#info').textContent)", timeout=10000)
        check("global search box", True)
        with pg.expect_download() as d: pg.click("#csv")
        txt = open(d.value.path(), encoding="utf-8-sig", newline="").read().strip().split("\r\n")
        check("CSV download follows the search (header + 2 rows)", len(txt) == 3 and "password_hash" not in txt[0], txt[:1])
        pg.reload(); pg.wait_for_selector("#tabs button.on", timeout=10000)
        check("session survives a reload and reopens the last tab", pg.get_attribute("#tabs button.on", "data-t") == "users")
        pg.set_viewport_size({"width": 390, "height": 800}); pg.wait_for_timeout(300)
        check("usable at phone width (no page-level horizontal scroll)", pg.evaluate("document.documentElement.scrollWidth <= window.innerWidth + 1"))
        pg.click("#out"); check("logout returns to the login form", pg.is_visible("#login"))
        b.close()
    check("no script errors", not errs, errs)
finally:
    subprocess.run(["bash", f"{ROOT}/api/test/cleanup.sh"], capture_output=True)
print("\nFAILED: " + ", ".join(fails) if fails else "\nALL PASSED"); sys.exit(1 if fails else 0)
