#!/usr/bin/env python3
"""Playwright test (phone viewport 375px, real staging) of the Data-tab receiving history
(fase 4, PLAN.md §3.6 + §3.4 T5): PENERIMAAN sub-tab, queue statuses, T5 recovery
(PERBAIKI/HAPUS) and per-role visibility. Same harness as ui_fuelweb_terima.py (fase 3):
login (mocked SS6) + mocked /fc-api/auth/exchange returning a REAL FuelCenter JWT obtained
by password login; all other /fc-api/* and /sync hit the REAL server through the nginx proxy.
Covers PLAN.md §6.4 steps 6-8 plus §6.5 T5 (PERBAIKI/HAPUS/persistence).
TEST markers only: TEST00x users, TESTJALUR 96, truck TS1234UI, DO-TEST-PN-*, PO-TEST-PN.
Substitution (recorded honestly): the SS6 login itself is mocked in the browser (the SS6 TEST
account password is recorded nowhere; the real-token exchange proof still waits for one fresh
SS6 login). SS6 login was proven in fase 0 step 0.2.
Screenshots: dist/fuelweb-penerimaan-screens/*.png"""
import base64, json, os, subprocess, sys, time, urllib.request, urllib.error
from datetime import datetime, timedelta, timezone
from playwright.sync_api import sync_playwright
from _testenv import TEST_USER_PASSWORD as PW, TEST_NEW_PASSWORD as NEW_PW
A = "http://localhost:3100"
STAGING = "https://dl.nastrology.my.id/fuel-web-staging/"
ROOT = __file__.rsplit("/api/test/", 1)[0]
SHOTS = f"{ROOT}/dist/fuelweb-penerimaan-screens"; os.makedirs(SHOTS, exist_ok=True)
fails = []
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
 ('TEST004','T ADMIN2','SCM','GENERAL','{h}',false,false),
 ('TEST005','T FM TERIMA','FUELMAN','GENERAL','{h}',false,true),
 ('TEST006','T VIEWER','VIEWER','GENERAL','{h}',false,false),
 ('TEST007','T FM TERIMA 2','FUELMAN','GENERAL','{h}',false,true)""")
sql("insert into jalur (kode,nama,aktif,urut,transfer,bongkar) values ('TESTJALUR 96','TESTJALUR 96',true,996,false,true) on conflict do nothing")
sql("insert into transport_trucks (nopol,no_lambung,t2_depan,t2_belakang,kepekaan_depan,kepekaan_belakang,masa_valid) values ('TS1234UI','UI-TEST',170,170,0.2,0.25,'2030-12-31')")
JWT5, ME5 = login_jwt("TEST005")
JWT7, ME7 = login_jwt("TEST007")
JWT4, ME4 = login_jwt("TEST004", "GENERAL")
JWT6, ME6 = login_jwt("TEST006", "GENERAL")
JWT2, ME2 = login_jwt("TEST002")
TODAY = (datetime.now(timezone.utc) + timedelta(hours=8)).date()
FROM7 = (TODAY - timedelta(days=6)).isoformat(); TO = TODAY.isoformat()
errs = []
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
    dlg = []
    pg.on("dialog", lambda d: (dlg.append((d.type, d.message)), d.accept()))
    handler = mock_ss6(nrp, nama)
    for pat in ["**/home/login", "**/home/validate", "**/home/ft", "**/home/unit", "**/home/location", "**/home/historyV2*"]:
        pg.route(pat, handler)
    pg.route("**/fc-api/auth/exchange", lambda r: r.fulfill(status=200, content_type="application/json",
        body=json.dumps({"token": jwt, "user": me})))
    return ctx, pg, dlg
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
def open_data(pg):
    pg.get_by_text("Data", exact=True).last.click()
    pg.get_by_text("ANTREAN", exact=True).first.wait_for(timeout=15000)
    pg.wait_for_timeout(800)
def open_subtab(pg, name):
    pg.get_by_text(name, exact=True).first.click()
    pg.wait_for_timeout(1200)
def pick(pg, label, value):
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
    return pg.locator(f'xpath=//*[normalize-space(text())="{label}"]/following-sibling::div//input').first
def click_visible_text(pg, text):
    return pg.evaluate("""(t) => {
      const els = [...document.querySelectorAll('div')].filter(d => d.children.length === 0 && d.textContent.trim() === t);
      for (const e of els) {
        let a = e, hidden = false;
        while (a) { const r = a.getBoundingClientRect(); if (r.width === 0 && r.height === 0) { hidden = true; break; } a = a.parentElement; }
        if (!hidden) { e.click(); return true; }
      }
      return false;
    }""", text)
def take_photo(pg, label):
    assert click_visible_text(pg, label), "photo button not found: " + label
    pg.wait_for_selector('input[type="file"]', timeout=8000)
    pg.set_input_files('input[type="file"]', PHOTO)
    pg.wait_for_function("() => document.querySelectorAll('input[type=file]').length === 0", timeout=20000)
def fill_form(pg, doc, flow_a, flow_k, kap="8000"):
    pg.locator('input[placeholder="Nama transportir"]').fill("TEST TRANSPORT")
    pg.locator('input[placeholder="No. dokumen DO"]').fill(doc)
    pg.locator('input[placeholder="No. PO (opsional)"]').fill("PO-TEST-PN")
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
def save_receiving_ui(pg, doc, flow_a, flow_k, save_text="SIMPAN PENERIMAAN"):
    fill_form(pg, doc, flow_a, flow_k)
    take_photo(pg, "Ambil foto flowmeter AKHIR")
    take_photo(pg, "Ambil foto sample")
    pg.get_by_text(save_text, exact=True).click()
def save_as_test007(b, doc, flow_a, flow_k):
    # second fuelman saves the same flow range online -> advances the server's
    # jalur-last, so TEST005's offline-queued event fails the flow chain on resync
    ctx7, pg7, _ = make_page(b, JWT7, ME7, "TEST007", "T FM TERIMA 2")
    do_login(pg7, "TEST007"); open_terima(pg7)
    save_receiving_ui(pg7, doc, flow_a, flow_k)
    pg7.wait_for_function("document.body.innerText.includes('Penerimaan tersimpan')", timeout=15000)
    ok = wait_for(lambda: sql(f"select count(*) from receivings where no_dokumen='{doc}'") == "1", timeout=20000)
    ctx7.close()
    return ok
def sheetbox(pg):
    return pg.evaluate("() => JSON.parse(localStorage.getItem('fuel.sheetbox.v1') || '[]')")
def body(pg):
    return pg.text_content("body") or ""
def wait_for(cond_fn, timeout=15000, step=500):
    t0 = time.time()
    while time.time() - t0 < timeout / 1000:
        try:
            if cond_fn(): return True
        except Exception:
            pass
        time.sleep(step / 1000)
    return False
def api_docs(token, mine=False):
    s, j = call("GET", f"/api/fuel/PENERIMAAN?from={FROM7}&to={TO}" + ("&mine=1" if mine else ""), token)
    assert s == 200, f"GET /PENERIMAAN failed: {s} {j}"
    return sorted(r["no_dokumen"] for r in j.get("rows", []))

try:
    with sync_playwright() as p:
        b = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox"])
        print("M. §6.4-6: save online -> row in PENERIMAAN sub-tab (TEST005)")
        ctx, pg, dlg = make_page(b, JWT5, ME5, "TEST005", "T FM TERIMA")
        do_login(pg, "TEST005"); open_terima(pg)
        save_receiving_ui(pg, "DO-TEST-PN-1", 1000, 9000)
        pg.wait_for_function("document.body.innerText.includes('Penerimaan tersimpan')", timeout=15000)
        ok = wait_for(lambda: sql("select count(*) from receivings where no_dokumen='DO-TEST-PN-1'") == "1", timeout=20000)
        check("PN-1 stored on server", ok)
        open_data(pg); open_subtab(pg, "PENERIMAAN")
        check("sub-tab PENERIMAAN shows PN-1", "DO-TEST-PN-1" in body(pg), body(pg)[:300])
        check("row shows TERKIRIM chip", "TERKIRIM" in body(pg))
        check("row shows photo marker Foto 2/2", "Foto 2/2" in body(pg))
        check("row shows qty flow 8.000 L", "8.000" in body(pg))
        check("summary says only mine (FUELMAN)", "hanya milik saya" in body(pg), body(pg)[:300])
        assert click_visible_text(pg, "TS1234UI"), "history row (nopol) not clickable"
        pg.wait_for_timeout(1000)
        check("row detail expands (driver + tera)", "Driver TEST" in body(pg) and "170" in body(pg), body(pg)[:400])
        pg.screenshot(path=f"{SHOTS}/1-history.png", full_page=True)

        print("N. second ticked fuelman saves PN-2 (TEST007)")
        ctx7, pg7, dlg7 = make_page(b, JWT7, ME7, "TEST007", "T FM TERIMA 2")
        do_login(pg7, "TEST007"); open_terima(pg7)
        save_receiving_ui(pg7, "DO-TEST-PN-2", 9000, 17000)
        pg7.wait_for_function("document.body.innerText.includes('Penerimaan tersimpan')", timeout=15000)
        ok = wait_for(lambda: sql("select count(*) from receivings where no_dokumen='DO-TEST-PN-2'") == "1", timeout=20000)
        check("PN-2 stored on server (by TEST007)", ok)
        ctx7.close()

        print("O. §6.4-8 FUELMAN: sub-tab shows only own rows")
        open_data(pg); open_subtab(pg, "PENERIMAAN")
        check("TEST005 sees own PN-1", "DO-TEST-PN-1" in body(pg))
        check("TEST005 does NOT see TEST007 PN-2", "DO-TEST-PN-2" not in body(pg), body(pg)[:400])
        check("API ?mine=1 returns only own docs", api_docs(JWT5, mine=True) == ["DO-TEST-PN-1"], str(api_docs(JWT5, mine=True)))
        check("API without mine also returns only own docs (auto-filter)", api_docs(JWT5) == ["DO-TEST-PN-1"], str(api_docs(JWT5)))

        print("P. §6.4-8 SCM: sub-tab shows ALL rows + tab inactive")
        ctx4, pg4, dlg4 = make_page(b, JWT4, ME4, "TEST004", "T ADMIN2")
        do_login(pg4, "TEST004")
        pg4.locator('[aria-label="PENERIMAAN"]').click()
        pg4.wait_for_timeout(1500)
        check("SCM: alert message shown, tab does not switch",
              dlg4 and "Input penerimaan hanya untuk tim lapangan. Review dan edit lewat aplikasi utama." in dlg4[0][1] and not pg4.locator('input[placeholder="No. dokumen DO"]').is_visible(), str(dlg4))
        open_data(pg4); open_subtab(pg4, "PENERIMAAN")
        check("SCM sees PN-1", "DO-TEST-PN-1" in body(pg4))
        check("SCM sees PN-2", "DO-TEST-PN-2" in body(pg4))
        check("SCM summary says all fuelmen", "semua fuelman" in body(pg4), body(pg4)[:300])
        check("API as SCM (no mine) returns both docs", api_docs(JWT4) == ["DO-TEST-PN-1", "DO-TEST-PN-2"], str(api_docs(JWT4)))
        ctx4.close()

        print("Q. VIEWER (V4): sub-tab shows ALL rows like STAFF")
        ctx6, pg6, dlg6 = make_page(b, JWT6, ME6, "TEST006", "T VIEWER")
        do_login(pg6, "TEST006")
        open_data(pg6); open_subtab(pg6, "PENERIMAAN")
        check("VIEWER sees PN-1", "DO-TEST-PN-1" in body(pg6))
        check("VIEWER sees PN-2", "DO-TEST-PN-2" in body(pg6))
        check("API as VIEWER (no mine) returns both docs", api_docs(JWT6) == ["DO-TEST-PN-1", "DO-TEST-PN-2"], str(api_docs(JWT6)))
        ctx6.close()

        print("R. §6.4-7 unticked fuelman: tab inactive + message")
        ctx2, pg2, dlg2 = make_page(b, JWT2, ME2, "TEST002", "T FM BIASA")
        do_login(pg2, "TEST002")
        pg2.locator('[aria-label="PENERIMAAN"]').click()
        pg2.wait_for_timeout(1500)
        check("unticked fuelman: alert shown, tab does not switch",
              dlg2 and "Input penerimaan hanya untuk tim lapangan. Review dan edit lewat aplikasi utama." in dlg2[0][1] and not pg2.locator('input[placeholder="No. dokumen DO"]').is_visible(), str(dlg2))
        ctx2.close()

        print("S. 4.2 offline: MENUNGGU in sub-tab, then TERKIRIM after resync")
        ctx.set_offline(True)
        open_terima(pg)
        save_receiving_ui(pg, "DO-TEST-PN-3", 17000, 25000)
        pg.wait_for_function("document.body.innerText.includes('Penerimaan tersimpan')", timeout=15000)
        check("offline: PN-3 queued, nothing in DB",
              len([e for e in sheetbox(pg) if e.get("type") == "receiving"]) == 1 and sql("select count(*) from receivings where no_dokumen='DO-TEST-PN-3'") == "0")
        open_data(pg); open_subtab(pg, "PENERIMAAN")
        check("queued row shows in sub-tab with MENUNGGU", "DO-TEST-PN-3" in body(pg) and "MENUNGGU" in body(pg), body(pg)[:400])
        ctx.set_offline(False)
        ok = wait_for(lambda: sql("select count(*) from receivings where no_dokumen='DO-TEST-PN-3'") == "1", timeout=25000)
        check("PN-3 stored after resync", ok)
        pg.reload(); pg.wait_for_selector('[aria-label="PENERIMAAN"]', timeout=15000)
        open_data(pg); open_subtab(pg, "PENERIMAAN")
        check("resynced row now shows TERKIRIM", "DO-TEST-PN-3" in body(pg) and "TERKIRIM" in body(pg), body(pg)[:400])
        check("sheetbox empty after resync", wait_for(lambda: sheetbox(pg) == [], timeout=15000))

        print("T. 4.3 T5 PERBAIKI: flow race -> GAGAL -> fix flow, same eid")
        # NOTE: ?cek=1 rejects a duplicate no-dokumen (and a flow mismatch without
        # revision) BEFORE the event is queued, so an online duplicate can never
        # become a GAGAL event. The sync-time failure is the offline race: queue
        # offline, another fuelman advances the flow chain, resync rejects.
        ctx.set_offline(True)
        open_terima(pg)
        save_receiving_ui(pg, "DO-TEST-PN-5", 25000, 33000)
        pg.wait_for_function("document.body.innerText.includes('Penerimaan tersimpan')", timeout=15000)
        check("offline: PN-5 queued, nothing in DB",
              len([e for e in sheetbox(pg) if e.get("type") == "receiving" and e.get("record", {}).get("no_dokumen") == "DO-TEST-PN-5"]) == 1 and sql("select count(*) from receivings where no_dokumen='DO-TEST-PN-5'") == "0")
        check("TEST007 advances the flow chain online (PN-5X 25000->33000)", save_as_test007(b, "DO-TEST-PN-5X", 25000, 33000))
        ctx.set_offline(False)
        pg.reload(); pg.wait_for_selector('[aria-label="PENERIMAAN"]', timeout=15000)
        ok = wait_for(lambda: any(e.get("type") == "receiving" and e.get("recvStatus") == "GAGAL" for e in sheetbox(pg)), timeout=25000)
        check("raced event marked GAGAL on resync", ok)
        sb = sheetbox(pg)
        ev_dup = [e for e in sb if e.get("type") == "receiving" and e.get("record", {}).get("no_dokumen") == "DO-TEST-PN-5"]
        check("GAGAL event kept in queue with flow lastError",
              len(ev_dup) == 1 and "beda dengan flow akhir sebelumnya" in (ev_dup[0].get("lastError") or ""), str(ev_dup)[:300])
        eid_dup = ev_dup[0]["eid"] if ev_dup else None
        open_data(pg)
        check("ANTREAN shows recovery section", "Penerimaan belum terkirim" in body(pg), body(pg)[:400])
        check("recovery row shows error text", "beda dengan flow akhir sebelumnya" in body(pg))
        check("recovery row has PERBAIKI + HAPUS buttons", "PERBAIKI" in body(pg) and "HAPUS" in body(pg))
        check("recovery row shows GAGAL chip", "GAGAL" in body(pg))
        pg.screenshot(path=f"{SHOTS}/2-recovery.png", full_page=True)
        pg.get_by_text("PERBAIKI", exact=True).click()
        pg.wait_for_selector('input[placeholder="No. dokumen DO"]', timeout=15000)
        pg.wait_for_timeout(1200)
        check("PERBAIKI opens form with old data",
              pg.locator('input[placeholder="No. dokumen DO"]').input_value() == "DO-TEST-PN-5" and num_by_label(pg, "Flowmeter awal").input_value() == "25000",
              pg.locator('input[placeholder="No. dokumen DO"]').input_value())
        num_by_label(pg, "Flowmeter awal").fill("33000")
        num_by_label(pg, "Flowmeter akhir").fill("41000")
        pg.get_by_text("SIMPAN PERBAIKAN", exact=True).click()
        pg.wait_for_function("document.body.innerText.includes('Penerimaan diperbaiki')", timeout=15000)
        ok = wait_for(lambda: sql("select count(*) from receivings where no_dokumen='DO-TEST-PN-5'") == "1", timeout=25000)
        check("fixed event stored (exactly 1 row)", ok)
        if ok:
            cid = sql("select client_id from receivings where no_dokumen='DO-TEST-PN-5'")
            check("stored client_id equals the original eid (same event, not a new one)", cid == (eid_dup or ""), f"client_id={cid} eid={eid_dup}")
        check("fixed event gone from sheetbox", wait_for(lambda: not [e for e in sheetbox(pg) if e.get("type") == "receiving"], timeout=15000))
        pg.screenshot(path=f"{SHOTS}/3-edit.png", full_page=True)

        print("U. 4.3 T5 HAPUS: confirm -> queue + photos gone, jalur unblocked")
        ctx.set_offline(True)
        open_terima(pg)
        save_receiving_ui(pg, "DO-TEST-PN-6", 41000, 49000)
        pg.wait_for_function("document.body.innerText.includes('Penerimaan tersimpan')", timeout=15000)
        check("TEST007 advances the flow chain online (PN-6X 41000->49000)", save_as_test007(b, "DO-TEST-PN-6X", 41000, 49000))
        ctx.set_offline(False)
        pg.reload(); pg.wait_for_selector('[aria-label="PENERIMAAN"]', timeout=15000)
        ok = wait_for(lambda: any(e.get("type") == "receiving" and e.get("recvStatus") == "GAGAL" for e in sheetbox(pg)), timeout=25000)
        check("second raced event marked GAGAL", ok)
        sb = sheetbox(pg)
        ev_del = [e for e in sb if e.get("type") == "receiving" and e.get("recvStatus") == "GAGAL"]
        photo_ids = (ev_del[0].get("photos") or []) if ev_del else []
        ndlg = len(dlg)
        open_data(pg)
        pg.get_by_text("HAPUS", exact=True).first.click()
        pg.wait_for_timeout(1500)
        check("HAPUS asked for confirmation (window.confirm OK = Hapus)",
              any(t == "confirm" and "OK = Hapus" in m for t, m in dlg[ndlg:]), str(dlg[ndlg:]))
        check("event gone from sheetbox after HAPUS",
              wait_for(lambda: not [e for e in sheetbox(pg) if e.get("type") == "receiving"], timeout=15000))
        check("both photos deleted from localStorage after HAPUS",
              pg.evaluate("""(ids) => ids.every(id => !localStorage.getItem('fuel.photo.' + String(id).replace(/^web:/, '')))""", photo_ids))
        check("raced event NOT stored in DB", sql("select count(*) from receivings where no_dokumen='DO-TEST-PN-6'") == "0")
        open_terima(pg)
        save_receiving_ui(pg, "DO-TEST-PN-7", 49000, 57000)
        pg.wait_for_function("document.body.innerText.includes('Penerimaan tersimpan')", timeout=15000)
        ok = wait_for(lambda: sql("select count(*) from receivings where no_dokumen='DO-TEST-PN-7'") == "1", timeout=25000)
        check("new receiving for the same jalur saves after HAPUS (unblocked)", ok)

        print("V. 4.3 persistence: error still shown after app reopen")
        ctx.set_offline(True)
        open_terima(pg)
        save_receiving_ui(pg, "DO-TEST-PN-8", 57000, 65000)
        pg.wait_for_function("document.body.innerText.includes('Penerimaan tersimpan')", timeout=15000)
        check("TEST007 advances the flow chain online (PN-8X 57000->65000)", save_as_test007(b, "DO-TEST-PN-8X", 57000, 65000))
        ctx.set_offline(False)
        pg.reload(); pg.wait_for_selector('[aria-label="PENERIMAAN"]', timeout=15000)
        ok = wait_for(lambda: any(e.get("type") == "receiving" and e.get("recvStatus") == "GAGAL" for e in sheetbox(pg)), timeout=25000)
        check("third raced event marked GAGAL", ok)
        pg.reload(); pg.wait_for_selector('[aria-label="PENERIMAAN"]', timeout=15000)
        open_data(pg)
        check("after reopen: recovery section still shown", "Penerimaan belum terkirim" in body(pg), body(pg)[:400])
        check("after reopen: error message still shown (lastError persisted)", "beda dengan flow akhir sebelumnya" in body(pg))
        pg.screenshot(path=f"{SHOTS}/4-persistence.png", full_page=True)
        pg.get_by_text("HAPUS", exact=True).first.click()
        pg.wait_for_timeout(1500)
        check("cleanup HAPUS leaves empty receiving queue",
              wait_for(lambda: not [e for e in sheetbox(pg) if e.get("type") == "receiving"], timeout=15000))

        print("W. regression: other Data sub-tabs + main tabs render")
        open_subtab(pg, "TERKIRIM")
        check("TERKIRIM sub-tab renders", "TERKIRIM" in body(pg))
        open_subtab(pg, "RIWAYAT")
        check("RIWAYAT sub-tab renders (range chips)", "Hari ini" in body(pg))
        open_subtab(pg, "ANTREAN")
        check("ANTREAN sub-tab renders (hero)", "refueling" in body(pg).lower())
        def marker_visible(text):
            return pg.evaluate("""(t) => {
              const leaf = [...document.querySelectorAll('div')].find(d => d.children.length === 0 && d.textContent.trim() === t);
              if (!leaf) return false;
              let a = leaf;
              while (a) { const r = a.getBoundingClientRect(); if (r.width === 0 && r.height === 0) return false; a = a.parentElement; }
              return true;
            }""", text)
        for label, marker in [("Isi BBM", "KIRIM PENGISIAN"), ("Transfer", "SIMPAN TRANSFER")]:
            pg.get_by_text(label, exact=True).last.click()
            pg.wait_for_timeout(1200)
            check(f"tab {label} renders (marker visible)", marker_visible(marker))
        ctx.close()
        b.close()
    check("no script / console errors", not errs, errs)
finally:
    try:
        paths = sql("select foto_path from receiving_photos where receiving_id in (select id from receivings where no_dokumen like 'DO-TEST-PN-%')").split()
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
