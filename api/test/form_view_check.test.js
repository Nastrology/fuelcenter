import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const html = fs.readFileSync(new URL("../public/index.html", import.meta.url), "utf8");
const app = fs.readFileSync(new URL("../public/js/main.js", import.meta.url), "utf8");
const recv = fs.readFileSync(new URL("../public/fc-recv.js", import.meta.url), "utf8");

test("admin melihat isi form lengkap sebelum DONE CHECK, tanpa approval GL", () => {
  assert.match(app, /function rekPreviewHtml\(f,r\)/);
  assert.match(app, /Isi Form Refueling/);
  assert.match(app, /Preview sebelum cek admin/);
  for (const label of ["Penerimaan Solar", "Flow Meter Awal", "Flow Meter Akhir",
    "Sounding/Stock Awal", "Sounding/Stock Akhir", "Total Pengeluaran", "Deviasi",
    "Operator", "Fuelman pendamping", "Sounding closing form", "Kode Unit", "KM/HM", "Liter"])
    assert.ok(app.includes(label), label);
  assert.match(app, /id="rkCheck" disabled title="Lihat isi form dulu">DONE CHECK/);
  assert.doesNotMatch(app.slice(app.indexOf("function rekapanDetail"), app.indexOf("function pgRekapan")), /rkApprove|rkGlPick/);
  assert.match(app, /b\.innerHTML=rekPreviewHtml\(f,r\)/);
  assert.match(app, /btn\.disabled=false/);
  assert.match(app, /Isi form gagal dimuat/);
});

test("Form Refueling tidak masuk Approval Dokumen / Approve Semua, Rekapan Transfer tetap", () => {
  assert.doesNotMatch(app, /jenis:'Form Refueling'/);
  assert.doesNotMatch(app, /kpiU\('Form Refueling'/);
  assert.match(app, /jenis:'Rekapan Transfer'/);
  assert.match(app, /trfs\.forEach\(function\(f\)\{ chain=chain\.then\(function\(\)\{ return run\('apiRekapanApprove'/);
  assert.doesNotMatch(app, /forms\.concat\(trfs\)\.forEach/);
});

test("Download/Print + QR aktif setelah DONE CHECK Admin Fuel, receiver aman, cache ag1", () => {
  assert.match(app, /Preview saja\. Download \/ Print aktif setelah DONE CHECK Admin Fuel/);
  assert.match(app, /\(f\.status==='DONE CHECK'\|\|f\.status==='APPROVE'\)\?'<button class="btn" id="rkPrint">Download \/ Print<\/button>':rkbLockBtn\('Download \/ Print'\)/);
  assert.match(app, /if\(f\.status==='DONE CHECK'\|\|f\.status==='APPROVE'\) rekQrs\(f/);
  assert.doesNotMatch(recv, /rkPreview|rekPreviewHtml/);
  assert.match(html, /main\.js\?v=20270101ms1/);
});
