/* Rekap Daily: Input Flowmeter | Closing Stock (Ocep 2026-12-30).
   Tabel persis rekap teman-teman. Klik Flow Akhir: kalkulator tambahan liter.
   Hanya General/Admin/GL (server juga menolak mode/role lain). */
var RKD = { tab: 'flow', tanggal: '', shift: 1, data: null, calc: null };
function rkdApi(path, opt) {
  opt = opt || {};
  return fetch(path, { method: opt.method || 'GET',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + S.token },
    body: opt.body ? JSON.stringify(opt.body) : undefined })
    .then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) {
      if (!r.ok) throw new Error(j.error || ('HTTP ' + r.status)); return j; }); });
}
function rkdN(v) { return v === null || v === undefined ? '-' : n0(v); }
function rkdDev(v) {
  if (v === null || v === undefined) return '-';
  v = Math.round(v);
  if (v === 0) return '<span style="background:#dff2d8;font-weight:700;padding:1px 6px">0</span>';
  return '<span style="color:' + (v < 0 ? '#b91c1c' : '#15803d') + ';font-weight:700">' + nf.format(v) + '</span>';
}
function rkdPct(v) { return v === null || v === undefined ? '-' : (v * 100).toFixed(2).replace('.', ',') + '%'; }

function pgRekapDaily() {
  if (!RKD.tanggal) RKD.tanggal = fuToday();
  $('#page').innerHTML = pageH('Rekap Daily', '', '') +
    '<div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-bottom:10px">' +
    '<button type="button" class="btn sm" id="rkdTabFlow">Input Flowmeter</button>' +
    '<button type="button" class="btn sm ghost" id="rkdTabClosing">Closing Stock</button>' +
    '<span style="flex:1"></span>' +
    '<input type="date" id="rkdTanggal" value="' + RKD.tanggal + '" aria-label="Tanggal">' +
    '<select id="rkdShift" aria-label="Shift"><option value="1"' + (RKD.shift === 1 ? ' selected' : '') + '>Shift 1</option>' +
    '<option value="2"' + (RKD.shift === 2 ? ' selected' : '') + '>Shift 2</option></select>' +
    '<span id="rkdSs6Info" class="mu" style="font-size:12px"></span>' +
    '<button type="button" class="btn sm" id="rkdUpdateSs6" title="Tarik transaksi SS6 tanggal dan shift yang sedang dilihat dari Portal SS6. Basis SS6 saja: mirror APK tidak ikut, baris yang hilang di portal tidak ikut hitung.">\u27f3 Update Data dari Portal SS6</button>' +
    '<button type="button" class="btn ghost sm" id="rkdXls">Export Excel</button>' +
    '<button type="button" class="btn ghost sm" id="rkdPrint">Print</button></div>' +
    '<div id="rkdBody"><div class="empty">Memuat…</div></div>' +
    '<div id="rkdHist"></div>';
  var setTab = function (t) { RKD.tab = t; rkdDraw(); };
  $('#rkdTabFlow').onclick = function () { setTab('flow'); };
  $('#rkdTabClosing').onclick = function () { setTab('closing'); };
  $('#rkdTanggal').onchange = function () { RKD.tanggal = this.value; rkdLoad(); };
  $('#rkdShift').onchange = function () { RKD.shift = +this.value; rkdLoad(); };
  if (!F.gl) runC('apiGlList', S.token).then(function (g) { F.gl = g; }).catch(function () { F.gl = []; });
  $('#rkdXls').onclick = rkdExport;
  $('#rkdPrint').onclick = rkdPrint;
  $('#rkdUpdateSs6').onclick = rkdUpdateSs6;
  rkdSs6Status();
  rkdLoad();
}
function rkdSs6InfoTxt(R) {
  if (!R || !R.terakhir) return 'Portal SS6: belum pernah update';
  return 'Portal SS6 terakhir update ' + R.terakhir + (R.tanggal ? ' \u00b7 ' + R.tanggal + ' Shift ' + R.shift : '') + (R.ok === false ? ' (gagal)' : '') +
    (R.dibaca ? ' \u00b7 ' + n0(R.dibaca) + ' dibaca, ' + n0(R.baru || 0) + ' baru, ' + n0(R.diperbarui || 0) + ' diperbarui' : '');
}
function rkdSs6Status() {
  rkdApi('/api/review/portal/status').then(function (R) {
    var el = $('#rkdSs6Info'); if (el) el.textContent = rkdSs6InfoTxt(R);
  }).catch(function () {});
}
function rkdUpdateSs6() {
  var btn = $('#rkdUpdateSs6'); if (btn) btn.disabled = true;
  // Hanya tanggal dan shift yang sedang dilihat.
  loading(true, 'Update data Portal SS6 ' + RKD.tanggal + ' Shift ' + RKD.shift + '\u2026');
  rkdApi('/api/review/portal/tarik', { method: 'POST', body: { tanggal: RKD.tanggal, shift: RKD.shift } })
    .then(function (R) {
      loading(false); if (btn) btn.disabled = false;
      toast('Portal SS6 ' + R.tanggal + ' Shift ' + R.shift + ': ' + n0(R.dibaca) + ' dibaca, ' + n0(R.baru) + ' baru, ' + n0(R.diperbarui) + ' diperbarui' +
        (R.dinonaktifkan ? ', ' + n0(R.dinonaktifkan) + ' tidak ada di SS6 (tidak ikut hitung)' : '') +
        (R.dilewati ? ', ' + n0(R.dilewati) + ' dilewati' : '') + ' \u00b7 basis SS6 saja', 7000);
      rkdSs6Status(); rkdLoad();
    })
    .catch(function (e) { loading(false); if (btn) btn.disabled = false; fail(e); rkdSs6Status(); });
}
function rkdLoad() {
  loading(true, 'Memuat Rekap Daily…');
  rkdApi('/api/rekap-daily?tanggal=' + RKD.tanggal + '&shift=' + RKD.shift)
    .then(function (d) { loading(false); RKD.data = d; if (S.page !== 'fu-rekap-daily') return; rkdDraw(); })
    .catch(function (e) { loading(false); fail(e); });
}
function rkdDraw() {
  $('#rkdTabFlow').className = 'btn sm' + (RKD.tab === 'flow' ? '' : ' ghost');
  $('#rkdTabClosing').className = 'btn sm' + (RKD.tab === 'closing' ? '' : ' ghost');
  var d = RKD.data;
  if (!d) { $('#rkdBody').innerHTML = '<div class="empty">Data belum termuat.</div>'; return; }
  $('#rkdBody').innerHTML = RKD.tab === 'flow' ? rkdFlowHtml(d) : rkdClosingHtml(d);
  rkdBind();
  var h = d.history || [];
  $('#rkdHist').innerHTML = h.length
    ? '<div class="card rkd-hist-kecil" style="margin-top:8px;padding:8px 12px"><h3 style="margin:0 0 4px;font-size:13px">Riwayat <span class="mu" style="font-size:11px;font-weight:400">(' + h.length + ')</span></h3><div style="max-height:110px;overflow-y:auto">' + h.map(function (x) {
        return '<div style="padding:1px 0;border-bottom:1px solid #eee;font-size:11px;line-height:1.35">' +
          esc(x.detail) + ' · ' + esc(x.by) + ' · ' +
          esc(new Date(x.at).toLocaleString('id-ID', { timeZone: 'Asia/Makassar' })) + '</div>';
      }).join('') + '</div></div>' : '';
}
function rkdSelHtml(ft, p, s) {
  var klik = s.flowAkhir !== null && s.flowAkhir !== undefined;
  return '<td class="r num">' + rkdN(s.flowAwal) + '</td>' +
    '<td class="r num" data-rkd-flow="' + ft + '|' + p + '" title="Klik isi / ubah" ' +
    'style="cursor:pointer;background:' + (s.stb ? '#fef3c7' : klik ? '#dff2d8' : '#fff8d6') + ';font-weight:700">' +
    (s.stb ? n0(s.flowAkhir !== null && s.flowAkhir !== undefined ? s.flowAkhir : s.flowAwal) : klik ? n0(s.flowAkhir) : 'Klik isi') +
    '</td>' +
    '<td class="r num">' + (s.qtyFlow ? n0(s.qtyFlow) : '-') + '</td>' +
    '<td class="r num" data-rkd-ss6="' + ft + '|' + p + '" title="Klik lihat riwayat transaksi SS6" style="cursor:pointer;color:#0369a1;text-decoration:underline dotted">' + (s.ss6 ? n0(s.ss6) : '0') + '</td>' +
    '<td class="r num">' + rkdDev(s.deviasi) + '</td>';
}
function rkdFlowHtml(d) {
  var t = { q1: 0, s1: 0, q2: 0, s2: 0, qt: 0, st: 0 };
  var rows = d.flow.map(function (r) {
    t.q1 += r[1].qtyFlow; t.s1 += r[1].ss6; t.q2 += r[2].qtyFlow; t.s2 += r[2].ss6;
    t.qt += r.totalFlow; t.st += r.totalSs6;
    return '<tr><td style="background:#fde8dc;font-weight:700;text-align:center">' + esc(r.ft) + '</td>' +
      rkdSelHtml(r.ft, 1, r[1]) + rkdSelHtml(r.ft, 2, r[2]) +
      '<td class="r num"><b>' + (r.totalFlow ? n0(r.totalFlow) : '-') + '</b></td>' +
      '<td class="r num" data-rkd-ss6="' + r.ft + '|0" title="Klik lihat riwayat transaksi SS6" style="cursor:pointer;color:#0369a1;text-decoration:underline dotted"><b>' + n0(r.totalSs6) + '</b></td>' +
      '<td class="r num">' + rkdDev(r.selisih) + '</td></tr>';
  }).join('');
  return '<div class="card"><h3>' + esc(d.tanggal) + ' · SHIFT ' + d.shift + '</h3>' +
    '<div class="tbl-wrap rkd-tbl-full" style="max-height:none;overflow-y:visible;overflow-x:auto"><table class="dense"><thead>' +
    '<tr><th rowspan="2">FT</th><th colspan="5" style="background:#079bd8;color:#fff">PENGISIAN PERTAMA ' +
    '<button type="button" data-rkd-quick-stb="1" title="Quick Fill STB pengisian pertama: flowmeter akhir = flowmeter awal untuk FT yang belum diisi dan tanpa SS6" ' +
    'style="margin-left:8px;padding:2px 10px;border:0;border-radius:999px;background:#fef3c7;color:#92400e;font-size:11px;font-weight:800;cursor:pointer">Quick Fill STB</button></th>' +
    '<th colspan="5" style="background:#cdeedd">PENGISIAN KEDUA ' +
    '<button type="button" data-rkd-quick-stb="2" title="Quick Fill STB pengisian kedua: flowmeter akhir = flowmeter awal untuk FT yang belum diisi dan tanpa SS6" ' +
    'style="margin-left:8px;padding:2px 10px;border:1px solid #f59e0b;border-radius:999px;background:#fef3c7;color:#92400e;font-size:11px;font-weight:800;cursor:pointer">Quick Fill STB</button></th>' +
    '<th colspan="3" style="background:#079bd8;color:#fff">TOTAL</th></tr>' +
    '<tr><th>Flowmeter Awal</th><th>Flowmeter Akhir</th><th>Qty Flow</th><th>Total SS6</th><th>Deviasi</th>' +
    '<th>Flowmeter Awal</th><th>Flowmeter Akhir</th><th>Qty Flow</th><th>Total SS6</th><th>Deviasi</th>' +
    '<th>Total</th><th>Total SS6</th><th>Selisih</th></tr></thead><tbody>' + rows + '</tbody>' +
    '<tfoot><tr style="background:#fff200;font-weight:700"><td></td><td colspan="2">TOTAL</td>' +
    '<td class="r num">' + n0(t.q1) + '</td><td class="r num">' + n0(t.s1) + '</td><td></td>' +
    '<td colspan="2">TOTAL</td><td class="r num">' + n0(t.q2) + '</td><td class="r num">' + n0(t.s2) + '</td><td></td>' +
    '<td class="r num">' + n0(t.qt) + '</td><td class="r num">' + n0(t.st) + '</td><td></td></tr></tfoot>' +
    '</table></div></div>';
}
function rkdClosingHtml(d) {
  var rows = d.closing.map(function (r, i) {
    var isFt = i >= 6;
    // 3 bagian warna pudar: FS10 abu muda, maintank FS11-15 biru muda, FT hijau muda.
    var bg = i === 0 ? '#eef1f4' : isFt ? '#f6f8ec' : '#e8f3fb';
    // Nama FT sama persis tab Input Flowmeter (tanpa awalan FT); kode data tetap.
    var nama = isFt ? r.unit.replace(/^FT /, '') : r.unit;
    return '<tr style="background:' + bg + '"><td style="font-weight:700;background:' + bg + '">' + esc(nama) + '</td>' +
      '<td class="r num">' + rkdN(r.admAwal) + '</td><td class="r num">' + (r.masuk ? n0(r.masuk) : '-') + '</td>' +
      '<td class="r num">' + (r.keluar ? n0(r.keluar) : '-') + '</td>' +
      '<td class="r num"><b>' + rkdN(r.admAkhir) + '</b></td>' +
      (isFt
        ? '<td class="r num" data-rkd-snd="' + esc(r.unit.replace(/^FT /, '')) + '" title="' +
          (r.aktualOtomatisStb ? 'Otomatis STB: sama Total Aktual shift sebelumnya. Klik isi manual untuk timpa.' : 'Klik isi sounding') + '" ' +
          'style="cursor:pointer;background:' + (r.aktualOtomatisStb ? '#fef3c7' : '#fff8d6') + ';font-weight:700">' +
          (r.aktual === null ? 'Klik isi' : n0(r.aktual)) + '</td>'
        : '<td class="r num">' + rkdN(r.aktual) + '</td>') +
      '<td class="r num">' + rkdDev(r.deviasiPerShift) + '</td>' +
      '<td class="r num">' + rkdDev(r.totalDeviasi) + '</td>' +
      '<td class="r num">' + rkdPct(r.persenPerShift) + '</td>' +
      '<td class="r num">' + rkdPct(r.totalPersen) + '</td></tr>';
  }).join('');
  var tot = function (f) { return d.closing.reduce(function (a, x) { return a + (Number(x[f]) || 0); }, 0); };
  var rep = d.report;
  var repHtml = rep
    ? '<div style="margin-top:10px">Report: <b>' + esc(rep.status) + '</b> · GL ' + esc(rep.gl) +
      ' · dibuat ' + esc(rep.by) + (rep.approvedBy ? ' · approve ' + esc(rep.approvedBy) : '') +
      (rep.status !== 'APPROVE' ? ' <button type="button" class="btn sm" id="rkdApprove">Approve GL</button>' : '') + '</div>'
    : '';
  return '<div class="card"><h3>CLOSING STOCK ' + esc(d.tanggal) + ' · SHIFT-0' + d.shift + '</h3>' +
    '<div class="tbl-wrap rkd-tbl-full" style="max-height:none;overflow-y:visible;overflow-x:auto"><table class="dense"><thead>' +
    '<tr><th>Unit / Tandon by SAP</th><th>Total ADM Awal Shift0' + d.shift + '</th><th>IN</th><th>OUT</th>' +
    '<th>Total ADM Akhir Shift0' + d.shift + '</th><th>Aktual ' +
    '<button type="button" data-rkd-quick-stb-closing="1" title="Quick Fill STB Closing: FT tanpa gerak/SS6 yang Aktualnya masih kosong diisi sama Total Aktual shift sebelumnya. Yang sudah isi manual / ada gerak dilewati." ' +
    'style="margin-left:8px;padding:2px 10px;border:1px solid #f59e0b;border-radius:999px;background:#fef3c7;color:#92400e;font-size:11px;font-weight:800;cursor:pointer">Quick Fill STB</button></th><th>Deviasi Per Shift</th>' +
    '<th>Total Deviasi</th><th>Persentase Per Shift</th><th>Total Persentase</th></tr></thead>' +
    '<tbody>' + rows + '</tbody>' +
    '<tfoot><tr style="background:#f5b800;font-weight:700"><td>TOTAL</td>' +
    '<td class="r num">' + n0(tot('admAwal')) + '</td><td></td><td></td>' +
    '<td class="r num">' + n0(tot('admAkhir')) + '</td><td class="r num">' + n0(tot('aktual')) + '</td>' +
    '<td class="r num">' + n0(d.ringkas.totalDeviasiShift) + '</td>' +
    '<td class="r num">' + n0(tot('totalDeviasi')) + '</td><td></td><td></td></tr></tfoot></table></div>' +
    '<table class="dense" style="margin-top:10px"><tbody>' +
    '<tr><td>Stock aktual Tandon 10 - 15</td><td class="r num"><b>' + n0(d.ringkas.stockAktualTandon) + '</b></td></tr>' +
    '<tr><td>Stock aktual Fuel Truck</td><td class="r num"><b>' + n0(d.ringkas.stockAktualFt) + '</b></td></tr>' +
    '<tr><td>Total pengeluaran Fuel Truck</td><td class="r num"><b>' + n0(d.ringkas.totalPengeluaranFt) + '</b></td></tr>' +
    '<tr><td>Total penerimaan solar by FM</td><td class="r num"><b>' + n0(d.ringkas.totalPenerimaanFm) + '</b></td></tr>' +
    '<tr><td>Total Deviasi Shift 0' + d.shift + '</td><td class="r num"><b>' + n0(d.ringkas.totalDeviasiShift) + '</b></td></tr>' +
    '</tbody></table>' + repHtml +
    '<div style="margin-top:12px;text-align:right"><button type="button" class="btn" id="rkdSaveReport">Save Report</button></div></div>';
}
function rkdBind() {
  document.querySelectorAll('[data-rkd-flow]').forEach(function (td) {
    td.onclick = function () {
      var a = td.dataset.rkdFlow.split('|');
      rkdCalc(a[0], +a[1]);
    };
  });
  document.querySelectorAll('[data-rkd-ss6]').forEach(function (td) {
    td.onclick = function () {
      var a = td.dataset.rkdSs6.split('|');
      rkdSs6Riwayat(a[0], +a[1]);
    };
  });
  document.querySelectorAll('[data-rkd-quick-stb]').forEach(function (b) {
    b.onclick = function () { rkdQuickStb(+b.dataset.rkdQuickStb); };
  });
  document.querySelectorAll('[data-rkd-quick-stb-closing]').forEach(function (b) {
    b.onclick = function () { rkdQuickStbClosing(); };
  });
  document.querySelectorAll('[data-rkd-snd]').forEach(function (td) {
    td.onclick = function () { rkdSounding(td.dataset.rkdSnd); };
  });
  var sr = $('#rkdSaveReport'); if (sr) sr.onclick = rkdSaveReport;
  var ap = $('#rkdApprove'); if (ap) ap.onclick = function () {
    rkdApi('/api/rekap-daily/report/' + RKD.data.report.id + '/approve', { method: 'POST', body: {} })
      .then(function () { toast('Report di-approve GL'); rkdLoad(); }).catch(fail);
  };
}

