# FuelCenter — operations cheat sheet

**Public link:** https://fuel.nastrology.my.id (Cloudflare tunnel `fuelcenter`, dedicated; does not share config with `meridian-dash` or `dsh`).

| What | Where |
|---|---|
| API + page | container `fuelcenter-api` (node:22-alpine), 127.0.0.1:3100, code mounted from `api/` |
| Hosting | VPS for now; move to **Vercel** planned by another agent (2026-12-19), database stays Supabase. Keep nightly backup running during transition |
| Database | **Supabase** since 2026-12-19, via `SUPABASE_DATABASE_URL` in `.env` (never print it). Local container `fuelcenter-db` (127.0.0.1:5433) is frozen pre-migration backup only; rollback to it loses writes after the switch |
| Secrets | `.env` (chmod 600): `POSTGRES_PASSWORD`, `JWT_SECRET`; tunnel credentials `~/.cloudflared/e7aec490-….json` |
| Tunnel | user service `cloudflared-fuelcenter` (`systemctl --user status cloudflared-fuelcenter`), config `~/.cloudflared/config-fuelcenter.yml` |
| Original files | `source/` (old Apps Script Index.html, xlsx, Apps Script exports): history only, the page no longer comes from them |
| Main page | `api/public/index.html` (page shell) + `css/main.css`, `css/theme.css`, `js/main.js`, `js/theme.js`, `img/`, `vendor/`: edit these files directly, no build step |
| Menu & look | Sidebar of 19 entries (Dashboard; Input incl. Dashboard Tangki; Laporan Fuel incl. Dashboard Penerimaan; Presisi; Berita Acara; Data & Admin). Pages of one group (Harian, Presisi, Berita Acara, Pengaturan) show as tabs on top of the page (`#ptabs`). Colours and fonts are variables in `css/theme.css` (the phase 2 block at the end wins over the earlier styles; `:root` light, `html[data-theme=dark]` dark; the switch is at the bottom of the sidebar and is kept per browser; login, TV screen, field modes and print always stay light). Berita Acara shows all 16 BA pages as tabs. Menu search (Ctrl+K) also finds the tab pages. |
| Backups | `tools/backup.sh`, **nightly cron 02:15** (`crontab -l`, log `backups/backup.log`) -> `backups/` (chmod 700): `fuelcenter-<date>.sql.gz` (Supabase public schema dump) + `files-<date>.tgz` (`keys/`, `.env`, `data/photos`, `data/app-version.json`); keeps 7 of each. No off-server copy yet. |
| Containers | both have log rotation (json-file, 10 MB x 3) and healthchecks (`pg_isready`; API `GET /health`) — `docker ps` shows `(healthy)` |

## Everyday commands
- Restart API after code changes: `cd ~/fuelcenter && docker compose restart api`
- Web page changes: edit `api/public/index.html`, `api/public/css/*.css` or `api/public/js/*.js` directly. New files in `css/`, `js/` or `img/` are served without a new route; restart the API after changing `server.js`. (`tools/build_web.py` was retired on 14 Dec 2026: the page had been edited directly for a long time, so a rebuild from `source/Index.html` would have dropped later features.)
- Tests: `bash tools/test_all.sh` runs the unit tests (safe). **E2E STOPPED since 2026-12-19**: `bash tools/test_all.sh --e2e` / `npm run test:all` exits immediately; the Python/shell suites seed and clean via local `fuelcenter-db` while the API reads Supabase, so results would be false. Do not point them at production Supabase; resume only with a separate test database.
- Tests (run them one at a time, they share the TEST users): unit `cd api && npm test`; end-to-end `python3 api/test/X_test.py` for X in rpc, presisi, ba, exposure, settings, sync, transfer, public, admin, ftphoto, fmawal, dbview, terima; `bash api/test/{smoke,fuel,receiving,reports,upload}.sh`; page tests `node api/test/{ui_transfer,ui_admin,ui_ftphoto}.mjs` (need `npm i --no-save jsdom`) and `python3 api/test/ui_data.py`, `python3 api/test/ui_terima.py`. Finish with `bash api/test/cleanup.sh`.
  They run against the LIVE database: they create TEST00x users, `TESTJALUR …` jalur, 2029/2030-dated rows and — because Transfer mode only accepts today/yesterday — some rows on real dates for an FT that has no data on those days. `cleanup.sh` deletes only TEST-marked rows and rows created by TEST users (plus their photo files); it never touches real rows. Each suite checks the counts are back to what they were. Never run them against a DB you cannot restore from `backups/`.
