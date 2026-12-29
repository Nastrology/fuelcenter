// RKB email PDF sama seperti print web (cache 20261229su): QR Dibuat/Diperiksa
// sesuai status, bukan stempel hijau CREATED/APPROVE. Diketahui tetap kosong,
// tidak ada status approval yang dikarang. Receiver tidak disentuh.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
const app = fs.readFileSync(new URL("../public/js/main.js", import.meta.url), "utf8");
const presisi = fs.readFileSync(new URL("../src/presisi.js", import.meta.url), "utf8");
const html = fs.readFileSync(new URL("../public/index.html", import.meta.url), "utf8");

test("email RKB ambil QR dulu lalu kirim html print dengan QR", () => {
  assert.match(app, /rkbQrs\(x,72\)\.then\(function\(q\)\{ return run\('apiRkbEmailSend',S\.token,\{rkbId:x\.id,subject:subject,body:body,htmlBody:htmlBody,html:rkbPrintHtml\(x,0,q\.qr\),/);
  assert.doesNotMatch(app, /html:rkbPrintHtml\(x\),\s*\n\s*filename:'RKB-'/);
});

test("QR hanya Dibuat dan Diperiksa bila APPROVED, Diketahui kosong", () => {
  assert.match(app, /list=\[\{kunci:'RKB\|'\+x\.id\+'\|dibuat'/);
  assert.match(app, /if\(x\.approval==='APPROVED'\) list\.push\(\{kunci:'RKB\|'\+x\.id\+'\|gl'/);
  assert.doesNotMatch(app, /RKB\|'\+x\.id\+'\|diketahui/);
  assert.match(app, /<td class="sp">'\+capC\+'<\/td><td class="sp">'\+cap\+'<\/td><td class="sp"><\/td><td class="sp"><\/td>/);
});

test("server inline logo QR supaya terbaca pembuat PDF email", () => {
  assert.match(presisi, /readFileSync\(new URL\("\.\.\/public\/img\/qr-logo\.svg", import\.meta\.url\)\)/);
  assert.match(presisi, /html\.split\("\/img\/qr-logo\.svg"\)\.join\(`data:image\/svg\+xml;base64,\$\{b64\}`\)/);
});

test("cache sp di index", () => {
  assert.match(html, /\/js\/main\.js\?v=20261229su/);
});
