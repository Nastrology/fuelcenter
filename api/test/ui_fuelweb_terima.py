#!/usr/bin/env python3
"""Playwright test (phone viewport 375px, real staging) of the in-app receiving screen (fase 3):
login (mocked SS6) + mocked /fc-api/auth/exchange returning a REAL FuelCenter JWT obtained by
password login; all other /fc-api/* and /sync hit the REAL server through the nginx proxy.
Covers PLAN.md §6.4 steps 2-7 plus offline/resync, queue limit, N-B2, N-M1/T1, T1c and regression.
TEST markers only: TEST00x users, TESTJALUR 96, truck TS1234UI, DO-TEST-FW-*, PO-TEST-FW.
Substitution (recorded honestly): the SS6 login itself is mocked in the browser (the SS6 TEST
account password is recorded nowhere; the real-token exchange proof still waits for one fresh
SS6 login). SS6 login was proven in fase 0 step 0.2.
Screenshots: dist/fuelweb-terima-screens/*.png"""
import base64, json, os, subprocess, sys, time, urllib.request, urllib.error
from playwright.sync_api import sync_playwright
from _testenv import TEST_USER_PASSWORD as PW, TEST_NEW_PASSWORD as NEW_PW
A = "http://localhost:3100"
STAGING = "https://dl.nastrology.my.id/fuel-web-staging/"
ROOT = __file__.rsplit("/api/test/", 1)[0]
SHOTS = f"{ROOT}/dist/fuelweb-terima-screens"; os.makedirs(SHOTS, exist_ok=True)
fails = []
# 1x1 PNG (valid image for the camera modal; the canvas compresses it to JPEG)
PNG1 = base64.b64decode("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==")
PHOTO = "/tmp/fw-test-photo.png"
open(PHOTO, "wb").write(PNG1)
def sql(q): return subprocess.check_output(["docker","exec","fuelcenter-db","psql","-U","fuelcenter","-d","fuelcenter","-Atc",q]).decode().strip()
def check(name, cond, detail=""):
    print(("  ok   " if cond else "  FAIL ") + name + (f"   [{str(detail)[:300]}]" if (detail != "" and not cond) else ""))
    if not cond: fails.append(name)
def call(method, path, token=None, body=None):
    h = {"content-type": "application/json"}
    if token: h["authorization"] = "Bearer " + token
    req = urllib.request.Request(A + path, None if body is None else json.dumps(body).encode(), h, method=method)
    try:
        with urllib.request.urlopen(req) as r: return r.status, json.loads(r.read() or b"null")
    except urllib.error.HTTPError as e:
        raw = e.read() or b"null"
        try: return e.code, json.loads(raw)
        except ValueError: return e.code, {"raw": raw.decode(errors="replace")}
def login_jwt(nrp, mode="RECEIVING"):
    s, j = call("POST", "/api/auth/login", None, {"nrp": nrp, "password": PW, "mode": mode})
    assert s == 200, f"password login failed for {nrp}: {j}"
    s, me = call("GET", "/api/me", j["token"])
    return j["token"], me
subprocess.run(["bash", f"{ROOT}/api/test/cleanup.sh"], capture_output=True)
BEFORE = sql("select (select count(*) from receivings)||' '||(select count(*) from users)||' '||(select count(*) from receiving_photos)")
h = subprocess.check_output(["node","--input-type=module","-e",'import b from "bcryptjs";console.log(b.hashSync("%s",10))' % PW], cwd=f"{ROOT}/api").decode().strip()
sql(f"""insert into users (nrp,nama,role,mode,password_hash,wajib_ganti_password,boleh_terima) values
 ('TEST002','T FM BIASA','FUELMAN','GENERAL','{h}',false,false),
 ('TEST003','T GL','GL','GENERAL','{h}',false,false),
 ('TEST004','T ADMIN2','SCM','GENERAL','{h}',false,false),
 ('TEST005','T FM TERIMA','FUELMAN','GENERAL','{h}',false,true),
 ('TEST006','T VIEWER','VIEWER','GENERAL','{h}',false,false)""")
