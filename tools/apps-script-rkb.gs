/**
 * RKB FUEL — kunci Apps Script (aktivasi oleh pemilik script: Ocep/nanas).
 *
 * Keadaan sekarang (2026-12-30): server FuelCenter sudah mengirim field "secret"
 * di setiap POST RKB (rows + email) dan URL+secret hanya ada di .env server.
 * Script LAMA mengabaikan field itu, jadi RKB tetap jalan. Kunci baru benar-benar
 * aktif setelah langkah di bawah selesai. Link lama yang pernah tertulis di kode
 * harus dianggap bocor: ganti dengan deployment BARU, lalu arsipkan deployment lama.
 *
 * LANGKAH AKTIVASI (pemilik script, jangan kirim secret/link lewat chat):
 * 1. Buka proyek Apps Script RKB yang sekarang. Di awal doPost(e), tambahkan cek:
 *      var body = JSON.parse(e.postData.contents || '{}');
 *      if (!rkbSecretOk_(body.secret)) {
 *        return ContentService.createTextOutput(JSON.stringify({ok:false,error:'unauthorized'}))
 *          .setMimeType(ContentService.MimeType.JSON);
 *      }
 *    (sesuaikan nama variabel body dengan kode yang ada; jangan parse dua kali bila sudah ada)
 * 2. Tempel fungsi rkbSecretOk_ di bawah ke proyek yang sama.
 * 3. Project Settings > Script Properties: tambah RKB_SECRET = secret yang sama
 *    dengan RKB_SCRIPT_SECRET di .env server FuelCenter. Ambil nilainya langsung
 *    di terminal VPS (bukan chat), atau buat secret baru >= 32 karakter dan
 *    masukkan nilai yang sama ke server lewat langkah 5.
 * 4. Deploy > New deployment > Web app (Execute as: Me, Access: Anyone),
 *    salin URL /exec yang BARU. Arsipkan deployment lama (link lama mati).
 * 5. Di VPS jalankan:  bash ~/fuelcenter/isi-env-rkb.sh
 *    Tempel URL baru + secret saat diminta (input tersembunyi, tidak tampil).
 *    Script itu memperbarui .env, restart api, dan cek health.
 * 6. Uji: simpan RKB APPROVED baru dari web (baris masuk spreadsheet) dan
 *    kirim satu email RKB. Bila gagal, cek RKB_SECRET di Script Properties
 *    sama persis dengan .env server, lalu ulangi langkah 5.
 */

function rkbSecretOk_(given) {
  var want = PropertiesService.getScriptProperties().getProperty('RKB_SECRET') || '';
  given = String(given || '');
  if (!want || want.length < 16 || given.length !== want.length) return false;
  var diff = 0;
  for (var i = 0; i < want.length; i++) diff |= given.charCodeAt(i) ^ want.charCodeAt(i);
  return diff === 0;
}
