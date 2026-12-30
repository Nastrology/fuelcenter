/* Rekap Daily: Input Flowmeter | Closing Stock (Ocep 2026-12-30).
   Tabel persis rekap teman-teman. Klik Flow Akhir: kalkulator tambahan liter.
   Hanya General/Admin/GL (server juga menolak mode/role lain). */
var RD = { tab: 'flow', tanggal: '', shift: 1, data: null, calc: null };
function rdApi(path, opt) {
  opt = opt || {};
  return fetch(path, { method: opt.method || 'GET',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + S.token },
    body: opt.body ? JSON.stringify(opt.body) : undefined })
    .then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) {
      if (!r.ok) throw new Error(j.error || ('HTTP ' + r.status)); return j; }); });
}
function rdN(v) { return v === null || v === undefined ? '-' : n0(v); }
function rdDev(v) {
  if (v === null || v === undefined) return '-';
  v = Math.round(v);
  if (v === 0) return '<span style="background:#dff2d8;font-weight:700;padding:1px 6px">0</span>';
  return '<span style="color:' + (v < 0 ? '#b91c1c' : '#15803d') + ';font-weight:700">' + nf.format(v) + '</span>';
}
function rdPct(v) { return v === null || v === undefined ? '-' : (v * 100).toFixed(2).replace('.', ',') + '%'; }

