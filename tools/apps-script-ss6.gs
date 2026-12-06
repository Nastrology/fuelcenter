/**
 * FUEL v8.1 — Apps Script untuk spreadsheet SS6   (SCRIPT_VERSION 21)
 *
 * CARA UPDATE (URL tetap sama):
 *   Ekstensi > Apps Script > hapus isi Code.gs lama, tempel file ini > Simpan
 *   Deploy > Manage deployments > ikon pensil > Version: "New version" > Deploy
 *   (Saat diminta, izinkan akses Google Drive — untuk menyimpan foto FM akhir.)
 *
 * SETUP SEKALI (alir tahan BBM, v21):
 *   Ekstensi > Apps Script > Project Settings (ikon roda gigi) > Script Properties > Add script property:
 *   REVIEW_KEY = kunci yang sama dengan REVIEW_KEY di file .env server FuelCenter
 *   (Tanpa kunci ini, kabar balik ke server dilewati; sheet dan pengiriman ke SS6 tetap jalan.)
 *
 * Sheet dibuat otomatis bila belum ada:
 *   REFUELING      semua input refueling + GPS + status server (diperbarui otomatis)
 *   PENDING 5 JAM  refueling belum masuk server >= 5 jam
 *   TERINPUT       refueling dari PENDING yang akhirnya masuk server
 *   TRANSFER       input transfer (FM & tera, selisih, toleransi)
 *   FM AKHIR FT    flowmeter akhir FT + foto (foto di folder Drive "FUEL - Foto FM Akhir")
 *   SETTING JALUR  (diisi ADMIN) Jalur | Tandon Aktif | Flowmeter Awal | Aktif
 *   TERA           (sudah ada) tabel kalibrasi: baris = tangki (FT / tandon), kolom = dip (cm), isi = liter
 *   TABEL TERA     (opsional, format lama) Tandon | Tera (cm) | Volume (L)
 *   SETTING        (diisi ADMIN) Toleransi Selisih (%) dan Satuan Tera
 *   MASTER         daftar unit / lokasi / FT dari server (otomatis, untuk HP yang tidak bisa ke server)
 *   BATCH INPUT    (diisi ADMIN) input refueling massal; dikirim ke server internal lewat halaman
 *                  'Uploader Batch' (file .html) di komputer admin yang tersambung jaringan internal
 *   INPUT TAHAN    input BBM yang ditahan server FuelCenter (event reviewBbm dari /sync) — direview admin,
 *                  lalu dikirim ke server SS6 lewat menu FUEL > Kirim yang dicentang (INPUT TAHAN);
 *                  tanggal lampau otomatis lewat PORTAL (NRP/HM tidak tercatat di portal)
 *   LIST           daftar pilihan (dropdown) untuk BATCH INPUT, otomatis dari MASTER
 *   RIWAYAT REFUELING  isi Tanggal/Shift/FT di atas -> data server ditarik otomatis (oleh Uploader admin / HP jembatan)
 *   HM TERAKHIR    HM terakhir per unit dari server (otomatis) — dipakai isi HM otomatis di BATCH INPUT
 */
var SCRIPT_VERSION = 21;
// Kode site di kolom Site sheet MASTER untuk unit SS6 (cek nilainya dulu). Kosong = semua unit dari MASTER.
var UNIT_SITE = '';
var SECRET = 'SS6-FUEL-RESYNC'; // harus sama dengan "Kode rahasia" di aplikasi

var SH = {
  RF: 'REFUELING', PEND: 'PENDING 5 JAM', DONE: 'TERINPUT', TF: 'TRANSFER', FM: 'FM AKHIR FT',
  BATCH: 'BATCH INPUT', PORT: 'INPUT PORTAL', RB: 'INPUT TAHAN', LIST: 'LIST', RIW: 'RIWAYAT REFUELING', HMT: 'HM TERAKHIR', JALUR: 'SETTING JALUR', TERA: 'TABEL TERA', TERAW: 'TERA', SET: 'SETTING', MASTER: 'MASTER', DB: 'database'
};
var HEAD = {};
HEAD[SH.RF] = ['ID', 'Waktu Isi (HP)', 'Site', 'Jaringan', 'NRP', 'Nama Fuelman', 'Fuel Truck', 'Unit (CN)', 'Lokasi', 'HM',
  'Volume (L)', 'Status Server', 'Keterangan', 'Cara', 'Waktu Terinput', 'Latitude', 'Longitude', 'Akurasi GPS (m)',
  'Umur GPS (dtk)', 'Peta', 'Device', 'Login', 'Versi App', 'Diperbarui', 'Klaim Jembatan'];
HEAD[SH.PEND] = ['ID', 'Waktu Isi (HP)', 'Site', 'Jaringan', 'NRP', 'Nama Fuelman', 'Fuel Truck', 'Unit (CN)', 'Lokasi',
  'HM', 'Volume (L)', 'Status', 'Keterangan', 'Jumlah Percobaan', 'Terakhir Dicoba', 'Masuk Sheet', 'Versi App'];
HEAD[SH.DONE] = ['ID', 'Waktu Isi (HP)', 'Site', 'Jaringan', 'NRP', 'Nama Fuelman', 'Fuel Truck', 'Unit (CN)', 'Lokasi',
  'HM', 'Volume (L)', 'Waktu Terinput', 'Cara', 'Keterangan', 'Jumlah Percobaan', 'Lama Tertunda (jam)', 'Masuk Sheet PENDING'];
HEAD[SH.TF] = ['ID', 'Waktu (HP)', 'Site', 'NRP', 'Nama', 'Fuel Truck', 'Jalur', 'Tandon', 'FM Awal', 'FM Akhir',
  'Volume FM (L)', 'Tera Awal', 'Tera Akhir', 'Tera Awal (L)', 'Tera Akhir (L)', 'Volume Tera (L)', 'Selisih (L)',
  'Selisih (%)', 'Status', 'Latitude', 'Longitude', 'Akurasi (m)', 'Peta', 'Device', 'Masuk Sheet', 'Tangki Tera'];
HEAD[SH.FM] = ['ID', 'Waktu (HP)', 'Site', 'NRP', 'Nama', 'Fuel Truck', 'FM Akhir', 'Foto', 'Preview', 'Keterangan',
  'Latitude', 'Longitude', 'Akurasi (m)', 'Peta', 'Device', 'Masuk Sheet'];
HEAD[SH.JALUR] = ['Jalur', 'Tandon Aktif', 'Flowmeter Awal', 'Aktif (YA/TIDAK)', 'Diperbarui', 'Oleh', 'Tangki Tera (kode di sheet TERA)'];
HEAD[SH.TERA] = ['Tandon', 'Tera (cm)', 'Volume (L)'];
HEAD[SH.SET] = ['Parameter', 'Nilai'];
HEAD[SH.MASTER] = ['Site', 'Jenis', 'Kode', 'Diperbarui'];
var LOCK_HEAD = 'Cek Lock 5 Jam';
var BT_INFO = ['HM Terakhir', 'Qty Terakhir (L)', 'Shift Terakhir', 'NRP Penginput Terakhir', 'Waktu Terakhir'];
var BTI = 16; // kolom P: awal kolom info otomatis (P-T)
HEAD[SH.BATCH] = ['KIRIM', 'NRP', 'Fuel Truck', 'Unit (CN)', LOCK_HEAD, 'Lokasi', 'HM', 'Volume (L)', 'Shift', 'Keterangan', 'Status', 'Pesan Server',
  'Waktu Terinput', 'Diproses Oleh', 'ID'].concat(BT_INFO);
HEAD[SH.LIST] = ['Unit', 'Lokasi', 'Fuel Truck'];
HEAD[SH.PORT] = ['KIRIM', 'Cara', 'Tanggal', 'Shift', 'NRP', 'Nama Fuelman', 'Fuel Truck', 'Unit (CN)', 'Lokasi', 'HM', 'Volume (L)', 'Status', 'Pesan', 'Waktu Kirim'];
HEAD[SH.RB] = HEAD[SH.PORT].concat(['ID Event', 'Tipe', 'Waktu Isi (HP)', 'Device', 'Latitude', 'Longitude', 'Akurasi (m)']);
var PT = {KIRIM: 1, CARA: 2, TGL: 3, SHIFT: 4, NRP: 5, NAMA: 6, FT: 7, UNIT: 8, LOK: 9, HM: 10, VOL: 11, STATUS: 12, PESAN: 13, WAKTU: 14};
/** Kolom sheet INPUT TAHAN: 14 kolom pertama sama dengan INPUT PORTAL (PT), ditambah 7 kolom jejak. */
var RB = {KIRIM: 1, CARA: 2, TGL: 3, SHIFT: 4, NRP: 5, NAMA: 6, FT: 7, UNIT: 8, LOK: 9, HM: 10, VOL: 11, STATUS: 12, PESAN: 13, WAKTU: 14,
  IDEV: 15, TIPE: 16, WAKTUISI: 17, DEVICE: 18, LAT: 19, LON: 20, AKURASI: 21};
HEAD[SH.HMT] = ['Unit', 'HM', 'Waktu', 'Fuel Truck', 'Sumber', 'Diperbarui', 'Qty Terakhir (L)', 'Shift Terakhir', 'NRP Penginput'];
var BT = {KIRIM: 1, NRP: 2, FT: 3, CN: 4, LOCK: 5, LOK: 6, HM: 7, VOL: 8, SHIFT: 9, KET: 10, STATUS: 11, PESAN: 12, WAKTU: 13, OLEH: 14, ID: 15};

// Data TERTAHAN (unit double / jeda 5 jam): kolom Klaim Jembatan berisi 'HOLD|<ms boleh dicoba lagi>'
var LOCK_RE = /jam|menit|dobel|double|ganda|kembar|duplikat|duplicate|sudah (di)?(isi|input|refuel)|belum (bisa|boleh|waktu)|lock|kunci|tunggu|interval|terlalu (cepat|dekat)/i;
function holdMark(r) { return r.status === 'TERTAHAN' && r.tahanSampai ? 'HOLD|' + r.tahanSampai : ''; }

// kolom REFUELING (1-based)
var RF = {ID: 1, WAKTU: 2, SITE: 3, NRP: 5, FT: 7, CN: 8, LOK: 9, HM: 10, VOL: 11, STATUS: 12, KET: 13, CARA: 14,
  TERINPUT: 15, DEVICE: 21, UPD: 24, KLAIM: 25};

// ======================= ENTRY =======================
function doPost(e) {
  var body;
  try { body = JSON.parse((e && e.postData && e.postData.contents) || '{}'); } catch (err) { return out({ok: false, error: 'Format salah'}); }
  if (body.key !== SECRET) return out({ok: false, error: 'Kode rahasia salah'});
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  // Panggilan baca-saja TIDAK mengantre kunci (penting saat banyak HP cek status bersamaan)
  try {
    if (body.action === 'status') return out({ok: true, statuses: fastStatuses(body.ids || [])});
    if (body.action === 'histPending') return out({ok: true, req: histPending(ss)});
    if (body.action === 'loginPoll') return out(loginPoll(body));
    if (body.action === 'config') return out(configPayload(ss, body.ft));
  } catch (err) {
    return out({ok: false, error: String(err)});
  }
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(50000)) return out({ok: false, error: 'Spreadsheet sibuk, dicoba lagi otomatis'});
  try {
    if (body.action === 'relayPull') return out(relayPull(ss, body));
    if (body.action === 'loginReq') return out(loginReq(body));
    if (body.action === 'batchPreview') return out({ok: true, rows: batchPreview(ss), version: SCRIPT_VERSION});
    if (body.action === 'batchClaim') return out({ok: true, rows: batchPull(ss, {device: body.device || 'ADMIN-PC'}), version: SCRIPT_VERSION});
    var ok = [];
    var evs = body.events || [];
    // 1) semua event refueling ditulis sekaligus (1x baca kolom ID, 1x tulis baris baru)
    var rf = evs.filter(function (ev) { return ev.type === 'refuel'; });
    if (rf.length) {
      try {
        upsertRefuelBatch(ss, rf.map(function (ev) { return ev.record || {}; }));
        rf.forEach(function (ev) { ok.push(ev.eid); });
      } catch (err) { console.error('refuel batch: ' + err + ' ' + (err.stack || '')); }
    }
    // 2) event lain berurutan
    evs.forEach(function (ev) {
      if (ev.type === 'refuel') return;
      try {
        handle(ss, ev);
        ok.push(ev.eid);
      } catch (err) {
        console.error(ev.eid + ': ' + err + ' ' + (err.stack || ''));
      }
    });
    var res = {ok: true, done: ok, title: ss.getName(), version: SCRIPT_VERSION};
    if (body.ask && body.ask.length) res.statuses = statuses(ss, body.ask);
    return out(res);
  } catch (err) {
    return out({ok: false, error: String(err)});
  } finally {
    lock.releaseLock();
  }
}

function doGet(e) {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  if (e && e.parameter && e.parameter.action === 'setup') {
    Object.keys(HEAD).forEach(function (n) { sheet(ss, n); });
    return out({ok: true, info: 'Semua sheet siap'});
  }
  return out({ok: true, title: ss.getName(), version: SCRIPT_VERSION, info: 'FUEL resync aktif'});
}

/** Jalankan sekali dari editor (pilih fungsi "setup" lalu Run) untuk membuat semua sheet & izin Drive. */
function setup() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  Object.keys(HEAD).forEach(function (n) { sheet(ss, n); });
  photoFolder();
}

function handle(ss, ev) {
  var r = ev.record || {};
  switch (ev.type) {
    case 'refuel': return upsertRefuel(ss, r);
    case 'pending': return onPending(ss, r);
    case 'terinput': return onDone(ss, r, null);
    case 'hapus': return onDelete(ss, r);
    case 'transfer': return onTransfer(ss, r);
    case 'fm': return onFm(ss, r, ev.photoB64);
  case 'reviewBbm': return onReviewBbm(ss, r);
    case 'master': return onMaster(ss, r);
    case 'relayDone': return onRelayDone(ss, r);
    case 'batchDone': return onBatchDone(ss, r);
    case 'batchRelease': return batchRelease(ss, r);
    case 'histData': return onHistData(ss, r);
    case 'hmData': return onHmData(ss, r.rows || [], r.sumber || 'Server');
    case 'loginDone': return CacheService.getScriptCache().put('loginres:' + r.reqId, JSON.stringify(r), 300);
  }
}

// ======================= REFUELING =======================
function refuelRow(r) {
  var peta = r.lat !== '' && r.lat !== undefined && r.lat !== null ? mapLink(r.lat, r.lon) : '';
  return [r.id, r.waktuIsi, r.site, r.jaringan, r.nrp, r.nama, r.ft, r.cn, r.lokasi, r.hm, r.volume, r.status,
    r.keterangan, r.cara, r.terinput, r.lat, r.lon, r.akurasi, r.umurGps, peta, r.device, r.login, r.appVersion, now(), holdMark(r)];
}
/** Tulis banyak refueling sekaligus: 1x baca kolom ID & status, baris baru ditulis dalam 1 operasi. */
function upsertRefuelBatch(ss, list) {
  var sh = sheet(ss, SH.RF);
  ensureStatusColors(sh, HEAD[SH.RF].length);
  var last = sh.getLastRow();
  var idx = {}, cur = {};
  if (last > 1) {
    var v = sh.getRange(2, 1, last - 1, RF.STATUS).getValues();
    for (var i = 0; i < v.length; i++) { idx[String(v[i][0])] = i + 2; cur[String(v[i][0])] = v[i][RF.STATUS - 1]; }
  }
  var appendOrder = [], appendMap = {};
  list.forEach(function (r) {
    var id = String(r.id);
    var row = refuelRow(r);
    if (idx[id]) {
      if (cur[id] === 'TERINPUT' && r.status !== 'TERINPUT') return; // jangan turunkan status
      if (r.status === 'BELUM TERKIRIM') row[RF.KLAIM - 1] = sh.getRange(idx[id], RF.KLAIM).getValue();
      sh.getRange(idx[id], 1, 1, row.length).setValues([row]);
      cur[id] = r.status;
    } else if (appendMap[id]) {
      if (appendMap[id][RF.STATUS - 1] === 'TERINPUT' && r.status !== 'TERINPUT') return;
      appendMap[id] = row;
    } else {
      appendMap[id] = row;
      appendOrder.push(id);
    }
  });
  if (appendOrder.length) {
    var rows = appendOrder.map(function (id) { return appendMap[id]; });
    sh.getRange(last + 1, 1, rows.length, rows[0].length).setValues(rows);
  }
  relayQueueUpdateMany(list);
  CacheService.getScriptCache().remove('cfg');
}
/** Warna baris otomatis dari kolom Status (L) — dipasang sekali, tidak per baris. */
function ensureStatusColors(sh, width) {
  var props = PropertiesService.getScriptProperties();
  var key = 'cf_' + sh.getName();
  if (props.getProperty(key)) return;
  var range = sh.getRange(2, 1, Math.max(sh.getMaxRows() - 1, 1), width);
  var mk = function (val, color) {
    return SpreadsheetApp.newConditionalFormatRule().whenFormulaSatisfied('=$L2="' + val + '"').setBackground(color).setRanges([range]).build();
  };
  var rules = sh.getConditionalFormatRules().concat([mk('TERINPUT', '#E2F2E8'), mk('DITOLAK SERVER', '#FBE3E1'), mk('TERTAHAN', '#FFE0B2'), mk('DIHAPUS DI HP', '#E6E6E6'), mk('BELUM TERKIRIM', '#FFF3CC')]);
  sh.setConditionalFormatRules(rules);
  props.setProperty(key, '1');
}

