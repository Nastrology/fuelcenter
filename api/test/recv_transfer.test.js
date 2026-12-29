// Form Transfer di web Receiving (Josep, 30 Des 2026): form sama dengan Mode General, khusus penerima lapangan.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { receiverTransfer, receiverRangeError, saveFuelBatch, modeAllows } from "../src/fuel.js";
import { makassarToday } from "../src/util.js";
import { keyAdd } from "../src/ledger.js";

const rd = (p) => fs.readFileSync(new URL(p, import.meta.url), "utf8");
const RCV = { id: "u1", role: "FUELMAN", mode: "RECEIVING", boleh_terima: true };

test("hanya penerima lapangan, hanya TRANSFER; mode lain tidak berubah", () => {
  assert.equal(receiverTransfer(RCV, "TRANSFER"), true);
  for (const n of ["FT", "LOKASI", "SOUNDING", "PO", "STORAGE"]) assert.equal(receiverTransfer(RCV, n), false, n);
  assert.equal(receiverTransfer({ ...RCV, boleh_terima: false }, "TRANSFER"), false);
  assert.equal(receiverTransfer({ ...RCV, role: "SCM" }, "TRANSFER"), false);
  assert.equal(receiverTransfer({ ...RCV, mode: "TRANSFER" }, "TRANSFER"), false);
  assert.equal(modeAllows("RECEIVING", "TRANSFER", false), false);
  assert.equal(modeAllows("RECEIVING", "TRANSFER", true), false);   // hapus tetap Mode General
});

test("daftar transfer penerima: rentang wajib, maksimal 30 hari", () => {
  assert.equal(receiverRangeError("2026-12-30", "2026-12-30", "2026-12-30"), null);
  assert.equal(receiverRangeError("2026-11-30", "2026-12-30", "2026-12-30"), null);
  assert.ok(receiverRangeError("2026-11-29", "2026-12-30", "2026-12-30"));
  assert.ok(receiverRangeError("2026-12-30", "2026-12-31", "2026-12-30"));
  assert.ok(receiverRangeError(undefined, undefined, "2026-12-30"));
});

const hari = makassarToday(), ID = "11111111-1111-4111-8111-111111111111";
const db = (old) => ({ query: async (q) => ({ rows: /FROM transfers/i.test(q) && old ? [old] : /FROM jalur/i.test(q) ? [{ kode: "Jalur 1", aktif: true, transfer: true }] : [] }) });
const rec = (x) => ({ tanggal: hari, shift: 1, pengisian: 1, dari: "FS12", ke: "FS10", jalur: "Jalur 1", flow_awal: 100, flow_akhir: 200, ...x });
test("simpan: tanggal dibatasi, data orang lain dan data dobel ditolak", async () => {
  const s = (c, r) => saveFuelBatch(c, RCV, "TRANSFER", [r]);
  await assert.rejects(s(db(), rec({ tanggal: keyAdd(hari, -2) })), /hari ini atau kemarin/);
  await assert.rejects(s(db({ id: ID, created_by: "u2", tanggal: hari }), rec({ id: ID })), /user lain/);
  await assert.rejects(s(db({ id: ID, created_by: null, tanggal: hari }), rec({ id: ID })), /user lain/);
  await assert.rejects(s(db({ id: ID, created_by: "u1", tanggal: keyAdd(hari, -5) }), rec({ id: ID })), /mengubah transfer hari ini atau kemarin/);
  await assert.rejects(s(db(), rec({ id: ID })), /tidak ditemukan/);
  await assert.rejects(s(db({ id: ID, created_by: "u1", tanggal: hari }), rec({})), /sudah ada/);   // baru: tidak pernah menimpa
});

test("tampilan: tab Transfer Stock, form yang sama, foto dibatasi data sendiri", () => {
  const main = rd("../public/js/main.js"), recv = rd("../public/fc-recv.js"), foto = rd("../src/trfphoto.js");
  assert.match(recv, /\['fu-trf', 'TRANSFER STOCK'\]/);
  assert.match(main, /S\.mode==='TRANSFER'\|\|S\.mode==='RECEIVING'\)\{ pgTrfM\(\)/);
  assert.match(main, /FCrcvDeny\('Transfer Stock'\)/);
  assert.match(foto, /row\.created_by !== req\.user\.id\) return bad\(res, 403, "Data ini diinput oleh user lain/);
  assert.match(foto, /Foto transfer user lain tidak bisa dibuka/);
});