sql("insert into jalur (kode,nama,aktif,urut,transfer,bongkar) values ('TESTJALUR 96','TESTJALUR 96',true,996,false,true) on conflict do nothing")
sql("insert into transport_trucks (nopol,no_lambung,t2_depan,t2_belakang,kepekaan_depan,kepekaan_belakang,masa_valid) values ('TS1234UI','UI-TEST',170,170,0.2,0.25,'2030-12-31')")
JWT5, ME5 = login_jwt("TEST005")
JWT2, ME2 = login_jwt("TEST002")
JWT4, ME4 = login_jwt("TEST004")
errs = []
sync_events = []   # captured /sync request bodies (receiving events only)
def mock_ss6(nrp, nama):
    def handler(route):
        u = route.request.url
        if u.endswith("/home/login"):
            return route.fulfill(status=200, content_type="application/json", body=json.dumps({"token": "mock-ss6-token"}))
        if u.endswith("/home/validate"):
            return route.fulfill(status=200, content_type="application/json", body=json.dumps({"data": {"nrp": nrp, "nama": nama, "ft": "FT-TEST"}}))
        if u.endswith("/home/ft"):
            return route.fulfill(status=200, content_type="application/json", body=json.dumps(["FT-TEST"]))
        if u.endswith("/home/unit") or u.endswith("/home/location"):
            return route.fulfill(status=200, content_type="application/json", body=json.dumps([]))
        if "/home/historyV2" in u:
            return route.fulfill(status=200, content_type="application/json", body=json.dumps({"data": []}))
        return route.fulfill(status=404, content_type="application/json", body=json.dumps({"error": "mock: no route " + u}))
    return handler
def make_page(b, jwt, me, nrp, nama):
    ctx = b.new_context(viewport={"width": 375, "height": 812}, device_scale_factor=2, is_mobile=True, has_touch=True)
    ctx.grant_permissions(["camera"])
    pg = ctx.new_page()
    pg.on("pageerror", lambda e: errs.append(str(e)))
    pg.on("console", lambda m: m.type == "error" and "401" not in m.text and "403" not in m.text and "400" not in m.text and "Failed to load resource" not in m.text and "net::ERR" not in m.text and errs.append(m.text[:200]))
    handler = mock_ss6(nrp, nama)
    for pat in ["**/home/login", "**/home/validate", "**/home/ft", "**/home/unit", "**/home/location", "**/home/historyV2*"]:
        pg.route(pat, handler)
    pg.route("**/fc-api/auth/exchange", lambda r: r.fulfill(status=200, content_type="application/json",
        body=json.dumps({"token": jwt, "user": me})))
    def capture_sync(route):
        try:
            body = json.loads(route.request.post_data or "{}")
            for ev in body.get("events", []):
                if ev.get("type") == "receiving":
                    sync_events.append(ev)
        except Exception:
            pass
        route.continue_()
    pg.route("**/fuel.nastrology.my.id/sync", capture_sync)
    return ctx, pg
def do_login(pg, nrp):
    pg.goto(STAGING)
    pg.wait_for_selector('input[placeholder="NRP"]', timeout=15000)
    pg.get_by_text("Pilih site", exact=True).first.click()
    pg.wait_for_timeout(600)
    pg.get_by_text("BIB", exact=True).first.click()
    pg.wait_for_timeout(1000)
    pg.locator('input[placeholder="NRP"]').fill(nrp)
    pg.locator('input[type="password"]').fill(PW)
    pg.get_by_text("Pilih fuel truck", exact=False).first.click()
    pg.wait_for_timeout(600)
    pg.get_by_text("FT-TEST", exact=True).first.click()
    pg.wait_for_timeout(600)
    pg.get_by_text("MASUK", exact=True).click()
    pg.wait_for_selector('[aria-label="PENERIMAAN"]', timeout=15000)