function upsertRefuel(ss, r) {
  var sh = sheet(ss, SH.RF);
  var at = findRow(sh, r.id);
  var peta = r.lat !== '' && r.lat !== undefined ? mapLink(r.lat, r.lon) : '';
  var row = [r.id, r.waktuIsi, r.site, r.jaringan, r.nrp, r.nama, r.ft, r.cn, r.lokasi, r.hm, r.volume, r.status,
    r.keterangan, r.cara, r.terinput, r.lat, r.lon, r.akurasi, r.umurGps, peta, r.device, r.login, r.appVersion, now(), holdMark(r)];
  if (at) {
    var cur = sh.getRange(at, RF.STATUS).getValue();
    if (cur === 'TERINPUT' && r.status !== 'TERINPUT') { sh.getRange(at, RF.UPD).setValue(now()); return; }
    row[RF.KLAIM - 1] = r.status === 'BELUM TERKIRIM' ? sh.getRange(at, RF.KLAIM).getValue() : holdMark(r);
    sh.getRange(at, 1, 1, row.length).setValues([row]);
  } else {
    sh.appendRow(row);
    at = sh.getLastRow();
  }
  colorRow(sh, at, row.length, r.status);
  CacheService.getScriptCache().remove('cfg');
  relayQueueUpdate(r);
}

// ----- Antrean cepat jembatan (memori cache) — tanpa membaca seluruh sheet -----
function relayQueueGet() {
  return JSON.parse(CacheService.getScriptCache().get('relayq') || '{}');
}
function relayQueuePut(q) {
  CacheService.getScriptCache().put('relayq', JSON.stringify(q), 21600);
}
function relayQueueUpdateMany(list) {
  var q = relayQueueGet(), changed = false;
  list.forEach(function (r) {
    if (r.status === 'BELUM TERKIRIM' && r.relayNow) {
      if (!q[r.id]) {
        q[r.id] = {id: String(r.id), nrp: r.nrp, ft: r.ft, cn: r.cn, lokasi: r.lokasi, hm: r.hm, volume: r.volume, device: r.device,
          waktuIsiIso: toDate(r.waktuIsi) ? toDate(r.waktuIsi).toISOString() : new Date().toISOString(), klaim: 0};
        changed = true;
      }
    } else if (q[r.id]) {
      delete q[r.id];
      changed = true;
    }
  });
  if (changed) relayQueuePut(q);
}
function relayQueueUpdate(r) {
  var q = relayQueueGet();
  if (r.status === 'BELUM TERKIRIM' && r.relayNow) {
    if (!q[r.id]) q[r.id] = {id: String(r.id), nrp: r.nrp, ft: r.ft, cn: r.cn, lokasi: r.lokasi, hm: r.hm, volume: r.volume,
      device: r.device, waktuIsiIso: toDate(r.waktuIsi) ? toDate(r.waktuIsi).toISOString() : new Date().toISOString(), klaim: 0};
  } else if (q[r.id]) {
    delete q[r.id];
  } else return;
  relayQueuePut(q);
}
// Status cepat untuk HP fuelman: dari memori dulu, sheet hanya bila perlu
function fastStatuses(ids) {
  var c = CacheService.getScriptCache(), res = {}, miss = [];
  ids.forEach(function (id) {
    var v = c.get('st:' + id);
    if (v) res[id] = JSON.parse(v); else miss.push(id);
  });
  return res;
}

function setRefuelStatus(ss, id, status, ket, cara) {
  if (status === 'TERINPUT') CacheService.getScriptCache().put('st:' + id, JSON.stringify({status: 'TERINPUT', keterangan: ket || '', cara: cara || ''}), 21600);
  var q = relayQueueGet();
  if (q[id]) { delete q[id]; relayQueuePut(q); }
  var sh = sheet(ss, SH.RF);
  var at = findRow(sh, id);
  if (!at) return null;
  sh.getRange(at, RF.STATUS, 1, 4).setValues([[status, ket || '', cara || '', status === 'TERINPUT' ? now() : '']]);
  sh.getRange(at, RF.UPD).setValue(now());
  sh.getRange(at, RF.KLAIM).setValue('');
  colorRow(sh, at, HEAD[SH.RF].length, status);
  return sh.getRange(at, 1, 1, HEAD[SH.RF].length).getValues()[0];
}

function statuses(ss, ids) {
  var sh = sheet(ss, SH.RF);
  var n = sh.getLastRow() - 1;
  var res = {};
  if (n < 1) return res;
  var want = {};
  ids.forEach(function (i) { want[String(i)] = 1; });
  var v = sh.getRange(2, 1, n, RF.TERINPUT).getValues();
  for (var i = 0; i < v.length; i++) {
    var id = String(v[i][0]);
    if (want[id] && v[i][RF.STATUS - 1] === 'TERINPUT') res[id] = {status: 'TERINPUT', keterangan: v[i][RF.KET - 1], cara: v[i][RF.CARA - 1]};
  }
  return res;
}

// ----- PENDING 5 JAM / TERINPUT -----
function onPending(ss, r) {
  var pend = sheet(ss, SH.PEND), done = sheet(ss, SH.DONE);
  if (findRow(done, r.id)) return;
  var at = findRow(pend, r.id);
  if (at) {
    pend.getRange(at, 12, 1, 4).setValues([[r.status, r.keterangan, r.percobaan, r.terakhirDicoba]]);
    colorRow(pend, at, HEAD[SH.PEND].length, r.status);
  } else {
    pend.appendRow([r.id, r.waktuIsi, r.site, r.jaringan, r.nrp, r.nama, r.ft, r.cn, r.lokasi, r.hm, r.volume,
      r.status, r.keterangan, r.percobaan, r.terakhirDicoba, now(), r.appVersion]);
    colorRow(pend, pend.getLastRow(), HEAD[SH.PEND].length, r.status);
  }
}

function onDone(ss, r) {
  var pend = sheet(ss, SH.PEND), done = sheet(ss, SH.DONE);
  var at = findRow(pend, r.id);
  var masuk = '';
  if (at) {
    masuk = pend.getRange(at, 16).getDisplayValue();
    pend.deleteRow(at);
  } else {
    return; // hanya data yang pernah PENDING yang dipindah ke TERINPUT
  }
  if (findRow(done, r.id)) return;
  var jam = '';
  try { jam = Math.round((parseTime(r.terinput) - parseTime(r.waktuIsi)) / 360000) / 10; } catch (e) {}
  done.appendRow([r.id, r.waktuIsi, r.site, r.jaringan, r.nrp, r.nama, r.ft, r.cn, r.lokasi, r.hm, r.volume,
    r.terinput, r.cara, r.keterangan, r.percobaan, jam, masuk]);
}

function onDelete(ss, r) {
  var pend = sheet(ss, SH.PEND);
  var at = findRow(pend, r.id);
  if (at) {
    pend.getRange(at, 12, 1, 2).setValues([['DIHAPUS DI HP', 'Dihapus operator ' + now()]]);
    colorRow(pend, at, HEAD[SH.PEND].length, 'DIHAPUS DI HP');
  }
  setRefuelStatus(ss, r.id, 'DIHAPUS DI HP', 'Dihapus operator', '');
}

// ----- Mode Jembatan -----
// ----- Login lewat jembatan: password HANYA di memori cache (maks 5 menit), tidak pernah ditulis ke sheet -----
function loginReq(b) {
  var c = CacheService.getScriptCache();
  c.put('login:' + b.reqId, JSON.stringify({reqId: b.reqId, nrp: b.nrp, password: b.password, ft: b.ft, device: b.device}), 300);
  var q = JSON.parse(c.get('loginq') || '[]');
  q.push(b.reqId);
  c.put('loginq', JSON.stringify(q.slice(-50)), 300);
  return {ok: true};
}
function loginPoll(b) {
  var c = CacheService.getScriptCache();
  var r = c.get('loginres:' + b.reqId);
  if (!r) return {ok: true, done: false, waiting: !!c.get('login:' + b.reqId)};
  c.remove('loginres:' + b.reqId);
  return {ok: true, done: true, result: JSON.parse(r)};
}
function takeLogins() {
  var c = CacheService.getScriptCache();
  var q = JSON.parse(c.get('loginq') || '[]');
  var out_ = [];
  q.forEach(function (id) {
    var v = c.get('login:' + id);
    if (v) { out_.push(JSON.parse(v)); c.remove('login:' + id); }
  });
  c.remove('loginq');
  return out_;
}

function relayPull(ss, body) {
  var logins = takeLogins();
  var nowMs = Date.now(), max = body.max || 10, recs = [];
  var q = relayQueueGet(), changed = false;
  Object.keys(q).forEach(function (id) {
    var r = q[id];
    if (recs.length >= max || String(r.device) === String(body.device) || r.klaim > nowMs) return;
    r.klaim = nowMs + 3 * 60000;
    changed = true;
    recs.push(r);
  });
  if (changed) relayQueuePut(q);
  // Pemeriksaan sheet penuh (data lama / dari HP WiFi) paling sering tiap 60 dtk
  var c = CacheService.getScriptCache();
  if (recs.length < max && !c.get('relayscan')) {
    c.put('relayscan', '1', 60);
    var more = relayPullRecords(ss, {device: body.device, minAgeMin: body.minAgeMin, max: max - recs.length}).records || [];
    var seen = {};
    recs.forEach(function (r) { seen[r.id] = 1; });
    more.forEach(function (r) { if (!seen[r.id]) recs.push(r); });
  }
  var hist = null;
  try { hist = histPending(ss); } catch (e) { console.error('histPending: ' + e); } // riwayat gagal tidak boleh menghentikan jembatan
  if (hist) { // Apps Script menarik sendiri (API + jam input dari portal); bila gagal, serahkan ke Uploader / HP jembatan
    try { riwayatFulfill_(ss, hist); hist = null; } catch (e) { console.error('riwayatFulfill: ' + e); }
  }
  return {ok: true, records: recs, logins: logins, hist: hist};
}
function relayPullRecords(ss, body) {
  var sh = sheet(ss, SH.RF);
  var n = sh.getLastRow() - 1;
  if (n < 1) return {ok: true, records: []};
  var v = sh.getRange(2, 1, n, HEAD[SH.RF].length).getValues();
  var nowMs = Date.now(), minAge = (body.minAgeMin || 5) * 60000, max = body.max || 10, out_ = [];
  for (var i = v.length - 1; i >= 0 && out_.length < max; i--) {
    var row = v[i];
    var stt = row[RF.STATUS - 1];
    if (stt !== 'BELUM TERKIRIM' && stt !== 'TERTAHAN') continue;
    // TERTAHAN: hanya diambil jembatan setelah waktu boleh-coba-lagi lewat (HP pemilik juga mencoba sendiri bila aplikasinya terbuka)
    if (String(row[RF.DEVICE - 1]) === String(body.device) && stt !== 'TERTAHAN') continue;
    var t = toDate(row[RF.WAKTU - 1]);
    if (!t || nowMs - t.getTime() < minAge) continue;
    var kl = String(row[RF.KLAIM - 1] || '');
    if (stt === 'TERTAHAN') {
      if (Number(kl.split('|')[1]) > nowMs) continue; // HOLD|<ms> belum waktunya, atau klaim jembatan masih berlaku
    } else if (kl && Number(kl.split('|')[1]) > nowMs) continue;
    sh.getRange(i + 2, RF.KLAIM).setValue(body.device + '|' + (nowMs + 5 * 60000));
    out_.push({id: String(row[0]), nrp: row[RF.NRP - 1], ft: row[RF.FT - 1], cn: row[RF.CN - 1], lokasi: row[RF.LOK - 1],
      hm: row[RF.HM - 1], volume: row[RF.VOL - 1], waktuIsiIso: t.toISOString()});
  }
  return {ok: true, records: out_};
}

function onRelayDone(ss, r) {
  if (r.result === 'sent' || r.result === 'found') {
    var row = setRefuelStatus(ss, r.id, 'TERINPUT', r.message || '', 'Mode Jembatan (' + r.device + ')');
    if (row) onDone(ss, {id: r.id, waktuIsi: disp(row[1]), site: row[2], jaringan: row[3], nrp: row[4], nama: row[5], ft: row[6],
      cn: row[7], lokasi: row[8], hm: row[9], volume: row[10], terinput: now(), cara: 'Mode Jembatan', keterangan: r.message || '', percobaan: ''});
  } else if (r.result === 'rejected' && LOCK_RE.test(String(r.message || ''))) {
    // unit masih terkunci (double / 5 jam): jangan ditolak permanen — tahan, jembatan mencoba lagi nanti
    var hs = sheet(ss, SH.RF), hat = findRow(hs, r.id);
    setRefuelStatus(ss, r.id, 'TERTAHAN', 'Tertahan: ' + (r.message || '') + ' · dicoba lagi otomatis', 'Mode Jembatan');
    if (hat) hs.getRange(hat, RF.KLAIM).setValue('HOLD|' + (Date.now() + 10 * 60000));
  } else if (r.result === 'rejected') {
    setRefuelStatus(ss, r.id, 'DITOLAK SERVER', r.message || '', 'Mode Jembatan');
  } else {
    var sh = sheet(ss, SH.RF), at = findRow(sh, r.id);
    if (at) sh.getRange(at, RF.KLAIM).setValue('');
    var q = relayQueueGet();
    if (q[r.id]) { q[r.id].klaim = 0; relayQueuePut(q); }
  }
}

