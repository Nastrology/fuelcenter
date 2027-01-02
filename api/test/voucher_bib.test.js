import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { skorUnit, cocokkan, selisihHari, petaAlias, unitMasterVoucher } from "../src/voucher_bib.js";
const baca = (p) => fs.readFileSync(new URL(p, import.meta.url), "utf8");
const v = (tanggal, liter, noLambung, namaUnit = "") => ({ tanggal, liter, noLambung, namaUnit });

test("voucher cocok SAP/SS6 jendela H-7..H+7, di luar itu tidak", () => {
  const vouchers = [v("2026-12-31", 51, "LV 0514", "DA8783PS")];
  const hasil = cocokkan(vouchers, [
    { unit: "LV-BIB-514", tanggal: "2027-01-08", liter: 51 },
    { unit: "LV-BIB-514", tanggal: "2027-01-07", liter: 51 },
    { unit: "LV-BIB-514", tanggal: "2026-12-30", liter: 51 },
  ]);
  assert.equal(hasil.get(0).h, -1); // terdekat tanggal voucher menang
  assert.equal(cocokkan(vouchers, [{ unit: "LV-BIB-514", tanggal: "2026-12-23", liter: 51 }]).size, 0);
  assert.equal(selisihHari("2026-12-31", "2027-01-07"), 7);
});

test("kode beda format tetap cocok: BMEX5316, E0001ASI, FS0002, HBSM FT, +1000, RIG", () => {
  assert.ok(skorUnit(["", "EX-5316 ASI"], "BMEX5316") >= 55);
  assert.ok(skorUnit(["", "EX-0001 ASI"], "E0001ASI") >= 55);
  assert.ok(skorUnit(["", "FS-0002 ASI"], "FS0002") >= 55);
  assert.ok(skorUnit(["", "HBSM FT-30 Volume 6000 L"], "HBSM FT30") >= 55);
  assert.ok(skorUnit(["SRA 0005"], "LV-SRA-1005") >= 55);
  assert.ok(skorUnit(["HBS - LV 0025"], "LV-BIB-HBS-1025") >= 55);
  assert.ok(skorUnit(["", "RIG Drilling"], "BIB-JERIGEN") >= 55);
  assert.ok(skorUnit(["", "RIG Drilling"], "DRILL-RING-JACR") >= 55);
});

test("voucher pecah dua cocok ke satu baris gabungan SAP/SS6", () => {
  const vouchers = [v("2026-12-12", 300, "", "ASI DZ-0001"), v("2026-12-12", 3, "", "ASI DZ-0001")];
  const hasil = cocokkan(vouchers, [{ unit: "ASI DZ-0001", tanggal: "2026-12-12", liter: 303 }]);
  assert.equal(hasil.size, 2);
  assert.equal(hasil.get(0).gabungan, true);
});

test("liter beda / unit beda tidak cocok, satu kandidat satu voucher", () => {
  const vouchers = [v("2026-12-31", 64, "TOB LV 0001"), v("2026-12-31", 64, "TOB LV 0001")];
  const hasil = cocokkan(vouchers, [
    { unit: "LV-BIB-TOB-0001", tanggal: "2026-12-31", liter: 64 },
    { unit: "LV-BIB-TOB-0001", tanggal: "2026-12-31", liter: 65 },
    { unit: "LV-BIB-9999", tanggal: "2026-12-31", liter: 64 },
  ]);
  assert.equal(hasil.size, 1);
  assert.ok(skorUnit(["TOB LV 0001"], "LV-BIB-TOB-0001") > skorUnit(["LV 0514"], "LV-BIB-514"));
});

test("wiring: tab Voucher BIB di Stock BIB, endpoint staf General, RPC, cache vb6", () => {
  const html = baca("../public/index.html"), server = baca("../src/server.js");
  const rpc = baca("../src/rpc.js"), be = baca("../src/voucher_bib.js"), fe = baca("../public/fc-stockbib.js");
  assert.match(html, /fc-stockbib\.js\?v=20270102vb6/);
  assert.match(server, /app\.use\("\/api\/voucher-bib", voucherBibRouter\(\{ pool, auth, wrap \}\)\)/);
  assert.match(be, /auth\("ADMIN", "SCM", "GL"\)/); assert.match(be, /req\.user\.mode !== "GENERAL"/);
  assert.match(be, /iserve\.borneo-indobara\.com\/api\/file\/image\/excel/);
  assert.match(be, /transaction_id LIKE 'DA03%'/);
  assert.match(rpc, /apiVoucherBibInit/);
  assert.match(fe, /Voucher BIB/); assert.match(fe, /Tarik Ulang iServe/); assert.match(fe, /H-7\.\.H\+7/);
});

test("simpan iServe ke database, tarik ulang timpa per nomor, baca DB dulu", () => {
  const be = baca("../src/voucher_bib.js");
  assert.match(be, /CREATE TABLE IF NOT EXISTS iserve_voucher/);
  assert.match(be, /ON CONFLICT \(nomor\) DO UPDATE/);
  assert.match(be, /FROM iserve_voucher WHERE tanggal BETWEEN/);
  assert.match(be, /iserve_voucher_sync/);
});

test("alias master: RKN 0001 terbaca LV-BIB-RKN-001 dan matching pakai kode master", () => {
  const peta = petaAlias([
    { alias: "RKN 0001", kode_standar: "LV-BIB-RKN-001" },
    { alias: "LV-BIB-RKN-001", kode_standar: "LV-BIB-RKN-001" },
    { alias: "LV-BIB-RKN-1001", kode_standar: "LV-BIB-RKN-1001" },
  ]);
  assert.equal(unitMasterVoucher({ noLambung: "RKN 0001", namaUnit: "DA8818ZV" }, peta), "LV-BIB-RKN-001");
  assert.equal(unitMasterVoucher({ noLambung: "RKN LV 1001", namaUnit: "DA 8674 ZV" }, peta), "");
  const vouchers = [{ tanggal: "2026-12-30", liter: 58, noLambung: "RKN 0001", namaUnit: "DA8818ZV", unitMaster: "LV-BIB-RKN-001" }];
  const hasil = cocokkan(vouchers, [{ unit: "LV-BIB-RKN-001", tanggal: "2026-12-30", liter: 58 }]);
  assert.equal(hasil.get(0).skor, 100);
  const fe = baca("../public/fc-stockbib.js"), be = baca("../src/voucher_bib.js");
  assert.match(fe, /x\.unitMaster/); assert.match(be, /unitMasterVoucher\(v, peta\)/);
});
