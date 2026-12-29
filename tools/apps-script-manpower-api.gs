/**
 * SETTING MANPOWER — API JSON untuk FuelCenter (tahap 1, read-only)
 * ----------------------------------------------------------------
 * Cara pasang (oleh pemilik spreadsheet):
 * 1. Buka spreadsheet Setting Manpower > Ekstensi > Apps Script.
 * 2. Tambahkan file baru, tempel isi file ini. JANGAN hapus kode lama
 *    (file ini memakai ss_(), getViews_(), viewData_(), readContacts_() dari kode lama).
 *    Kalau doPost sudah ada di kode lama, gabungkan isinya, jangan dobel.
 * 3. Project Settings > Script Properties > tambah:
 *      MANPOWER_SECRET = <secret acak panjang, buat sendiri, jangan kirim di chat>
 * 4. Deploy > New deployment > Web app:
 *      Execute as: Me | Who has access: Anyone
 *    (aman karena setiap permintaan wajib membawa secret yang cocok;
 *     secret hanya disimpan di Script Properties + env server FuelCenter)
 * 5. Beri URL /exec + secret ke pengelola server lewat jalur aman untuk env:
 *      MANPOWER_SCRIPT_URL, MANPOWER_SCRIPT_SECRET
 * Web lama + sheet AKUN tetap jalan selama masa uji. File ini tidak menulis apa pun.
 */

var MANPOWER_ALLOWED_SHEETS = [
  'SHOW AWAL SHIFT', 'SHOW PIKET', 'CLEANLINESS', 'SETTINGAN HD SHIFT 1',
  'LIST PC2000 SHIFT 1&2', 'REFUELING HD SHIFT 2 FX', 'REFUELING E2000 SHIFT 2',
  'SETTINGAN ABNORMAL', 'REFUELING E2000 SHIFT 1'
];

function manpowerJson_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}
function manpowerSecretOk_(given) {
  var want = PropertiesService.getScriptProperties().getProperty('MANPOWER_SECRET') || '';
  given = String(given || '');
  if (!want || want.length < 16 || given.length !== want.length) return false;
  var diff = 0;
  for (var i = 0; i < want.length; i++) diff |= want.charCodeAt(i) ^ given.charCodeAt(i);
  return diff === 0;
}
function manpowerViews_() {
  return getViews_().filter(function (v) {
    return MANPOWER_ALLOWED_SHEETS.indexOf(String(v.sheet || '').trim().toUpperCase()) >= 0;
  }).slice(0, 12);
}
function manpowerScrub_(v) {
  if (typeof v === 'string') return v.replace(/(\+?62[\s.-]?|0)8\d[\d\s.-]{7,}\d/g, '•••');
  if (Array.isArray(v)) return v.map(manpowerScrub_);
  if (v && typeof v === 'object') {
    var o = {};
    for (var k in v) o[k] = manpowerScrub_(v[k]);
    return o;
  }
  return v;
}
function manpowerNorm_(s) {
  return String(s || '').toUpperCase().replace(/[^A-Z0-9]+/g, ' ').trim();
}
function manpowerContact_(name) {
  var q = manpowerNorm_(name);
  if (q.length < 3) return [];
  var qt = q.split(' ');
  return readContacts_().filter(function (c) {
    var n = manpowerNorm_(c.n);
    if (!n || !c.hp) return false;
    if (n === q) return true;
    var nt = n.split(' ');
    return qt.every(function (t) { return nt.indexOf(t) >= 0; }) ||
           nt.every(function (t) { return qt.indexOf(t) >= 0; });
  }).slice(0, 5).map(function (c) { return { n: c.n, p: c.p, hp: c.hp }; });
}

function doPost(e) {
  try {
    var body = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    if (!manpowerSecretOk_(body.secret))
      return manpowerJson_({ ok: false, error: 'unauthorized' });
    if (body.action === 'views') {
      return manpowerJson_({ ok: true, data: manpowerViews_().map(function (v) {
        return { key: v.key, title: v.title };
      }) });
    }
    if (body.action === 'view') {
      var views = manpowerViews_();
      var hit = null;
      for (var i = 0; i < views.length; i++) if (views[i].key === body.key) hit = views[i];
      if (!hit) return manpowerJson_({ ok: false, error: 'Tab tidak ditemukan.' });
      // viewData_ membaca range dari CONFIG DASHBOARD / VIEWS, read-only.
      // Sheet AKUN dan NO HP KARYAWAN tidak pernah dikirim lewat aksi ini.
      return manpowerJson_({ ok: true, data: manpowerScrub_(viewData_(hit.key, false, views)) });
    }
    if (body.action === 'contact') {
      return manpowerJson_({ ok: true, data: manpowerContact_(body.name) });
    }
    return manpowerJson_({ ok: false, error: 'Aksi tidak dikenal.' });
  } catch (err) {
    return manpowerJson_({ ok: false, error: 'Gagal membaca spreadsheet.' });
  }
}