// ======================= TRANSFER =======================
function onTransfer(ss, r) {
  var sh = sheet(ss, SH.TF);
  if (findRow(sh, r.id)) return;
  var cfg = readConfig(ss);
  var tk = String(r.tangkiTera || r.tandon).trim();
  var wide = teraWideRow(ss, tk);
  var table = cfg.tera[tk.toUpperCase()];
  var awL = wide ? wideInterp(wide, Number(r.teraAwal)) : table ? interp(table, Number(r.teraAwal)) : null;
  var akL = wide ? wideInterp(wide, Number(r.teraAkhir)) : table ? interp(table, Number(r.teraAkhir)) : null;
  if (awL === null) awL = r.teraAwalL === '' ? null : Number(r.teraAwalL);
  if (akL === null) akL = r.teraAkhirL === '' ? null : Number(r.teraAkhirL);
  var volTera = awL !== null && akL !== null ? Math.abs(akL - awL) : null;
  var volFm = Number(r.fmAkhir) - Number(r.fmAwal);
  var sel = volTera !== null ? volFm - volTera : null;
  var pct = sel !== null && volTera ? sel / volTera * 100 : null;
  var status = volTera === null ? 'TABEL TERA BELUM ADA' : Math.abs(pct) <= cfg.toleransi ? 'OK' : 'DI LUAR TOLERANSI';
  sh.appendRow([r.id, r.waktu, r.site, r.nrp, r.nama, r.ft, r.jalur, r.tandon, r.fmAwal, r.fmAkhir, volFm, r.teraAwal, r.teraAkhir,
    round(awL), round(akL), round(volTera), round(sel), pct === null ? '' : Math.round(pct * 100) / 100, status,
    r.lat, r.lon, r.akurasi, r.lat !== '' ? mapLink(r.lat, r.lon) : '', r.device, now(), tk]);
  if (sh.getRange(1, 26).getValue() === '') sh.getRange(1, 26).setValue('Tangki Tera');
  var bg = status === 'OK' ? '#E2F2E8' : status === 'DI LUAR TOLERANSI' ? '#FBE3E1' : '#FFF3CC';
  sh.getRange(sh.getLastRow(), 19).setBackground(bg);
  // FM awal jalur berikutnya = FM akhir transfer ini (hanya bila lebih besar; admin tetap bisa mengubah manual)
  var js = sheet(ss, SH.JALUR);
  var n = js.getLastRow() - 1;
  if (n > 0) {
    var v = js.getRange(2, 1, n, 3).getValues();
    for (var i = 0; i < v.length; i++) {
      if (String(v[i][0]).trim() === String(r.jalur).trim()) {
        if (Number(r.fmAkhir) > Number(v[i][2] || 0)) {
          js.getRange(i + 2, 3).setValue(Number(r.fmAkhir));
          js.getRange(i + 2, 5, 1, 2).setValues([[now(), 'Transfer ' + r.id + ' (' + r.ft + ')']]);
        }
        break;
      }
    }
  }
  CacheService.getScriptCache().remove('cfg');
}

// ======================= FM AKHIR FT =======================
function onFm(ss, r, b64) {
  var sh = sheet(ss, SH.FM);
  if (findRow(sh, r.id)) return;
  var link = '', preview = '';
  if (b64) {
    var name = 'FM_' + r.ft + '_' + String(r.waktu).replace(/[: ]/g, '-') + '_' + r.id + '.jpg';
    var file = photoFolder().createFile(Utilities.newBlob(Utilities.base64Decode(b64), 'image/jpeg', name));
    try { file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW); } catch (e) {}
    link = '=HYPERLINK("' + file.getUrl() + '","Lihat foto")';
    preview = '=IMAGE("https://drive.google.com/thumbnail?id=' + file.getId() + '&sz=w320")';
  }
  sh.appendRow([r.id, r.waktu, r.site, r.nrp, r.nama, r.ft, r.fmAkhir, link, preview, r.keterangan,
    r.lat, r.lon, r.akurasi, r.lat !== '' ? mapLink(r.lat, r.lon) : '', r.device, now()]);
  if (preview) sh.setRowHeight(sh.getLastRow(), 120);
}

function photoFolder() {
  var props = PropertiesService.getScriptProperties();
  var id = props.getProperty('PHOTO_FOLDER');
  if (id) { try { return DriveApp.getFolderById(id); } catch (e) {} }
  var f = DriveApp.createFolder('FUEL - Foto FM Akhir');
  props.setProperty('PHOTO_FOLDER', f.getId());
  return f;
}

// ======================= MASTER =======================
function onMaster(ss, r) {
  if (!r.items || !r.items.length) return;
  var sh = sheet(ss, SH.MASTER);
  var n = sh.getLastRow() - 1;
  var keep = n > 0 ? sh.getRange(2, 1, n, 4).getValues().filter(function (x) {
    return !(String(x[0]) === String(r.site) && String(x[1]) === String(r.jenis));
  }) : [];
  var t = now();
  r.items.forEach(function (k) { keep.push([r.site, r.jenis, k, t]); });
  if (n > 0) sh.getRange(2, 1, n, 4).clearContent();
  if (keep.length) sh.getRange(2, 1, keep.length, 4).setValues(keep);
  CacheService.getScriptCache().remove('cfg');
  refreshList(ss, keep);
}

// ======================= BATCH INPUT (admin) =======================
function setupBatchSheet(ss, sh) {
  try { sh.getRange(2, BT.KIRIM, 999, 1).insertCheckboxes(); } catch (e) {}
  var list = sheet(ss, SH.LIST);
  var dd = function (col) {
    return SpreadsheetApp.newDataValidation().requireValueInRange(listRange_(list, col), true).setAllowInvalid(true).build();
  };
  try {
    sh.getRange(2, BT.CN, 999, 1).setDataValidation(dd(1));
    sh.getRange(2, BT.LOK, 999, 1).setDataValidation(dd(2));
    sh.getRange(2, BT.FT, 999, 1).setDataValidation(dd(3));
  } catch (e) {}
  try { sh.getRange(2, BT.SHIFT, 999, 1).setDataValidation(SpreadsheetApp.newDataValidation().requireValueInList(['1', '2'], true).setAllowInvalid(true).build()); } catch (e) {}
  sh.getRange(1, BT.KIRIM).setNote('Centang bila baris sudah benar, lalu tekan KIRIM di halaman Uploader Batch (komputer admin di jaringan internal).\n' +
    'Catatan: server mencatat waktu transaksi = waktu upload. Tulis tanggal/shift asli di kolom Keterangan.');
  sh.getRange(1, BT.STATUS, 1, 5).setBackground('#555555');
}
function refreshList(ss, masterRows) {
  var list = sheet(ss, SH.LIST);
  var cols = {unit: [], location: [], ft: []}, seen = {};
  masterRows.forEach(function (x) {
    if (UNIT_SITE && String(x[0]) !== UNIT_SITE) return;
    var j = String(x[1]), k = String(x[2]).trim();
    if (!cols[j] || seen[j + '|' + k]) return;
    seen[j + '|' + k] = 1;
    cols[j].push(k);
  });
  var n = Math.max(cols.unit.length, cols.location.length, cols.ft.length);
  if (list.getLastRow() > 1) list.getRange(2, 1, list.getLastRow() - 1, 3).clearContent();
  if (!n) return;
  var rows = [];
  for (var i = 0; i < n; i++) rows.push([cols.unit[i] || '', cols.location[i] || '', cols.ft[i] || '']);
  list.getRange(2, 1, n, 3).setValues(rows);
}

var UNIT_PICK_MAX = 100;
/** Seluruh kolom daftar (tanpa batas baris), mulai baris 2. */
function listRange_(list, col) {
  var L = String.fromCharCode(64 + col);
  return list.getRange(L + '2:' + L);
}
function unitValidation_(list) {
  return SpreadsheetApp.newDataValidation().requireValueInRange(listRange_(list, 1), true).setAllowInvalid(true).build();
}
function unitKey_(s) { return String(s === null || s === undefined ? '' : s).toUpperCase().replace(/[^A-Z0-9]/g, ''); }
/** Cari unit yang MENGANDUNG teks yang diketik (dropdown Sheets hanya cocok di awal kata).
 *  1 unit cocok -> otomatis diisi. Banyak -> dropdown sel dibatasi ke unit yang cocok. Hasil true = hentikan proses lanjutan. */
function unitSearch_(ss, cell) {
  var list = ss.getSheetByName(SH.LIST);
  if (!list || list.getLastRow() < 2) return false;
  var cur = cell.getValue(), raw = String(cur === null || cur === undefined ? '' : cur).trim();
  var seen = {}, all = [];
  list.getRange(2, 1, list.getLastRow() - 1, 1).getValues().forEach(function (x) {
    var u = String(x[0]).trim();
    if (u && !seen[u.toUpperCase()]) { seen[u.toUpperCase()] = 1; all.push(u); }
  });
  var full = unitValidation_(list);
  if (!raw) { cell.setDataValidation(full); return false; }
  var up = raw.toUpperCase();
  for (var i = 0; i < all.length; i++) if (all[i].toUpperCase() === up) {
    cell.setDataValidation(full);
    if (all[i] !== String(cur)) cell.setValue(all[i]);
    return false;
  }
  var al = aliasOf_(raw); // nama gaya SS6/database (mis. ELF-1310) -> nama di dropdown server (BS-1310)
  if (al && all.indexOf(al) > -1) { cell.setDataValidation(full); cell.setValue(al); return false; }
  var key = unitKey_(raw);
  var hits = key ? all.filter(function (u) { return unitKey_(u).indexOf(key) > -1; }) : [];
  if (hits.length === 0) { cell.setDataValidation(full); return false; }
  if (hits.length === 1) { cell.setDataValidation(full); cell.setValue(hits[0]); return false; }
  cell.setBackground('#FFF3CC');
  if (hits.length > UNIT_PICK_MAX) {
    cell.setDataValidation(full);
    ss.toast(hits.length + ' unit cocok dengan "' + raw + '" — ketik lebih spesifik', 'Cari unit', 6);
    return true;
  }
  cell.setDataValidation(SpreadsheetApp.newDataValidation().requireValueInList(hits, true).setAllowInvalid(true).build());
  cell.setNote(hits.length + ' unit cocok dengan "' + raw + '":\n' + hits.join('\n'));
  ss.toast(hits.length + ' unit cocok — klik panah ▼ di sel Unit lalu pilih', 'Cari unit', 8);
  return true;
}
function batchSetupNow() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  setupBatchSheet(ss, batchSheet(ss));
  var ms = sheet(ss, SH.MASTER), n = ms.getLastRow() - 1;
  if (n > 0) refreshList(ss, ms.getRange(2, 1, n, 4).getValues());
  say_('Dropdown unit, kolom info (HM/Qty/Shift/NRP) dan daftar LIST sudah dipasang ulang.', 'BATCH INPUT');
}

/** Sheet BATCH INPUT versi lama (tanpa kolom Shift) -> sisipkan kolom Shift setelah Volume. */
function batchSheet(ss) {
  var sh = ss.getSheetByName(SH.BATCH);
  if (!sh) return sheet(ss, SH.BATCH);
  var head = function () { return sh.getRange(1, 1, 1, Math.max(sh.getLastColumn(), 1)).getValues()[0].map(String); };
  var h = head();
  var style = function (col, title) {
    sh.getRange(1, col).setValue(title).setFontWeight('bold').setBackground('#C8102E').setFontColor('#FFFFFF');
    try { sh.getRange(2, col, 999, 1).clearDataValidations(); } catch (e) {}
  };
  // versi lama tanpa kolom Shift -> sisipkan setelah Volume
  if (h.indexOf('Shift') < 0 && h.indexOf('Volume (L)') > -1) {
    var iv = h.indexOf('Volume (L)') + 1;
    sh.insertColumnAfter(iv);
    style(iv + 1, 'Shift');
    try { sh.getRange(2, iv + 1, 999, 1).setDataValidation(SpreadsheetApp.newDataValidation().requireValueInList(['1', '2'], true).setAllowInvalid(true).build()); } catch (e) {}
    h = head();
  }
  // kolom Cek Lock 5 Jam tepat setelah Unit
  if (h.indexOf(LOCK_HEAD) < 0 && h.indexOf('Unit (CN)') > -1) {
    var ic = h.indexOf('Unit (CN)') + 1;
    sh.insertColumnAfter(ic);
    style(ic + 1, LOCK_HEAD);
    sh.getRange(1, ic + 1).setNote('Otomatis: BISA / TERKUNCI s/d jam berapa (jeda dari sheet SETTING). Baris TERKUNCI tidak dikirim sampai lewat jamnya.');
  }
  // kolom info otomatis di kanan ID (P-T): HM, Qty, Shift, NRP penginput, waktu input terakhir unit
  if (head().indexOf(BT_INFO[0]) < 0 && head().indexOf('ID') > -1) {
    BT_INFO.forEach(function (t, i) { style(BTI + i, t); sh.getRange(2, BTI + i, 999, 1).setBackground('#F3F3F3'); });
    sh.getRange(1, BTI).setNote('Otomatis saat Unit (CN) dipilih: HM, Qty (volume), shift, NRP penginput, dan waktu input terakhir unit itu. Jangan diisi manual.');
  }
  return sh;
}
/** Status lock pengisian ulang unit (jeda jam dari SETTING). */
function lockInfo(l, jedaJam, nowMs) {
  var fmtT = function (ms) {
    var d = new Date(ms), same = Utilities.formatDate(d, Session.getScriptTimeZone(), 'yyyy-MM-dd') === Utilities.formatDate(new Date(nowMs), Session.getScriptTimeZone(), 'yyyy-MM-dd');
    return Utilities.formatDate(d, Session.getScriptTimeZone(), same ? 'HH:mm' : 'dd/MM HH:mm');
  };
  if (!jedaJam) return {state: 'BISA', text: 'BISA'};
  if (!l) return {state: 'BISA', text: 'BISA · belum ada pengisian tercatat'};
  // data dari sheet 'database' (hanya tanggal+shift): pasti BISA bila batas jam paling akhir shift itu sudah lewat dari jeda
  if (l.maxAt && nowMs >= l.maxAt + jedaJam * 3600000) return {state: 'BISA', text: 'BISA · terakhir ' + l.at + (l.shift ? ' shift ' + l.shift : '') + ' (database)'};
  if (String(l.at).length <= 10) return {state: '?', text: '? jam pengisian terakhir tidak diketahui (' + l.at + (l.ft ? ', ' + l.ft : '') + ')'};
  var last = parseTime(l.at), until = last + jedaJam * 3600000;
  if (nowMs >= until) return {state: 'BISA', text: 'BISA · terakhir ' + fmtT(last) + (l.ft ? ' (' + l.ft + ')' : '')};
  return {state: 'TERKUNCI', until: until, text: 'TERKUNCI s/d ' + fmtT(until) + ' · terakhir ' + fmtT(last) + (l.ft ? ' (' + l.ft + ')' : '')};
}
var LOCK_BG = {BISA: '#E2F2E8', TERKUNCI: '#FBE3E1', '?': '#FFF3CC'};
/** Hitung ulang kolom lock untuk baris yang belum final. */
function refreshLocks(ss, sh, lastHm, cfg) {
  if (sh.getLastRow() < 2) return;
  lastHm = lastHm || readLastHm(ss, true);
  cfg = cfg || readConfig(ss);
  var n = sh.getLastRow() - 1, nowMs = Date.now();
  var v = sh.getRange(2, 1, n, BT.STATUS).getValues();
  var out_ = [], bg = [];
  for (var i = 0; i < n; i++) {
    var cn = String(v[i][BT.CN - 1]).trim().toUpperCase(), st = String(v[i][BT.STATUS - 1] || '');
    if (!cn || st === 'TERINPUT' || st === 'DITOLAK SERVER') { out_.push([v[i][BT.LOCK - 1]]); bg.push([st === 'TERINPUT' || !cn ? null : '#FBE3E1']); continue; }
    var li = lockInfo(lastOf_(lastHm, cn), cfg.jedaKembar, nowMs);
    out_.push([li.text]);
    bg.push([LOCK_BG[li.state]]);
  }
  sh.getRange(2, BT.LOCK, n, 1).setValues(out_).setBackgrounds(bg);
}
/** Daftar baris untuk ditampilkan di Uploader (tanpa mengubah apa pun). */
function batchPreview(ss) {
  var sh = batchSheet(ss);
  if (sh.getLastRow() < 2) return [];
  try { refreshLocks(ss, sh); } catch (e) { console.error('refreshLocks: ' + e); }
  var v = sh.getRange(2, 1, sh.getLastRow() - 1, HEAD[SH.BATCH].length).getValues(), out_ = [];
  for (var i = 0; i < v.length; i++) {
    var x = v[i];
    if (String(x[BT.CN - 1]).trim() === '' && String(x[BT.NRP - 1]).trim() === '') continue;
    out_.push({row: i + 2, kirim: x[BT.KIRIM - 1] === true, nrp: String(x[BT.NRP - 1]), ft: String(x[BT.FT - 1]), cn: String(x[BT.CN - 1]),
      lokasi: String(x[BT.LOK - 1]), hm: x[BT.HM - 1], volume: x[BT.VOL - 1], shift: String(x[BT.SHIFT - 1] || ''), lock: String(x[BT.LOCK - 1] || ''),
      status: String(x[BT.STATUS - 1] || ''), pesan: String(x[BT.PESAN - 1] || '')});
  }
  return out_;
}