- Probe the public link: `tools/probe_public.sh`
- Initial one-time passwords: `initial_passwords.csv` has been deleted; use PENGGUNA > Reset password (or `tools/user_admin.py reset <nrp>`).

## Rules baked in
- Login mode (General / Transfer / Receiving) is chosen per session and can only restrict. `FUELMAN` accounts are always Transfer mode and may only save TRANSFER, FT (flowmeter) and LOKASI; no deletes. Exception: a fuelman ticked in PENGGUNA may log in in Receiving mode to add new receivings (see "Receiving from the field app").
- ADMIN / SCM / GL are shown as ADMIN on the page; only they enter receiving, upload SS6/SAP, edit master/units/BA. STORAGE, PO, STOCK_AWAL and **every delete** are ADMIN/SCM/GL only.
- **VIEWER** accounts (and the system account `APK-SYNC`) are read-only: no input, change, delete or photo upload.
- Failed logins: 5 per account -> 15 min lock; 30 per client address per 10 min -> blocked (HTTP 429, per address only).
  A locked, unknown or inactive account gets the same answer as a wrong password (**401 "invalid credentials"**, no more 429 for a locked account), so nobody can probe which NRPs exist. Unlock: PENGGUNA > Buka kunci, or wait 15 min.
- Sessions: the token carries `tv` = `users.token_version`. Changing the password, an admin reset or deactivation bumps it, which ends every older session. The change-password call returns a new token for the session that made the change (the page stores it, the user stays logged in).
- Request bodies are limited to 200 kB, except the upload routes (SS6/SAP chunks, BA documents, FT photos, bulk fuel save), which get a larger limit only after the token was checked.
- Report date ranges: FT / flow reports max 93 days per request, dashboard max 400 days, years 2020-2100 only (clear 400 message otherwise).
- Uploads add/update rows by key (old months stay), unlike the old "replace the sheet".

## Admin: jalur & tandon (menu Data & Admin > Pengaturan > Jalur & Tandon, admin only)
- **Tandon** = storages with jenis MAINTANK. The admin adds/edits/deactivates them (code, description, capacity, tera code, order). Stock ledger, reports, dashboard and the SAP rekap all follow this list (no fixed FS11-FS15 any more). A new tandon still needs its *Stock awal* and a tera table.
- **Jalur**: code is permanent (data references it); name, default tandon, "used for transfer", "used for bongkar", order and active flag are editable. Forms only accept registered, active jalur of the right kind (editing an old row that already has a now-inactive jalur is still allowed). At least one active jalur of each kind must remain.
- New transfer: choosing a jalur pre-selects that jalur's default tandon in "Dari".
- API: `GET /api/setting`, `POST /api/setting/jalur`, `POST /api/setting/tandon`; page code in `api/public/fc-admin.js`.

