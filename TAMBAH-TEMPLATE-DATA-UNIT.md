# Kartu Upload DATA UNIT di Menu UPLOAD DATA BASE

Tanggal: 2026-12-05 06:39–07:05 WITA
Perintah user: "bantu buatkan form templatenya di menu upload database"
Status: **SELESAI.** Deploy sudah jalan di aplikasi utama. fuel-web tidak disentuh.

## 1. Yang diubah

Hanya `api/public/index.html` (tidak ada perubahan backend — endpoint truk sudah ada).

| Lokasi | Perubahan |
|---|---|
| `UPIC` | Ikon truk untuk kartu baru (`UNT`, glyph yang sama dengan PENERIMAAN). |
| `UPF` (entri baru `UNT`) | Kartu `DATA UNIT`, `FT ↔ No Polisi (mapping truk)`, kolom template: `NO_LAMBUNG, UNIT, NO_POLISI, T2_DEPAN, T2_BELAKANG, KEPEKAAN_DEPAN, KEPEKAAN_BELAKANG, TGL_KALIBRASI, MASA_VALID`. `build()`: `NO_POLISI→NOPOL`, `KEPEKAAN_DEPAN→KEP_DEPAN`, `KEPEKAAN_BELAKANG→KEP_BELAKANG`, `FT→UNIT` (header `UNIT` diubah `fuNormKey` jadi `FT`), tanggal dikonversi `fuDateKey` (serial Excel / teks), baris tanpa `NO_LAMBUNG`/`NO_POLISI` dibuang. |
| `UPF.UNT.validate()` | Blokir upload (gaya `badD`): baris tanpa `NO_LAMBUNG`/`NO_POLISI`; T2/kepekaan kosong → "wajib diisi (dari surat tera)"; T2/kepekaan bukan angka; tanggal tidak `yyyy-mm-dd`. Semua pesan menyebut nomor baris Excel. |
| `UPF.UNT.save()` | Simpan per baris lewat `run('apiUnitSave', …)` (endpoint `/api/units` yang sudah ada), lanjut walau ada baris gagal, kumpulkan error per baris, laporkan "✔ N data tersimpan" + error baris (maks 5). "Coba lagi" aman karena upsert per `NO_POLISI`. |
| `bindFuelUpload()` `read()` | Cek tanggal `badD` hanya untuk kartu yang punya kolom `TANGGAL` (sebelumnya kartu tanpa tanggal selalu terblokir); tambah hook `d.validate()` dan tampilkan pesannya; tombol nonaktif bila validasi gagal. |
| `bindFuelUpload()` `btn.onclick` | Hook `d.save(rows, progressCb)`; default tetap `apiFuelSave` per chunk 150. |
| `upIsNum()` (baru) | Cek angka gaya Indonesia (pemisah ribuan `.`, desimal `,`) untuk validasi cepat; server tetap otoritas. |
| `api/test/ui_dataunit.py` (baru) | Tes browser asli Playwright, 11 cek (lihat §3). |

## 2. Aturan yang dipakai (disalin dari kode yang sudah ada)

- Template diunduh lewat `upTemplate(d)` yang sudah ada: sheet data berisi 9 header + sheet `PETUNJUK`.
- Simpan lewat `apiUnitSave` → `POST /api/units` (sudah ada): `TRANSFER` mode → 403, `FUELMAN` → 403, non-STAFF → 403; `NO_POLISI` sama = di-update (bukan dobel); `T2_DEPAN/T2_BELAKANG/KEPEKAAN_DEPAN/KEPEKAAN_BELAKANG` wajib; tanggal divalidasi server; audit `transport_trucks`.
- Menu UPLOAD DATA BASE hanya tampil untuk role ADMIN (SCM/GL dipetakan ke ADMIN di `pageRole`); FUELMAN/VIEWER tidak melihat tombolnya. Server tetap menolak simpan dari FUELMAN/TRANSFER dengan 403.
- Kartu lima yang lama tidak diubah perilakunya: `badD` tetap berlaku untuk semuanya (kelimanya punya kolom `TANGGAL`), `d.validate`/`d.save` hanya ada di `UNT`, `apiFuelSave` tetap default.

## 3. Tes

| Suite | Hasil |
|---|---|
| `api/test/ui_dataunit.py` (baru) | **ALL PASSED, 11 cek** — kartu tampil bersama 5 kartu lama; template berisi 9 header + sheet PETUNJUK; file tanpa `NO_POLISI` diblokir client-side; file 2 baris valid + 1 baris ditolak server (`T2 "1.234.567"` lolos cek client tapi ditolak `toNum` server) menyimpan 2 truk + melaporkan "Baris 4: Angka tidak valid"; tanggal serial Excel terkonversi; tidak ada JS error. Screenshot di `api/dist/dataunit-screens/`. |
| `npm test` | **110/110** |
| `settings_test.py` | **ALL PASSED** (truk kembali 30) |
| `usermode_test.py` | **ALL PASSED** |
| `usercreate_test.py` | **ALL PASSED** |

Catatan tes: baris "invalid" di tes sengaja dibuat lolos validasi client tapi gagal di server, supaya jalur error per-baris ikut teruji. `cleanup.sh` sudah menghapus truk tes (`nopol LIKE 'TS1234%'`); tes juga menghapusnya eksplisit.

## 4. Verifikasi live

- API restart sehat (`fuelcenter-api` healthy, `/health` → `{"ok": true}`).
- `curl` fresh ke https://fuel.nastrology.my.id/ menyajikan `index.html` baru (794.280 byte, berisi `DATA UNIT`).
- Truk kembali 30, tidak ada user TEST tersisa.

## 5. Backup

- DB: `backups/fuelcenter-2026-12-05.sql.gz` (4,0 MB, `gzip -t` lolos) + `backups/files-2026-12-05.tgz`.
- File: `api/public/index.html.pre-dataunit-20261205`.

## 6. Catatan jujur

- Satu bug ketemu saat tes (bukan bug produk lama): saat upload sebagian berhasil, pesan "✔ N data tersimpan" tidak tampil karena cabang error menutupi cabang sukses. Diperbaiki: jumlah tersimpan selalu tampil, lalu error per baris di bawahnya.
- Per-baris `apiUnitSave` melakukan POST + GET daftar penuh setiap baris (bawaan helper yang sudah ada). File kecil (puluhan baris) tidak terasa; file ratusan baris akan lambat. Kalau nanti file besar jadi umum, solusinya endpoint batch `/api/units/batch` di backend — belum dibuat karena di luar perintah.
- Satu console error 404 di browser tes adalah `favicon.ico` (sudah ada sebelum perubahan ini, juga diabaikan tes `ui_usercreate.py`).
- Tidak diubah: lima kartu upload lama, aturan validasi API unit, skema DB, fuel-web.