/** Ambil baris BATCH INPUT yang siap kirim (dicentang & lengkap). HM turun / unit kembar -> PERIKSA dulu. */
function batchPull(ss, body) {
  var sh = batchSheet(ss);
  if (sh.getLastRow() < 2) return [];
  var n = sh.getLastRow() - 1, w = HEAD[SH.BATCH].length;
  var v = sh.getRange(2, 1, n, w).getValues();
  var nowMs = Date.now(), out_ = [], max = 30, cfg = null, lastHm = null;
  for (var i = 0; i < v.length && out_.length < max; i++) {
    var x = v[i], row = i + 2;
    if (x[BT.KIRIM - 1] !== true) continue;
    var st = String(x[BT.STATUS - 1] || '');
    if (st === 'TERINPUT' || st === 'DITOLAK SERVER') continue;
    if (st === 'TERKUNCI 5 JAM') st = ''; // dicek ulang
    if (st === 'DIPROSES') {
      var exp = Number(String(x[BT.OLEH - 1]).split('|')[1] || 0);
      if (exp > nowMs) continue; // sedang diproses jembatan lain
    }
    var nrp = String(x[BT.NRP - 1]).trim(), ft = String(x[BT.FT - 1]).trim(), cn = String(x[BT.CN - 1]).trim();
    var lok = String(x[BT.LOK - 1]).trim(), hm = Number(String(x[BT.HM - 1]).replace(',', '.')), vol = Number(String(x[BT.VOL - 1]).replace(',', '.'));
    if (!nrp || !ft || !cn || !lok || x[BT.HM - 1] === '' || x[BT.VOL - 1] === '' || isNaN(hm) || isNaN(vol) || vol <= 0) {
      sh.getRange(row, BT.STATUS, 1, 2).setValues([['BELUM LENGKAP', 'Isi NRP, FT, Unit, Lokasi, HM & Volume (angka) lalu centang lagi']]);
      sh.getRange(row, BT.KIRIM).setValue(false);
      continue;
    }
    // Pemeriksaan sekali: baris yang sudah PERIKSA lalu dicentang ulang dianggap sudah dikonfirmasi admin
    if (st !== 'PERIKSA' && st !== 'DIPROSES' && st !== 'GAGAL KIRIM') {
      if (!cfg) { cfg = readConfig(ss); lastHm = readLastHm(ss, true); }
      var l = lastOf_(lastHm, cn.toUpperCase()), warn = '';
      var li = lockInfo(l, cfg.jedaKembar, nowMs);
      sh.getRange(row, BT.LOCK).setValue(li.text).setBackground(LOCK_BG[li.state]);
      if (li.state === 'TERKUNCI') {
        // tetap dicentang: ikut terkirim saat KIRIM ditekan lagi setelah lewat jamnya
        sh.getRange(row, BT.STATUS, 1, 2).setValues([['TERKUNCI 5 JAM', li.text.replace('TERKUNCI s/d', 'Bisa dikirim mulai')]]);
        continue;
      }
      if (hasHm_(l) && hm < l.hm) warn = 'HM lebih kecil dari HM terakhir ' + l.hm + ' (' + (l.hmAt || l.at) + ')';
      if (warn) {
        if (cfg.blokirKembar && warn.indexOf('Unit kembar') === 0) {
          sh.getRange(row, BT.STATUS, 1, 2).setValues([['DIBLOKIR', warn + ' — diblokir setting admin']]);
        } else {
          sh.getRange(row, BT.STATUS, 1, 2).setValues([['PERIKSA', warn + ' — centang KIRIM lagi bila sudah benar']]);
        }
        sh.getRange(row, BT.KIRIM).setValue(false);
        continue;
      }
    }
    var id = String(x[BT.ID - 1] || '') || ('B' + row + '-' + nowMs.toString(36).toUpperCase());
    sh.getRange(row, BT.STATUS, 1, 1).setValue('DIPROSES');
    sh.getRange(row, BT.OLEH, 1, 2).setValues([[body.device + '|' + (nowMs + 5 * 60000), id]]);
    out_.push({id: id, row: row, nrp: nrp, ft: ft, cn: cn, lokasi: lok, hm: hm, volume: vol, shift: String(x[BT.SHIFT - 1] || ''), ket: String(x[BT.KET - 1] || '')});
  }
  return out_;
}

function onBatchDone(ss, r) {
  var sh = batchSheet(ss);
  var at = 0;
  var n = sh.getLastRow() - 1;
  if (n > 0) {
    var ids = sh.getRange(2, BT.ID, n, 1).getValues();
    for (var i = 0; i < ids.length; i++) if (String(ids[i][0]) === String(r.id)) { at = i + 2; break; }
  }
  if (!at) return;
  var ok = r.result === 'sent' || r.result === 'found';
  var status = ok ? 'TERINPUT' : r.result === 'rejected' ? 'DITOLAK SERVER' : 'GAGAL KIRIM';
  var pesan = (r.message || '') + (ok ? ' · tercatat server sebagai waktu upload' : r.result === 'failed' ? ' · dicoba lagi otomatis' : '');
  sh.getRange(at, BT.STATUS, 1, 3).setValues([[status, pesan, ok ? now() : '']]);
  sh.getRange(at, BT.OLEH).setValue(r.device || '');
  if (ok) {
    // ikut dicatat di REFUELING (sumber HM terakhir & rekap)
    var x = sh.getRange(at, 1, 1, HEAD[SH.BATCH].length).getValues()[0];
    upsertRefuelBatch(ss, [{id: r.id, waktuIsi: now(), site: 'BATCH', jaringan: 'Lokal', nrp: String(x[BT.NRP - 1]), nama: '', ft: String(x[BT.FT - 1]),
      cn: String(x[BT.CN - 1]), lokasi: String(x[BT.LOK - 1]), hm: Number(x[BT.HM - 1]), volume: Number(x[BT.VOL - 1]), status: 'TERINPUT',
      keterangan: (x[BT.SHIFT - 1] ? 'Shift ' + x[BT.SHIFT - 1] + (x[BT.KET - 1] ? ' · ' : '') : '') + String(x[BT.KET - 1] || ''),
      cara: 'Batch SS6 (Uploader admin)', terinput: now(), lat: '', lon: '', akurasi: '', umurGps: '',
      device: r.device, login: 'Admin (spreadsheet)', appVersion: ''}]);
  }
}

// Kembalikan baris yang batal dikirim (mis. server tidak terjangkau) supaya bisa dikirim lagi
function batchRelease(ss, r) {
  var sh = batchSheet(ss), n = sh.getLastRow() - 1;
  if (n < 1) return;
  var ids = sh.getRange(2, BT.ID, n, 1).getValues();
  for (var i = 0; i < ids.length; i++) if (String(ids[i][0]) === String(r.id)) {
    sh.getRange(i + 2, BT.STATUS, 1, 2).setValues([['GAGAL KIRIM', r.message || 'Server tidak terjangkau — tekan KIRIM lagi']]);
    sh.getRange(i + 2, BT.OLEH).setValue('');
    return;
  }
}

// ======================= RIWAYAT REFUELING (tarik dari server) =======================
var RW = {DATA_ROW: 8, REQ: 'H1', DONE: 'H2', DONE_AT: 'H3'};
var HEAD_RW = ['Tanggal', 'Shift', 'Fuel Truck', 'Unit (CN)', 'HM', 'Volume (L)', 'Lokasi', 'Fuelman', 'Tanggal Input', 'Jam Input'];
function riwayatSheet(ss) {
  var sh = ss.getSheetByName(SH.RIW);
  if (sh) return sh;
  sh = ss.insertSheet(SH.RIW);
  sh.getRange('A1:A5').setValues([['Tanggal'], ['Shift'], ['Fuel Truck (filter)'], ['Status'], ['Ringkasan']]).setFontWeight('bold');
  sh.getRange('B1').setValue(new Date()).setNumberFormat('yyyy-mm-dd')
    .setDataValidation(SpreadsheetApp.newDataValidation().requireDate().setAllowInvalid(false).build());
  sh.getRange('B2').setValue('Semua').setDataValidation(SpreadsheetApp.newDataValidation().requireValueInList(['Semua', '1', '2'], true).build());
  sh.getRange('B3').setValue('Semua');
  try {
    var list = sheet(ss, SH.LIST);
    sh.getRange('B3').setDataValidation(SpreadsheetApp.newDataValidation().requireValueInRange(listRange_(list, 3), true).setAllowInvalid(true).build());
  } catch (e) {}
  sh.getRange('B1:B3').setBackground('#FFF3CC').setFontWeight('bold');
  sh.getRange('C3').setValue('← "Semua", atau satu / beberapa FT dipisah koma, mis: FS10, FT-13');
  sh.getRange('C1').setValue('← ubah Tanggal / Shift / FT, data ditarik otomatis (±15 dtk) bila komputer admin (Uploader) atau HP jembatan menyala');
  sh.getRange('B4').setValue('Menunggu data…');
  sh.getRange(RW.DATA_ROW - 1, 1, 1, HEAD_RW.length).setValues([HEAD_RW]).setFontWeight('bold').setBackground('#C8102E').setFontColor('#FFFFFF');
  sh.setFrozenRows(RW.DATA_ROW - 1);
  sh.getRange(RW.REQ).setValue(String(Date.now()));
  sh.getRange('H1:H3').setFontColor('#FFFFFF');
  return sh;
}
function ymdOf(v) {
  if (v instanceof Date) return Utilities.formatDate(v, Session.getScriptTimeZone(), 'yyyy-MM-dd');
  var t = String(v || '').trim();
  var m = t.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/) || t.match(/^(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{4})/);
  if (!m) return '';
  return m[1].length === 4 ? m[1] + '-' + ('0' + m[2]).slice(-2) + '-' + ('0' + m[3]).slice(-2) : m[3] + '-' + ('0' + m[2]).slice(-2) + '-' + ('0' + m[1]).slice(-2);
}
/** Permintaan tarik riwayat yang menunggu: setelah admin mengubah filter, atau data hari ini sudah > 5 menit. */
function histPending(ss) {
  var sh = riwayatSheet(ss);
  var v = sh.getRange('B1:B3').getValues();
  var h = sh.getRange('H1:H3').getValues();
  var tanggal = ymdOf(v[0][0]);
  if (!tanggal) return null;
  var reqId = String(h[0][0] || ''), doneId = String(h[1][0] || ''), doneAt = Number(h[2][0] || 0);
  var today = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd');
  var stale = tanggal === today && Date.now() - doneAt > 5 * 60000;
  if (reqId === doneId && !stale) return null;
  // cegah dua perangkat mengerjakan permintaan yang sama
  var c = CacheService.getScriptCache(), key = 'histclaim:' + reqId + ':' + Math.floor(Date.now() / 60000);
  if (c.get(key)) return null;
  c.put(key, '1', 60);
  return {reqId: reqId, tanggal: tanggal, shift: String(v[1][0] || 'Semua'), ft: String(v[2][0] || 'Semua')};
}
function onHistData(ss, r) {
  var sh = riwayatSheet(ss);
  var cur = sh.getRange('B1:B3').getValues();
  // filter sudah diganti lagi oleh admin -> data ini usang, abaikan
  if (ymdOf(cur[0][0]) !== r.tanggal || String(cur[1][0] || 'Semua') !== r.shift || String(cur[2][0] || 'Semua') !== r.ft) return;
  var last = sh.getLastRow();
  if (last >= RW.DATA_ROW) sh.getRange(RW.DATA_ROW, 1, last - RW.DATA_ROW + 1, HEAD_RW.length).clearContent();
  // Waktu input dari server: field created (tanggal+jam) / time (jam). Cadangan: sheet REFUELING (input aplikasi baru / batch)
  var jam = jamInputMap(ss, r.tanggal);
  var src = (r.rows || []).map(function (x, i) {
    var w = inputTime(x);
    if (!w) {
      var k = String(x.cn).trim().toUpperCase() + '|' + Number(x.hm) + '|' + Number(x.volume);
      if (jam[k] && jam[k].length) w = jam[k].shift();
    }
    return {x: x, i: i, w: w, t: w ? anyTime(w) : NaN, d: anyTime(x.tanggal), sh: Number(x.shift) || 0};
  });
  // Urutan naik berdasarkan waktu input (created/time); yang tanpa waktu di belakang (tanggal, shift, urutan server)
  src.sort(function (a, b) {
    var ta = isNaN(a.t) ? Infinity : a.t, tb = isNaN(b.t) ? Infinity : b.t;
    if (ta !== tb) return ta - tb;
    var da = isNaN(a.d) ? Infinity : a.d, db = isNaN(b.d) ? Infinity : b.d;
    if (da !== db) return da - db;
    if (a.sh !== b.sh) return a.sh - b.sh;
    return a.i - b.i;
  });
  var rows = src.map(function (o) {
    var x = o.x, w = o.w ? String(o.w) : '';
    return [x.tanggal, x.shift, x.ft, x.cn, (x.hm === '' || x.hm === null || x.hm === undefined || isNaN(Number(x.hm))) ? '-' : Number(x.hm), Number(x.volume), x.lokasi, x.fuelman, w ? w.slice(0, 10) : '-', w.length > 10 ? w.slice(11, 19) : '-'];
  });
  sh.getRange(RW.DATA_ROW - 1, 1, 1, HEAD_RW.length).setValues([HEAD_RW]).setFontWeight('bold').setBackground('#C8102E').setFontColor('#FFFFFF');
  sh.getRange(RW.DATA_ROW - 2, 1).setValue('Urut berdasarkan waktu input (created / time dari server). "-" = waktu input tidak dikirim server.');
  if (rows.length) sh.getRange(RW.DATA_ROW, 1, rows.length, HEAD_RW.length).setValues(rows);
  var total = rows.reduce(function (a, x) { return a + (Number(x[5]) || 0); }, 0);
  sh.getRange('B4').setValue(r.error ? 'Gagal: ' + r.error : 'Diperbarui ' + now() + ' oleh ' + (r.device || '-'));
  sh.getRange('B5').setValue(rows.length + ' pengisian · ' + Math.round(total * 10) / 10 + ' L');
  sh.getRange('H2:H3').setValues([[String(r.reqId)], [String(Date.now())]]);
  onHmData(ss, (r.rows || []).map(function (x) { return {cn: x.cn, hm: x.hm, at: inputTime(x) || x.tanggal, ft: x.ft, volume: x.volume, shift: x.shift, nrp: x.nrp || x.inputBy || ''}; }), 'Riwayat server');
}
/** Waktu input dari baris server: created / created_at (tanggal+jam) atau tanggal + time/jam. Hasil 'yyyy-MM-dd HH:mm:ss' atau ''. */
function inputTime(x) {
  var c = x.created || x.created_at || x.createdAt || x.waktu_input || x.datetime || '';
  var tm = x.time || x.jam || x.waktu || '';
  var t = NaN;
  if (c) {
    t = anyTime(c);
    if (isNaN(t) && /^\d{10,13}$/.test(String(c))) t = Number(String(c).length === 10 ? c * 1000 : c);
  }
  if (isNaN(t) && tm) {
    var m = String(tm).match(/(\d{1,2})[:.](\d{2})(?:[:.](\d{2}))?/);
    var d = anyTime(c ? String(c).slice(0, 10) : x.tanggal);
    if (m && !isNaN(d)) { var dd = new Date(d); dd.setHours(+m[1], +m[2], +(m[3] || 0)); t = dd.getTime(); }
  }
  if (isNaN(t)) return '';
  return Utilities.formatDate(new Date(t), Session.getScriptTimeZone(), 'yyyy-MM-dd HH:mm:ss');
}

/** Peta unit|HM|volume -> daftar waktu input (urut naik) dari sheet REFUELING untuk satu tanggal. */
function jamInputMap(ss, tanggal) {
  var sh = ss.getSheetByName(SH.RF), map = {};
  if (!sh || sh.getLastRow() < 2) return map;
  var last = sh.getLastRow(), n = Math.min(last - 1, 6000);
  var v = sh.getRange(last - n + 1, 1, n, RF.STATUS).getValues();
  v.forEach(function (x) {
    if (x[RF.STATUS - 1] !== 'TERINPUT') return;
    var w = disp(x[RF.WAKTU - 1]);
    if (w.slice(0, 10) !== String(tanggal).slice(0, 10)) return;
    var k = String(x[RF.CN - 1]).trim().toUpperCase() + '|' + Number(x[RF.HM - 1]) + '|' + Number(x[RF.VOL - 1]);
    (map[k] = map[k] || []).push(w);
  });
  Object.keys(map).forEach(function (k) { map[k].sort(); });
  return map;
}

