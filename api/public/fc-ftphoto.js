/* Flowmeter photos on the web Fuel Truck Report form (flow awal + flow akhir, per pengisian).
 * Photos are compressed in the browser (max 1280px, JPEG q0.7) and uploaded after the FT rows are saved. Uses page globals S, esc, toast, $. */
var FTPH = {};   // pending photos of the open form: FTPH[pi] = { awal: base64, akhir: base64 }
var FTPH_LAB = { awal: 'Foto flow awal', akhir: 'Foto flow akhir' };

var FTPH_BUSY = 0, FTPH_M = null;   // photos still being compressed (Simpan waits for them)
var FTPH_HEIC = 'Format HEIC tidak didukung, ubah kamera ke JPEG / pilih foto lain';

function FCphotoIsHeic(file) { return /hei[cf]/i.test((file && file.type) || '') || /\.hei[cf]$/i.test((file && file.name) || ''); }
function FCphotoCompress(file, maxSide, quality) {
  maxSide = maxSide || 1280; quality = quality || 0.7;
  return new Promise(function (ok, no) {
    var url = URL.createObjectURL(file), img = new Image();
    img.onload = function () {
      URL.revokeObjectURL(url);
      var w = img.naturalWidth || img.width, h = img.naturalHeight || img.height;
      if (!w || !h) { no(new Error(FCphotoIsHeic(file) ? FTPH_HEIC : 'Gambar kosong / tidak bisa dibaca, pilih foto lain')); return; }
      var k = Math.min(1, maxSide / Math.max(w, h)), c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(w * k)); c.height = Math.max(1, Math.round(h * k));
      var g = c.getContext('2d');
      if (!g) { no(new Error('Browser tidak bisa memproses foto, pilih foto lain')); return; }
      g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);           // JPEG has no alpha: transparent PNG areas would turn black
      g.drawImage(img, 0, 0, c.width, c.height);
      var du = ''; try { du = c.toDataURL('image/jpeg', quality); } catch (e) { du = ''; }
      var b64 = du.indexOf('data:image/') === 0 ? du.split(',')[1] : '';      // 'data:,' = canvas too big / out of memory on the phone
      if (!b64) { no(new Error('Foto gagal diproses (memori HP penuh / foto terlalu besar), coba lagi atau pilih foto lain')); return; }
      ok(b64);
    };
    img.onerror = function () { URL.revokeObjectURL(url); no(new Error(FCphotoIsHeic(file) ? FTPH_HEIC : 'File bukan gambar yang bisa dibaca')); };
    img.src = url;
  });
}
function FCftPhotoHtml(pi) {
  return '<div class="tf-lb">Foto flowmeter</div><div class="tf-g2">' + ['awal', 'akhir'].map(function (sl) {
    return '<div class="field"><label>' + FTPH_LAB[sl] + '</label><div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap">' +
      '<label class="btn ghost sm" style="margin:0;cursor:pointer">Ambil / pilih<input type="file" accept="image/*" capture="environment" hidden data-ph="' + pi + '" data-sl="' + sl + '"></label>' +
      '<button type="button" class="btn ghost sm hidden" data-pv="' + pi + '" data-sl="' + sl + '">Lihat</button>' +
      '<span class="mu" data-pst="' + pi + '" data-sl="' + sl + '"></span></div></div>';
  }).join('') + '</div>';
}
function FCftPhotoUrl(id, slot) {   // authenticated fetch -> blob URL
  return fetch('/api/ft-photo/' + id + '/' + slot, { headers: { authorization: 'Bearer ' + S.token } }).then(function (r) {
    if (!r.ok) throw new Error('Foto tidak bisa dimuat'); return r.blob();
  }).then(function (b) { return URL.createObjectURL(b); });
}
function FCftPhotoShow(src) {
  var m = document.createElement('div');
  m.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,.85);z-index:99999;display:flex;align-items:center;justify-content:center;padding:16px';
  m.innerHTML = '<img src="' + src + '" style="max-width:100%;max-height:100%;border-radius:8px">'; m.onclick = function () { m.remove(); }; document.body.appendChild(m);
}
function FCftPhotoBind(M, S0) {
  FTPH = {}; FTPH_BUSY = 0; FTPH_M = M;
  var mark = function (pi, sl, txt) { var e = M.querySelector('[data-pst="' + pi + '"][data-sl="' + sl + '"]'); if (e) e.textContent = txt; },
    view = function (pi, sl, on) { var b = M.querySelector('[data-pv="' + pi + '"][data-sl="' + sl + '"]'); if (b) b.classList.toggle('hidden', !on); };
  M.querySelectorAll('input[data-ph]').forEach(function (inp) {
    inp.onchange = function () {
      var pi = +inp.dataset.ph, sl = inp.dataset.sl, f = inp.files && inp.files[0]; if (!f) return;
      inp.value = '';                                          // the same file can be picked again (after an error, or to retry)
      mark(pi, sl, 'Memproses…'); FTPH_BUSY++;
      FCphotoCompress(f).then(function (b64) { (FTPH[pi] || (FTPH[pi] = {}))[sl] = b64; mark(pi, sl, 'Siap diunggah (' + Math.round(b64.length * 0.75 / 1024) + ' KB)'); view(pi, sl, true); })
        .catch(function (e) { mark(pi, sl, '⚠ ' + e.message); })
        .then(function () { FTPH_BUSY = Math.max(0, FTPH_BUSY - 1); });
    };
  });
  M.querySelectorAll('button[data-pv]').forEach(function (b) {
    b.onclick = function () {
      var pi = +b.dataset.pv, sl = b.dataset.sl, pend = FTPH[pi] && FTPH[pi][sl];
      if (pend) return FCftPhotoShow('data:image/jpeg;base64,' + pend);
      var id = S0[pi] && S0[pi].id; if (id) FCftPhotoUrl(id, sl).then(FCftPhotoShow).catch(function (e) { toast(e.message); });
    };
  });
  var ids = S0.map(function (o) { return o.id; }).filter(Boolean);
  if (ids.length) fetch('/api/ft-photo/status?ids=' + ids.join(','), { headers: { authorization: 'Bearer ' + S.token } }).then(function (r) { return r.json(); }).then(function (st) {
    S0.forEach(function (o, pi) { var x = st[o.id]; if (!x) return; ['awal', 'akhir'].forEach(function (sl) { if (x[sl] && !(FTPH[pi] && FTPH[pi][sl])) { mark(pi, sl, 'Sudah ada foto'); view(pi, sl, true); } }); });
  }).catch(function () {});
}
/* true when slot pi of the open form has a photo waiting: the slot must then be saved even if no number was typed (the photo needs the row's id) */
function FCftPhotoPending(pi) { var p = FTPH[pi]; return !!(p && (p.awal || p.akhir)); }
function FCftPhotoBusy() { return FTPH_BUSY > 0; }
/* slot index of a saved row: by PENGISIAN against the form's slots (S0[pi].p), falling back to PENGISIAN-1 */
function FCftSlotOf(row, S0) {
  var p = Number(row.PENGISIAN);
  if (S0) for (var i = 0; i < S0.length; i++) if (Number(S0[i].p) === p) return i;
  return p - 1;
}
/* After the FT rows were saved: upload the pending photos to the rows the server returned.
 * A photo is removed from FTPH only once its upload succeeded, so after a failure the user can press Simpan again to retry.
 * Rejects with the first error (message lists how many failed). */
