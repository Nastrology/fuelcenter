import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
const html = fs.readFileSync(new URL("../public/index.html", import.meta.url), "utf8");
const app = fs.readFileSync(new URL("../public/js/main.js", import.meta.url), "utf8");
const recv = fs.readFileSync(new URL("../src/receiving.js", import.meta.url), "utf8");

test("Approval Dokumen di bawah RKB, admin sama seperti GL", () => {
  const rkb = html.indexOf('data-p="fu-rkb"');
  const ap = html.indexOf('data-p="fu-rkb-approval"');
  assert.ok(rkb > 0 && ap > rkb);
  assert.match(html, /class="sb-it apDokOnly" data-p="fu-rkb-approval"/);
  assert.match(app, /function isApprovalUser\(\)\{ return isGlUser\(\)\|\|\['ADMIN','SCM'\]/);
  assert.match(app, /\.apDokOnly/);
});

test("Approve Semua GL tanpa centang satu-satu, RKB tetap GL yang approve", () => {
  assert.match(app, /id="apDokAll">Approve Semua/);
  assert.match(app, /function apDokApproveSemua\(\)\{\s+if\(!isGlUser\(\)\)/);
  assert.match(app, /id="rkApAll">Approve Semua/);
  assert.match(app, /isGlUser\(\)&&rkbMine\(x\)\?'<button class="btn ghost" id="rkApReject"/);
});

test("admin hanya report teman lapangan di Approval Dokumen", () => {
  assert.match(app, /function isApprovalAdmin\(\)/);
  assert.match(app, /id="apDokReport">Download Report/);
  assert.match(app, /function apDokDownloadReport\(\)/);
  assert.match(recv, /Admin\/SCM: report teman lapangan saja/);
});

const presisi = fs.readFileSync(new URL("../src/presisi.js", import.meta.url), "utf8");
const rpc = fs.readFileSync(new URL("../src/rpc.js", import.meta.url), "utf8");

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

test("tombol Approve/Tolak di tiap baris hanya GL, Approve Semua menulis alasan gagal", () => {
  assert.match(app, /admin\?'':apDokAksiHtml\(r,i\)/);
  assert.match(app, /data-ap-ok=/);
  assert.match(app, /approve:admin\?null:function\(\)\{ return run\('apiRecvApprovalSave',S\.token,r\.ID,'APPROVE'\)/);
  assert.match(app, /tolak:admin\?null:function\(\)\{ return run\('apiRecvApprovalSave',S\.token,r\.ID,'REJECT'\)/);
  assert.match(app, /if\(gagal\) apDokGagal\(ok,alasan\)/);
  assert.doesNotMatch(app, /catch\(function\(\)\{gagal\+\+;\}\)/);
});