def open_terima(pg):
    pg.locator('[aria-label="PENERIMAAN"]').click()
    pg.wait_for_selector('input[placeholder="No. dokumen DO"]', timeout=15000)
    pg.wait_for_timeout(1500)
def pick(pg, label, value):
    # skip when the field already shows the value (jalur/tandon are kept after a save)
    cur = pg.evaluate("""(lb) => {
      const leaf = [...document.querySelectorAll('div')].find(d => d.children.length === 0 && d.textContent.trim() === lb);
      return leaf && leaf.parentElement ? leaf.parentElement.textContent : null;
    }""", label)
    if cur and value in cur:
        return
    assert click_visible_text(pg, label), "dropdown label not found: " + label
    pg.wait_for_timeout(700)
    pg.get_by_text(value, exact=True).last.click()
    pg.wait_for_timeout(700)
def num_by_label(pg, label):
    # cn: label P and a row div are siblings inside one flex:1 div; the input is inside the row div
    return pg.locator(f'xpath=//*[normalize-space(text())="{label}"]/following-sibling::div//input').first
def num_count(pg):
    return pg.locator('input[placeholder="0"]').count()
def click_visible_text(pg, text):
    # click the leaf div whose ancestor chain has no 0x0 container (the FM screen has a
    # hidden photo button with the same text as terima slot 1)
    return pg.evaluate("""(t) => {
      const els = [...document.querySelectorAll('div')].filter(d => d.children.length === 0 && d.textContent.trim() === t);
      for (const e of els) {
        let a = e, hidden = false;
        while (a) { const r = a.getBoundingClientRect(); if (r.width === 0 && r.height === 0) { hidden = true; break; } a = a.parentElement; }
        if (!hidden) { e.click(); return true; }
      }
      return false;
    }""", text)
def btn_opacity(pg, text):
    return pg.evaluate("""(t) => {
      const leaf = [...document.querySelectorAll('div')].find(d => d.children.length === 0 && d.textContent.trim() === t);
      if (!leaf) return null;
      return getComputedStyle(leaf.parentElement).opacity;
    }""", text)
def take_photo(pg, label):
    assert click_visible_text(pg, label), "photo button not found: " + label
    pg.wait_for_selector('input[type="file"]', timeout=8000)
    pg.set_input_files('input[type="file"]', PHOTO)
    # modal closes (file input unmounts) only after the photo is compressed + saved
    pg.wait_for_function("() => document.querySelectorAll('input[type=file]').length === 0", timeout=20000)
def fill_form(pg, doc, flow_a, flow_k, kap="8000"):
    pg.locator('input[placeholder="Nama transportir"]').fill("TEST TRANSPORT")
    pg.locator('input[placeholder="No. dokumen DO"]').fill(doc)
    pg.locator('input[placeholder="No. PO (opsional)"]').fill("PO-TEST-FW")
    num_by_label(pg, "Kapasitas / Qty DO (L)").fill(kap)
    pick(pg, "No. polisi", "TS1234UI")
    pg.locator('input[placeholder="Nama driver (opsional)"]').fill("Driver TEST")
    num_by_label(pg, "Tera depan (cm)").fill("170")
    num_by_label(pg, "Tera belakang (cm)").fill("170")
    num_by_label(pg, "Density (kg/m³)").fill("845")
    num_by_label(pg, "Temperatur (°C)").fill("30")
    pick(pg, "Jalur bongkar", "TESTJALUR 96")
    pick(pg, "Tandon", "FS11")
    num_by_label(pg, "Flowmeter awal").fill(str(flow_a))
    num_by_label(pg, "Flowmeter akhir").fill(str(flow_k))
    pg.locator('input[placeholder="08:00"]').fill("08:00")
    pg.locator('input[placeholder="08:40"]').fill("08:40")
def sheetbox(pg):
    return pg.evaluate("() => JSON.parse(localStorage.getItem('fuel.sheetbox.v1') || '[]')")
def wait_for(cond_fn, timeout=15000, step=500):
    t0 = time.time()
    while time.time() - t0 < timeout / 1000:
        try:
            if cond_fn(): return True
        except Exception:
            pass
        time.sleep(step / 1000)
    return False

