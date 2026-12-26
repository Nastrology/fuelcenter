// Foto penerimaan: klik foto -> besar + Edit/Ganti/Hapus; foto lama tidak hilang sebelum
// foto baru tersimpan; foto draft tersimpan, muncul lagi, dan ikut penerimaan final.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { cleanDraft } from "../src/recv_draft.js";

const src = (f) => fs.readFileSync(new URL(`../${f}`, import.meta.url), "utf8");
const recv = src("public/fc-recv.js"), main = src("public/js/main.js");
const apiRecv = src("src/receiving.js"), apiDraft = src("src/recv_draft.js"), server = src("src/server.js");

test("detail: thumbnail foto bisa dipencet membuka tampilan besar per slot", () => {
  assert.match(main, /data-rvd-foto/);
  assert.match(main, /FCfotoEdit\(r,Number\(b\.dataset\.rvdFoto\)\)/);
  assert.match(recv, /function FCfotoEdit\(row, awalSlot\)/);
  assert.match(recv, /max-height:55vh/);
  assert.match(recv, /Edit \/ Ganti foto/);
  assert.match(recv, /id="feDel">Hapus/);
  for (const label of ["Foto Flow", "Foto Sample Solar", "Foto Actual BA"]) assert.ok(recv.includes(label), label);
});

test("edit: foto tersimpan dimuat lagi; gagal simpan kembali ke foto lama", () => {
  assert.match(main, /bindFotoRows\(\); FCfotoIsiForm\(r\);/);
  assert.match(recv, /Foto tersimpan — klik untuk ganti/);
  assert.match(recv, /Foto lama tetap tampil; klik Simpan foto untuk mencoba lagi/);
  // backend menulis file path unik, tidak menimpa file lama sebelum DB berhasil
  assert.match(apiRecv, /recv\/\$\{req\.params\.id\}-\$\{slot\}-\$\{Date\.now\(\)\}/);
  assert.doesNotMatch(apiRecv, /const rel = `recv\/\$\{req\.params\.id\}-\$\{slot\}\.jpg`/);
  assert.match(apiRecv, /Cache-Control", "private, no-store"/);
});

test("draft: foto diupload ke draft, dipertahankan saat update, muncul lagi, pindah saat final", () => {
  assert.match(recv, /FCfotoUnggah\('\/api\/recv-draft\/' \+ saved\.id \+ '\/foto\/', files\)/);
  assert.match(recv, /FCfotoUrlDraft\(r\._DRAFT_ID, x\[0\]\)/);
  assert.match(recv, /Foto bukti ' \+ Number\(x\.foto_count \|\| 0\) \+ '\/3/);
  assert.match(apiDraft, /r\.post\("\/:id\/foto\/:slot"/);
  assert.match(apiDraft, /r\.get\("\/:id\/foto\/:slot"/);
  assert.match(apiDraft, /_FOTO: fotoDraft\(old\.data\)/);            // update draft tidak menghapus foto
  assert.match(apiDraft, /delete data\._FOTO/);                        // path internal tidak bocor ke halaman
  assert.match(apiDraft, /INSERT INTO receiving_photos[\s\S]*ON CONFLICT \(receiving_id, slot\) DO NOTHING/);
  assert.match(apiRecv, /dropDraftAfterSave\(client, recs\[0\]\.draft_id, req\.user, saved\[0\]/);
  assert.match(server, /"\/api\/recv-draft\/:id\/foto\/:slot", "9mb"/);
  // draft berisi foto saja boleh disimpan
  assert.deepEqual(cleanDraft({ TANGGAL: "2026-12-24", SHIFT: 1 }, { allowEmpty: true }),
    { TANGGAL: "2026-12-24", SHIFT: "1" });
});

test("edit penerimaan terlihat: tombol Edit di daftar, detail, dan kartu penerima", () => {
  assert.match(main, /data-rv-edit/);
  assert.match(main, /<th>Aksi<\/th><th>Tanggal<\/th>/);
  assert.match(main, /id="rvdE">Edit/);
  assert.match(main, /S\.mode!=='TRANSFER'.*ADMIN.*SCM.*GL.*tgFieldReceiver/);
  assert.match(recv, /data-rv-mine-edit/);
  assert.match(recv, /recvForm\(mine\[\+b\.dataset\.rvMineEdit\]\)/);
});

test("foto bukti: tiga kartu sama lebar tinggi, teks tidak kepotong", () => {
  const css = src("public/css/theme.css");
  assert.match(main, /Foto bukti<\/div><div class="tf-g3 foto-g3">/);
  assert.match(css, /\.foto-g3\{grid-template-columns:repeat\(3,minmax\(0,1fr\)\);align-items:stretch\}/);
  assert.match(css, /\.foto-row\{[^}]*height:100%/);
  assert.match(css, /\.foto-lb small\{[^}]*overflow-wrap:anywhere\}/);
  assert.doesNotMatch(css, /\.foto-lb small\{[^}]*text-overflow:ellipsis/);
  assert.match(css, /\.foto-row \.btn\{flex:none;white-space:nowrap\}/);
});