/** Baca tanggal-jam dari berbagai format: 2026-11-06 07:10[:00], 2026-11-06T07:10, 06-11-2026 07:10, 6/11/2026 7.10 */
function anyTime(v) {
  if (v instanceof Date) return v.getTime();
  var t = String(v || '').trim(), m;
  if ((m = t.match(/^(\d{4})[-\/](\d{1,2})[-\/](\d{1,2})(?:[ T](\d{1,2})[:.](\d{2})(?:[:.](\d{2}))?)?/)))
    return new Date(+m[1], +m[2] - 1, +m[3], +(m[4] || 0), +(m[5] || 0), +(m[6] || 0)).getTime();
  if ((m = t.match(/^(\d{1,2})[-\/.](\d{1,2})[-\/.](\d{4})(?:[ T](\d{1,2})[:.](\d{2})(?:[:.](\d{2}))?)?/)))
    return new Date(+m[3], +m[2] - 1, +m[1], +(m[4] || 0), +(m[5] || 0), +(m[6] || 0)).getTime();
  return NaN;
}

/** Simpan HM terakhir per unit (hanya bila lebih baru). */
function onHmData(ss, list, sumber) {
  if (!list.length) return;
  var sh = sheet(ss, SH.HMT);
  var n = sh.getLastRow() - 1;
  var v = n > 0 ? sh.getRange(2, 1, n, 9).getValues() : [];
  var idx = {};
  v.forEach(function (x, i) { idx[String(x[0]).trim().toUpperCase()] = i; });
  var t = now();
  list.forEach(function (x) {
    var cn = String(x.cn || '').trim().toUpperCase(), hm = hmNum_(x.hm), at = String(x.at || '');
    if (at.length > 10 && !/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(at)) at = inputTime({created: at}) || at;
    if (!cn) return;
    var qty = x.volume === undefined || x.volume === '' || isNaN(Number(x.volume)) ? '' : Number(x.volume);
    var rec = [cn, isNaN(hm) ? '' : hm, at, x.ft || '', sumber, t, qty, String(x.shift || ''), String(x.nrp || '')];
    var i = idx[cn];
    if (i === undefined) { idx[cn] = v.length; v.push(rec); }
    else if (at > disp(v[i][2]) || (at === disp(v[i][2]) && hm > (hmNum_(v[i][1]) || 0))) {
      if (isNaN(hm) && !isNaN(hmNum_(v[i][1]))) rec[1] = v[i][1]; // server tanpa HM: simpan HM terakhir yang diketahui
      v[i] = rec;
    }
  });
  if (v.length) sh.getRange(2, 1, v.length, 9).setValues(v);
  if (sh.getRange(1, 7).getValue() !== 'Qty Terakhir (L)') sh.getRange(1, 7, 1, 3).setValues([['Qty Terakhir (L)', 'Shift Terakhir', 'NRP Penginput']])
    .setFontWeight('bold').setBackground('#C8102E').setFontColor('#FFFFFF');
  var bs = ss.getSheetByName(SH.BATCH);
  if (bs) try { refreshLocks(ss, batchSheet(ss)); } catch (e) {}
}

// ======================= onEdit: HM otomatis di BATCH INPUT & permintaan riwayat =======================
function onEdit(e) {
  try {
    if (!e || !e.range) return;
    var sh = e.range.getSheet(), name = sh.getName();
    if (name === SH.RIW) {
      var r0 = e.range.getRow(), c0 = e.range.getColumn();
      if (c0 <= 2 && c0 + e.range.getNumColumns() - 1 >= 2 && r0 <= 3) {
        sh.getRange(RW.REQ).setValue(String(Date.now()));
        sh.getRange('B4').setValue('Menunggu data dari server… (Uploader di komputer admin / HP jembatan)');
      }
      return;
    }
    if (name !== SH.BATCH) return;
    var ssE = e.source || SpreadsheetApp.getActiveSpreadsheet();
    sh = batchSheet(ssE);
    var col = e.range.getColumn(), ncol = e.range.getNumColumns();
    // HM diubah manual -> hapus tanda kuning "terisi otomatis"
    if (col <= BT.HM && col + ncol - 1 >= BT.HM && e.range.getRow() > 1) sh.getRange(e.range.getRow(), BT.HM, e.range.getNumRows(), 1).setBackground(null);
    if (col > BT.CN || col + ncol - 1 < BT.CN) return;
    var ss = e.source || SpreadsheetApp.getActiveSpreadsheet();
    var first = Math.max(2, e.range.getRow()), nrow = e.range.getRow() + e.range.getNumRows() - first;
    if (nrow < 1) return;
    if (nrow === 1 && ncol === 1 && unitSearch_(ss, e.range)) return; // banyak unit cocok: tunggu dipilih
    batchAutoHm(ss, sh, first, nrow);
  } catch (err) { console.error('onEdit: ' + err); }
}
function infoVals_(l) {
  if (!l) return ['', '', '', '', ''];
  var q = l.vol === '' || l.vol === undefined || isNaN(l.vol) ? '' : l.vol;
  return [l.hm, q, l.shift || '', l.nrp || '', l.at || ''];
}
function batchAutoHm(ss, sh, first, nrow) {
  var lastHm = readLastHm(ss, true), cfgL = readConfig(ss), nowL = Date.now();
  var list = ss.getSheetByName(SH.LIST), units = {};
  if (list && list.getLastRow() > 1) list.getRange(2, 1, list.getLastRow() - 1, 1).getValues().forEach(function (x) { if (x[0] !== '') units[String(x[0]).trim().toUpperCase()] = 1; });
  var hasList = Object.keys(units).length > 0;
  var cns = sh.getRange(first, BT.CN, nrow, 1).getValues();
  var hms = sh.getRange(first, BT.HM, nrow, 1).getValues();
  for (var i = 0; i < nrow; i++) {
    var cn = String(cns[i][0]).trim().toUpperCase(), row = first + i;
    var cnCell = sh.getRange(row, BT.CN), hmCell = sh.getRange(row, BT.HM), lockCell = sh.getRange(row, BT.LOCK);
    var infoCells = sh.getRange(row, BTI, 1, BT_INFO.length);
    if (!cn) { cnCell.setBackground(null).setNote(''); lockCell.setValue('').setBackground(null); infoCells.clearContent(); continue; }
    if (hasList && !units[cn]) {
      cnCell.setBackground('#FBE3E1').setNote('Unit tidak terdaftar di daftar server — periksa penulisan');
      lockCell.setValue('').setBackground(null); infoCells.clearContent();
      continue;
    }
    cnCell.setBackground(null).setNote('');
    var l = lastOf_(lastHm, cn);
    var li = lockInfo(l, cfgL.jedaKembar, nowL);
    lockCell.setValue(li.text).setBackground(LOCK_BG[li.state]);
    infoCells.setValues([infoVals_(l)]);
    if (hasHm_(l)) {
      if (hms[i][0] === '' || hms[i][0] === null) hmCell.setValue(l.hm).setBackground('#FFF3CC');
      hmCell.setNote('HM terakhir ' + l.hm + ' · ' + (l.hmAt || l.at) + (l.ft ? ' · ' + l.ft : '') +
        (l.hmAt ? '\nPengisian terakhir (' + l.at + ') tanpa HM — dipakai HM sebelumnya.' : '') + '\nSesuaikan dengan HM unit saat pengisian ini.');
    } else {
      hmCell.setNote('Belum ada riwayat HM untuk unit ini — isi manual');
    }
  }
}

// ======================= CONFIG untuk aplikasi =======================
function configPayload(ss, ft) {
  var cache = CacheService.getScriptCache();
  var c = cache.get('cfg');
  var res;
  if (c) res = JSON.parse(c);
  else {
    var cfg = readConfig(ss);
    res = {ok: true, title: ss.getName(), version: SCRIPT_VERSION, jalur: cfg.jalur, tera: cfg.tera,
      toleransi: cfg.toleransi, satuanTera: cfg.satuanTera, jedaKembar: cfg.jedaKembar, blokirKembar: cfg.blokirKembar,
      master: readMaster(ss), lastHm: readLastHm(ss)};
    var s = JSON.stringify(res);
    if (s.length < 90000) cache.put('cfg', s, 60);
  }
  // Tabel TERA (format lebar) hanya untuk tangki yang dipakai: tangki tera tiap jalur aktif + FT peminta
  var codes = {};
  res.jalur.forEach(function (j) { if (j.aktif && j.tangkiTera) codes[j.tangkiTera] = 1; });
  if (ft) { codes[String(ft)] = 1; var dg = String(ft).replace(/\D/g, ''); if (dg) codes[dg] = 1; }
  res.teraWide = {};
  Object.keys(codes).forEach(function (k) { var r = teraWideRow(ss, k); if (r) res.teraWide[k.toUpperCase()] = r; });
  return res;
}

/** Ambil 1 baris tabel TERA (format lebar). Hasil {s: dip awal, d: langkah, v: [liter...]} atau {x:[dip], v:[liter]} */
function teraWideRow(ss, code) {
  code = String(code).trim();
  if (!code) return null;
  var cache = CacheService.getScriptCache();
  var key = 'teraw:' + code.toUpperCase();
  var c = cache.get(key);
  if (c) return c === 'none' ? null : JSON.parse(c);
  var sh = ss.getSheetByName(SH.TERAW);
  if (!sh || sh.getLastRow() < 2) return null;
  var f = sh.getRange(2, 1, sh.getLastRow() - 1, 1).createTextFinder(code).matchEntireCell(true).matchCase(false).findNext();
  if (!f) { cache.put(key, 'none', 600); return null; }
  var lastCol = sh.getLastColumn();
  var head = teraHeader(sh, lastCol);
  var vals = sh.getRange(f.getRow(), 2, 1, lastCol - 1).getValues()[0];
  var n = vals.length;
  while (n > 0 && (vals[n - 1] === '' || vals[n - 1] === null)) n--;
  var v = [];
  for (var i = 0; i < n; i++) v.push(vals[i] === '' ? null : Math.round(Number(vals[i]) * 100) / 100);
  var res = head.uniform ? {s: head.s, d: head.d, v: v} : {x: head.x.slice(0, n), v: v};
  var str = JSON.stringify(res);
  if (str.length < 95000) cache.put(key, str, 21600);
  return res;
}
function teraHeader(sh, lastCol) {
  var x = sh.getRange(1, 2, 1, lastCol - 1).getValues()[0].map(Number);
  var s = x[0], d = Math.round((x[1] - x[0]) * 1e6) / 1e6, uniform = d > 0;
  for (var i = 1; i < x.length && uniform; i++) if (Math.abs(x[i] - (s + d * i)) > d / 10) uniform = false;
  return {s: s, d: d, x: x, uniform: uniform};
}
function wideInterp(row, dip) {
  if (!row || isNaN(dip)) return null;
  var v = row.v, i, f;
  if (row.d) {
    var p = (dip - row.s) / row.d;
    if (p < 0 || p > v.length - 1) return null;
    i = Math.floor(p); f = p - i;
    if (v[i] === null) return null;
    if (f < 1e-9) return v[i];
    if (v[i + 1] === null || v[i + 1] === undefined) return null;
    return v[i] + (v[i + 1] - v[i]) * f;
  }
  for (i = 1; i < row.x.length; i++) if (dip <= row.x[i]) {
    if (dip < row.x[i - 1]) return null;
    f = (dip - row.x[i - 1]) / ((row.x[i] - row.x[i - 1]) || 1);
    return v[i - 1] + (v[i] - v[i - 1]) * f;
  }
  return null;
}

function readConfig(ss) {
  var js = sheet(ss, SH.JALUR), ts = sheet(ss, SH.TERA), st = sheet(ss, SH.SET);
  if (!ss.getSheetByName(SH.BATCH)) sheet(ss, SH.BATCH); // buat sheet BATCH INPUT + LIST bila belum ada
  if (js.getRange(1, 7).getValue() === '') js.getRange(1, 7).setValue(HEAD[SH.JALUR][6]).setFontWeight('bold').setBackground('#C8102E').setFontColor('#FFFFFF');
  var jalur = [];
  var n = js.getLastRow() - 1;
  if (n > 0) js.getRange(2, 1, n, 7).getValues().forEach(function (x) {
    if (String(x[0]).trim() === '') return;
    jalur.push({jalur: String(x[0]).trim(), tandon: String(x[1]).trim(), fmAwal: Number(x[2]) || 0,
      aktif: !/^(TIDAK|NO|N|0|FALSE|NONAKTIF)$/i.test(String(x[3]).trim()), diperbarui: disp(x[4]),
      tangkiTera: String(x[6] || '').trim() || String(x[1]).trim()});
  });
  var tera = {};
  n = ts.getLastRow() - 1;
  if (n > 0) ts.getRange(2, 1, n, 3).getValues().forEach(function (x) {
    var k = String(x[0]).trim().toUpperCase();
    if (!k || x[1] === '' || x[2] === '') return;
    (tera[k] = tera[k] || []).push([Number(x[1]), Number(x[2])]);
  });
  Object.keys(tera).forEach(function (k) { tera[k].sort(function (a, b) { return a[0] - b[0]; }); });
  var toleransi = 0.5, satuan = 'cm', jeda = null, blokir = null;
  n = st.getLastRow() - 1;
  if (n > 0) st.getRange(2, 1, n, 2).getValues().forEach(function (x) {
    var p = String(x[0]).toLowerCase();
    if (p.indexOf('toleransi') > -1 && x[1] !== '') toleransi = Number(x[1]);
    if (p.indexOf('satuan') > -1 && x[1] !== '') satuan = String(x[1]);
    if (p.indexOf('jeda unit kembar') > -1 && x[1] !== '') jeda = Number(x[1]);
    if (p.indexOf('blokir unit kembar') > -1) blokir = /^(YA|Y|YES|1|TRUE)$/i.test(String(x[1]).trim());
  });
  // baris setting baru ditambahkan otomatis bila belum ada (admin tinggal ubah nilainya)
  if (jeda === null) { st.appendRow(['Jeda Unit Kembar (jam)', 5]); jeda = 5; }
  if (blokir === null) { st.appendRow(['Blokir Unit Kembar (YA/TIDAK)', 'TIDAK']); blokir = false; }
  return {jalur: jalur, tera: tera, toleransi: toleransi, satuanTera: satuan, jedaKembar: jeda, blokirKembar: blokir};
}

function readMaster(ss) {
  var sh = sheet(ss, SH.MASTER), m = {};
  var n = sh.getLastRow() - 1;
  if (n > 0) sh.getRange(2, 1, n, 3).getValues().forEach(function (x) {
    var s = String(x[0]), j = String(x[1]);
    m[s] = m[s] || {};
    (m[s][j] = m[s][j] || []).push(String(x[2]));
  });
  return m;
}

/** HM yang sah: angka > 0. Kosong / null / '-' / 0 = HM tidak ada (Number('') = 0 dulu tercatat sebagai HM 0). */
function hmNum_(v) {
  if (v === '' || v === null || v === undefined) return NaN;
  var n = Number(String(v).replace(',', '.'));
  return isNaN(n) || n <= 0 ? NaN : n;
}
function hasHm_(l) { return !!l && !isNaN(hmNum_(l.hm)); }

