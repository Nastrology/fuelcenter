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