function FCftPhotoUpload(saved, S0) {
  var jobs = [], errs = [];
  (saved || []).forEach(function (row) {
    var pi = FCftSlotOf(row, S0), ph = FTPH[pi]; if (!row.ID) return;
    if (S0 && S0[pi] && !S0[pi].id) S0[pi].id = row.ID;           // a retry updates this row instead of creating a new one
    if (!ph) return;
    ['awal', 'akhir'].forEach(function (sl) {
      if (!ph[sl]) return;
      var b64 = ph[sl];
      jobs.push(fetch('/api/ft-photo/' + row.ID + '/' + sl, { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + S.token }, body: JSON.stringify({ image: b64 }) })
        .then(function (r) { if (!r.ok) return r.json().catch(function () { return {}; }).then(function (j) { throw new Error(j.error || ('HTTP ' + r.status)); }); })
        .then(function () { if (FTPH[pi] && FTPH[pi][sl] === b64) { delete FTPH[pi][sl]; if (!FTPH[pi].awal && !FTPH[pi].akhir) delete FTPH[pi]; }
          var st = FTPH_M && FTPH_M.querySelector('[data-pst="' + pi + '"][data-sl="' + sl + '"]'); if (st) st.textContent = 'Terunggah ✓'; },
          function (e) { errs.push(FTPH_LAB[sl] + ' pengisian ' + row.PENGISIAN + ': ' + (e && e.message || 'gagal')); }));
    });
  });
  return Promise.all(jobs).then(function () {
    if (errs.length) throw new Error(errs.join('; '));
    return jobs.length;
  });
}
/* persistent message inside the open FT form after a failed photo upload (the form stays open, photos stay pending) */
function FCftPhotoFail(M, e) {
  var box = M && M.querySelector('.tf'); if (!box) { try { toast('⚠ Foto gagal diunggah: ' + e.message, 8000); } catch (x) {} return; }
  var b = M.querySelector('#ffPhErr');
  if (!b) { b = document.createElement('div'); b.id = 'ffPhErr'; b.setAttribute('role', 'alert'); b.setAttribute('style', 'margin:0 0 12px;padding:10px 12px;border-radius:10px;background:#fef2f2;color:#991b1b;font-size:13px;line-height:1.4'); box.insertBefore(b, box.firstChild); }
  b.textContent = 'Angka sudah tersimpan, tetapi foto GAGAL diunggah (' + e.message + '). Cek sinyal lalu tekan Simpan lagi.';
  try { b.scrollIntoView({ block: 'nearest' }); } catch (x) {}
}