function rkdSs6Riwayat(ft, p) {
  loading(true, 'Memuat riwayat SS6 FT ' + ft + '\u2026');
  rkdApi('/api/rekap-daily/ss6?tanggal=' + encodeURIComponent(RKD.tanggal) +
      '&shift=' + RKD.shift + '&ft=' + encodeURIComponent(ft) + '&pengisian=' + p)
    .then(function (d) {
      loading(false);
      var rows = (d.rows || []).map(function (x, i) {
        return '<tr><td>' + (i + 1) + '</td><td>' + esc(x.jam || '-') + '</td>' +
          '<td><b>' + esc(x.unit_raw || '-') + '</b></td>' +
          '<td class="r num"><b>' + n0(x.volume) + '</b></td>' +
          '<td class="r num">' + (x.hm === null || x.hm === undefined ? '-' : n0(x.hm)) + '</td>' +
          '<td>' + esc(x.lokasi || '-') + '</td><td>' + esc(x.fuelman || '-') + '</td>' +
          '<td>' + esc(x.input_by || '-') + '</td><td>' + esc(x.material || '-') + '</td>' +
          '<td>' + esc(x.gas_station || '-') + '</td>' +
          '<td style="white-space:nowrap">' + esc(x.dibuat_pada || '-') + '</td>' +
          '<td style="font-size:11px">' + esc(x.transaction_id || '-') + '</td></tr>';
      }).join('');
      modal('Riwayat Transaksi SS6 FT ' + ft,
        '<div style="margin-bottom:8px">' + esc(d.tanggal) + ' \u00b7 Shift ' + d.shift +
        (p ? ' \u00b7 Pengisian ' + (p === 1 ? 'Pertama' : 'Kedua') : ' \u00b7 Semua pengisian') +
        ' \u00b7 <b>' + n0(d.jumlah) + ' transaksi</b> \u00b7 Total <b>' + n0(d.total) + ' L</b></div>' +
        (rows
          ? '<div style="overflow:auto;max-height:65vh"><table class="dense" style="min-width:1050px"><thead><tr>' +
            '<th>No</th><th>Jam</th><th>Unit</th><th>Volume (L)</th><th>HM</th><th>Lokasi</th>' +
            '<th>Fuelman</th><th>Input Oleh</th><th>Material</th><th>FT / Gas Station</th>' +
            '<th>Dibuat Pada</th><th>ID Transaksi</th></tr></thead><tbody>' + rows + '</tbody>' +
            '<tfoot><tr style="background:#fff200;font-weight:700"><td colspan="3">TOTAL</td>' +
            '<td class="r num">' + n0(d.total) + '</td><td colspan="8"></td></tr></tfoot></table></div>'
          : '<div class="empty">Tidak ada transaksi SS6 untuk FT ini pada tanggal dan shift tersebut.</div>'),
        '<button class="btn ghost" data-close>Tutup</button>');
    })
    .catch(function (e) { loading(false); fail(e); });
}
function rkdStbPost(ft, p, s) {
  return rkdApi('/api/rekap-daily/flow', { method: 'POST', body: {
    tanggal: RKD.tanggal, shift: RKD.shift, pengisian: p, ft: ft,
    flowAwal: s.flowAwal, expr: '', stb: true } });
}
function rkdQuickStbOne(ft, p) {
  var row = RKD.data.flow.filter(function (x) { return x.ft === ft; })[0];
  var s = row && row[p];
  if (!s || s.flowAwal === null || s.flowAwal === undefined) {
    toast('Flow awal FT ' + ft + ' belum ada. Isi pengisian sebelumnya / shift sebelumnya dulu.', 5000); return;
  }
  if (s.ss6 > 0) { toast('FT ' + ft + ' ada input SS6, tidak bisa STB.', 5000); return; }
  if (!confirm('Quick Fill STB FT ' + ft + ' pengisian ' + (p === 1 ? 'pertama' : 'kedua') +
      '? Flowmeter akhir = flowmeter awal (' + n0(s.flowAwal) + ').')) return;
  loading(true, 'Quick Fill STB FT ' + ft + '\u2026');
  rkdStbPost(ft, p, s).then(function () {
    s.stb = true; s.flowAkhir = s.flowAwal; s.qtyFlow = 0; rkdDraw();
    loading(false); toast('FT ' + ft + ' STB, flow akhir = flow awal ' + n0(s.flowAwal)); rkdLoad();
  }).catch(function (e) { loading(false); fail(e); });
}
function rkdQuickStb(p) {
  var layak = [], adaSs6 = 0, belumAwal = 0, sudahIsi = 0;
  (RKD.data.flow || []).forEach(function (r) {
    var s = r[p];
    if (s.flowAkhir !== null && s.flowAkhir !== undefined) { sudahIsi++; return; }
    if (s.flowAwal === null || s.flowAwal === undefined) { belumAwal++; return; }
    if (s.ss6 > 0) { adaSs6++; return; }
    layak.push(r);
  });
  if (!layak.length) {
    toast('Tidak ada FT yang bisa Quick Fill STB pengisian ' + (p === 1 ? 'pertama' : 'kedua') +
      ' (sudah isi ' + sudahIsi + ', ada SS6 ' + adaSs6 + ', flow awal kosong ' + belumAwal + ').', 6000);
    return;
  }
  if (!confirm('Quick Fill STB pengisian ' + (p === 1 ? 'pertama' : 'kedua') + ' untuk ' + layak.length +
      ' FT yang belum diisi? Flowmeter akhir = flowmeter awal tiap FT. Yang sudah isi / ada SS6 / flow awal kosong dilewati.')) return;
  loading(true, 'Quick Fill STB pengisian ' + p + ' (' + layak.length + ' FT)\u2026');
  var chain = Promise.resolve(), ok = 0, gagal = [];
  layak.forEach(function (r) {
    chain = chain.then(function () {
      return rkdStbPost(r.ft, p, r[p]).then(function () { ok++; r[p].stb = true; r[p].flowAkhir = r[p].flowAwal; r[p].qtyFlow = 0; })
        .catch(function (e) { gagal.push(r.ft + ': ' + e.message); });
    });
  });
  chain.then(function () {
    rkdDraw();
    loading(false);
    toast('Quick Fill STB pengisian ' + p + ': ' + ok + ' FT tersimpan (akhir = awal)' +
      (gagal.length ? ', gagal ' + gagal.join('; ') : ''), gagal.length ? 8000 : 5000);
    rkdLoad();
  });
}
function rkdQuickStbClosing() {
  var layak = [], sudahIsi = 0, tidakLayak = 0;
  (RKD.data.closing || []).slice(6).forEach(function (r) {
    if (r.quickStbClosing) layak.push(r);
    else if (r.aktual !== null && r.aktual !== undefined) sudahIsi++;
    else tidakLayak++;
  });
  if (!layak.length) {
    toast('Tidak ada FT yang bisa Quick Fill STB Closing (sudah isi ' + sudahIsi +
      ', ada gerak/SS6 atau Total Aktual shift sebelumnya kosong ' + tidakLayak + ').', 6000);
    return;
  }
  if (!confirm('Quick Fill STB Closing untuk ' + layak.length +
      ' FT yang belum diisi? Aktual Closing = Total Aktual shift sebelumnya tiap FT. ' +
      'Yang sudah isi manual / ada gerak/SS6 dilewati, tidak ditimpa.')) return;
  loading(true, 'Quick Fill STB Closing (' + layak.length + ' FT)\u2026');
  var chain = Promise.resolve(), ok = 0, gagal = [];
  layak.forEach(function (r) {
    var ft = r.unit.replace(/^FT /, '');
    chain = chain.then(function () {
      return rkdApi('/api/rekap-daily/sounding', { method: 'POST', body: {
        tanggal: RKD.tanggal, shift: RKD.shift, ft: ft, qty: r.aktualSebelumnya } })
        .then(function () { ok++; r.aktual = r.aktualSebelumnya; })
        .catch(function (e) { gagal.push(ft + ': ' + e.message); });
    });
  });
  chain.then(function () {
    rkdDraw();
    loading(false);
    toast('Quick Fill STB Closing: ' + ok + ' FT tersimpan (Aktual = Total Aktual shift sebelumnya)' +
      (gagal.length ? ', gagal ' + gagal.join('; ') : ''), gagal.length ? 8000 : 5000);
    rkdLoad();
  });
}
function rkdCalc(ft, p) {
  var row = RKD.data.flow.filter(function (x) { return x.ft === ft; })[0];
  var s = row[p];
  if (s.flowAwal === null || s.flowAwal === undefined) {
    toast('Flow awal FT ' + ft + ' belum ada. Isi pengisian sebelumnya / shift sebelumnya dulu.', 5000);
    return;
  }
  RKD.calc = { ft: ft, p: p, awal: s.flowAwal, ss6: s.ss6, expr: s.expr || '' };
  var key = function (k, cls) {
    return '<button type="button" data-rkd-key="' + k + '" style="padding:13px;border:0;border-radius:12px;' +
      'font-size:16px;font-weight:700;cursor:pointer;' + (cls || 'background:#f1f5f9') + '">' + k + '</button>';
  };
  modal('FT ' + ft,
    '<div style="max-width:360px;margin:auto;border:1px solid #dbe3ea;border-radius:18px;padding:18px;' +
    'box-shadow:0 10px 28px rgba(15,42,67,.14)">' +
    '<div style="color:#64748b;font-size:12px">Pengisian ' + (p === 1 ? 'Pertama' : 'Kedua') +
    ' · Flow Awal ' + n0(s.flowAwal) + ' · Total SS6 ' + n0(s.ss6) + '</div>' +
    '<div style="background:#f8fafc;border:1px solid #dbe3ea;border-radius:12px;padding:12px;text-align:right;margin-top:10px">' +
    '<small style="color:#64748b">Tambahan liter</small>' +
    '<input id="rkdExpr" value="' + esc(RKD.calc.expr) + '" inputmode="numeric" ' +
    'style="width:100%;border:0;background:transparent;text-align:right;font-size:20px;font-weight:700;outline:none"></div>' +
    '<div style="display:flex;justify-content:space-between;padding:8px 2px;font-size:13px"><span>Total tambahan</span><b id="rkdAdd">0</b></div>' +
    '<div style="display:flex;justify-content:space-between;padding:8px 2px;font-size:13px"><span>Flow Akhir</span><b id="rkdAkhir">' + n0(s.flowAwal) + '</b></div>' +
    '<div id="rkdWarn" style="color:#b45309;font-size:13px;min-height:18px"></div>' +
    '<div style="display:grid;grid-template-columns:repeat(4,1fr);gap:8px">' +
    key('7') + key('8') + key('9') + key('+', 'background:#e0f2fe;color:#0369a1') +
    key('4') + key('5') + key('6') + key('⌫') +
    key('1') + key('2') + key('3') + key('C') +
    key('0') + key('.') + key(',') + key('STB', 'background:#fef3c7;color:#92400e') +
    '<button type="button" id="rkdSave" style="grid-column:span 4;padding:13px;border:0;border-radius:12px;' +
    'background:#079bd8;color:#fff;font-size:16px;font-weight:700;cursor:pointer">Save</button></div>' +
    (s.flowAkhir !== null && s.flowAkhir !== undefined
      ? '<button type="button" id="rkdHapus" class="btn ghost sm" style="margin-top:10px;color:#b91c1c">Hapus input</button>' : '') +
    '</div>',
    '<button class="btn ghost" data-close>Batal</button>');
  var upd = function () {
    var e = $('#rkdExpr').value.replace(/[^0-9+.,]/g, '');
    $('#rkdExpr').value = e; RKD.calc.expr = e;
    var toks = e.split('+').filter(Boolean), valid = toks.length > 0 && toks.every(function (t) {
      return /^(\d+|\d{1,3}(\.\d{3})+)(,\d+)?$/.test(t); });
    RKD.calc.valid = valid;
    var total = valid ? toks.reduce(function (a, b) {
      return a + Number(b.replace(/\./g, '').replace(',', '.')); }, 0) : 0;
    $('#rkdAdd').textContent = n0(total);
    $('#rkdAkhir').textContent = n0(RKD.calc.awal + total);
    var selisihSs6 = total - RKD.calc.ss6;
    $('#rkdWarn').textContent = e && !valid
      ? 'Format belum valid. Contoh: 1.000+1.200+1029'
      : !e || !selisihSs6 ? ''
      : selisihSs6 > 0
        ? 'Peringatan: selisih ' + n0(selisihSs6) + ' L belum masuk SS6. Tetap bisa Save.'
        : 'Peringatan: Total SS6 lebih ' + n0(-selisihSs6) + ' L dari tambahan. Tetap bisa Save.';
  };
  $('#rkdExpr').addEventListener('input', upd); upd();
  setTimeout(function () { var i = $('#rkdExpr'); if (i) i.focus(); }, 50);
  document.querySelectorAll('[data-rkd-key]').forEach(function (b) {
    b.onclick = function () {
      var k = b.dataset.rkdKey, i = $('#rkdExpr');
      if (k === 'STB') { rkdSaveFlow(true); return; }
      if (k === 'C') i.value = '';
      else if (k === '⌫') i.value = i.value.slice(0, -1);
      else i.value += k;
      upd(); i.focus();
    };
  });
  $('#rkdSave').onclick = function () { rkdSaveFlow(false); };
  var h = $('#rkdHapus');
  if (h) h.onclick = function () {
    if (!confirm('Hapus input FT ' + ft + ' pengisian ' + p + '?')) return;
    rkdApi('/api/rekap-daily/flow', { method: 'DELETE',
      body: { tanggal: RKD.tanggal, shift: RKD.shift, pengisian: p, ft: ft } })
      .then(function () { closeModal(); toast('Input dihapus'); rkdLoad(); }).catch(fail);
  };
}
function rkdSaveFlow(stb) {
  var c = RKD.calc;
  if (stb && c.ss6 > 0) { toast('FT ' + c.ft + ' ada input SS6, tidak bisa STB.', 5000); return; }
  if (!stb && !c.expr) { toast('Ketik tambahan liter dulu.'); return; }
  if (!stb && c.valid === false) { toast('Tambahan liter tidak valid. Contoh: 1.000+1.200+1029'); return; }
  rkdApi('/api/rekap-daily/flow', { method: 'POST', body: {
    tanggal: RKD.tanggal, shift: RKD.shift, pengisian: c.p, ft: c.ft,
    flowAwal: c.awal, expr: c.expr, stb: !!stb } })
    .then(function (r) {
      closeModal();
      toast(r.peringatan ? 'Tersimpan. ' + r.peringatan : 'FT ' + c.ft + ' tersimpan', r.peringatan ? 6000 : 3200);
      rkdLoad();
    }).catch(fail);
}
function rkdSounding(ft) {
  var row = RKD.data.closing.filter(function (x) { return x.unit === 'FT ' + ft; })[0];
  modal('Sounding FT ' + ft,
    '<div class="field"><label>Aktual sounding (L)</label>' +
    '<input id="rkdSndQty" inputmode="numeric" value="' + (row && row.aktual !== null && !row.aktualOtomatisStb ? row.aktual : '') + '" placeholder="' + (row && row.aktualOtomatisStb ? 'Otomatis STB ' + row.aktual : '') + '"></div>',
    '<button class="btn ghost" data-close>Batal</button><span class="sp"></span>' +
    '<button class="btn" id="rkdSndSave">Save</button>');
  $('#rkdSndSave').onclick = function () {
    rkdApi('/api/rekap-daily/sounding', { method: 'POST', body: {
      tanggal: RKD.tanggal, shift: RKD.shift, ft: ft, qty: Number($('#rkdSndQty').value) } })
      .then(function () { closeModal(); toast('Sounding FT ' + ft + ' tersimpan'); rkdLoad(); }).catch(fail);
  };
}
function rkdSaveReport() {
  var glOpts = (F.gl || []).map(function (g) {
    var n = typeof g === 'string' ? g : (g.nama || g.name || '');
    return '<option>' + esc(n) + '</option>';
  }).join('');
  modal('Save Report',
    '<p>Sudah yakin untuk closing ' + esc(RKD.tanggal) + ' shift ' + RKD.shift + '?</p>' +
    '<div class="field"><label>GL pemeriksa report</label>' +
    (glOpts ? '<select id="rkdGl">' + glOpts + '</select>'
            : '<input id="rkdGl" placeholder="Nama GL">') + '</div>',
    '<button class="btn ghost" data-close>Batal</button><span class="sp"></span>' +
    '<button class="btn" id="rkdReportSave">Save Report</button>');
  $('#rkdReportSave').onclick = function () {
    rkdApi('/api/rekap-daily/report', { method: 'POST', body: {
      tanggal: RKD.tanggal, shift: RKD.shift, gl: $('#rkdGl').value } })
      .then(function () { closeModal(); toast('Report tersimpan, menunggu approval GL'); rkdLoad(); })
      .catch(fail);
  };
}
function rkdExport() {
  if (!RKD.data || typeof XLSX === 'undefined') { toast('Data belum siap'); return; }
  var d = RKD.data, wb = XLSX.utils.book_new();
  var flow = [['FT', 'Flow Awal 1', 'Flow Akhir 1', 'Qty Flow 1', 'Total SS6 1', 'Deviasi 1',
    'Flow Awal 2', 'Flow Akhir 2', 'Qty Flow 2', 'Total SS6 2', 'Deviasi 2',
    'Total Flow', 'Total SS6', 'Selisih']].concat(d.flow.map(function (r) {
    return [r.ft, r[1].flowAwal, r[1].flowAkhir, r[1].qtyFlow, r[1].ss6, r[1].deviasi,
      r[2].flowAwal, r[2].flowAkhir, r[2].qtyFlow, r[2].ss6, r[2].deviasi,
      r.totalFlow, r.totalSs6, r.selisih];
  }));
  var closing = [['Unit', 'ADM Awal', 'IN', 'OUT', 'ADM Akhir', 'Aktual',
    'Deviasi Per Shift', 'Total Deviasi', 'Persentase Per Shift', 'Total Persentase']]
    .concat(d.closing.map(function (r) {
      return [r.unit.replace(/^FT /, ''), r.admAwal, r.masuk, r.keluar, r.admAkhir, r.aktual,
        r.deviasiPerShift, r.totalDeviasi, r.persenPerShift, r.totalPersen];
    }));
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(flow), 'Input Flowmeter');
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(closing), 'Closing Stock');
  XLSX.writeFile(wb, 'Rekap-Daily-' + d.tanggal + '-shift' + d.shift + '.xlsx');
}
function rkdPrint() {
  var rep = RKD.data && RKD.data.report;
  if (RKD.tab === 'closing' && (!rep || rep.status !== 'APPROVE')) {
    toast('Print Closing Stock setelah GL approval.', 5000); return;
  }
  window.print();
}
