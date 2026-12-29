import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const main = readFileSync(path.join(__dirname, "../public/js/main.js"), "utf8");
const seg = main.slice(main.indexOf("function fcXlsxEsc"), main.indexOf("function ftRekapSheet"));
const fcStyledXlsx = new Function(seg + ";return fcStyledXlsx;")();

function unzipStored(bytes) {
  const out = {};
  let i = 0;
  while (i + 30 <= bytes.length) {
    const dv = new DataView(bytes.buffer, bytes.byteOffset + i);
    if (dv.getUint32(0, true) !== 0x04034b50) break;
    const size = dv.getUint32(18, true);
    const nlen = dv.getUint16(26, true);
    const elen = dv.getUint16(28, true);
    const name = new TextDecoder().decode(bytes.slice(i + 30, i + 30 + nlen));
    const start = i + 30 + nlen + elen;
    out[name] = new TextDecoder().decode(bytes.slice(start, start + size));
    i = start + size;
  }
  return out;
}

test("export xlsx valid untuk Excel: urutan workbook, footer, NaN, karakter kontrol", () => {
  const head = Array.from({ length: 37 }, (_, i) => "Kolom " + (i + 1));
  const aoa = [["Penerimaan · 01 Des 2026 – 26 Des 2026"], [], head,
    ["26 Des 2026", 1, "PPN", "Driver\u0001A", "FT-1", "KT1234", "1/PPN", "4000", 25000,
     1, 2, 3, 4, NaN, "Bersih", 0.835, 32, "-", "Jalur 5", "FS13", "08:00", "10:00",
     100, 25100, 25000, 24900, 100, 0.004, 0, 0, "GL", "APPROVED", "", "ket", "admin", "admin", "✓"]];
  const bytes = fcStyledXlsx([{ name: "Penerimaan", aoa, cols: head.map(() => 14),
    opts: { totalCol: 0, ctr: [1, 36], dec: [9], dec4: [15], pct: [27, 29] } }]);
  const files = unzipStored(bytes);
  const wb = files["xl/workbook.xml"];
  assert.ok(wb.indexOf("<sheets>") < wb.indexOf("<definedNames>"), "sheets harus sebelum definedNames");
  const sheet = files["xl/worksheets/sheet1.xml"];
  assert.match(sheet, /<oddFooter>&amp;C&amp;P \/ &amp;N<\/oddFooter>/);
  assert.doesNotMatch(sheet, /<C>/);
  assert.doesNotMatch(sheet, /NaN|Infinity/);
  assert.doesNotMatch(sheet, /[\u0000-\u0008\u000B\u000C\u000E-\u001F]/);
  assert.match(sheet, /DriverA/);
});

test("cache export xlsx fix 20261229sv", () => {
  const html = readFileSync(path.join(__dirname, "../public/index.html"), "utf8");
  assert.match(html, /main\.js\?v=20261229sv/);
});