/* ---- Foto flowmeter akhir on the web Form Transfer (optional on the web; the field app sends it with the transfer).
 * Same compression as the FT report; the photo is uploaded to POST /api/transfer-photo/:id after the transfer is saved. ---- */
var TRPH = null, TRPH_BUSY = 0;   // pending photo (base64) of the open transfer form
function FCtrfPhotoHtml() {
  return '<div class="field mt"><label>Foto flowmeter akhir</label><div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap">' +
    '<label class="btn ghost sm" style="margin:0;cursor:pointer">Ambil / pilih<input type="file" accept="image/*" capture="environment" hidden id="tPh"></label>' +
    '<button type="button" class="btn ghost sm hidden" id="tPv">Lihat</button><span class="mu" id="tPs"></span></div></div>';
}
function FCtrfPhotoBind(M, r) {
  TRPH = null; TRPH_BUSY = 0;
  var inp = M.querySelector('#tPh'), pv = M.querySelector('#tPv'), st = M.querySelector('#tPs');
  if (!inp) return;
  var mark = function (t) { if (st) st.textContent = t; };
  if (r && r.FOTO_ADA) { mark('Sudah ada foto'); pv.classList.remove('hidden'); }
  inp.onchange = function () {
    var f = inp.files && inp.files[0]; if (!f) return;
    inp.value = '';                                            // the same file can be picked again
    mark('Memproses…'); TRPH_BUSY++;
    FCphotoCompress(f).then(function (b64) { TRPH = b64; mark('Siap diunggah (' + Math.round(b64.length * 0.75 / 1024) + ' KB)'); pv.classList.remove('hidden'); })
      .catch(function (e) { mark('⚠ ' + e.message); })
      .then(function () { TRPH_BUSY = Math.max(0, TRPH_BUSY - 1); });
  };
  pv.onclick = function () {
    if (TRPH) return FCftPhotoShow('data:image/jpeg;base64,' + TRPH);
    if (r && r.ID) fetch('/api/transfer-photo/' + r.ID, { headers: { authorization: 'Bearer ' + S.token } })
      .then(function (x) { if (!x.ok) throw new Error('Foto tidak bisa dimuat'); return x.blob(); })
      .then(function (b) { FCftPhotoShow(URL.createObjectURL(b)); }).catch(function (e) { toast(e.message); });
  };
}
function FCtrfPhotoBusy() { return TRPH_BUSY > 0; }
/* Upload the pending photo to the saved transfer. Resolves true when a photo was uploaded, false when none was pending. */
function FCtrfPhotoUpload(id) {
  var b64 = TRPH; if (!b64 || !id) return Promise.resolve(false);
  return fetch('/api/transfer-photo/' + id, { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + S.token }, body: JSON.stringify({ image: b64 }) })
    .then(function (x) { if (!x.ok) return x.json().catch(function () { return {}; }).then(function (j) { throw new Error(j.error || ('HTTP ' + x.status)); }); })
    .then(function () { if (TRPH === b64) TRPH = null; return true; });
}