function shiftOf_(ket, at) {
  var m = /shift\s*([12])/i.exec(String(ket || ''));
  if (m) return m[1];
  var hh = String(at || '').slice(11, 13);
  if (!hh) return '';
  return Number(hh) >= 5 && Number(hh) < 17 ? '1' : '2';
}
// useDb = true (hanya jalur BATCH INPUT): HM terakhir ditimpa dengan sheet 'database'. Aplikasi HP (configPayload) tidak berubah.
function readLastHm(ss, useDb) {
  var sh = sheet(ss, SH.RF);
  var last = sh.getLastRow();
  var n = Math.min(last - 1, 4000);
  var res = {}, withHm = {};
  // res = pengisian terbaru (untuk lock & info); withHm = pengisian terbaru yang punya HM (cadangan HM)
  var take = function (cn, rec) {
    if (!res[cn] || rec.at > res[cn].at) res[cn] = rec;
    if (!isNaN(rec.hm) && (!withHm[cn] || rec.at > withHm[cn].at)) withHm[cn] = rec;
  };
  var v = n < 1 ? [] : sh.getRange(last - n + 1, 1, n, RF.KET).getValues();
  v.forEach(function (x) {
    var st = x[RF.STATUS - 1];
    if (st === 'DIHAPUS DI HP' || st === 'DITOLAK SERVER') return;
    var cn = String(x[RF.CN - 1]).trim().toUpperCase();
    var at = disp(x[RF.WAKTU - 1]);
    if (!cn) return;
    take(cn, {hm: hmNum_(x[RF.HM - 1]), at: at, ft: String(x[RF.FT - 1]), vol: Number(x[RF.VOL - 1]), id: String(x[0]),
      nrp: String(x[RF.NRP - 1] || ''), shift: shiftOf_(x[RF.KET - 1], at)});
  });
  // + HM terakhir dari server (kolom Qty, Shift, NRP ikut bila tersedia)
  var hs = ss.getSheetByName(SH.HMT);
  if (hs && hs.getLastRow() > 1) hs.getRange(2, 1, hs.getLastRow() - 1, 9).getValues().forEach(function (x) {
    var cn = String(x[0]).trim().toUpperCase(), at = disp(x[2]);
    if (!cn) return;
    take(cn, {hm: hmNum_(x[1]), at: at, ft: String(x[3] || ''), src: 'server',
      vol: x[6] === '' ? '' : Number(x[6]), shift: String(x[7] || ''), nrp: String(x[8] || '')});
  });
  // Pengisian terbaru tanpa HM -> pakai HM terakhir yang ada (waktu pengisian terbaru tetap dipakai untuk lock)
  Object.keys(res).forEach(function (cn) {
    var r = res[cn], h = withHm[cn];
    if (!isNaN(r.hm)) return;
    if (h) { r.hm = h.hm; r.hmAt = h.at; }
    else if (useDb) r.hm = ''; // database SS6 mungkin masih punya HM (lihat applyDbHm_)
    else delete res[cn]; // aplikasi HP: sama seperti sebelumnya, unit tanpa HM tidak dikirim
  });
  return useDb ? applyDbHm_(ss, res) : res;
}

// ----- HM terakhir dari sheet 'database' (kolom: DATE, SHIFT, UNIT, KM AKHIR, QTY) -----
/** Nama unit di sheet 'database' / master SS6  ->  nama unit yang sama di dropdown server.
 *  Hanya pasangan yang TERBUKTI (HM-nya berdekatan di tanggal berdekatan). Tambah baris baru bila ada unit lain yang namanya beda. */
var UNIT_ALIAS = {
  'LV-TKN-1102': 'LV-1102', 'LV-TKN-1103': 'LV-1103', 'LV-TKN-1111': 'TKN1111', 'LV-TKN-1112': 'TKN-1112',
  'LV-UTF-1107': 'LV-UT 1107', 'LV-UTF-1111': 'LV-UT 1111', 'LV-UTF-1209': 'LV-UT 1209', 'LV-UTF-1220': 'LV-UT 1220',
  'LV-SWI-1003': 'LV1003SWI', 'LV-SWI-1007': 'LV1007SWI',
  'LV-MTL-1001': 'LV-BIB-MTL-1001', 'LV-MTL-1002': 'LV-BIB-MTL-1002',
  'ELF-1310': 'BS-1310', 'ELF-1311': 'BS-1311', 'ELF-1312': 'BS-1312', 'ELF-1406': 'BS-1406'
};
var aliasIdx_ = null;
/** Nama di dropdown server untuk satu nama SS6/database (kosong bila tidak ada di tabel). Tulisan tidak peka huruf besar/spasi/tanda baca. */
function aliasOf_(name) {
  if (!aliasIdx_) { aliasIdx_ = {}; Object.keys(UNIT_ALIAS).forEach(function (k) { aliasIdx_[unitKey_(k)] = UNIT_ALIAS[k]; }); }
  return aliasIdx_[unitKey_(name)] || '';
}
/** Kunci pencocokan unit server <-> database: huruf besar tanpa spasi/tanda baca, dan "BS-1115" = "BUS-1115". */
function dbKey_(s) { return unitKey_(s).replace(/^BS(?=\d)/, 'BUS'); }
/** Cari HM terakhir satu unit: nama persis dulu, lalu nama yang dinormalkan (mis. "LV 5016" = "LV-5016"). */
function lastOf_(lastHm, cn) { return lastHm[cn] || lastHm['~' + dbKey_(cn)]; }
/** Batas jam paling akhir dari tanggal+shift database (shift 1 = 05:00-16:59, shift 2 = 17:00-04:59 hari berikutnya; shift kosong = ikut batas shift 2). */
function dbMaxAt_(d, shift) { return shift === '1' ? parseTime(d + ' 16:59:59') : parseTime(nextDay_(d) + ' 04:59:59'); }
/** Baris terbaru tiap unit di 'database': urut tanggal, lalu shift, lalu baris paling bawah. Di-cache 2 menit. */
function readDbHm_(ss) {
  var cache = CacheService.getScriptCache(), c = cache.get('dbhm2');
  if (c) return JSON.parse(c);
  var sh = ss.getSheetByName(SH.DB), res = {};
  if (!sh || sh.getLastRow() < 2) return res;
  sh.getRange(2, 1, sh.getLastRow() - 1, 5).getValues().forEach(function (x) {
    var unit = String(x[2]).trim(), d = normDate_(x[0]), hm = Number(String(x[3]).replace(',', '.'));
    if (!unit || unit.charAt(0) === '#' || !d || String(x[3]).trim() === '' || isNaN(hm)) return; // lewati baris kosong / #N/A / #REF!
    var sf = Number(x[1]) || 0, k = dbKey_(aliasOf_(unit) || unit), r = d + sf, q = Number(String(x[4]).replace(',', '.'));
    if (res[k] && res[k].r > r) return;
    res[k] = {r: r, d: d, hm: hm, shift: sf ? String(sf) : '', vol: String(x[4]).trim() === '' || isNaN(q) ? '' : q};
  });
  var s = JSON.stringify(res);
  if (s.length < 95000) cache.put('dbhm2', s, 120);
  return res;
}
/** Timpa HM terakhir dengan 'database'. Data aplikasi/server tetap dipakai bila lebih baru (tanggal, lalu shift). */
function applyDbHm_(ss, res) {
  var dbm = readDbHm_(ss), names = {};
  Object.keys(res).forEach(function (cn) { var k = dbKey_(cn); (names[k] = names[k] || []).push(cn); });
  Object.keys(dbm).forEach(function (k) {
    var d = dbm[k], rec = {hm: d.hm, at: d.d, ft: '', src: 'database', vol: d.vol, shift: d.shift, nrp: '', maxAt: dbMaxAt_(d.d, d.shift)}, keep = null;
    var pick = function (cur) {
      if (!cur) return rec;
      var at = String(cur.at), cr = at.slice(0, 10) + (cur.shift || '0');
      // data yang sama persis tetapi punya jam asli (bukan 00:00:00): pertahankan, supaya Cek Lock 5 Jam tetap akurat
      var same = cur.hm === d.hm && at.slice(0, 10) === d.d && at.length > 10 && !/ 00:00:00$/.test(at);
      if (!(cr > d.r || same)) return rec;
      // data terbaru tanpa HM (atau HM cadangannya lebih lama dari database) -> HM dari database SS6
      if (!hasHm_(cur) || (cur.hmAt && d.d > String(cur.hmAt).slice(0, 10))) { cur.hm = d.hm; cur.hmAt = d.d + (d.shift ? ' shift ' + d.shift : '') + ' (database)'; }
      return cur;
    };
    (names[k] || []).forEach(function (cn) { res[cn] = pick(res[cn]); keep = keep || res[cn]; });
    res['~' + k] = keep || rec;
  });
  return res;
}

// ======================= PORTAL BIB + API (input admin & riwayat) =======================
// INPUT PORTAL: dua cara kirim per baris (kolom Cara):
//   API    = sama persis dengan form aplikasi (NRP, FT, Unit, Lokasi, HM, Volume) -> POST /home di server. NRP & HM ikut tercatat,
//            tetapi waktu & shift mengikuti SAAT dikirim (server yang mencatat).
//   PORTAL = form "Add Refueling" di https://ppa-bib.net (Operation > Refueling Transaction): bisa pilih Tanggal & Shift lampau,
//            tetapi portal tidak punya kolom NRP / HM. Data portal menunjukkan lock 5 jam TIDAK berlaku di jalur ini.
//   AUTO   = API dulu; bila terkunci 5 jam otomatis lewat PORTAL (tanggal & shift sekarang).
// Kolom Cara kosong: ada NRP -> API, tidak ada NRP -> PORTAL. Nama Fuelman hanya catatan (server mengambil nama dari NRP).
// RIWAYAT REFUELING: data dari API (HM, volume, dst) + jam input dari tabel portal, ditarik langsung oleh Apps Script.
var PORTAL = 'https://ppa-bib.net';
var API_BASE = 'https://api.ppa-bib.net/refueling-api/api';

function onOpen() {
  try {
    SpreadsheetApp.getUi().createMenu('FUEL')
      .addItem('Kirim yang dicentang (INPUT PORTAL)', 'portalSend')
      .addItem('Kirim yang dicentang (INPUT TAHAN)', 'sendReviewBbm')
      .addItem('Pasang ulang dropdown BATCH INPUT', 'batchSetupNow')
      .addItem('Tarik riwayat sekarang (RIWAYAT REFUELING)', 'riwayatNow')
      .addSeparator()
      .addItem('Atur akun portal BIB', 'portalSetup')
      .addItem('Tes login portal & API', 'portalTest')
      .addToUi();
  } catch (e) {}
}
function setupPortalSheet(ss, sh) {
  try { sh.getRange(2, PT.KIRIM, 999, 1).insertCheckboxes(); } catch (e) {}
  var list = sheet(ss, SH.LIST);
  var dd = function (col) {
    return SpreadsheetApp.newDataValidation().requireValueInRange(listRange_(list, col), true).setAllowInvalid(true).build();
  };
  try {
    sh.getRange(2, PT.UNIT, 999, 1).setDataValidation(dd(1));
    sh.getRange(2, PT.LOK, 999, 1).setDataValidation(dd(2));
    sh.getRange(2, PT.FT, 999, 1).setDataValidation(dd(3));
    sh.getRange(2, PT.SHIFT, 999, 1).setDataValidation(SpreadsheetApp.newDataValidation().requireValueInList(['1', '2'], true).setAllowInvalid(true).build());
    sh.getRange(2, PT.CARA, 999, 1).setDataValidation(SpreadsheetApp.newDataValidation().requireValueInList(['API', 'PORTAL', 'AUTO'], true).setAllowInvalid(true).build());
    sh.getRange(2, PT.TGL, 999, 1).setNumberFormat('yyyy-mm-dd');
  } catch (e) {}
  sh.getRange(1, PT.KIRIM).setNote('Centang baris yang sudah benar, lalu menu FUEL > Kirim yang dicentang.\nCara API = form aplikasi (NRP + HM, waktu = saat dikirim).\nCara PORTAL = pilih Tanggal & Shift, tanpa NRP/HM.\nData yang sudah ada tidak dikirim lagi.');
  sh.getRange(1, PT.CARA).setNote('API = form aplikasi (NRP + HM), tunduk lock 5 jam.\nPORTAL = form portal (Tanggal + Shift), tanpa NRP/HM, TIDAK kena lock 5 jam.\nAUTO = coba API; bila ditolak karena lock 5 jam, otomatis lewat PORTAL pada tanggal & shift sekarang.\nKosong: ada NRP -> API, tanpa NRP -> PORTAL.');
  sh.getRange(1, PT.STATUS, 1, 3).setBackground('#555555');
}
/** Sheet INPUT PORTAL versi 15 (tanpa Cara/NRP/Nama/HM) -> susun ulang. */
/** Sheet INPUT TAHAN (diisi server FuelCenter, direview admin). */
function reviewSheet(ss) { return sheet(ss, SH.RB); }
function setupReviewSheet(ss, sh) {
  try { sh.getRange(2, PT.KIRIM, 999, 1).insertCheckboxes(); } catch (e) {}
  var list = sheet(ss, SH.LIST);
  var dd = function (col) {
    return SpreadsheetApp.newDataValidation().requireValueInRange(listRange_(list, col), true).setAllowInvalid(true).build();
  };
  try {
    sh.getRange(2, PT.UNIT, 999, 1).setDataValidation(dd(1));
    sh.getRange(2, PT.LOK, 999, 1).setDataValidation(dd(2));
    sh.getRange(2, PT.FT, 999, 1).setDataValidation(dd(3));
    sh.getRange(2, PT.SHIFT, 999, 1).setDataValidation(SpreadsheetApp.newDataValidation().requireValueInList(['1', '2'], true).setAllowInvalid(true).build());
    sh.getRange(2, PT.CARA, 999, 1).setDataValidation(SpreadsheetApp.newDataValidation().requireValueInList(['API', 'PORTAL', 'AUTO'], true).setAllowInvalid(true).build());
    sh.getRange(2, PT.TGL, 999, 1).setNumberFormat('yyyy-mm-dd');
  } catch (e) {}
  sh.getRange(1, PT.KIRIM).setNote('Baris masuk otomatis dari server FuelCenter saat input BBM ditahan.\nCentang baris yang sudah benar, lalu menu FUEL > Kirim yang dicentang (INPUT TAHAN).\nTanggal lampau dikirim lewat PORTAL (NRP/HM tidak tercatat di portal).');
  sh.getRange(1, PT.STATUS, 1, 3).setBackground('#555555');
  sh.getRange(1, RB.IDEV, 1, 7).setBackground('#555555'); // kolom jejak (ID Event … Akurasi): diisi server, jangan diubah
}
/** Cari baris INPUT TAHAN berdasarkan ID Event (kolom 15). */
function findReviewRow_(sh, id) {
  var last = sh.getLastRow();
  if (last < 2) return 0;
  var f = sh.getRange(2, RB.IDEV, last - 1, 1).createTextFinder(String(id)).matchEntireCell(true).findNext();
  return f ? f.getRow() : 0;
}
/** Input BBM yang ditahan server (event 'reviewBbm' dari /sync): masuk ke INPUT TAHAN untuk direview admin. */
function onReviewBbm(ss, r) {
  var sh = reviewSheet(ss);
  var id = String(r.client_id || '');
  if (!id) return;
  if (String(r.status) === 'DIBATALKAN') {
    var at0 = findReviewRow_(sh, id);
    if (at0) sh.getRange(at0, RB.STATUS, 1, 2).setValues([['DIBATALKAN', 'Dibatalkan di HP']]);
    return;
  }
  var at = findReviewRow_(sh, id);
  if (at) {
    var cur = sh.getRange(at, 1, 1, HEAD[SH.RB].length).getValues()[0];
    var st = String(cur[RB.STATUS - 1] || '');
    if (st === 'TERKIRIM' || st === 'SUDAH ADA' || st === 'DIBATALKAN' || st === 'DITOLAK SERVER') return; // baris sudah final: jangan diubah
    // perbarui kolom data saja; Cara (2, bisa diubah admin), KIRIM (1), Status (12), Pesan (13) dan Waktu Kirim (14) dipertahankan
    sh.getRange(at, RB.TGL, 1, 9).setValues([[r.tanggal, r.shift, r.nrp, r.nama, r.ft, r.cn, r.lokasi, r.hm, r.volume]]);
    sh.getRange(at, RB.TIPE, 1, 6).setValues([[r.tipe, r.waktuIsi, r.device, r.lat, r.lon, r.akurasi]]);
    return;
  }
  sh.appendRow([false, 'AUTO', r.tanggal, r.shift, r.nrp, r.nama, r.ft, r.cn, r.lokasi, r.hm, r.volume,
    'MENUNGGU REVIEW', '', '', id, r.tipe, r.waktuIsi, r.device, r.lat, r.lon, r.akurasi]);
}
function portalSheet(ss) {
  var sh = ss.getSheetByName(SH.PORT);
  if (!sh) return sheet(ss, SH.PORT);
  var h = sh.getRange(1, 1, 1, Math.max(sh.getLastColumn(), 1)).getValues()[0].map(String);
  if (h.indexOf('NRP') > -1) return sh;
  var n = sh.getLastRow() - 1, old = n > 0 ? sh.getRange(2, 1, n, 10).getValues() : [];
  try { sh.getRange(2, 1, 999, 14).clearDataValidations(); } catch (e) {}
  sh.getRange(1, 1, Math.max(sh.getLastRow(), 1), 14).clearContent();
  sh.getRange(1, 1, 1, HEAD[SH.PORT].length).setValues([HEAD[SH.PORT]]).setFontWeight('bold').setBackground('#C8102E').setFontColor('#FFFFFF');
  setupPortalSheet(ss, sh);
  if (old.length) {
    // lama: KIRIM,Tanggal,Shift,FT,Unit,Lokasi,Volume,Status,Pesan,Waktu
    sh.getRange(2, 1, old.length, 14).setValues(old.map(function (x) { return [x[0], 'PORTAL', x[1], x[2], '', '', x[3], x[4], x[5], '', x[6], x[7], x[8], x[9]]; }));
  }
  return sh;
}

