import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
const html = fs.readFileSync(new URL("../public/index.html", import.meta.url), "utf8");
const app = fs.readFileSync(new URL("../public/js/main.js", import.meta.url), "utf8");

test("Arsip BA di sidebar Perencanaan & Dokumen, di bawah Approval Dokumen", () => {
  const ap = html.indexOf('data-p="fu-rkb-approval"');
  const ar = html.indexOf('data-p="fu-arsip-ba"');
  assert.ok(ap > 0 && ar > ap);
  assert.match(html, /class="sb-it apDokOnly" data-p="fu-arsip-ba"/);
  assert.match(app, /\['Perencanaan & Dokumen',\['fu-rkb','tg:Berita Acara','fu-rkb-approval','fu-arsip-ba'\]\]/);
  assert.match(app, /'fu-arsip-ba':pgArsipBa/);
  assert.match(html, /main\.js\?v=20270102ap4/);
});

test("Approval Dokumen hanya menunggu, APPROVE tidak numpuk di sana, Form Refueling tidak masuk", () => {
  assert.doesNotMatch(app, /jenis:'Form Refueling'/);
  assert.match(app, /isTrfRekF\(f\)&&f\.status!=='APPROVE'&&\(admin\|\|rkbMine\(f\)\)/);
  assert.match(app, /f\.jenis!=='INSPEKSI'&&f\.status!=='APPROVE'&&\(admin\|\|rkbMine\(f\)\)/);
  assert.match(app, /rkbPending\(r\)&&\(admin\|\|rkbMine\(r\)\)/);
});

test("Arsip BA tab lengkap, hanya dokumen selesai, tidak dobel", () => {
  assert.match(app, /ARSIP_TABS=\[\['','Semua'\],\['REFUELING','Refueling'\],\['PENERIMAAN','Penerimaan'\],\['TRANSFER','Transfer'\],\['LIMBAH','Limbah'\],\['RKB','RKB'\],\['LAIN','BA lain'\]\]/);
  assert.match(app, /F\.rekForms\.filter\(function\(f\)\{ return f\.status==='APPROVE'\|\|\(!isTrfRekF\(f\)&&f\.status==='DONE CHECK'\); \}\)/);
  // penerimaan full approve: APPROVED, atau status kosong + analisa tidak merah
  assert.match(app, /r\.APPROVAL_STATUS==='APPROVED'\|\|\(!r\.APPROVAL_STATUS&&!\(r\.ANALISA&&r\.ANALISA\.merah\)\)/);
  // Non-PO semua jenis yang sudah direview GL, bukan LIMBAH saja
  assert.match(app, /\(x\[3\]\|\|\[\]\)\.filter\(function\(r\)\{ return !!r\.REV_GL; \}\)/);
  assert.match(app, /r\.approval==='APPROVED'/);
  // kelengkapan workshop APPROVE + inspeksi TERCATAT
  assert.match(app, /f\.status==='APPROVE'\|\|\(f\.jenis==='INSPEKSI'&&f\.status==='TERCATAT'\)/);
  // BA tersimpan semua key + BAST selesai TTD
  assert.match(app, /runC\('apiBaDocs',S\.token,'\*'\)/);
  assert.match(app, /runC\('apiBast',S\.token\)/);
  assert.match(app, /filter\(function\(b\)\{ return !!b\.feedback; \}\)/);
  assert.match(app, /key:'BADOC\|'\+doc\.id/);
  assert.match(app, /key:'BAST\|'\+b\.id/);
  assert.match(app, /var push=function\(r\)\{ if\(seen\[r\.key\]\) return; seen\[r\.key\]=1; rows\.push\(r\); \};/);
});

test("Arsip BA filter nomor jenis tanggal shift, aksi Lihat + Print PDF, data terkunci", () => {
  for (const id of ["arsQ", "arsJenis", "arsDari", "arsSampai", "arsShift", "arsReset"])
    assert.match(app, new RegExp('id="' + id + '"'));
  assert.match(app, /data-ars-lihat=/);
  assert.match(app, /data-ars-print=/);
  assert.match(app, />Print PDF<\/button>/);
  assert.doesNotMatch(app, /Hanya dokumen full approve\. Data terkunci, print PDF dari sini\./);
  assert.match(app, /<h2>Arsip BA<\/h2><\/div>/);
  // Lihat arsip penerimaan/limbah/RKB hanya baca: tidak ada Edit/Hapus/Approve di modalnya
  const lihat = app.slice(app.indexOf("function arsipRecvLihat"), app.indexOf("function pgArsipBa"));
  assert.doesNotMatch(lihat, /Edit|Hapus|APPROVE<\/button>|DONE CHECK/);
});

test("Print PDF Arsip memakai print BA header/footer/QR tiap jenis", () => {
  assert.match(app, /print:function\(\)\{ if\(trf\) trfRekapPrint\(f\); else rekapanPrint\(f\); \}/);
  assert.match(app, /print:function\(\)\{ recvBukti\(r\); \}/);
  assert.match(app, /if\(limb\) nonpoLimbahPrint\(r\); else arsipNonpoPrint\(r\);/);
  assert.match(app, /print:function\(\)\{ bauPrint\(doc\); \}/);
  assert.match(app, /print:function\(\)\{ bastPrint\(b\); \}/);
  assert.match(app, /print:function\(\)\{ rkbPrint\(r\); \}/);
  assert.match(app, /kelPrint\(f\)/);
  // QR tanda tangan BA Penerimaan + Limbah (dulu kosong)
  assert.match(app, /kunci:'RECV\|'\+r\.ID\+'\|fuelman'/);
  assert.match(app, /kunci:'RECV\|'\+r\.ID\+'\|gl'/);
  assert.match(app, /kunci:'LIMBAH\|'\+r\.ID\+'\|dibuat'/);
  assert.match(app, /kunci:'LIMBAH\|'\+r\.ID\+'\|gl'/);
  assert.match(app, /function baDoc\(title,pages,css,note\)/);
});

test("Arsip BA card total tiap jenis, tab pill hilang, tombol hide klik baris", () => {
  assert.match(app, /id="arsCards"/);
  assert.match(app, /data-ars-card=/);
  assert.doesNotMatch(app, /data-ars-tab|id="arsTabs"/);
  assert.match(app, /id="arsJenis"/);
  assert.match(app, /<th>Jenis<\/th>/);
  assert.match(app, /data-ars-row=/);
  assert.match(app, /<span data-ars-aksi="[^"]*" hidden>|data-ars-aksi="'\+i\+'" hidden/);
  assert.match(app, /ars-open/);
});

test("Arsip BA hidden sebelum 2 Jan 2027, reversible, Approval/print penerimaan utuh", () => {
  assert.match(app, /var ARSIP_MULAI=.2027-01-02.;/);
  assert.match(app, /rows=rows\.filter\(function\(r\)\{ return r\.tgl>=ARSIP_MULAI; \}\);/);
  const arsip = app.slice(app.indexOf("function pgArsipBa"), app.indexOf("function arsipDraw"));
  assert.match(arsip, /ARSIP_MULAI/);
  assert.match(app, /id="rvdB">Bukti \/ Print BA<\/button>/);
  assert.match(app, /rvdB[\s\S]*?onclick=function... recvBukti/);
});
