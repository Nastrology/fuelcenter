import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
const html = fs.readFileSync(new URL("../public/index.html", import.meta.url), "utf8");
const app = fs.readFileSync(new URL("../public/js/main.js", import.meta.url), "utf8");
const recv = fs.readFileSync(new URL("../src/receiving.js", import.meta.url), "utf8");
const rpc = fs.readFileSync(new URL("../src/rpc.js", import.meta.url), "utf8");

test("Approval Dokumen di bawah RKB, admin sama seperti GL", () => {
  const rkb = html.indexOf('data-p="fu-rkb"');
  const ap = html.indexOf('data-p="fu-rkb-approval"');
  assert.ok(rkb > 0 && ap > rkb);
  assert.match(html, /class="sb-it apDokOnly" data-p="fu-rkb-approval"/);
  assert.match(app, /function isApprovalUser\(\)\{ return isGlUser\(\)\|\|\['ADMIN','SCM'\]/);
  assert.match(app, /\.apDokOnly/);
});

test("Approve Semua tampil untuk ADMIN/SCM dan GL, RKB tetap GL yang approve di detail", () => {
  assert.match(app, /id="apDokAll">Approve Semua/);
  assert.match(app, /function apDokApproveSemua\(\)\{\s+if\(!isApprovalUser\(\)\)/);
  // admin: Download Report dan Approve Semua berdampingan di header
  assert.ok(app.indexOf('id="apDokReport"') < app.indexOf('id="apDokAll"'));
  assert.match(app, /id="rkApAll">Approve Semua/);
  assert.match(app, /isGlUser\(\)&&rkbMine\(x\)\?'<button class="btn ghost" id="rkApReject"/);
});

test("Approve Semua hanya dokumen eligible, RKB/Kelengkapan dilewati wajib buka detail", () => {
  assert.match(app, /r\.jenis==='Deviasi Penerimaan'&&r\.id\) eligible\.push\(r\)/);
  assert.match(app, /r\.jenis==='Rekapan Transfer'&&r\.approve\) eligible\.push\(r\)/);
  assert.match(app, /Wajib buka detail RKB dulu/);
  assert.match(app, /Wajib buka detail Kelengkapan FT dulu/);
  assert.match(app, /Approve hanya GL terpilih/);
  // konfirmasi jumlah + rincian per jenis, ikut filter Search aktif, anti dobel klik
  assert.match(app, /confirmBox\('Approve Semua','Approve '\+eligible\.length/);
  assert.match(app, /function apDokRowsTerfilter\(\)/);
  assert.match(app, /fc-dshow-search input/);
  assert.match(app, /b\.disabled=true; b\.textContent='Memproses…'/);
  assert.match(app, /apDokHasil\(ok,dilewati,gagal\)/);
});

test("bulk deviasi backend satu transaksi, aturan sama, idempotent", () => {
  assert.match(recv, /\/PENERIMAAN\/approval-semua/);
  assert.match(recv, /pg_advisory_xact_lock\(hashtext\('receivings'\)\)/);
  assert.match(recv, /sudah \$\{hit\.approval_status\}/);
  assert.match(recv, /ditujukan ke GL/);
  assert.match(recv, /bulk: true/);
  assert.match(rpc, /apiRecvApprovalSemua/);
});

test("admin report + approve/tolak deviasi di Approval Dokumen", () => {
  assert.match(app, /function isApprovalAdmin\(\)/);
  assert.match(app, /id="apDokReport">Download Report/);
  assert.match(app, /function apDokDownloadReport\(\)/);
  assert.match(recv, /Admin\/SCM: semua dokumen \+ boleh approve\/tolak deviasi/);
});

const presisi = fs.readFileSync(new URL("../src/presisi.js", import.meta.url), "utf8");
test("Print Rekapan Transfer: dialog tanggal+shift+GL, BA nomor otomatis, print terkunci sebelum GL approve", () => {
  assert.match(app, /\$\('#tfRekap'\)\.onclick=trfRekapDialog/);
  assert.match(app, /function trfRekapDialog\(\)/);
  assert.match(app, /GL approval/);
  assert.match(app, /ft:'TRANSFER'/);
  assert.match(app, /BERITA ACARA TRANSFER STOCK/);
  assert.match(app, /telah dilakukan transfer stock antar tangki/);
  assert.match(app, /Total keluar dari tandon/);
  assert.match(app, /Flow Akhir Jalur/);
  assert.match(app, /f\.status==='APPROVE'\?'<button class="btn" id="trPrint">/);
  assert.match(presisi, /\/FUEL\/TRANSFER\//);
  assert.match(presisi, /rekapan_transfer_no/);
  assert.match(presisi, /r\.get\("\/rekapan-transfer"/);
  assert.match(rpc, /apiRekapanTransfer/);
});

test("Rekapan Transfer masuk Approval Dokumen hanya saat menunggu, APPROVE pindah Arsip BA", () => {
  assert.match(app, /jenis:'Rekapan Transfer'/);
  assert.match(app, /isTrfRekF\(f\)&&f\.status!=='APPROVE'&&\(admin\|\|rkbMine\(f\)\)/);
  assert.match(app, /buka:function\(\)\{ trfRekapDetail\(f\); \}/);
  // bukan form refueling: disaring dari halaman Form Refueling
  assert.match(app, /filter\(function\(f\)\{ return !isTrfRekF\(f\); \}\)/);
});

test("tombol Approve/Tolak deviasi di list+modal untuk ADMIN/SCM/GL, Approve Semua menulis alasan gagal", () => {
  assert.match(app, /apDokAksiHtml\(r,i\)/);
  assert.match(app, /isApprovalUser\(\)\?'<button class="btn ghost" data-close>Tutup<\/button><button class="btn ghost" id="rvApReject">Tolak/);
  assert.match(app, /data-ap-ok=/);
  assert.match(app, /approve:function\(\)\{ return run\('apiRecvApprovalSave',S\.token,r\.ID,'APPROVE'\)/);
  assert.match(app, /tolak:function\(\)\{ return run\('apiRecvApprovalSave',S\.token,r\.ID,'REJECT'\)/);
  assert.match(recv, /adminAp/);
  assert.match(app, /if\(dilewati\.length\|\|gagal\.length\) apDokHasil\(ok,dilewati,gagal\)/);
  assert.doesNotMatch(app, /catch\(function\(\)\{gagal\+\+;\}\)/);
});

test("roleAsli dibaca dari jalur backend yang benar + tab lama diberi banner versi baru", () => {
  // login/apiCheck: S.user.roleAsli; apiFuelInit: F.init.user.roleAsli (bukan F.init.roleAsli)
  assert.match(app, /S\.user&&S\.user\.roleAsli/);
  assert.match(app, /F\.init\.user&&F\.init\.user\.roleAsli/);
  assert.match(app, /F\.init\.user&&F\.init\.user\.jabatan/);
  // SCM (Ocep) harus lolos isApprovalUser/isApprovalAdmin, bukan hanya ADMIN hasil pageRole
  assert.match(app, /function isApprovalAdmin\(\)\{ return !isGlUser\(\)&&\['ADMIN','SCM'\]/);
  // tab yang terbuka sebelum deploy: banner muat ulang saat versi main.js berubah, tanpa auto-reload
  assert.match(app, /function fcCekVersiBaru\(\)/);
  assert.match(app, /fcVerBaru/);
  assert.match(app, /Versi baru FuelCenter tersedia/);
  assert.match(html, /main\.js\?v=20270102ap4/);
});

test("card Approval Dokumen 1 baris: 4 card grid k4, bukan k3 (3+1)", () => {
  assert.match(app, /kpis k4">'\+kpiU\(.RKB./);
  assert.doesNotMatch(app, /kpis k3">'\+kpiU\(.RKB./);
  for (const j of ['RKB','Deviasi Penerimaan','Rekapan Transfer','Kelengkapan FT'])
    assert.match(app, new RegExp("kpiU\\('"+j+"',String\\(cnt\\('"+j+"'\\)\\),'menunggu'"));
});
