import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const html = fs.readFileSync(new URL("../public/index.html", import.meta.url), "utf8");
const app = fs.readFileSync(new URL("../public/js/main.js", import.meta.url), "utf8");
const recv = fs.readFileSync(new URL("../public/fc-recv.js", import.meta.url), "utf8");

test("admin dan GL melihat isi form lengkap sebelum DONE CHECK / APPROVE", () => {
  assert.match(app, /function rekPreviewHtml\(f,r\)/);
  assert.match(app, /Isi Form Refueling/);
  assert.match(app, /Preview sebelum cek \/ approve/);
  for (const label of ["Penerimaan Solar", "Flow Meter Awal", "Flow Meter Akhir",
    "Sounding/Stock Awal", "Sounding/Stock Akhir", "Total Pengeluaran", "Deviasi",
    "Operator", "Fuelman pendamping", "Sounding closing form", "Kode Unit", "KM/HM", "Liter"])
    assert.ok(app.includes(label), label);
  assert.match(app, /id="rkCheck" disabled title="Lihat isi form dulu">DONE CHECK/);
  assert.match(app, /id="rkApprove" disabled title="Lihat isi form dulu">APPROVE/);
  assert.match(app, /b\.innerHTML=rekPreviewHtml\(f,r\)/);
  assert.match(app, /btn\.disabled=false/);
  assert.match(app, /Isi form gagal dimuat/);
});

test("GL tidak bisa approve Form Refueling dari baris atau Approve Semua tanpa membuka form", () => {
  assert.match(app, /approve:null,.*GL wajib buka dan lihat isi form dulu sebelum APPROVE/);
  assert.match(app, /Form Refueling .* tidak ikut: dibuka dan dilihat satu-satu dulu sebelum approve/);
  assert.match(app, /trfs\.forEach\(function\(f\)\{ chain=chain\.then\(function\(\)\{ return run\('apiRekapanApprove'/);
  assert.doesNotMatch(app, /forms\.concat\(trfs\)\.forEach/);
});

test("preview tidak membuka Download/Print dan QR sebelum GL approve, receiver aman, cache h", () => {
  assert.match(app, /Preview saja\. Download \/ Print tetap terkunci sampai GL approve/);
  assert.match(app, /f\.status==='APPROVE'\?'<button class="btn" id="rkPrint">Download \/ Print<\/button>':rkbLockBtn\('Download \/ Print'\)/);
  assert.match(app, /if\(f\.status==='APPROVE'\) rekQrs\(f/);
  assert.doesNotMatch(recv, /rkPreview|rekPreviewHtml/);
  assert.match(html, /main\.js\?v=20261231nt/);
  assert.match(html, /theme\.css\?v=20261230ycov/);
});