try:
    with sync_playwright() as p:
        b = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox"])
        print("A. login ticked fuelman, tab opens in-app")
        ctx, pg = make_page(b, JWT5, ME5, "TEST005", "T FM TERIMA")
        do_login(pg, "TEST005")
        check("login stores FuelCenter JWT (exchange mock -> real JWT)", pg.evaluate("() => !!localStorage.getItem('fuel.fcToken')"))
        check("tab bar has PENERIMAAN, no new window opened", len(ctx.pages) == 1 and pg.locator('[aria-label="PENERIMAAN"]').count() == 1)
        open_terima(pg)
        check("terima screen renders in-app (same URL, no /terima navigation)", pg.url == STAGING and pg.locator('input[type="date"]').is_visible())
        check("date defaults to today WITA", pg.evaluate("() => document.querySelector('input[type=date]').value") == pg.evaluate("() => new Date(Date.now()+8*3600*1000).toISOString().slice(0,10)"))
        check("all 7 terima number fields found by label",
              all(num_by_label(pg, lb).count() == 1 for lb in ["Kapasitas / Qty DO (L)", "Tera depan (cm)", "Tera belakang (cm)", "Density (kg/m³)", "Temperatur (°C)", "Flowmeter awal", "Flowmeter akhir"]),
              [num_by_label(pg, lb).count() for lb in ["Kapasitas / Qty DO (L)", "Tera depan (cm)", "Tera belakang (cm)", "Density (kg/m³)", "Temperatur (°C)", "Flowmeter awal", "Flowmeter akhir"]])
        check("form at 375px without horizontal scroll", pg.evaluate("document.documentElement.scrollWidth <= window.innerWidth + 1"))
        pg.screenshot(path=f"{SHOTS}/1-terima-form.png", full_page=True)

        print("B. fill + CEK HASIL")
        fill_form(pg, "DO-TEST-FW-1", 1000, 9000)
        pg.get_by_text("CEK HASIL", exact=True).click()
        try:
            pg.wait_for_function("document.body.innerText.includes('HASIL HITUNG SERVER')", timeout=15000)
        except Exception:
            print("  [diag] CEK result missing; body tail:", pg.evaluate("() => document.body.innerText.slice(-600)"))
        check("cek shows server computation (vol tera 8.000, qty flow 8.000)", "8.000" in pg.text_content("body") and "Volume tera" in pg.text_content("body"))
        pg.screenshot(path=f"{SHOTS}/2-cek.png", full_page=True)

        print("C. photos mandatory")
        check("SIMPAN visually disabled without photos (opacity .45)", btn_opacity(pg, "SIMPAN PENERIMAAN") == "0.45", btn_opacity(pg, "SIMPAN PENERIMAAN"))
        take_photo(pg, "Ambil foto flowmeter AKHIR")
        take_photo(pg, "Ambil foto sample")
        check("SIMPAN enabled after 2 photos (opacity 1)", btn_opacity(pg, "SIMPAN PENERIMAAN") == "1", btn_opacity(pg, "SIMPAN PENERIMAAN"))

        print("D. save online")
        pg.get_by_text("SIMPAN PENERIMAAN", exact=True).click()
        pg.wait_for_function("document.body.innerText.includes('Penerimaan tersimpan')", timeout=15000)
        ok = wait_for(lambda: sql("select count(*) from receivings where no_dokumen='DO-TEST-FW-1'") == "1", timeout=20000)
        check("receiving stored once (server computation)", ok, sql("select count(*) from receivings where no_dokumen='DO-TEST-FW-1'"))
        row = sql("select r.qty_flow||'|'||r.vol_tera||'|'||r.dev_actual||'|'||r.storage||'|'||r.jalur||'|'||u.nrp from receivings r join users u on u.id=r.created_by where r.no_dokumen='DO-TEST-FW-1'")
        check("stored with server numbers, by TEST005", row == "8000|8000|0|FS11|TESTJALUR 96|TEST005", row)
        check("2 photo rows in receiving_photos", sql("select count(*) from receiving_photos where receiving_id=(select id from receivings where no_dokumen='DO-TEST-FW-1')") == "2")
        check("sheetbox empty after online save (event sent)", sheetbox(pg) == [])
        check("draft removed after save", pg.evaluate("() => localStorage.getItem('fcrecv_draft:TEST005')") is None)
        wait_for(lambda: any(e.get("record", {}).get("no_dokumen") == "DO-TEST-FW-1" for e in sync_events), timeout=15000)
        ev = [e for e in sync_events if e.get("record", {}).get("no_dokumen") == "DO-TEST-FW-1"]
        check("wire format captured: photos array len 2 + fcJwt + createdAt, no record.id",
              len(ev) == 1 and len(ev[0].get("photos", [])) == 2 and bool(ev[0].get("fcJwt")) and bool(ev[0].get("createdAt")) and "id" not in ev[0].get("record", {}),
              str(ev)[:300] if ev else "no receiving event captured")
        pg.screenshot(path=f"{SHOTS}/3-saved.png", full_page=True)
        ctx.close()

        print("E. unticked fuelman: tab inactive + message")
        ctx2, pg2 = make_page(b, JWT2, ME2, "TEST002", "T FM BIASA")
        dlg = []
        pg2.on("dialog", lambda d: (dlg.append(d.message), d.accept()))
        do_login(pg2, "TEST002")
        pg2.locator('[aria-label="PENERIMAAN"]').click()
        pg2.wait_for_timeout(1500)
        check("unticked fuelman: alert message shown, tab does not switch",
              dlg and "Input penerimaan hanya untuk tim lapangan. Review dan edit lewat aplikasi utama." in dlg[0] and not pg2.locator('input[placeholder="No. dokumen DO"]').is_visible(), str(dlg))
        ctx2.close()

        print("F. SCM: tab inactive + message")
        ctx3, pg3 = make_page(b, JWT4, ME4, "TEST004", "T ADMIN2")
        dlg3 = []
        pg3.on("dialog", lambda d: (dlg3.append(d.message), d.accept()))
        do_login(pg3, "TEST004")
        pg3.locator('[aria-label="PENERIMAAN"]').click()
        pg3.wait_for_timeout(1500)
        check("SCM: alert message shown, tab does not switch",
              dlg3 and "Input penerimaan hanya untuk tim lapangan. Review dan edit lewat aplikasi utama." in dlg3[0] and not pg3.locator('input[placeholder="No. dokumen DO"]').is_visible(), str(dlg3))
        ctx3.close()

        print("G. offline save + resync")
        ctx, pg = make_page(b, JWT5, ME5, "TEST005", "T FM TERIMA")
        do_login(pg, "TEST005"); open_terima(pg)
        ctx.set_offline(True)
        fill_form(pg, "DO-TEST-FW-2", 9000, 17000)
        take_photo(pg, "Ambil foto flowmeter AKHIR"); take_photo(pg, "Ambil foto sample")
        pg.get_by_text("SIMPAN PENERIMAAN", exact=True).click()
        pg.wait_for_function("document.body.innerText.includes('Penerimaan tersimpan')", timeout=15000)
        sb = sheetbox(pg)
        check("offline: 1 receiving queued in sheetbox, nothing in DB",
              len([e for e in sb if e.get("type") == "receiving"]) == 1 and sql("select count(*) from receivings where no_dokumen='DO-TEST-FW-2'") == "0", str(sb)[:200])
        ctx.set_offline(False)
        pg.reload(); pg.wait_for_selector('[aria-label="PENERIMAAN"]', timeout=15000); open_terima(pg)
        ok = wait_for(lambda: sql("select count(*) from receivings where no_dokumen='DO-TEST-FW-2'") == "1", timeout=25000)
        check("resync after online: receiving stored", ok)
        check("sheetbox empty after resync", wait_for(lambda: sheetbox(pg) == [], timeout=15000))

        print("H. queue limit (3 receivings)")
        ctx.set_offline(True)
        for i, doc in enumerate(["DO-TEST-FW-3", "DO-TEST-FW-4", "DO-TEST-FW-5"]):
            fill_form(pg, doc, 17000 + i * 8000, 25000 + i * 8000)
            take_photo(pg, "Ambil foto flowmeter AKHIR"); take_photo(pg, "Ambil foto sample")
            pg.get_by_text("SIMPAN PENERIMAAN", exact=True).click()
            pg.wait_for_function("document.body.innerText.includes('Penerimaan tersimpan')", timeout=15000)
        check("3 receivings queued offline", len([e for e in sheetbox(pg) if e.get("type") == "receiving"]) == 3)
        fill_form(pg, "DO-TEST-FW-6", 41000, 49000)
        take_photo(pg, "Ambil foto flowmeter AKHIR"); take_photo(pg, "Ambil foto sample")
        pg.get_by_text("SIMPAN PENERIMAAN", exact=True).click()
        pg.wait_for_timeout(1500)
        check("4th receiving refused (queue full)",
              "Antrean penerimaan penuh" in pg.text_content("body") and len([e for e in sheetbox(pg) if e.get("type") == "receiving"]) == 3)
        ctx.set_offline(False)
        pg.reload(); pg.wait_for_selector('[aria-label="PENERIMAAN"]', timeout=15000); open_terima(pg)
        ok = wait_for(lambda: sql("select count(*) from receivings where no_dokumen like 'DO-TEST-FW-%'") == "5", timeout=30000)
        check("all 3 queued receivings stored after online (FW-1,2,3,4,5)", ok, sql("select count(*) from receivings where no_dokumen like 'DO-TEST-FW-%'"))
        check("sheetbox empty after queue drains", wait_for(lambda: sheetbox(pg) == [], timeout=15000))

        print("I. N-B2 photo missing")
        ctx.set_offline(True)
        fill_form(pg, "DO-TEST-FW-7", 41000, 49000)
        take_photo(pg, "Ambil foto flowmeter AKHIR"); take_photo(pg, "Ambil foto sample")
        pg.get_by_text("SIMPAN PENERIMAAN", exact=True).click()
        pg.wait_for_function("document.body.innerText.includes('Penerimaan tersimpan')", timeout=15000)
        # delete ONE of the two photos from localStorage (simulate a lost photo)
        pg.evaluate("""() => {
          const sb = JSON.parse(localStorage.getItem('fuel.sheetbox.v1') || '[]');
          const ev = sb.find(e => e.type === 'receiving');
          if (ev && ev.photos && ev.photos[0]) localStorage.removeItem('fuel.photo.' + String(ev.photos[0]).replace(/^web:/, ''));
        }""")
        ket_before = pg.evaluate("""() => {
          const sb = JSON.parse(localStorage.getItem('fuel.sheetbox.v1') || '[]');
          const ev = sb.find(e => e.type === 'receiving');
          return ev ? (ev.record.keterangan || '') : null;
        }""")
        ctx.set_offline(False)
        ok = wait_for(lambda: any(e.get("type") == "receiving" and e.get("recvStatus") == "GAGAL" for e in sheetbox(pg)), timeout=25000)
        sb = sheetbox(pg)
        ev7 = [e for e in sb if e.get("type") == "receiving"]
        check("photo-missing event marked GAGAL with lastError, kept in queue",
              ok and len(ev7) == 1 and "Foto hilang" in (ev7[0].get("lastError") or ""), str(ev7)[:300])
        check("record.keterangan NOT mutated with photo-missing note",
              ev7 and "[foto hilang di HP]" not in (ev7[0].get("record", {}).get("keterangan") or "") and (ev7[0].get("record", {}).get("keterangan") or "") == (ket_before or ""), str(ket_before))
        check("other photo kept in localStorage",
              pg.evaluate("""() => {
                const sb = JSON.parse(localStorage.getItem('fuel.sheetbox.v1') || '[]');
                const ev = sb.find(e => e.type === 'receiving');
                return !!(ev && ev.photos && ev.photos[1] && localStorage.getItem('fuel.photo.' + String(ev.photos[1]).replace(/^web:/, '')));
              }"""))
        check("photo-missing receiving NOT stored in DB", sql("select count(*) from receivings where no_dokumen='DO-TEST-FW-7'") == "0")
        # clear the GAGAL event so it does not block the next section (fase 4 will add UI for this).
        # NOTE: edit localStorage then RELOAD - the in-memory O.sheetbox still holds the event and
        # the next it() would write it back, resurrecting it and blocking the whole jalur.
        pg.evaluate("""() => {
          const sb = JSON.parse(localStorage.getItem('fuel.sheetbox.v1') || '[]').filter(e => !(e.type === 'receiving'));
          localStorage.setItem('fuel.sheetbox.v1', JSON.stringify(sb));
        }""")
        pg.reload(); pg.wait_for_selector('[aria-label="PENERIMAAN"]', timeout=15000); open_terima(pg)
        check("GAGAL event really gone from sheetbox (memory + storage in sync)",
              len([e for e in sheetbox(pg) if e.get("type") == "receiving"]) == 0)

        print("J. N-M1/T1 flow-chain block")
        ctx.set_offline(True)
        fill_form(pg, "DO-TEST-FW-1", 41000, 49000)   # duplicate no_dokumen -> server rejects (flow itself is valid)
        take_photo(pg, "Ambil foto flowmeter AKHIR"); take_photo(pg, "Ambil foto sample")
        pg.get_by_text("SIMPAN PENERIMAAN", exact=True).click()
        pg.wait_for_function("document.body.innerText.includes('Penerimaan tersimpan')", timeout=15000)
        fill_form(pg, "DO-TEST-FW-8", 49000, 57000)   # same jalur, chained after the failing one
        take_photo(pg, "Ambil foto flowmeter AKHIR"); take_photo(pg, "Ambil foto sample")
        pg.get_by_text("SIMPAN PENERIMAAN", exact=True).click()
        pg.wait_for_function("document.body.innerText.includes('Penerimaan tersimpan')", timeout=15000)
        ctx.set_offline(False)
        ok = wait_for(lambda: any(e.get("type") == "receiving" and e.get("recvStatus") == "GAGAL" for e in sheetbox(pg)), timeout=25000)
        check("duplicate event failed -> GAGAL", ok)
        pg.reload(); pg.wait_for_selector('[aria-label="PENERIMAAN"]', timeout=15000)
        open_terima(pg)
        ok = wait_for(lambda: any(e.get("type") == "receiving" and e.get("record", {}).get("no_dokumen") == "DO-TEST-FW-8" and e.get("recvStatus") == "MENUNGGU PERBAIKAN" for e in sheetbox(pg)), timeout=20000)
        sb = sheetbox(pg)
        ev_dup = [e for e in sb if e.get("type") == "receiving" and e.get("record", {}).get("no_dokumen") == "DO-TEST-FW-1"]
        ev_8 = [e for e in sb if e.get("type") == "receiving" and e.get("record", {}).get("no_dokumen") == "DO-TEST-FW-8"]
        check("later same-jalur event NOT sent (MENUNGGU PERBAIKAN), still queued",
              ok and len(ev_8) == 1 and sql("select count(*) from receivings where no_dokumen='DO-TEST-FW-8'") == "0",
              str(ev_8)[:300])
        check("duplicate NOT stored twice", sql("select count(*) from receivings where no_dokumen='DO-TEST-FW-1'") == "1")

        print("K. T1c re-send same eid after fixing")
        eid_dup = ev_dup[0]["eid"] if ev_dup else None
        pg.evaluate("""() => {
          const sb = JSON.parse(localStorage.getItem('fuel.sheetbox.v1') || '[]');
          const ev = sb.find(e => e.type === 'receiving' && e.record && e.record.no_dokumen === 'DO-TEST-FW-1');
          if (ev) { ev.record.no_dokumen = 'DO-TEST-FW-1B'; delete ev.recvStatus; delete ev.lastError; }
          localStorage.setItem('fuel.sheetbox.v1', JSON.stringify(sb));
        }""")
        pg.reload(); pg.wait_for_selector('[aria-label="PENERIMAAN"]', timeout=15000)
        ok = wait_for(lambda: sql("select count(*) from receivings where no_dokumen='DO-TEST-FW-1B'") == "1", timeout=30000)
        check("fixed event re-sent with SAME eid and stored", ok)
        if ok:
            cid = sql("select client_id from receivings where no_dokumen='DO-TEST-FW-1B'")
            check("stored client_id equals the original eid (T1c)", cid == (eid_dup or ""), f"client_id={cid} eid={eid_dup}")
        # FW-8 may already have been sent (and rejected) before 1B was stored; its flow is valid now.
        # Clear any GAGAL/MENUNGGU status and re-send it in a fresh Ut cycle.
        pg.evaluate("""() => {
          const sb = JSON.parse(localStorage.getItem('fuel.sheetbox.v1') || '[]');
          const ev = sb.find(e => e.type === 'receiving' && e.record && e.record.no_dokumen === 'DO-TEST-FW-8');
          if (ev) { delete ev.recvStatus; delete ev.lastError; }
          localStorage.setItem('fuel.sheetbox.v1', JSON.stringify(sb));
        }""")
        pg.reload(); pg.wait_for_selector('[aria-label="PENERIMAAN"]', timeout=15000)
        ok8 = wait_for(lambda: sql("select count(*) from receivings where no_dokumen='DO-TEST-FW-8'") == "1", timeout=30000)
        check("blocked event unblocked and stored after the fix", ok8)

        print("L. regression: other tabs render")
        def marker_visible(text):
            return pg.evaluate("""(t) => {
              const leaf = [...document.querySelectorAll('div')].find(d => d.children.length === 0 && d.textContent.trim() === t);
              if (!leaf) return false;
              let a = leaf;
              while (a) { const r = a.getBoundingClientRect(); if (r.width === 0 && r.height === 0) return false; a = a.parentElement; }
              return true;
            }""", text)
        for label, marker in [("Isi BBM", "KIRIM PENGISIAN"), ("Transfer", "SIMPAN TRANSFER"), ("FM Akhir", "Flowmeter AKHIR FT"), ("Data", "ANTREAN"), ("Akun", "KELUAR")]:
            pg.get_by_text(label, exact=True).last.click()
            pg.wait_for_timeout(1200)
            check(f"tab {label} renders (marker visible)", marker_visible(marker), pg.text_content("body")[:150])
        pg.screenshot(path=f"{SHOTS}/4-regression.png", full_page=True)
        b.close()
    check("no script / console errors", not errs, errs)
finally:
    # remove receiving photo files written by this test, then restore DB counts
    try:
        paths = sql("select foto_path from receiving_photos where receiving_id in (select id from receivings where no_dokumen like 'DO-TEST-FW-%')").split()
        subprocess.run(["bash", f"{ROOT}/api/test/cleanup.sh"], capture_output=True)
        import pathlib
        for pth in paths:
            for base in [f"{ROOT}/data/photos", "/home/ubuntu/fuelcenter/data/photos"]:
                f = pathlib.Path(base) / pth
                if f.is_file(): f.unlink()
    except Exception as e:
        print("photo cleanup note:", e)
    check("cleanup restores receivings/users/photos counts", sql("select (select count(*) from receivings)||' '||(select count(*) from users)||' '||(select count(*) from receiving_photos)") == BEFORE, sql("select (select count(*) from receivings)||' '||(select count(*) from users)||' '||(select count(*) from receiving_photos)"))
print("\nFAILED: " + ", ".join(fails) if fails else "\nALL PASSED"); sys.exit(1 if fails else 0)
