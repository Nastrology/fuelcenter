// Closing Stock + report closing (Cetak) bisa diklik anak receiving (penerima lapangan), 29 Des 2026.
// Sebelumnya: fu-closing tidak ada di daftar halaman RECEIVING (goPage diam-diam menolak)
// dan GET /api/reports/closing kena blockReceivingMode 403 untuk semua mode RECEIVING.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { closingFieldDayError, isFieldReceiverUser, blockReceivingMode } from "../src/util.js";

const app = fs.readFileSync(new URL("../public/js/main.js", import.meta.url), "utf8");
const recv = fs.readFileSync(new URL("../public/fc-recv.js", import.meta.url), "utf8");
const html = fs.readFileSync(new URL("../public/index.html", import.meta.url), "utf8");
const routes = fs.readFileSync(new URL("../src/report_routes.js", import.meta.url), "utf8");
const theme = fs.readFileSync(new URL("../public/css/theme.css", import.meta.url), "utf8");

const FIELD = { role: "FUELMAN", mode: "RECEIVING", boleh_terima: true };

test("frontend: fu-closing masuk daftar halaman penerima lapangan saja", () => {
  assert.match(recv, /FCmodePages\(base\) \{ return FCfieldRecv\(\) \? \['fu-recv','fu-trf','fu-nonpo','fu-tangki','fu-flow','fu-rcv-snd','fu-closing'\] : base; \}/);
  // daftar RECEIVING non-penerima (MODE_PG) tidak berubah: staff/viewer receiving tetap tidak dapat menu ini
  assert.match(app, /RECEIVING:\['fu-tangki','fu-recv','fu-flow','fu-rcv-snd'\]/);
  // tab penerima 5 menu: Sounding Akhir bisa dibuka dari HP (sidebar disembunyikan), halaman sounding memakai tab yang sama
  assert.match(recv, /var FCRCV_PAGES = \[\['fu-recv', 'PENERIMAAN SOLAR'\], \['fu-trf', 'TRANSFER STOCK'\], \['fu-nonpo', 'NON-PO'\], \['fu-tangki', 'DASHBOARD'\], \['fu-rcv-snd', 'SOUNDING AKHIR'\]\];/);
  assert.match(recv, /FCrcvTabs\('fu-rcv-snd'\)/);
  assert.match(recv, /apiClosingSave/);
  // 5 tab muat HP: tombol boleh menyusut, huruf kecil di layar <=600px
  assert.match(theme, /\.seg\.rcv-tabs button\{height:auto;min-height:40px;min-width:0;/);
  assert.match(theme, /@media \(max-width:600px\)\{\.seg\.rcv-tabs button\{padding:6px 2px;font-size:10\.5px;/);
});

test("frontend: tombol Closing Stock di dashboard penerima, halaman menolak non-penerima", () => {
  assert.match(app, /field\?'<button type="button" class="btn" id="tgClosingStock">Closing Stock<\/button> ':''/);
  assert.match(app, /\$\('#tgClosingStock'\); if\(cs\) cs\.onclick=function\(\)\{ goPage\('fu-closing'\); \};/);
  assert.match(app, /function pgFClosing\(\)\{\s*if\(typeof FCrcvDeny==='function'&&FCrcvDeny\('Closing Stock'\)\) return;/);
  assert.match(app, /FCrcvTabs\('fu-closing'\)/);
  // report closing: tombol Cetak kop resmi tetap ada di halaman Closing Stock
  assert.match(app, /pageH\('Closing stock','',rpPrintBtn\('cPrint'\)\)/);
  assert.match(app, /\$\('#cPrint'\)\.onclick=function\(\)\{ rpKopPrint\('CLOSING STOCK'/);
});

test("backend: endpoint closing dibuka penerima lapangan, RECEIVING lain tetap 403", () => {
  const seg = routes.slice(routes.indexOf('r.get("/closing"'), routes.indexOf('r.get("/closing"') + 700);
  assert.match(seg, /if \(!fieldReceiver\(req\.user\) && blockReceivingMode\(req, res\)\) return;/);
  assert.match(seg, /closingFieldDayError\(req\.user, req\.query\.day\)/);
  // guard umum tidak dilemahkan: mode RECEIVING tetap terblokir untuk endpoint lain
  const res = { code: null, body: null, status(c) { this.code = c; return this; }, json(b) { this.body = b; return this; } };
  assert.equal(blockReceivingMode({ user: { mode: "RECEIVING" } }, res), true);
  assert.equal(res.code, 403);
});

test("backend: batas tanggal closing penerima lapangan 30 hari, user lain bebas", () => {
  const today = "2026-12-29";
  assert.equal(isFieldReceiverUser(FIELD), true);
  assert.equal(isFieldReceiverUser({ ...FIELD, boleh_terima: false }), false);
  assert.equal(isFieldReceiverUser({ role: "SCM", mode: "RECEIVING", boleh_terima: false }), false);
  assert.equal(closingFieldDayError(FIELD, "2026-12-29", today), null);
  assert.equal(closingFieldDayError(FIELD, "2026-11-29", today), null); // tepat 30 hari ke belakang
  assert.match(closingFieldDayError(FIELD, "2026-11-28", today), /30 hari/);
  assert.match(closingFieldDayError(FIELD, "2026-12-30", today), /melewati hari ini/);
  assert.equal(closingFieldDayError({ role: "ADMIN", mode: "GENERAL" }, "2020-01-01", today), null);
  assert.equal(closingFieldDayError({ role: "FUELMAN", mode: "TRANSFER", boleh_terima: true }, "2020-01-01", today), null);
});

test("cache tab sounding akhir penerima 20261230y", () => {
  assert.match(html, /main\.js\?v=20261231rf/);
  assert.match(html, /fc-recv\.js\?v=20261230y/);
  assert.match(html, /theme\.css\?v=20261230ycov/);
});