function portalCreds_() {
  var p = PropertiesService.getScriptProperties();
  return {nrp: p.getProperty('PORTAL_NRP') || '', pass: p.getProperty('PORTAL_PASS') || ''};
}
function hdr_(resp, name) {
  var h = resp.getAllHeaders(), k = Object.keys(h).filter(function (x) { return x.toLowerCase() === name.toLowerCase(); })[0];
  return k ? h[k] : '';
}
function jarAdd_(resp, jar) {
  var sc = hdr_(resp, 'Set-Cookie');
  if (!sc) return jar;
  if (typeof sc === 'string') sc = [sc];
  sc.forEach(function (c) {
    var kv = String(c).split(';')[0], i = kv.indexOf('=');
    if (i > 0) jar[kv.slice(0, i).trim()] = kv.slice(i + 1).trim();
  });
  return jar;
}
function jarStr_(jar) { return Object.keys(jar).map(function (k) { return k + '=' + jar[k]; }).join('; '); }
function portalLogin_() {
  var c = portalCreds_();
  if (!c.nrp || !c.pass) throw new Error('Akun portal belum diatur (menu FUEL > Atur akun portal BIB)');
  var jar = {};
  jarAdd_(UrlFetchApp.fetch(PORTAL + '/auth', {followRedirects: false, muteHttpExceptions: true}), jar);
  var r = UrlFetchApp.fetch(PORTAL + '/auth', {method: 'post', payload: {p_nrp: c.nrp, p_password: c.pass}, headers: {Cookie: jarStr_(jar)}, followRedirects: false, muteHttpExceptions: true});
  jarAdd_(r, jar);
  var code = r.getResponseCode(), loc = String(hdr_(r, 'Location'));
  if (!(code >= 300 && code < 400 && !/\/auth/.test(loc))) throw new Error('Login portal gagal: NRP / password salah');
  CacheService.getScriptCache().put('portalck', JSON.stringify(jar), 1200);
  return jar;
}
function portalReq_(path, opt, retried) {
  var cache = CacheService.getScriptCache();
  var jar = JSON.parse(cache.get('portalck') || 'null') || portalLogin_();
  opt = opt || {};
  opt.headers = {Cookie: jarStr_(jar), 'X-Requested-With': 'XMLHttpRequest', Referer: PORTAL + '/operation/refueling_transaction'};
  opt.followRedirects = false;
  opt.muteHttpExceptions = true;
  var r = UrlFetchApp.fetch(PORTAL + path, opt);
  var code = r.getResponseCode();
  if (code >= 300 && code < 400 && /\/auth/.test(String(hdr_(r, 'Location'))) && !retried) {
    cache.remove('portalck'); // sesi habis -> login ulang sekali
    return portalReq_(path, opt, true);
  }
  return r;
}
function stripTags_(x) { return String(x).replace(/<[^>]*>/g, '').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim(); }
function portalShow_(tgl, shift) {
  var r = portalReq_('/operation/refueling_transaction', {method: 'post', payload: {p_tgl: tgl, p_shift: String(shift)}});
  if (r.getResponseCode() !== 200) throw new Error('Portal menjawab ' + r.getResponseCode());
  return r.getContentText();
}
function portalRowsFrom_(html) {
  var i = html.indexOf('id="tbl_refueling"'), out_ = [];
  if (i < 0) return out_;
  var body = html.slice(i), end = body.indexOf('</table>');
  if (end > 0) body = body.slice(0, end);
  body.split(/<tr[\s>]/i).slice(1).forEach(function (tr) {
    var tds = [], re = /<td[^>]*>([\s\S]*?)<\/td>/gi, m;
    while ((m = re.exec(tr))) tds.push(stripTags_(m[1]));
    if (tds.length < 10) return;
    var dv = /data-volume="([^"]*)"/.exec(tr), dt = /data-tanggal="([^"]*)"/.exec(tr);
    out_.push({id: tds[0], unit: tds[1], tanggal: dt ? dt[1] : '', shift: tds[3], time: tds[4], vol: dv ? Number(dv[1]) : Number(String(tds[5]).replace(/\./g, '').replace(',', '.')),
      ft: tds[6], lokasi: tds[7], fm: tds[8], by: tds[9]});
  });
  return out_;
}
function portalOptions_(html, name) {
  var m = new RegExp('<select name="' + name + '"[\\s\\S]*?</select>').exec(html), out_ = [];
  if (!m) return out_;
  var re = /<option value=['"]([^'"]*)['"]/g, x;
  while ((x = re.exec(m[0]))) if (x[1] !== '') out_.push(x[1]);
  return out_;
}
/** Daftar unit / FT / lokasi persis seperti di form portal (di-cache 6 jam). */
function portalLists_() {
  var cache = CacheService.getScriptCache(), c = cache.get('portlist');
  if (c) return JSON.parse(c);
  var html = portalShow_(todayStr_(), 1);
  var l = {unit: portalOptions_(html, 'p_a_unit'), ft: portalOptions_(html, 'p_a_ft'), lok: portalOptions_(html, 'p_a_lokasi')};
  if (l.unit.length) cache.put('portlist', JSON.stringify(l), 21600);
  return l;
}
function todayStr_() { return Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd'); }
function normDate_(v) {
  if (v instanceof Date) return Utilities.formatDate(v, Session.getScriptTimeZone(), 'yyyy-MM-dd');
  var s = String(v || '').trim(), m;
  if ((m = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(s))) return m[1] + '-' + ('0' + m[2]).slice(-2) + '-' + ('0' + m[3]).slice(-2);
  if ((m = /^(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{4})$/.exec(s))) return m[3] + '-' + ('0' + m[2]).slice(-2) + '-' + ('0' + m[1]).slice(-2);
  return '';
}
function pickOpt_(list, val) {
  var k = String(val || '').trim().toUpperCase();
  for (var i = 0; i < list.length; i++) if (String(list[i]).trim().toUpperCase() === k) return list[i];
  return null;
}
function sameRow_(row, unit, ft, vol) {
  return String(row.unit).trim().toUpperCase() === String(unit).trim().toUpperCase() &&
    String(row.ft).trim().toUpperCase() === String(ft).trim().toUpperCase() && Math.abs(Number(row.vol) - vol) < 0.01;
}


// ----- API server (sama dengan aplikasi) -----
function apiGet_(path) {
  var r = UrlFetchApp.fetch(API_BASE + path, {muteHttpExceptions: true, headers: {Accept: 'application/json, text/plain, */*'}});
  if (r.getResponseCode() !== 200) throw new Error('API server menjawab ' + r.getResponseCode());
  try { return JSON.parse(r.getContentText()); } catch (e) { throw new Error('Jawaban API tidak dikenal'); }
}
function apiPost_(path, obj) {
  var r = UrlFetchApp.fetch(API_BASE + path, {method: 'post', contentType: 'application/json;charset=utf-8', payload: JSON.stringify(obj), muteHttpExceptions: true});
  var text = String(r.getContentText()), data = null;
  try { data = JSON.parse(text); } catch (e) {}
  return {code: r.getResponseCode(), data: data, text: text};
}
function apiBodyRejected_(d) {
  if (!d || typeof d !== 'object') return false;
  var st = d.status;
  if (st === false) return true;
  if (typeof st === 'number') return st >= 400;
  if (typeof st === 'string') return /^\d+$/.test(st) ? parseInt(st, 10) >= 400 : /fail|error|gagal/i.test(st);
  return false;
}
/** Daftar unit / FT / lokasi persis seperti yang dipakai aplikasi (di-cache 6 jam). */
function apiLists_() {
  var cache = CacheService.getScriptCache(), c = cache.get('apilist');
  if (c) return JSON.parse(c);
  var cn = function (a) { return (Array.isArray(a) ? a : []).map(function (o) { return String(o && o.code_number !== undefined ? o.code_number : o && o.nama !== undefined ? o.nama : o); }); };
  var l = {unit: cn(apiGet_('/home/unit')), ft: cn(apiGet_('/home/ft')), lok: cn(apiGet_('/home/location'))};
  if (l.unit.length) cache.put('apilist', JSON.stringify(l), 21600);
  return l;
}
function apiHistory_(ft, tgl) {
  var d = apiGet_('/home/historyV2?ft=' + encodeURIComponent(ft) + '&start=' + tgl + '&end=' + tgl);
  return Array.isArray(d) ? d : [];
}

/** Inti pengiriman (bisa diuji): kembalikan ringkasan. */
function portalSendCore_(ss, maxRows, shIn, opts) {
  var isReview = !!(opts && opts.review);
  var sh = shIn || portalSheet(ss), n = sh.getLastRow() - 1, sum = {ok: 0, ada: 0, periksa: 0, gagal: 0, tahan: 0, sisa: 0, lewat: 0};
  if (n < 1) return sum;
  var headLen = HEAD[isReview ? SH.RB : SH.PORT].length;
  var v = sh.getRange(2, 1, n, headLen).getValues();
  var plists = null, alists = null, cache = {}, hist = {}, handled = 0;
  var rowsFor = function (tgl, shift, fresh) {
    var k = tgl + '|' + shift;
    if (fresh || !cache[k]) cache[k] = portalRowsFrom_(portalShow_(tgl, shift));
    return cache[k];
  };
  for (var i = 0; i < v.length; i++) {
    var x = v[i], rowNo = i + 2;
    if (x[PT.KIRIM - 1] !== true) continue;
    var st0 = String(x[PT.STATUS - 1] || '');
    if (st0 === 'TERKIRIM' || st0 === 'SUDAH ADA' || (isReview && (st0 === 'DIBATALKAN' || st0 === 'DITOLAK SERVER' || st0 === 'DILEWATI'))) continue;
    if (handled >= (maxRows || 30)) { sum.sisa++; continue; }
    if (isReview && String(x[RB.TIPE - 1] || '').trim().toLowerCase() !== 'refuel') {
      sh.getRange(rowNo, PT.STATUS, 1, 2).setValues([['DILEWATI', 'Bukan input BBM baru — dilewati']]);
      sh.getRange(rowNo, PT.KIRIM).setValue(false);
      sum.lewat++;
      continue;
    }
    handled++;
    var status = '', pesan = '', uncheck = false;
    try {
      var nrp = String(x[PT.NRP - 1] || '').trim(), nama = String(x[PT.NAMA - 1] || '').trim();
      var cara = String(x[PT.CARA - 1] || '').trim().toUpperCase() || (nrp ? 'API' : 'PORTAL');
      var isAuto = cara === 'AUTO', fallback = false;
      if (isAuto) cara = 'API'; // AUTO: coba API dulu; bila terkunci 5 jam -> lewat portal
      if (cara !== 'API' && cara !== 'PORTAL') cara = nrp ? 'API' : 'PORTAL';
      var tgl = normDate_(x[PT.TGL - 1]), shift = String(x[PT.SHIFT - 1]).trim();
    var datePortal = false;
    if (isReview && cara === 'API' && tgl && tgl !== todayStr_()) {
      cara = 'PORTAL'; datePortal = true; // tanggal lampau: API memakai waktu saat kirim — lewat PORTAL (tanggal + shift baris)
    }
      var vol = Number(String(x[PT.VOL - 1]).replace(',', '.'));
      var hmRaw = String(x[PT.HM - 1]).trim(), hm = Number(hmRaw.replace(',', '.'));
      if (cara === 'API') {
        // ---- sama dengan form aplikasi ----
        if (!alists) alists = apiLists_();
        var cn = pickOpt_(alists.unit, x[PT.UNIT - 1]), ftA = pickOpt_(alists.ft, x[PT.FT - 1]), lokA = pickOpt_(alists.lok, x[PT.LOK - 1]);
        if (!nrp) pesan = 'NRP wajib untuk cara API';
        else if (!(vol > 0)) pesan = 'Volume tidak valid';
        else if (hmRaw === '' || isNaN(hm)) pesan = 'HM wajib untuk cara API';
        else if (!cn) pesan = 'Unit "' + x[PT.UNIT - 1] + '" tidak ada di daftar server';
        else if (!ftA) pesan = 'FT "' + x[PT.FT - 1] + '" tidak ada di daftar server';
        else if (!lokA) pesan = 'Lokasi "' + x[PT.LOK - 1] + '" tidak ada di daftar server';
        else if (tgl && tgl !== todayStr_()) pesan = 'Cara API memakai waktu SAAT dikirim. Untuk tanggal ' + tgl + ' pilih Cara = PORTAL (tanpa NRP/HM)';
        if (pesan) { status = 'PERIKSA'; sum.periksa++; }
        else {
          var hk = ftA + '|' + todayStr_();
          if (!hist[hk]) hist[hk] = apiHistory_(ftA, todayStr_());
          var near = function (a, b) { return Math.abs(parseFloat(a) - parseFloat(b)) < 0.01; };
          var dupA = hist[hk].filter(function (h) { return String(h.cn).trim().toUpperCase() === cn.trim().toUpperCase() && near(h.hm, hm) && near(h.volume, vol); })[0];
          if (dupA) { status = 'SUDAH ADA'; pesan = 'Sudah ada di server (unit, HM, volume sama) — tidak dikirim lagi'; uncheck = true; sum.ada++; }
          else {
            var res = apiPost_('/home', {nrp: nrp, ft: ftA, cn: cn, volume: vol, lokasi: lokA, hm: hm});
            var msg = (res.data && res.data.message) || res.text.slice(0, 80);
            if (res.code >= 200 && res.code < 300 && !apiBodyRejected_(res.data)) {
              status = 'TERKIRIM'; pesan = 'Tersimpan di server (NRP ' + nrp + (nama ? ' · ' + nama : '') + '): ' + msg; uncheck = true; sum.ok++;
              delete hist[hk];
            } else if (res.code >= 400 && res.code < 500 || apiBodyRejected_(res.data)) {
              if (LOCK_RE.test(String(msg))) {
                if (isAuto) { var bn = bizNow_(); cara = 'PORTAL'; tgl = bn.tgl; shift = bn.shift; fallback = true; } // lanjut ke form portal di bawah
                else { status = 'TERKUNCI 5 JAM'; pesan = 'Ditolak server: ' + msg + ' — dikirim lagi saat menu dijalankan kembali'; sum.tahan++; }
              } else { status = 'DITOLAK SERVER'; pesan = 'Ditolak server: ' + msg; uncheck = true; sum.gagal++; }
            } else { status = 'GAGAL'; pesan = 'Server menjawab ' + res.code + ' — coba lagi'; sum.gagal++; }
          }
        }
      }
      if (cara === 'PORTAL') {
        // ---- form portal (tanggal + shift) ----
        if (!plists) plists = portalLists_();
        var unit = pickOpt_(plists.unit, x[PT.UNIT - 1]), ft = pickOpt_(plists.ft, x[PT.FT - 1]), lok = pickOpt_(plists.lok, x[PT.LOK - 1]);
        if (!tgl) pesan = 'Tanggal tidak valid (format yyyy-mm-dd)';
        else if (tgl > todayStr_()) pesan = 'Tanggal tidak boleh di masa depan';
        else if (shift !== '1' && shift !== '2') pesan = 'Shift harus 1 atau 2';
        else if (!(vol > 0)) pesan = 'Volume tidak valid';
        else if (!unit) pesan = 'Unit "' + x[PT.UNIT - 1] + '" tidak ada di daftar portal';
        else if (!ft) pesan = 'FT "' + x[PT.FT - 1] + '" tidak ada di daftar portal';
        else if (!lok) pesan = 'Lokasi "' + x[PT.LOK - 1] + '" tidak ada di daftar portal';
        if (pesan) { status = 'PERIKSA'; sum.periksa++; }
        else {
          var dup = rowsFor(tgl, shift).filter(function (r) { return sameRow_(r, unit, ft, vol); })[0];
          if (dup) {
            status = 'SUDAH ADA';
            pesan = 'Sudah ada di portal: ' + dup.id + ' jam ' + dup.time + ' (tidak dikirim lagi)';
            uncheck = true;
            sum.ada++;
          } else {
            var r = portalReq_('/operation/add_refueling', {method: 'post', payload: {p_a_unit: unit, p_a_ft: ft, p_a_tanggal: tgl, p_a_shift: shift, p_a_lokasi: lok, p_a_volume: String(vol)}});
            var body = String(r.getContentText()).trim();
            if (r.getResponseCode() === 200 && body === '1') {
              var now_ = rowsFor(tgl, shift, true).filter(function (q) { return sameRow_(q, unit, ft, vol); })[0];
              status = 'TERKIRIM';
              pesan = (now_ ? 'Masuk portal: ' + now_.id + ' · jam ' + now_.time : 'Portal menjawab sukses (baris belum terlihat di tabel, cek manual)') + (nrp || hmRaw ? ' · NRP/HM tidak ikut (form portal tidak punya)' : '');
              uncheck = true;
              sum.ok++;
            } else {
              status = 'GAGAL';
              pesan = 'Portal menolak (HTTP ' + r.getResponseCode() + ', jawaban "' + body.slice(0, 60) + '") — mungkin ditolak aturan portal; cek di web';
              sum.gagal++;
            }
          }
        }
      }
    } catch (e) {
      status = 'GAGAL';
      pesan = String(e.message || e);
      sum.gagal++;
    }
    if (fallback && status === 'TERKIRIM') pesan = 'Lewat PORTAL karena unit terkunci 5 jam (NRP/HM tidak tercatat; shift ' + shift + ', ' + tgl + ') · ' + pesan;
    if (datePortal && status === 'TERKIRIM') pesan = 'Tanggal lampau (' + tgl + ') — lewat PORTAL · ' + pesan;
    sh.getRange(rowNo, PT.STATUS, 1, 3).setValues([[status, pesan, now()]]);
    if (uncheck) sh.getRange(rowNo, PT.KIRIM).setValue(false);
    if (isReview && (status === 'TERKIRIM' || status === 'DITOLAK SERVER')) {
      reviewPostBack_(String(x[RB.IDEV - 1] || ''), status === 'TERKIRIM' ? 'TERKIRIM' : 'DITOLAK');
    }
    try { sh.getRange(rowNo, 1, 1, headLen).setBackground(status === 'TERKIRIM' ? '#E2F2E8' : status === 'SUDAH ADA' ? '#E6E6E6' : status === 'PERIKSA' || status === 'TERKUNCI 5 JAM' ? '#FFF3CC' : '#FBE3E1'); } catch (e2) {}
  }
  return sum;
}
function say_(msg, title) {
  try { SpreadsheetApp.getUi().alert(title || 'FUEL', msg, SpreadsheetApp.getUi().ButtonSet.OK); } catch (e) { console.log(msg); }
}
function portalSend() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(5000)) return say_('Pengiriman lain sedang berjalan, coba lagi sebentar lagi.');
  try {
    var s = portalSendCore_(ss, 30);
    say_('Selesai.\nTerkirim: ' + s.ok + '\nSudah ada: ' + s.ada + '\nPerlu diperiksa: ' + s.periksa + '\nTerkunci 5 jam (tetap dicentang): ' + s.tahan + '\nGagal / ditolak: ' + s.gagal +
      (s.sisa ? '\n\n' + s.sisa + ' baris belum diproses (maks 30 sekali kirim) — jalankan lagi.' : ''), 'Kirim');
  } catch (e) {
    say_('Gagal: ' + (e.message || e), 'Kirim');
  } finally {
    lock.releaseLock();
  }
}
function sendReviewBbm() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(5000)) return say_('Pengiriman lain sedang berjalan, coba lagi sebentar lagi.');
  try {
    var s = portalSendCore_(ss, 30, reviewSheet(ss), {review: true});
    say_('Selesai (INPUT TAHAN).\nTerkirim: ' + s.ok + '\nSudah ada: ' + s.ada + '\nPerlu diperiksa: ' + s.periksa + '\nTerkunci 5 jam (tetap dicentang): ' + s.tahan + '\nDilewati (bukan BBM): ' + s.lewat + '\nGagal / ditolak: ' + s.gagal +
      (s.sisa ? '\n\n' + s.sisa + ' baris belum diproses (maks 30 sekali kirim) — jalankan lagi.' : ''), 'Kirim');
  } catch (e) {
    say_('Gagal: ' + (e.message || e), 'Kirim');
  } finally {
    lock.releaseLock();
  }
}
/** Beri tahu server FuelCenter bahwa satu baris INPUT TAHAN sudah final. Gagal kirim tidak mengubah status sheet. */
function reviewPostBack_(clientId, status) {
  try {
    var key = PropertiesService.getScriptProperties().getProperty('REVIEW_KEY') || '';
    if (!key || !clientId) return;
    UrlFetchApp.fetch('https://fuel.nastrology.my.id/api/review/bbm/done', {
      method: 'post', contentType: 'application/json;charset=utf-8',
      payload: JSON.stringify({key: key, client_id: clientId, status: status}),
      muteHttpExceptions: true
    });
  } catch (e) { console.error('reviewPostBack: ' + e); }
}

