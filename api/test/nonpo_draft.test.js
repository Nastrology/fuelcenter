// Draft Non-PO web penerimaan (2026-12-27): teman receiving mau input Non-PO tapi belum bisa
// disimpan draft dulu. Draft memakai tabel receiving_drafts (FORM=NONPO, tanpa migrasi),
// terpisah dari draft penerimaan, bersama antar akun receiving, hilang saat simpan final.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { cleanDraft, draftForm, canNonPoDraft, bolehUbahDraft } from "../src/recv_draft.js";

const src = (f) => fs.readFileSync(new URL(`../${f}`, import.meta.url), "utf8");
const penerima = { id: "alfan", role: "FUELMAN", mode: "RECEIVING", boleh_terima: true };
const draftNonPo = { created_by: "yogi", data: { FORM: "NONPO", JENIS: "PASOK", KE: "FS11" } };

test("draft Non-PO: isian belum lengkap tersimpan, draft kosong ditolak", () => {
  const d = cleanDraft({ FORM: "NONPO", TANGGAL: "2026-12-27", SHIFT: "1", JENIS: "PASOK", SUMBER: "UNIT", UNIT_SUMBER: "ember", KE: "FS11", QTY: "200" });
  assert.equal(draftForm(d), "NONPO");
  assert.equal(d.UNIT_SUMBER, "ember");
  assert.throws(() => cleanDraft({ FORM: "NONPO", TANGGAL: "2026-12-27", SHIFT: "1", JENIS: "TRANSFER", SUMBER: "BIB" }), /masih kosong/);
});

test("draft Non-PO: penerima lapangan & staff general boleh, akun tanpa hak ditolak", () => {
  assert.equal(canNonPoDraft(penerima), true);
  assert.equal(bolehUbahDraft(penerima, draftNonPo), true);   // draft bersama: bukan pemilik tetap boleh lanjutkan
  assert.equal(bolehUbahDraft({ ...penerima, boleh_terima: false }, draftNonPo), false);
  assert.equal(bolehUbahDraft({ id: "a", role: "ADMIN", mode: "GENERAL" }, draftNonPo), true);
  assert.equal(bolehUbahDraft({ id: "v", role: "VIEWER", mode: "GENERAL" }, draftNonPo), false);
  // draft penerimaan lama tetap seperti sebelumnya
  assert.equal(bolehUbahDraft(penerima, { created_by: "yogi", data: { NO_DOKUMEN: "123" } }), true);
});

test("draft Non-PO: daftar terpisah dari draft penerimaan, simpan final menghapus draft + foto ikut", () => {
  const api = src("src/recv_draft.js");
  assert.match(api, /data->>'FORM' = 'NONPO'/);
  assert.match(api, /COALESCE\(d\.data->>'FORM',''\) <> 'NONPO'/);
  assert.match(api, /dropNonPoDraftAfterSave/);
  assert.match(api, /INSERT INTO non_po_photos/);
  assert.match(src("src/nonpo.js"), /dropNonPoDraftAfterSave\(client, rec\.DRAFT_ID/);
  const main = src("public/js/main.js");
  assert.match(main, /id="nDraft"/);
  assert.match(main, /FCnpDraftSave\(r,rec,this,npPh\)/);
  assert.match(main, /rec\.DRAFT_ID=r\._DRAFT_ID/);
  assert.match(main, /FCnpDraftCard\(\)/);
  const recv = src("public/fc-recv.js");
  assert.match(recv, /DRAFT NON-PO \(belum disimpan final\)/);
  assert.match(recv, /apiRecvDraftList', S\.token, 'NONPO'/);
});

test("cache 4 tombol rata + draft satu 20261229sm", () => {
  assert.match(src("public/index.html"), /fc-recv\.js\?v=20261229sm/);
  assert.match(src("public/index.html"), /main\.js\?v=20261229sm/);
});

test("satu form dengan penerimaan: jenis dipilih di dalam form, draft Non-PO tampil di halaman penerimaan", () => {
  const main = src("public/js/main.js");
  assert.match(main, /id="pJenisForm"/);
  assert.match(main, /Non-PO · Penerimaan \/ Penyedotan/);
  assert.match(main, /nonpoForm\(\{TANGGAL:\$\('#pTGL'\)\.value/);
  assert.match(main, /\['SOLAR','Penerimaan Solar'\]/);
  assert.doesNotMatch(main, /id="npSedot"/);
  assert.match(main, /FCnpDraftLoad\(\);\n  var load=function/);
});

test("4 tombol rata Penerimaan: atas Penyedotan+Non-PO, bawah Sounding+Form Penerimaan Solar, draft jadi satu", () => {
  const recv = src("public/fc-recv.js");
  const urut = ["Form Penyedotan", "Form Non-PO", "Sounding Akhir", "Form Penerimaan Solar"].map((x) => recv.indexOf(x));
  assert.ok(urut.every((v, i) => v >= 0 && (i === 0 || v > urut[i - 1])), "urutan 4 tombol");
  assert.match(recv, /JENIS: 'PASOK', SUMBER: 'UNIT'/);
  assert.match(recv, /JENIS: 'TRANSFER', SUMBER: 'BIB'/);
  assert.match(recv, /DRAFT PENERIMAAN \+ NON-PO \(belum disimpan final\)/);
  assert.match(recv, /FCdraftSatuSync/);
  const css = src("public/css/theme.css");
  assert.match(css, /\.rcv-btn4\{display:grid;grid-template-columns:repeat\(2,minmax\(0,1fr\)\)/);
  assert.match(css, /\.rcv-btn4 \.btn-add\{width:100%;height:48px;min-height:48px/);
  assert.match(css, /\.page-h:has\(\.rcv-btn4\)\{align-items:center/);
  assert.match(css, /@media\(min-width:901px\)\{[\s\S]*?\.rcv-btn4\{grid-template-columns:repeat\(4,minmax\(0,1fr\)\);width:100%\}/);
  const main = src("public/js/main.js");
  assert.match(main, /field\?FCrcvBtn4Html\(\)/);
  assert.match(main, /FCdraftSatuCard\(\)/);
  assert.match(main, /rekap masuk tab NON-PO/);
});
