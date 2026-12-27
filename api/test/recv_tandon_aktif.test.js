// Penerima lapangan bisa setting tandon aktif Jalur 5/6/7 (FS11–FS15) dari halaman penerima;
// backend hanya mengizinkan setting ini untuk penerima itu (atau admin Mode General).
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { canSetJalurTandon, TANDON_AKTIF_JALUR, TANDON_TRANSFER_JALUR, TANDON_AKTIF_FS } from "../src/setting.js";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const read = (p) => fs.readFileSync(path.join(ROOT, p), "utf8");

test("canSetJalurTandon: penerima lapangan dan admin General saja", () => {
  assert.equal(canSetJalurTandon({ role: "FUELMAN", boleh_terima: true, mode: "RECEIVING" }), true);
  assert.equal(canSetJalurTandon({ role: "FUELMAN", boleh_terima: false, mode: "RECEIVING" }), false);
  assert.equal(canSetJalurTandon({ role: "FUELMAN", boleh_terima: true, mode: "TRANSFER" }, "Jalur 5"), false);
  assert.equal(canSetJalurTandon({ role: "FUELMAN", mode: "TRANSFER" }, "Jalur 1"), true);
  assert.equal(canSetJalurTandon({ role: "FUELMAN", boleh_terima: true, mode: "RECEIVING" }, "Jalur 2"), true);
  assert.equal(canSetJalurTandon({ role: "FUELMAN", boleh_terima: false, mode: "RECEIVING" }, "Jalur 2"), false);
  assert.equal(canSetJalurTandon({ role: "ADMIN", mode: "GENERAL" }, "Jalur 3"), true);
  assert.deepEqual(TANDON_TRANSFER_JALUR, ["Jalur 1", "Jalur 2", "Jalur 3"]);
  assert.equal(canSetJalurTandon({ role: "ADMIN", mode: "GENERAL" }), true);
  assert.equal(canSetJalurTandon({ role: "GL", mode: "RECEIVING" }), false);
  assert.equal(canSetJalurTandon({ role: "VIEWER", mode: "GENERAL" }), false);
  assert.equal(canSetJalurTandon(null), false);
  assert.deepEqual(TANDON_AKTIF_JALUR, ["Jalur 5", "Jalur 6", "Jalur 7"]);
  assert.deepEqual(TANDON_AKTIF_FS, ["FS11", "FS12", "FS13", "FS14", "FS15"]);
});

test("endpoint jalur-tandon hanya mengubah tandon_default jalur bongkar aktif", () => {
  const s = read("api/src/setting.js");
  const i = s.indexOf('r.post("/jalur-tandon"');
  assert.ok(i > 0, "endpoint exists");
  const body = s.slice(i, s.indexOf('r.post("/jalur"', i));
  assert.match(body, /canSetJalurTandon\(req\.user, jalur\)/);
  assert.match(body, /aktif AND \$\{untukTransfer \? "transfer" : "bongkar"\}/);
  assert.match(body, /jenis='MAINTANK' AND aktif/);
  assert.match(body, /UPDATE jalur SET tandon_default=\$2 WHERE kode=\$1/);
  assert.match(body, /UBAH_TANDON_JALUR/);
  assert.doesNotMatch(body, /UPDATE jalur SET (nama|aktif|transfer|bongkar)/);
});

test("kartu TANDON AKTIF di halaman penerima + form mengikuti setting", () => {
  const recv = read("api/public/fc-recv.js");
  assert.match(recv, /Jalur Penerimaan/);
  assert.match(recv, /data-tandon-jalur/);
  assert.match(recv, /apiSettingJalurTandon/);
  assert.match(recv, /FCtandonAktifHtml\(\) \+ FCdraftCard\(\)/);   // tab Penerimaan Solar
  const main = read("api/public/js/main.js");
  assert.match(main, /FCtandonDashboardHtml\(\)/);                 // dashboard bongkaran: penerima + admin General
  assert.match(recv, /function FCtandonDashboardHtml/);
  assert.match(recv, /FCtandonSectionHtml\('Jalur Transfer', FCTANDON_TRF_JALUR, JALUR_TRF, canTrf\)/);
  assert.match(recv, /var canTrf = admin \|\| FCfieldRecv\(\)/);   // penerima lapangan bisa edit Jalur Transfer
  assert.match(recv, /FCtandonSectionHtml\('Jalur Penerimaan', FCTANDON_JALUR, JALUR_RCV, canRcv\)/);
  assert.match(recv, /editable \? '' : ' disabled'/);             // grup di luar izin tampil sebagai info terkunci
  assert.match(main, /jalurTandonOf\(FCjalurVal\(JALUR_RCV,r\.JALUR,F\.lastJalurR\)\)/);  // form baru default tandon aktif
  assert.match(main, /stTouched/);                                  // pilihan manual penerima tidak ditimpa
  assert.match(read("api/src/rpc.js"), /apiSettingJalurTandon/);
  assert.match(recv, /Jalur Transfer/);
  assert.match(recv, /Jalur Penerimaan/);
  assert.match(recv, /— maintank/);
  assert.match(recv, /data-tandon-gear/);
  assert.match(recv, /FCtandonGearOpen/);
  assert.match(recv, /FCTANDON_TRF_JALUR = \['Jalur 1', 'Jalur 2', 'Jalur 3'\]/);
  assert.match(main, /FCtandonTransferHtml\(\)\+'<button class="mt-new"/);   // akun fuelman
  assert.doesNotMatch(main, /FCtandonTransferHtml\(\)\+\s*uiFilter/);      // gear disembunyikan di halaman Transfer stock, setting dari dashboard bongkaran
  assert.match(read("api/public/fc-admin.js"), /FCjalurTandon/);              // form transfer mengikuti setting
});