function pgRekapDaily() {
  if (!RD.tanggal) RD.tanggal = fuToday();
  $('#page').innerHTML = pageH('Rekap Daily', '', '') +
    '<div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-bottom:10px">' +
    '<button type="button" class="btn sm" id="rdTabFlow">Input Flowmeter</button>' +
    '<button type="button" class="btn sm ghost" id="rdTabClosing">Closing Stock</button>' +
    '<span style="flex:1"></span>' +
    '<input type="date" id="rdTanggal" value="' + RD.tanggal + '" aria-label="Tanggal">' +
    '<select id="rdShift" aria-label="Shift"><option value="1"' + (RD.shift === 1 ? ' selected' : '') + '>Shift 1</option>' +
    '<option value="2"' + (RD.shift === 2 ? ' selected' : '') + '>Shift 2</option></select>' +
    '<button type="button" class="btn ghost sm" id="rdXls">Export Excel</button>' +
    '<button type="button" class="btn ghost sm" id="rdPrint">Print</button></div>' +
    '<div id="rdBody"><div class="empty">Memuat…</div></div>' +
    '<div id="rdHist"></div>';
  var setTab = function (t) { RD.tab = t; rdDraw(); };
  $('#rdTabFlow').onclick = function () { setTab('flow'); };
  $('#rdTabClosing').onclick = function () { setTab('closing'); };
  $('#rdTanggal').onchange = function () { RD.tanggal = this.value; rdLoad(); };
  $('#rdShift').onchange = function () { RD.shift = +this.value; rdLoad(); };
  if (!F.gl) runC('apiGlList', S.token).then(function (g) { F.gl = g; }).catch(function () { F.gl = []; });
  $('#rdXls').onclick = rdExport;
  $('#rdPrint').onclick = rdPrint;
  rdLoad();
}
function rdLoad() {
  loading(true, 'Memuat Rekap Daily…');
  rdApi('/api/rekap-daily?tanggal=' + RD.tanggal + '&shift=' + RD.shift)
    .then(function (d) { loading(false); RD.data = d; rdDraw(); })
    .catch(function (e) { loading(false); fail(e); });
}
function rdDraw() {
  $('#rdTabFlow').className = 'btn sm' + (RD.tab === 'flow' ? '' : ' ghost');
  $('#rdTabClosing').className = 'btn sm' + (RD.tab === 'closing' ? '' : ' ghost');
  var d = RD.data;
  if (!d) { $('#rdBody').innerHTML = '<div class="empty">Data belum termuat.</div>'; return; }
  $('#rdBody').innerHTML = RD.tab === 'flow' ? rdFlowHtml(d) : rdClosingHtml(d);
  rdBind();
  var h = d.history || [];
  $('#rdHist').innerHTML = h.length
    ? '<div class="card" style="margin-top:12px"><h3>Riwayat</h3>' + h.map(function (x) {
        return '<div style="padding:4px 0;border-bottom:1px solid #eee;font-size:13px">' +
          esc(x.detail) + ' · ' + esc(x.by) + ' · ' +
          esc(new Date(x.at).toLocaleString('id-ID', { timeZone: 'Asia/Makassar' })) + '</div>';
      }).join('') + '</div>' : '';
}
function rdSelHtml(ft, p, s) {
  var klik = s.flowAkhir !== null && s.flowAkhir !== undefined;
  return '<td class="r num">' + rdN(s.flowAwal) + '</td>' +
    '<td class="r num" data-rd-flow="' + ft + '|' + p + '" title="Klik isi / ubah" ' +
    'style="cursor:pointer;background:' + (s.stb ? '#fef3c7' : klik ? '#dff2d8' : '#fff8d6') + ';font-weight:700">' +
    (s.stb ? 'STB' : klik ? n0(s.flowAkhir) : 'Klik isi') + '</td>' +
    '<td class="r num">' + (s.qtyFlow ? n0(s.qtyFlow) : '-') + '</td>' +
    '<td class="r num">' + (s.ss6 ? n0(s.ss6) : '') + '</td>' +
    '<td class="r num">' + rdDev(s.deviasi) + '</td>';
}
function rdFlowHtml(d) {
  var t = { q1: 0, s1: 0, q2: 0, s2: 0, qt: 0, st: 0 };
  var rows = d.flow.map(function (r) {
    t.q1 += r[1].qtyFlow; t.s1 += r[1].ss6; t.q2 += r[2].qtyFlow; t.s2 += r[2].ss6;
    t.qt += r.totalFlow; t.st += r.totalSs6;
    return '<tr><td style="background:#fde8dc;font-weight:700;text-align:center">' + esc(r.ft) + '</td>' +
      rdSelHtml(r.ft, 1, r[1]) + rdSelHtml(r.ft, 2, r[2]) +
      '<td class="r num"><b>' + (r.totalFlow ? n0(r.totalFlow) : '-') + '</b></td>' +
      '<td class="r num"><b>' + n0(r.totalSs6) + '</b></td>' +
      '<td class="r num">' + rdDev(r.selisih) + '</td></tr>';
  }).join('');
  return '<div class="card"><h3>' + esc(d.tanggal) + ' · SHIFT ' + d.shift + '</h3>' +
    '<div class="tbl-wrap"><table class="dense"><thead>' +
    '<tr><th rowspan="2">FT</th><th colspan="5" style="background:#079bd8;color:#fff">PENGISIAN PERTAMA</th>' +
    '<th colspan="5" style="background:#cdeedd">PENGISIAN KEDUA</th>' +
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
function rdClosingHtml(d) {
  var rows = d.closing.map(function (r, i) {
    var isFt = i >= 6;
    // 3 bagian warna pudar: FS10 abu muda, maintank FS11-15 biru muda, FT hijau muda.
    var bg = i === 0 ? '#eef1f4' : isFt ? '#f6f8ec' : '#e8f3fb';
    // Nama FT sama persis tab Input Flowmeter (tanpa awalan FT); kode data tetap.
    var nama = isFt ? r.unit.replace(/^FT /, '') : r.unit;
    return '<tr style="background:' + bg + '"><td style="font-weight:700;background:' + bg + '">' + esc(nama) + '</td>' +
      '<td class="r num">' + rdN(r.admAwal) + '</td><td class="r num">' + (r.masuk ? n0(r.masuk) : '-') + '</td>' +
      '<td class="r num">' + (r.keluar ? n0(r.keluar) : '-') + '</td>' +
      '<td class="r num"><b>' + rdN(r.admAkhir) + '</b></td>' +
      (isFt
        ? '<td class="r num" data-rd-snd="' + esc(r.unit.replace(/^FT /, '')) + '" title="Klik isi sounding" ' +
          'style="cursor:pointer;background:#fff8d6;font-weight:700">' + (r.aktual === null ? 'Klik isi' : n0(r.aktual)) + '</td>'
        : '<td class="r num">' + rdN(r.aktual) + '</td>') +
      '<td class="r num">' + rdDev(r.deviasiPerShift) + '</td>' +
      '<td class="r num">' + rdDev(r.totalDeviasi) + '</td>' +
      '<td class="r num">' + rdPct(r.persenPerShift) + '</td>' +
      '<td class="r num">' + rdPct(r.totalPersen) + '</td></tr>';
  }).join('');
  var tot = function (f) { return d.closing.reduce(function (a, x) { return a + (Number(x[f]) || 0); }, 0); };
  var rep = d.report;
  var repHtml = rep
    ? '<div style="margin-top:10px">Report: <b>' + esc(rep.status) + '</b> · GL ' + esc(rep.gl) +
      ' · dibuat ' + esc(rep.by) + (rep.approvedBy ? ' · approve ' + esc(rep.approvedBy) : '') +
      (rep.status !== 'APPROVE' ? ' <button type="button" class="btn sm" id="rdApprove">Approve GL</button>' : '') + '</div>'
    : '';
  return '<div class="card"><h3>CLOSING STOCK ' + esc(d.tanggal) + ' · SHIFT-0' + d.shift + '</h3>' +
    '<div class="tbl-wrap"><table class="dense"><thead>' +
    '<tr><th>Unit / Tandon by SAP</th><th>Total ADM Awal Shift0' + d.shift + '</th><th>IN</th><th>OUT</th>' +
    '<th>Total ADM Akhir Shift0' + d.shift + '</th><th>Aktual</th><th>Deviasi Per Shift</th>' +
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
    '<div style="margin-top:12px;text-align:right"><button type="button" class="btn" id="rdSaveReport">Save Report</button></div></div>';
}
function rdBind() {
  document.querySelectorAll('[data-rd-flow]').forEach(function (td) {
    td.onclick = function () {
      var a = td.dataset.rdFlow.split('|');
      rdCalc(a[0], +a[1]);
    };
  });
  document.querySelectorAll('[data-rd-snd]').forEach(function (td) {
    td.onclick = function () { rdSounding(td.dataset.rdSnd); };
  });
  var sr = $('#rdSaveReport'); if (sr) sr.onclick = rdSaveReport;
  var ap = $('#rdApprove'); if (ap) ap.onclick = function () {
    rdApi('/api/rekap-daily/report/' + RD.data.report.id + '/approve', { method: 'POST', body: {} })
      .then(function () { toast('Report di-approve GL'); rdLoad(); }).catch(fail);
  };
}
function rdCalc(ft, p) {
  var row = RD.data.flow.filter(function (x) { return x.ft === ft; })[0];
  var s = row[p];
  if (s.flowAwal === null || s.flowAwal === undefined) {
    toast('Flow awal FT ' + ft + ' belum ada. Isi pengisian sebelumnya / shift sebelumnya dulu.', 5000);
    return;
  }
  RD.calc = { ft: ft, p: p, awal: s.flowAwal, ss6: s.ss6, expr: s.expr || '' };
  var key = function (k, cls) {
    return '<button type="button" data-rd-key="' + k + '" style="padding:13px;border:0;border-radius:12px;' +
      'font-size:16px;font-weight:700;cursor:pointer;' + (cls || 'background:#f1f5f9') + '">' + k + '</button>';
  };
  modal('FT ' + ft,
    '<div style="max-width:360px;margin:auto;border:1px solid #dbe3ea;border-radius:18px;padding:18px;' +
    'box-shadow:0 10px 28px rgba(15,42,67,.14)">' +
    '<div style="color:#64748b;font-size:12px">Pengisian ' + (p === 1 ? 'Pertama' : 'Kedua') +
    ' · Flow Awal ' + n0(s.flowAwal) + ' · Total SS6 ' + n0(s.ss6) + '</div>' +
    '<div style="background:#f8fafc;border:1px solid #dbe3ea;border-radius:12px;padding:12px;text-align:right;margin-top:10px">' +
    '<small style="color:#64748b">Tambahan liter</small>' +
    '<input id="rdExpr" value="' + esc(RD.calc.expr) + '" inputmode="numeric" ' +
    'style="width:100%;border:0;background:transparent;text-align:right;font-size:20px;font-weight:700;outline:none"></div>' +
    '<div style="display:flex;justify-content:space-between;padding:8px 2px;font-size:13px"><span>Total tambahan</span><b id="rdAdd">0</b></div>' +
    '<div style="display:flex;justify-content:space-between;padding:8px 2px;font-size:13px"><span>Flow Akhir</span><b id="rdAkhir">' + n0(s.flowAwal) + '</b></div>' +
    '<div id="rdWarn" style="color:#b45309;font-size:13px;min-height:18px"></div>' +
    '<div style="display:grid;grid-template-columns:repeat(4,1fr);gap:8px">' +
    key('7') + key('8') + key('9') + key('+', 'background:#e0f2fe;color:#0369a1') +
    key('4') + key('5') + key('6') + key('⌫') +
    key('1') + key('2') + key('3') + key('C') +
    key('0') + key('STB', 'background:#fef3c7;color:#92400e') +
    '<button type="button" id="rdSave" style="grid-column:span 2;padding:13px;border:0;border-radius:12px;' +
    'background:#079bd8;color:#fff;font-size:16px;font-weight:700;cursor:pointer">Save</button></div>' +
    (s.flowAkhir !== null && s.flowAkhir !== undefined
      ? '<button type="button" id="rdHapus" class="btn ghost sm" style="margin-top:10px;color:#b91c1c">Hapus input</button>' : '') +
    '</div>',
    '<button class="btn ghost" data-close>Batal</button>');
  var upd = function () {
    var e = $('#rdExpr').value.replace(/[^0-9+]/g, '');
    $('#rdExpr').value = e; RD.calc.expr = e;
    var total = e.split('+').filter(Boolean).reduce(function (a, b) { return a + Number(b); }, 0);
    $('#rdAdd').textContent = n0(total);
    $('#rdAkhir').textContent = n0(RD.calc.awal + total);
    $('#rdWarn').textContent = e && total !== RD.calc.ss6
      ? 'Tambahan tidak sama Total SS6 (' + n0(RD.calc.ss6) + ' L).' : '';
  };
  $('#rdExpr').addEventListener('input', upd); upd();
  setTimeout(function () { var i = $('#rdExpr'); if (i) i.focus(); }, 50);
  document.querySelectorAll('[data-rd-key]').forEach(function (b) {
    b.onclick = function () {
      var k = b.dataset.rdKey, i = $('#rdExpr');
      if (k === 'STB') { rdSaveFlow(true); return; }
      if (k === 'C') i.value = '';
      else if (k === '⌫') i.value = i.value.slice(0, -1);
      else i.value += k;
      upd(); i.focus();
    };
  });
  $('#rdSave').onclick = function () { rdSaveFlow(false); };
  var h = $('#rdHapus');
  if (h) h.onclick = function () {
    if (!confirm('Hapus input FT ' + ft + ' pengisian ' + p + '?')) return;
    rdApi('/api/rekap-daily/flow', { method: 'DELETE',
      body: { tanggal: RD.tanggal, shift: RD.shift, pengisian: p, ft: ft } })
      .then(function () { closeModal(); toast('Input dihapus'); rdLoad(); }).catch(fail);
  };
}
function rdSaveFlow(stb) {
  var c = RD.calc;
  if (stb && c.ss6 > 0) { toast('FT ' + c.ft + ' ada input SS6, tidak bisa STB.', 5000); return; }
  if (!stb && !c.expr) { toast('Ketik tambahan liter dulu.'); return; }
  rdApi('/api/rekap-daily/flow', { method: 'POST', body: {
    tanggal: RD.tanggal, shift: RD.shift, pengisian: c.p, ft: c.ft,
    flowAwal: c.awal, expr: c.expr, stb: !!stb } })
    .then(function (r) {
      closeModal();
      toast(r.peringatan ? 'Tersimpan. ' + r.peringatan : 'FT ' + c.ft + ' tersimpan', r.peringatan ? 6000 : 3200);
      rdLoad();
    }).catch(fail);
}
function rdSounding(ft) {
  var row = RD.data.closing.filter(function (x) { return x.unit === 'FT ' + ft; })[0];
  modal('Sounding FT ' + ft,
    '<div class="field"><label>Aktual sounding (L)</label>' +
    '<input id="rdSndQty" inputmode="numeric" value="' + (row && row.aktual !== null ? row.aktual : '') + '"></div>',
    '<button class="btn ghost" data-close>Batal</button><span class="sp"></span>' +
    '<button class="btn" id="rdSndSave">Save</button>');
  $('#rdSndSave').onclick = function () {
    rdApi('/api/rekap-daily/sounding', { method: 'POST', body: {
      tanggal: RD.tanggal, shift: RD.shift, ft: ft, qty: Number($('#rdSndQty').value) } })
      .then(function () { closeModal(); toast('Sounding FT ' + ft + ' tersimpan'); rdLoad(); }).catch(fail);
  };
}
function rdSaveReport() {
  var glOpts = (F.gl || []).map(function (g) {
    var n = typeof g === 'string' ? g : (g.nama || g.name || '');
    return '<option>' + esc(n) + '</option>';
  }).join('');
  modal('Save Report',
    '<p>Sudah yakin untuk closing ' + esc(RD.tanggal) + ' shift ' + RD.shift + '?</p>' +
    '<div class="field"><label>GL pemeriksa report</label>' +
    (glOpts ? '<select id="rdGl">' + glOpts + '</select>'
            : '<input id="rdGl" placeholder="Nama GL">') + '</div>',
    '<button class="btn ghost" data-close>Batal</button><span class="sp"></span>' +
    '<button class="btn" id="rdReportSave">Save Report</button>');
  $('#rdReportSave').onclick = function () {
    rdApi('/api/rekap-daily/report', { method: 'POST', body: {
      tanggal: RD.tanggal, shift: RD.shift, gl: $('#rdGl').value } })
      .then(function () { closeModal(); toast('Report tersimpan, menunggu approval GL'); rdLoad(); })
      .catch(fail);
  };
}
function rdExport() {
  if (!RD.data || typeof XLSX === 'undefined') { toast('Data belum siap'); return; }
  var d = RD.data, wb = XLSX.utils.book_new();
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
function rdPrint() {
  var rep = RD.data && RD.data.report;
  if (RD.tab === 'closing' && (!rep || rep.status !== 'APPROVE')) {
    toast('Print Closing Stock setelah GL approval.', 5000); return;
  }
  window.print();
}
