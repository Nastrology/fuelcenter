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

test("cache draft Non-PO satu form penerimaan 20261227f", () => {
  assert.match(src("public/index.html"), /fc-recv\.js\?v=20261227f/);
  assert.match(src("public/index.html"), /main\.js\?v=20261227f/);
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