// ----- RIWAYAT REFUELING: API (HM, volume, ...) + jam input dari tabel portal -----
/** Tanggal & shift kerja sekarang (pola data portal: shift 1 = 05:00-16:59, shift 2 = 17:00-04:59 tanggal kerja = hari mulai shift). */
function bizNow_() {
  var tz = Session.getScriptTimeZone(), hr = Number(Utilities.formatDate(new Date(), tz, 'HH')), today = todayStr_();
  if (hr >= 5 && hr < 17) return {tgl: today, shift: '1'};
  if (hr >= 17) return {tgl: today, shift: '2'};
  var p = today.split('-');
  return {tgl: Utilities.formatDate(new Date(+p[0], +p[1] - 1, +p[2] - 1), tz, 'yyyy-MM-dd'), shift: '2'};
}
function nextDay_(ymd) {
  var p = ymd.split('-'), d = new Date(+p[0], +p[1] - 1, +p[2] + 1);
  return Utilities.formatDate(d, Session.getScriptTimeZone(), 'yyyy-MM-dd');
}
/** Kembalikan {rows, info}. rows memakai field server + created ('yyyy-MM-dd HH:mm:ss') bila jam input ditemukan di portal. */
function riwayatBuild_(req) {
  var ftList = String(req.ft || '').split(/[,;]/).map(function (x) { return x.trim().toUpperCase(); }).filter(function (x) { return x && x !== 'SEMUA'; });
  var shifts = req.shift && req.shift !== 'Semua' ? [String(req.shift)] : ['1', '2'];
  var api = apiHistory_(ftList.length === 1 ? ftList[0] : 'all', req.tanggal);
  api = api.filter(function (r) {
    return (!ftList.length || ftList.indexOf(String(r.ft).trim().toUpperCase()) > -1) && shifts.indexOf(String(r.shift)) > -1;
  });
  var info = '', portalRows = [];
  var c = portalCreds_();
  if (!c.nrp || !c.pass) info = 'Jam input kosong: akun portal belum diatur (menu FUEL > Atur akun portal BIB)';
  else {
    try { shifts.forEach(function (sf) { portalRows = portalRows.concat(portalRowsFrom_(portalShow_(req.tanggal, sf))); }); }
    catch (e) { info = 'Jam input kosong: ' + (e.message || e); }
  }
  var q = {};
  var key = function (u, f, v) { return String(u).trim().toUpperCase() + '|' + String(f).trim().toUpperCase() + '|' + (Math.round(Number(v) * 10) / 10); };
  portalRows.sort(function (a, b) { return String(a.time) < String(b.time) ? -1 : 1; });
  portalRows.forEach(function (p) { (q[key(p.unit, p.ft, p.vol)] = q[key(p.unit, p.ft, p.vol)] || []).push(p); });
  var withTime = function (p, tanggal, sf) {
    // shift 2 (malam): jam sebelum siang jatuh pada tanggal kalender berikutnya
    var d = String(sf) === '2' && Number(String(p.time).slice(0, 2)) < 12 ? nextDay_(tanggal) : tanggal;
    return d + ' ' + String(p.time).slice(0, 8);
  };
  var rows = api.map(function (r) {
    var list = q[key(r.cn, r.ft, r.volume)], p = list && list.shift();
    var o = {};
    Object.keys(r).forEach(function (k) { o[k] = r[k]; });
    if (p) { o.created = withTime(p, req.tanggal, r.shift); o.inputBy = p.by; if (!o.fuelman) o.fuelman = p.fm; }
    return o;
  });
  var extra = 0;
  Object.keys(q).forEach(function (k) {
    q[k].forEach(function (p) { // ada di portal tetapi tidak di API (mis. diinput admin lewat portal)
      extra++;
      rows.push({tanggal: req.tanggal, shift: p.shift, ft: p.ft, cn: p.unit, hm: '', volume: p.vol, lokasi: p.lokasi, fuelman: p.fm, created: withTime(p, req.tanggal, p.shift)});
    });
  });
  if (!info) info = 'Jam input dari portal' + (extra ? ' · ' + extra + ' baris hanya ada di portal (tanpa HM)' : '');
  return {rows: rows, info: info};
}
/** Penuhi permintaan RIWAYAT langsung dari Apps Script. true bila berhasil. */
function riwayatFulfill_(ss, req) {
  var res = riwayatBuild_(req);
  onHistData(ss, {reqId: req.reqId, tanggal: req.tanggal, shift: req.shift, ft: req.ft, rows: res.rows, device: 'Apps Script · ' + res.info});
  return true;
}
function riwayatNow() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  try {
    var sh = riwayatSheet(ss), v = sh.getRange('B1:B3').getValues();
    var tanggal = ymdOf(v[0][0]);
    if (!tanggal) return say_('Isi Tanggal di sel B1 dulu.', 'Riwayat');
    var req = {reqId: String(sh.getRange(RW.REQ).getValue() || Date.now()), tanggal: tanggal, shift: String(v[1][0] || 'Semua'), ft: String(v[2][0] || 'Semua')};
    riwayatFulfill_(ss, req);
    say_('Riwayat ' + tanggal + ' selesai ditarik. Lihat sheet RIWAYAT REFUELING.', 'Riwayat');
  } catch (e) {
    say_('Gagal: ' + (e.message || e), 'Riwayat');
  }
}
function portalSetup() {
  var ui = SpreadsheetApp.getUi();
  var a = ui.prompt('Akun portal BIB', 'NRP untuk login https://ppa-bib.net:', ui.ButtonSet.OK_CANCEL);
  if (a.getSelectedButton() !== ui.Button.OK) return;
  var b = ui.prompt('Akun portal BIB', 'Password (disimpan di Script Properties, tidak tertulis di sheet):', ui.ButtonSet.OK_CANCEL);
  if (b.getSelectedButton() !== ui.Button.OK) return;
  var p = PropertiesService.getScriptProperties();
  p.setProperty('PORTAL_NRP', a.getResponseText().trim());
  p.setProperty('PORTAL_PASS', b.getResponseText());
  CacheService.getScriptCache().remove('portalck');
  portalTest();
}
function portalTest() {
  var out_ = [];
  try {
    CacheService.getScriptCache().remove('portalck');
    CacheService.getScriptCache().remove('portlist');
    CacheService.getScriptCache().remove('apilist');
    portalLogin_();
    var l = portalLists_();
    out_.push('Portal: login BERHASIL · unit ' + l.unit.length + ' · FT ' + l.ft.length + ' · lokasi ' + l.lok.length);
  } catch (e) { out_.push('Portal: ' + (e.message || e)); }
  try {
    var a = apiLists_();
    out_.push('API server: OK · unit ' + a.unit.length + ' · FT ' + a.ft.length + ' · lokasi ' + a.lok.length);
  } catch (e) { out_.push('API server: ' + (e.message || e)); }
  say_(out_.join('\n'), 'Tes koneksi');
}

// ======================= helper =======================
function sheet(ss, name) {
  var head = HEAD[name];
  var sh = ss.getSheetByName(name) || ss.insertSheet(name);
  if (sh.getLastRow() === 0 || sh.getRange(1, 1).getValue() !== head[0]) {
    if (sh.getLastRow() > 0) sh.insertRowBefore(1);
    sh.getRange(1, 1, 1, head.length).setValues([head]).setFontWeight('bold').setBackground('#C8102E').setFontColor('#FFFFFF');
    sh.setFrozenRows(1);
    if (head[0] === 'ID') sh.getRange('A:A').setNumberFormat('@');
    if (name === SH.JALUR) sh.getRange(1, 1).setNote('Diisi admin. Satu baris per jalur.\nFlowmeter Awal otomatis = FM akhir transfer terakhir (boleh diubah admin).\nAktif: YA / TIDAK');
    if (name === SH.TERA) sh.getRange(1, 1).setNote('Diisi admin. Satu baris per titik tera:\nTandon | Tera (cm) | Volume (L)\nNama tandon harus sama dengan kolom Tandon Aktif di SETTING JALUR.');
    if (name === SH.SET) sh.getRange(2, 1, 2, 2).setValues([['Toleransi Selisih (%)', 0.5], ['Satuan Tera', 'cm']]);
    if (name === SH.BATCH) setupBatchSheet(ss, sh);
    if (name === SH.PORT) setupPortalSheet(ss, sh);
    if (name === SH.RB) setupReviewSheet(ss, sh);
  }
  return sh;
}
function findRow(sh, id) {
  var last = sh.getLastRow();
  if (last < 2) return 0;
  var f = sh.getRange(2, 1, last - 1, 1).createTextFinder(String(id)).matchEntireCell(true).findNext();
  return f ? f.getRow() : 0;
}
function colorRow(sh, row, width, status) {
  var bg = status === 'TERINPUT' ? '#E2F2E8' : status === 'DITOLAK SERVER' ? '#FBE3E1' : status === 'TERTAHAN' ? '#FFE0B2' : status === 'DIHAPUS DI HP' ? '#E6E6E6' : '#FFF3CC';
  sh.getRange(row, 1, 1, width).setBackground(bg);
}
function interp(t, v) {
  if (!t || !t.length || isNaN(v)) return null;
  var n = t.length;
  if (v < t[0][0] || v > t[n - 1][0]) return null;
  if (v === t[0][0]) return t[0][1];
  for (var i = 1; i < n; i++) if (v <= t[i][0]) return t[i - 1][1] + (v - t[i - 1][0]) * (t[i][1] - t[i - 1][1]) / ((t[i][0] - t[i - 1][0]) || 1);
  return null;
}
function round(x) { return x === null || x === undefined || isNaN(x) ? '' : Math.round(x * 10) / 10; }
function mapLink(lat, lon) { return '=HYPERLINK("https://maps.google.com/?q=' + lat + ',' + lon + '","Buka peta")'; }
function now() { return Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd HH:mm:ss'); }
function disp(v) { return v instanceof Date ? Utilities.formatDate(v, Session.getScriptTimeZone(), 'yyyy-MM-dd HH:mm:ss') : String(v || ''); }
function parseTime(s) {
  var p = String(s).split(/[- :T]/);
  return new Date(+p[0], +p[1] - 1, +p[2], +(p[3] || 0), +(p[4] || 0), +(p[5] || 0)).getTime();
}
function toDate(v) {
  if (v instanceof Date) return v;
  var t = parseTime(v);
  return isNaN(t) ? null : new Date(t);
}
function out(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }