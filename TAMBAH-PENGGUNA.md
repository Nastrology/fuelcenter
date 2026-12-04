# Tambah Pengguna di Menu PENGGUNA

Tanggal: 2026-12-05 06:01–06:15 WITA
Perintah user: "untuk web https://fuel.nastrology.my.id/ menu pengguna tambah form untuk input pengguna baru"
Status: **SELESAI.** Deploy sudah jalan di aplikasi utama. fuel-web tidak disentuh.

## 1. Yang diubah

| File | Perubahan |
|---|---|
| `api/src/setting.js:230` | Endpoint baru `POST /api/setting/users/create` (middleware `...admin` yang sama: ADMIN/SCM/GL + Mode General). Validasi NRP/nama/role/mode/`boleh_terima`, cek duplikat NRP, `mayManage`, transaksi + `pg_advisory_xact_lock(hashtext('setting_users'))`, password awal acak, audit `tambah_pengguna`. Mengembalikan `{ nrp, nama, password }`. |
| `api/src/rpc.js:152` | Helper baru `apiUserCreate([t, rec])` → `POST /api/setting/users/create`, pola yang sama dengan `apiUserReset`. |
| `api/public/fc-adminmenu.js:67` | Tombol `+ Tambah Pengguna` (`#usAdd`) di toolbar layar PENGGUNA, di atas tabel. |
| `api/public/fc-adminmenu.js:107-140` | `userForm()`: modal `TAMBAH PENGGUNA` dengan field NRP, Nama, Jabatan, Role (dropdown, default FUELMAN), Mode (dropdown, default GENERAL), checkbox `Boleh input penerimaan` (`#uTerima`). Role bukan FUELMAN → checkbox dicentang-ulang (dikosongkan) + dinonaktifkan + catatan penjelasan. Sukses → modal `PASSWORD AWAL` (gaya yang sama dengan reset password) + daftar pengguna dimuat ulang. Gagal → pesan server lewat `fail()`. |
| `api/test/usercreate_test.py` (baru) | 29 cek E2E endpoint + RPC (lihat §3). |
| `api/test/ui_usercreate.py` (baru) | 13 cek browser asli Playwright (lihat §3). |

## 2. Aturan pembuatan akun (disalin dari kode yang sudah ada)

- NRP wajib diisi (setelah trim); duplikat → `"NRP sudah dipakai."`; NRP sistem `APK-SYNC` juga ditolak dengan pesan yang sama.
- Nama wajib diisi. Role harus salah satu dari ADMIN, SCM, GL, FUELMAN, VIEWER (huruf kecil diterima, disimpan huruf besar). Mode harus GENERAL, TRANSFER, atau RECEIVING.
- `boleh_terima=true` hanya untuk FUELMAN. ADMIN/SCM/GL → `"Akun ADMIN/SCM/GL selalu boleh input penerimaan, tidak perlu dicentang."` (pesan yang sama dengan `/users/terima`). VIEWER → `"Akun VIEWER hanya bisa melihat data; izin penerimaan hanya untuk akun FUELMAN."`
- `mayManage`: hanya ADMIN yang boleh membuat akun ADMIN/SCM/GL → 403 `"Hanya akun ADMIN yang bisa mengubah akun ADMIN/SCM/GL."` (pesan dan fungsi yang sama dengan reset/aktif/mode).
- Akun baru: `aktif=true`, `failed_logins=0`, `locked_until=NULL`, password awal acak `crypto.randomBytes(6).toString("base64url")` + `bcrypt.hash(pw, 10)` (sama dengan reset), `wajib_ganti_password=true`.
- Audit: `INSERT INTO audit_log (user_id, aksi='tambah_pengguna', tabel='users', record_id=nrp, data={by, role, mode, boleh_terima})`.
- Layar PENGGUNA sudah ADMIN-only (`pgUsers()` menolak non-ADMIN), jadi form ini otomatis ADMIN-only. Aturan role/mode untuk pengguna yang sudah ada tidak diubah.

## 3. Tes

Semua suite dijalankan setelah deploy (API sudah restart):

| Suite | Hasil |
|---|---|
| `api/test/usercreate_test.py` (baru) | **ALL PASSED** — 29 cek: buat FUELMAN berhasil + password sekali tampil, tersimpan benar (aktif, wajib ganti password, `boleh_terima`, jabatan), login dengan password awal berhasil, baris audit `tambah_pengguna`, endpoint REST langsung, NRP duplikat/kosong, nama kosong, role/mode tidak valid, `APK-SYNC` ditolak, normalisasi huruf kecil, SCM/GL tidak bisa membuat ADMIN/SCM/GL, SCM bisa membuat FUELMAN/VIEWER, fuelman tidak bisa membuat siapa pun, admin mode TRANSFER tidak bisa, `boleh_terima` ditolak untuk ADMIN/GL/VIEWER, file `fc-adminmenu.js` yang disajikan memuat tombol + form + `apiUserCreate`, cleanup mengembalikan jumlah user. |
| `api/test/ui_usercreate.py` (baru, Playwright + Chrome sistem, viewport desktop 1280×800) | **ALL PASSED** — 13 cek: login admin → PENGGUNA memuat (cari, 5 segmen filter, tabel, tanpa JS error), tombol ada, form terbuka dengan semua field, default Role FUELMAN / Mode GENERAL, Role GL → checkbox nonaktif + catatan, kembali ke FUELMAN → aktif lagi, submit → modal PASSWORD AWAL tampil, user baru muncul di tabel, tersimpan benar di DB, tanpa JS error sepanjang alur. Screenshot: `api/dist/usercreate-screens/{1-users,2-form,3-created}.png`. |
| `npm test` | **110/110 lolos** (termasuk `fc_adminmenu.test.js`). |
| `api/test/settings_test.py` | **ALL PASSED** (tidak dilonggarkan). |
| `api/test/usermode_test.py` | **ALL PASSED** (tidak dilonggarkan). |

Catatan jujur soal dua kegagalan pertama saat menulis tes (keduanya bug tes, bukan bug produk, dan sudah diperbaiki sebelum laporan ini):

- `cleanup.sh` hanya menghapus `nrp LIKE 'TEST00%'`. Tes pertama memakai `TEST010` untuk akun VIEWER buatan SCM — NRP itu tidak cocok pola (`TEST01…`), jadi tersisa 1 user setelah cleanup. Dihapus manual lewat SQL (audit dulu, baru user), lalu tes diubah memakai `TEST000`. Jumlah user kembali ke baseline 145.
- `psql -Atc` menampilkan boolean sebagai `true`/`false`, bukan `t`/`f`, dan flag `wajib_ganti_password` di respons login ada di level atas, bukan di dalam `user`. Ekspektasi tes diperbaiki. Mode sesi FUELMAN yang login tampil `TRANSFER` (bukan `GENERAL` yang tersimpan) — itu perilaku `effectiveMode` yang sudah ada (FUELMAN dipaksa TRANSFER kecuali RECEIVING + `boleh_terima`), bukan akibat perubahan ini.

## 4. Verifikasi live

- API restart: `docker compose restart api` → `fuelcenter-api Up (healthy)`, `/health` → `{"ok": true}`. File `fc-adminmenu.js` yang disajikan memuat `"Tambah Pengguna"`.
- REST live: admin sementara `TEST001` login → `POST /api/setting/users/create` NRP `TEST998` → 200, password awal dikembalikan (8 karakter), `GET /api/setting/users` memuat `TEST998` (FUELMAN, GENERAL, aktif, `boleh_terima=true`, `initial_pw=true`). Akun uji lalu dihapus (audit dulu, baru user). Sisa user TEST: 0.
- UI live: `ui_usercreate.py` di atas berjalan melawan API live + browser Chrome asli (lihat §3).

## 5. Pengaman dan kebersihan

- Backup DB sebelum perubahan: `backups/pre-tambah-pengguna-20261205.sql.gz` (4,0 MB, `gzip -t` lolos).
- Backup file yang diedit: `backups/setting.js.pre-tambah-pengguna-20261205`, `backups/rpc.js.pre-tambah-pengguna-20261205`, `backups/fc-adminmenu.js.pre-tambah-pengguna-20261205`.
- Rollback bila perlu: kembalikan ketiga file dari backup + `docker compose restart api` (tidak ada perubahan skema DB, jadi restore DB tidak diperlukan).
- Jumlah user akhir: 145 (baseline), 0 user TEST tersisa. Tidak ada password asli yang ditulis ke log, file, atau laporan ini — password awal hanya tampil sekali di modal UI, seperti reset password.
- Satu insiden kecil saat patch: `apiUserCreate` sempat terduplikasi di `rpc.js` (patch dijalankan dua kali karena assert pertama gagal). Duplikat langsung dihapus dan diverifikasi tinggal 1 baris (`rpc.js:152`), `node --check` lolos.

## 6. Yang sengaja tidak diubah / batasan

- Tidak ada perubahan skema DB (kolom sudah lengkap: `boleh_terima` dan `token_version` sudah ada di tabel live).
- Tidak ada perubahan pada aturan role/mode pengguna lama, dan tidak ada perubahan pada fuel-web.
- Form tidak meminta password dari admin — password awal selalu acak dari server, sama seperti reset password. Pengguna baru wajib menggantinya saat login pertama.
- Tidak ada tombol hapus pengguna (di luar perintah). Menonaktifkan akun tetap lewat tombol `Nonaktifkan` yang sudah ada.
