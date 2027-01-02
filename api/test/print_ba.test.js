// Aturan print BA (Ocep 2026-12-26): header/footer tetap sama tiap lembar,
// isi lanjut lembar berikutnya, tidak kepotong. Semua template BA/RKB/Form/
// Rekapan/Kelengkapan memakai lembar .pg (baDoc/baPaginate atau .pg manual).
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const MAIN = fs.readFileSync(path.join(here, "..", "public", "js", "main.js"), "utf8");
const KEL = fs.readFileSync(path.join(here, "..", "public", "fc-kelengkapan.js"), "utf8");
const fnBody = (src, name) => {
  const a = src.indexOf("function " + name + "(");
  assert.ok(a >= 0, name + " not found");
  const b = src.indexOf("\nfunction ", a + 1);
  return src.slice(a, b < 0 ? src.length : b);
};

test("baPaginate keeps blocks whole and moves overflow to next sheet", () => {
  const src = fnBody(MAIN, "baPaginate");
  const baPaginate = eval("(" + src.replace(/^function baPaginate/, "function") + ")");
  const pages = baPaginate([{ h: 100, html: "A" }, { h: 100, html: "B" }, { h: 60, html: "C" }, { h: 48, html: "D" }], 205);
  assert.deepEqual(pages, ["AB", "CD"]);           // ringkasan/tanda tangan tidak terbelah
  assert.deepEqual(baPaginate([], 205), [""]);
  assert.deepEqual(baPaginate([{ h: 999, html: "X" }], 205), ["X"]);
});

test("baDoc repeats the same header and footer on every sheet", () => {
  const paginate = fnBody(MAIN, "baPaginate"), doc = fnBody(MAIN, "baDoc");
  const run = new Function("BA_LH", paginate + doc + "; return baDoc('T',['satu','dua'],'',function(i,t){return 'Hal '+(i+1)+'/'+t;});");
  const html = run({ h: "/img/ba-header.jpg", f: "/img/ba-footer.jpg" });
  assert.equal((html.match(/class="pg"/g) || []).length, 2);
  assert.equal((html.match(/ba-header\.jpg/g) || []).length, 2);
  assert.equal((html.match(/ba-footer\.jpg/g) || []).length, 2);
  assert.match(html, /Hal 1\/2/); assert.match(html, /Hal 2\/2/);
  assert.match(html, /@page\{size:A4 portrait;margin:0\}/);
});

test("every BA print template paginates into fixed sheets, none flows free", () => {
  for (const name of ["trfRekapHtml", "rekapanHtml", "bastPoHtml"]) {
    const body = fnBody(MAIN, name);
    assert.match(body, /baDoc\(/, name + " must use baDoc");
    assert.match(body, /baPaginate\(blocks[,)]/, name + " must paginate blocks");
    assert.doesNotMatch(body, /@page\{size:A4 portrait;margin:10mm\}/, name + " still free-flow");
    assert.doesNotMatch(body, /<img src="\/img\/ba-(header|footer)\.jpg" style="width:100%/, name + " header/footer only once");
  }
  // templates that already used .pg sheets keep header+footer per sheet
  for (const name of ["baHtml", "bauHtml", "recvBuktiHtml", "nonpoLimbahRender", "rkbPrintHtml"]) {
    const body = fnBody(MAIN, name);
    assert.match(body, /class="pg"/, name);
    assert.match(body, /BA_LH\.h/, name + " header");
    assert.match(body, /BA_LH\.f/, name + " footer");
  }
  // BA Limbah: QR tanda tangan diambil dulu, render tetap lembar .pg header/footer
  assert.match(fnBody(MAIN, "nonpoLimbahPrint"), /ttdQrs\(qrList,68\)/);
  const kel = fnBody(KEL, "kelPrint");
  assert.match(kel, /baDoc\(/); assert.match(kel, /baPaginate\(blocks,212\)/);
  assert.doesNotMatch(kel, /@page\{size:A4;margin:12mm\}/);
});

test("long tables repeat their head on continuation sheets", () => {
  assert.match(fnBody(MAIN, "trfRekapHtml"), /\(lanjutan\)/);
  assert.match(fnBody(MAIN, "rekapanHtml"), /Rincian unit \(lanjutan\)/);
  assert.match(fnBody(MAIN, "bastPoHtml"), /Lanjutan/);
  assert.match(fnBody(KEL, "kelPrint"), /Lanjutan/);
  // lampiran foto penerimaan: 2 foto per lembar, tidak kepotong overflow
  assert.match(fnBody(MAIN, "recvBuktiHtml"), /li\+=2/);
  // RKB: pecah per tinggi baris, tanda tangan utuh, tanpa lembar kosong terakhir
  const rkb = fnBody(MAIN, "rkbPrintHtml");
  assert.match(rkb, /CAPR=150/);
  assert.match(rkb, /\.pg:last-child\{page-break-after:auto[;}]/);
});

test("rekapan table adjusts to units present, max 50 per sheet, header/footer repeat", () => {
  const body = fnBody(MAIN, "rekapanHtml");
  assert.doesNotMatch(body, /Math\.max\(20/, "no fixed 40 empty rows");
  assert.match(body, /gi\+=50/, "50 units per sheet");
  const presisi = fs.readFileSync(path.join(here, "..", "src", "presisi.js"), "utf8");
  const dl = presisi.slice(presisi.indexOf("const rekDownloadHtml"), presisi.indexOf("/rekapan-form/:id/download-token"));
  assert.match(dl, /ba-header/); assert.match(dl, /ba-footer/);
  assert.match(dl, /data:image\/jpeg;base64/);
  assert.match(dl, /g \+= 50/);
  assert.doesNotMatch(dl, /Math\.max\(20/);
  assert.match(MAIN, /function baPrintWin\(w\)/);
});

test("BAST selesai: feedback dibuka lewat Blob URL, bukan iframe data PDF kosong", () => {
  const blob = fnBody(MAIN, "bastFeedbackBlob");
  const open = fnBody(MAIN, "bastOpenFeedback");
  assert.match(blob, /atob\(/);
  assert.match(blob, /new Blob/);
  assert.match(open, /window\.open\('','_blank'\)/);
  assert.ok(open.indexOf("window.open") < open.indexOf("apiBastFeedback"), "jendela dibuka saat klik, sebelum async");
  assert.match(open, /URL\.createObjectURL\(bastFeedbackBlob\(fb\)\)/);
  assert.doesNotMatch(open, /iframe src="'\+fb\.data/);
  assert.match(open, /w\.location\.href=url/, "navigasi langsung ke Blob, iframe blob diblokir CSP");
  assert.doesNotMatch(open, /<iframe/);
  assert.match(open, /Feedback BA gagal dimuat/);
});

test("BAST print: blok tanda tangan dua kolom sama lebar dan center", () => {
  const body = fnBody(MAIN, "bastPoHtml");
  assert.match(body, /table\.sg\{width:100%;table-layout:fixed/);
  assert.match(body, /table\.sg td\{width:50%;vertical-align:top;text-align:center/);
  assert.match(body, /table\.sg \.lab\{[^}]*text-align:center/);
  assert.match(body, /table\.sg \.nm\{width:64mm;max-width:100%;margin:0 auto;[^}]*text-align:center/);
  assert.match(body, /table\.sg \.jb\{[^}]*text-align:center/);
  assert.doesNotMatch(body, /class="lab r"|lab\.r\{text-align:right\}/);
});