## Field app (Fuel SS6) connected to FuelCenter
- Endpoint `POST https://fuel.nastrology.my.id/sync` speaks the app's own protocol (read from its bundle): `config`, `status`, and events `transfer`, `fm` (+ photo), `refuel/pending/terinput/hapus`, `master`. Code: `api/src/sync.js`.
- **Phones need no new APK**: the app has a "Spreadsheet" dialog (URL Web App + Kode rahasia + TES & SIMPAN). Enter the URL and the secret shown in the admin screen (Data & Admin > Pengaturan > Jalur & Tandon > "Aplikasi lapangan"). The secret is `SYNC_KEYS` in `.env`; the old public key `<SHEETS_SCRIPT_KEY>` is refused (`SYNC_ACCEPT_LEGACY=1` would re-enable it, don't).
- Rules (proven on the real SS6 data): shift 1 = 05:00-16:59, shift 2 = 17:00-04:59, times before 05:00 are dated to the previous day (admin can change the hours). Tandon = source (Dari), FT = destination (Ke). Fill number (pengisian) = order of transfers into that FT in the shift.
- The app only lists jalur that are active, for transfer, and have an active default tandon. Its "FM awal" per jalur = last flow akhir stored.
- Bad data is never lost: the event is acknowledged (retrying cannot fix it), kept in `sync_events` with the reason, and listed in the admin card. FM akhir fills the running FT report slot only if its flow akhir is empty (manual entries are never overwritten). Photos: `data/photos/yyyy/mm/<id>.jpg`.
- **Refused (kept as "Bad", not applied):** an **unknown or inactive NRP** (no more attribution to `APK-SYNC`; add/activate the account, then the officer re-enters), and a **phone clock more than `maksMajuJam` hours ahead** of the server (default 24). Older than `maksMundurHari` days (default 30) is accepted with a note. Both are keys of the `APP_CFG` setting (not on the admin card; saving the card keeps them), e.g. `docker exec fuelcenter-db psql -U fuelcenter fuelcenter -c "insert into settings(key,value) values('APP_CFG','{\"maksMajuJam\":12}') on conflict (key) do update set value=settings.value||excluded.value"`.
- Photos are written once and never overwritten by a later event with the same id. The photo of a refused event is kept under `data/photos/rejected/yyyy/mm/` as evidence for the admin.
- Per client address (Cloudflare `cf-connecting-ip`): 30 wrong keys / 10 min, `SYNC_MAX_EVENTS_10M` events per 10 min (default 3000), `SYNC_MAX_PHOTOS_DAY` photos per day (default 6000). Set in `.env` + `docker compose up -d api` if a whole site shares one address and hits the limit.
- Key rotation: put the new key in `SYNC_APP_KEY`/`SYNC_KEYS` and the old one in `SYNC_OLD_KEYS` (comma-separated): phones still carrying it get "Kode aplikasi sudah tidak berlaku. Update aplikasi…" instead of "Kode rahasia salah".
- Not supported on purpose: "Mode Jembatan" (it relays SS6 passwords through the spreadsheet).
- Tests: `python3 api/test/sync_test.py` (63+ checks), `api/test/sync.test.js` (shift rules).

## Transfer input (Mode Transfer = fuelmen): only the jalur is chosen
- After login a Transfer-mode user picks the **FT** once (remembered per NRP, "ganti" link in the header; the FT travels in the session token).
- The form then asks for the **jalur** (and optionally the shift) and the **flow akhir**. The server fills everything else and ignores anything the browser sends for it:
  Dari = the jalur's default tandon, Ke = the FT, Flow awal = admin setting or last flow akhir, date+time = the moment of entry (WITA), shift = automatic from the clock.
- Shift choice: Otomatis (default) / 1 / 2. A manual shift different from the clock is a late entry: it takes the most recent already-started occurrence of that shift and the note "[shift dipilih manual]" is added. The real input time is always stored (`transfers.waktu_input`, shown as JAM).
- **Flow awal** per jalur is set by the admin (JALUR & TANDON screen > edit jalur). It is used when the jalur has no transfer yet, or when the admin sets/changes it after the last recorded flow akhir (meter replaced/reset). Otherwise the next transfer continues from the last flow akhir. Re-saving the form with the same value changes nothing.
- **A jalur with no history must get a flow awal from the admin first**: until then fuelmen get "Flow awal jalur <x> belum diatur admin (menu JALUR & TANDON)" and cannot save on it.
- Meter reset/replaced to the **same** number as the stored flow awal: tick **"Meter direset / diganti (pakai flow awal ini mulai sekarang)"** in the edit-jalur form (sends `fm_awal_reset: true`, re-stamps `jalur.fm_awal_at`). Changing the number alone already takes effect; the box is unticked by default. Note: a second transfer from the same flow awal on the same day/tandon/jalur is refused as a duplicate (unique key tanggal+dari+jalur+flow_awal).
- New Transfer-mode entries are always inserted (never overwrite an existing row through the natural key); a duplicate gets HTTP 409 with a readable message. Only whitelisted fields are taken from the browser (flow akhir, soundings, note).
- **FT report / LOKASI in Transfer mode**: only for the FT picked after login (`/api/auth/ft`), dated **today or yesterday (WITA)**, and only rows the user entered (or rows without owner). The FT photo upload follows the same rules in Transfer mode.
- A jalur without an active default tandon cannot be used by fuelmen (clear message). Until the admin sets them, the seven seeded jalur have none.
- Editing an own transfer only changes flow akhir, sounding and notes. Admins (General mode) keep the full form.
- Tests: `python3 api/test/transfer_test.py` (server rules) and `node api/test/ui_transfer.mjs` (the real page in jsdom against the running server; needs `cd api && npm i --no-save jsdom`).


## Admin menu on the dashboard (admins in General mode)
- Dashboard shows a **MENU ADMIN** card: shortcuts (JALUR & TANDON, PENGGUNA, UPLOAD DATA, MASTER UNIT, STOCK AWAL, DATA UNIT DT) and "perlu perhatian" tiles
  (jalur without tandon, tandon without tera, field-app errors in 7 days, locked accounts, accounts still on the initial password, inactive accounts). Tiles are clickable.
- **PENGGUNA** screen (menu MASTER DATA > PENGGUNA): search/filter, **Reset password** (random 8-char one-time password shown once, user must change it at login),
  **Buka kunci**, **Nonaktifkan/Aktifkan** (cannot deactivate yourself; at least one active ADMIN/SCM/GL stays). Every action is in `audit_log`.
- Files: `api/public/fc-adminmenu.js`, API `api/src/setting.js` (`/api/setting/overview|users*`). Tests: `test/admin_test.py`, `test/ui_admin.mjs`, `test/fc_adminmenu.test.js`.

## Flowmeter photos (web Fuel Truck Report)
- Each pengisian card has **Foto flow awal / Foto flow akhir** (camera on phones). Photos are shrunk in the browser (1280px, JPEG q0.7) and uploaded after Simpan.
- Stored in `data/photos/ft/yyyy/mm/<report-id>-awal|akhir.jpg`, path in `ft_reports.foto_awal/foto_akhir`; API `/api/ft-photo/:id/:slot` (GET with Bearer, POST JSON `{image}`), `/api/ft-photo/status?ids=`.
  Allowed for every role except Receiving mode. Tests: `test/ftphoto_test.py`, `test/ui_ftphoto.mjs`.

## Patched iPhone web app (FM awal + FM akhir, each with photo)
- `python3 tools/patch_fuelweb.py /var/www/fuel-web.backup-20261116-1054 fuel-web-patched` (source = the ORIGINAL bundle; /var/www/fuel-web is already patched)`` rebuilds the patched copy (exact-match patches, fails loudly if the bundle changed).
- Cache busting: BUILD = sha256 of the patched app.js (12 chars). index.html loads `app.js?v=BUILD` / `sw.js?v=BUILD` and carries `<meta name="fc-build">`; the in-app update check reads it and reloads on a new build; the service worker is network-first with a per-build cache.
- Deploy: `sudo bash tools/deploy_fuelweb.sh` (copies the replaced app.js/sw.js/index.html to `/var/www/fuel-web.backup-<time>` first, index.html installed last). Undo: `sudo bash tools/deploy_fuelweb.sh rollback` lists the backups (with their build id), then `… rollback <backup dir>` restores that one or `… rollback original` restores the vendor original.
- The FM tab now asks FM awal + photo and FM akhir + photo and sends two events: `fmawal` and `fm`. Server (`sync.js applyFmAwal/applyFm`) fills the FT report slot
  (flow_awal / flow_akhir, never overwrites typed values) and links photos to foto_awal / foto_akhir. Old app versions keep working (they only send `fm`).
- Verified: server logic by `test/fmawal_test.py`; the patched bundle boots to the login screen in headless Chrome. The FM tab itself was NOT driven on a phone - test one FM entry on a real iPhone after deploy.
-- tera_points fix 2026-11-16: 177.5 cm of 2505/2506/2514/2519/2522/2527 was 19210804 (typo in tera.xlsx), set to 19211

## Login with the SS6 password (same NRP + password as the field app)
- **Only `FUELMAN` accounts** use the SS6 fallback (owner decision 2026-11-20); ADMIN/SCM/GL/VIEWER always use their FuelCenter password. After an **admin password reset** the account is `ss6_blocked`: the SS6 password no longer works until the user has set a new FuelCenter password (that clears the block).
- `/api/auth/login`: FuelCenter password first; if it does not match and the NRP is numeric (and the rule above allows it), the server asks SS6
  (`$SS6_URL/api/home/login`, default `https://api.ppa-bib.net/refueling-api`, form-encoded `nrp,password,ft=$SS6_LOGIN_FT` default FT2505).
  SS6 accepts -> login, and the password is stored (bcrypt) so it still works when SS6 is down; `audit_log.data = {"via":"SS6"}`.
- The NRP must exist and be active in FuelCenter (role comes from FuelCenter). Lockout counts SS6 failures too. Turn off: `SS6_AUTH=0` in `.env` + restart.
- If a user changes the password in SS6, the new one works at the next login (old cached one also keeps working until changed). Code: `api/src/ss6auth.js`, test `test/ss6auth.test.js`.
- Field app (patched web v9.6): "Tangki yang ditera" is always the FT chosen at login (TANDON/FT switch removed).

## Patched Android APK (Fuel SS6 v9.4 -> v9.4.1)
- `bash tools/build_fuelapk.sh source/fuel-v9.4.apk` -> `dist/fuel-v9.4.1-fuelcenter.apk` (tools/patch_fuelapk.py patches the plain-JS bundle: FM awal+akhir with photos, tera tank = login FT, version 9.4.1).
- Signed with OUR key `keys/fuel-fuelcenter.jks` (+ `.pass`). The original "FUEL" key is not on the server, so phones must UNINSTALL the old app first (send the queue first!). Back up `keys/` - every later update must use the same key.
- Download link (unguessable name): https://dl.nastrology.my.id/fuel-web/fuel-v9.4.1-ecg4b2zk0eq.apk  (remove: `sudo rm /var/www/fuel-web/fuel-v9.4.1-*.apk`).
- Not run on a device/emulator (no Android SDK here): only bundle syntax + apksigner verify were checked.

## Field apps: sync target automatic, SPREADSHEET menu hidden
- APK + web app always use `https://fuel.nastrology.my.id/sync` with `SYNC_APP_KEY` from `.env` (also listed in `SYNC_KEYS`); the value saved on the phone is overridden at every start, the SPREADSHEET button is removed.
- Rotate the embedded key: new value in `SYNC_APP_KEY` and in `SYNC_KEYS` -> `docker compose up -d api` -> rebuild + deploy both apps (`tools/patch_fuelweb.py` + `deploy_fuelweb.sh`, `tools/build_fuelapk.sh`). The admin key (first in SYNC_KEYS) is separate. `.env` backups: `keys/env.bak-*`.

## DATABASE screen (admin, General mode)
- Menu MASTER DATA > DATABASE (also on the dashboard admin card): every table, row counts, 100 rows/page, search, click column to sort, "Unduh CSV" (max 50,000 rows).
- Read-only transaction + 20 s timeout; `password_hash` is never sent. API `/api/dbview/tables`, `/api/dbview/table/:name?q=&sort=&dir=&offset=&limit=&format=csv` (src/dbview.js). Tests: `test/dbview_test.py`, `test/ui_admin.mjs` part D.

## Spreadsheet-style data viewer: https://fuel.nastrology.my.id/data
- Separate, light page (no FuelCenter app load): login with an ADMIN/SCM/GL account, one tab per table at the bottom (like sheets),
  rows load while scrolling (200 at a time), filter box under every column header, search box for the whole table, click header to sort,
  columns can be resized/moved, cells can be copied, "Unduh CSV" exports what is filtered. Read-only; password_hash never shown.
- Files: `api/public/db.html`, `api/public/vendor/tabulator.min.js` + `tabulator_simple.min.css` (Tabulator 6.3.1, MIT). API = `/api/dbview` (+ `f.<column>=` filters).
- Test: `python3 api/test/ui_data.py` (real Chrome via Playwright).


## APK update check (from v9.4.2)
- The APK reads `https://fuel.nastrology.my.id/app/version.json` 8 s after start and when it returns to the foreground (max every 6 h).
  If the version there is higher, it shows "Update aplikasi tersedia" -> UPDATE opens the download; Android asks to install (same key = in-place update, data kept).
  Android does not allow silent installs outside Play Store/MDM; the user must tap Install (and allow "install unknown apps" for the browser once).
- New release: change the patches if needed, then `VER=9.4.3 NOTES="apa yang berubah" bash tools/build_fuelapk.sh` (builds, signs, publishes, writes `data/app-version.json`). **VER is required** (2-4 numbers, parts after the first < 100) and must be higher than the released one.
  Build only: `NOPUBLISH=1 OUT=/path/x.apk VER=… bash tools/build_fuelapk.sh` (no copy to the download folder, no version.json; OUT defaults to `dist/`).
- versionCode = a·1 000 000 + b·10 000 + c·100 + d (9.4.3 -> 9040300), always above the vendor's 94, so Android accepts it as an update.
- Withdraw a release: edit/delete `data/app-version.json`.

## Receiving from the field app (/terima)
- There is ONE receiving input: the main page's PENERIMAAN form (`recvForm` in the built `index.html`, hooks in `api/public/fc-recv.js`). The field app's **PENERIMAAN** button (APK 9.4.3 / web app, unchanged) still opens **https://fuel.nastrology.my.id/terima**; that URL is now only a redirect page (`api/public/terima.html`) to `/?terima=1`: the login screen then offers Receiving mode only and a successful login lands directly on the receiving page (a ticked fuelman also gets the form opened at once). An account that may not enter receivings is told why and sent back to the login.
  A ticked fuelman sees only the receiving page (phone layout of Transfer mode, no sidebar): new-receiving form + "Penerimaan saya" (own entries of today/yesterday, no edit/delete), date limited to today/yesterday, last jalur/tandon remembered, an unsent form kept on the phone (survives a dropped connection or expired session), data-unit editing replaced by "hubungi admin". Password change and logout are the main page's.
- **Who may input receiving:** ADMIN/SCM/GL (General or Receiving mode, full rights as before) **plus FUELMAN accounts the admin ticks** in MASTER DATA > PENGGUNA, column *Penerimaan* (filter "Boleh penerimaan").
  Column `users.boleh_terima` (migration `db/011_boleh_terima.sql`). Only ADMIN/SCM/GL in General mode can tick (`POST /api/setting/users/terima {nrp, boleh}`, rpc `apiUserTerima`); every change -> `audit_log` aksi `izin_terima` / `cabut_izin_terima`. ADMIN/SCM/GL need no tick; VIEWER cannot be ticked.
- A ticked fuelman asking for Receiving mode gets a Receiving session; otherwise fuelmen stay Transfer. The flag is re-read on every request: **un-ticking takes effect immediately** (the open session falls back to Transfer and cannot save). Unticked fuelmen see "Akun Anda belum diizinkan input penerimaan. Minta admin mencentang di menu PENGGUNA."
- A ticked fuelman may only **create** receivings (same route as the web form, `POST /api/fuel/PENERIMAAN`): no edit (no `id`, an existing no dokumen is refused instead of updating), no delete, no PO / storage / stock / jalur edits, one record per save. DATA UNIT is the exception: a ticked field receiver may add/edit transport trucks from the receiving form and the Unit page,
  date today or yesterday (WITA), no dokumen + active maintank tandon + bongkar jalur required. The server also enforces what the web form only checks in the browser: flow awal must continue from the last flow akhir on the jalur unless a revision reason + an active GL are given (`flow_prev` set by the server),
  and a red analysis (deviation actual or DO > 0.3%, or blend >= B90) needs an approving GL from `/api/gl`. `?cek=1` = dry run (validates + computes, stores nothing, lists what is still needed in `perlu`).
- The page shows the server's computed result (tera volume, qty flow, deviations, blend) after Cek/Simpan and the list "penerimaan saya hari ini". Input is kept as a draft in localStorage per NRP (survives reload / closing / no signal); a lost answer after a successful save is detected via the list.
- Receivings have no photo columns, so the page has no photos.
- Tests: `python3 api/test/terima_test.py` (permissions, toggle + audit, field rules, /terima redirect), `python3 api/test/ui_terima.py` (real Chrome, 375px: redirect, login, landing on the form, draft, offline, save) (real Chrome at 375px; screenshots in `dist/terima-screens/`).

## Jalur active/inactive: one source of truth
`jalur.aktif / transfer / bongkar` (JALUR & TANDON screen, `api/src/setting.js`) decide everywhere: `resolveJalur` (web transfer/receiving save, ticked fuelman, sync events), `/api/fuel/init` (forms), transfer-prep, the field app's `config` action (only active + transfer + active maintank tandon), and the page's lists (`applyJalur` + `FCjalur*` in `fc-admin.js`: forms offer only active jalur of the right kind and never preselect a stale remembered one; an old row keeps its own jalur, marked "(nonaktif)"; dashboard/jalur report show an inactive jalur only when it has data). `/api/fuel/jalur-last` still answers for inactive jalur (history needed to edit old rows), now with an `aktif` flag, and `null` for unregistered names. Test: `python3 api/test/jalur_parity_test.py` (toggles TESTJALUR 90 through every state and checks every endpoint/form, restores everything).

## Vercel (option, next to the VPS)
The same code also runs on Vercel; nothing changes for the VPS (no Supabase Storage variables = photos stay on disk).
- Vercel project: Root Directory `api`, Framework "Other", no build command. `api/vercel.json` sends every path to one function (`api/api/index.js`, the Express app), region `sin1` (Singapore, next to the Supabase database), max 300 s per request.
- Environment variables (values only in the Vercel dashboard, never in git):
  `DATABASE_URL` (Supabase **transaction** pooler, port 6543, user `fuelcenter_app.<ref>`, `?sslmode=no-verify`), `PG_POOL_MAX=2`, `JWT_SECRET`, `SYNC_KEYS` (+ `SYNC_OLD_KEYS` if used), `REVIEW_KEY`, `SHEETS_SCRIPT_URL`/`SHEETS_SCRIPT_KEY` (if used), `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, optional `FILE_BUCKET` (default `fuelcenter`).
- Files: with `SUPABASE_URL` + `SUPABASE_SERVICE_ROLE_KEY` set, photos go to the **private** Storage bucket `fuelcenter` (made 19 Dec 2026) under `photos/<same path as in the database>`, and `app-version.json` + `apk/<name>` sit at the bucket root (`api/src/filestore.js`). Copy the VPS photos once: `SUPABASE_URL=… SUPABASE_KEY_FILE=keys/supabase-service.key bash tools/copy_photos_supabase.sh` (never overwrites).
- Limits: Vercel takes at most 4.5 MB per request and per response. Page photos are shrunk in the browser; SS6/SAP upload now sends 1000 rows per chunk. A BA document over ~3 MB would not fit.
- `/rpc` self-calls: on Vercel the first call opens a private listener on 127.0.0.1 inside the function (`selfBase()` in `rpc.js`). Client address = Vercel's `x-real-ip` (`util.js`). Login/sync rate limits are kept in memory per function instance, so they are looser than on the single VPS process.
- Field app (APK / iPhone web app) talks to `https://fuel.nastrology.my.id`: it reaches Vercel only after that domain is pointed at Vercel (Cloudflare DNS record, "DNS only"). Test on the `*.vercel.app` address first.
- APK releases for Vercel: build on the VPS (the source APK and signing key are only there) with `NOPUBLISH=1 OUT=dist/x.apk VER=… bash tools/build_fuelapk.sh`, then `SUPABASE_URL=… SUPABASE_KEY_FILE=keys/supabase-service.key VER=… NOTES="…" bash tools/publish_apk_supabase.sh dist/x.apk`. Phones download via `https://<host>/app/download/<name>` (a 10-minute Supabase link).
