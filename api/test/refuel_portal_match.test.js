import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { matchRefuelTransactions, dedupeRefuelTransactions } from "../src/report_routes.js";

const read = (p) => fs.readFileSync(new URL(p, import.meta.url), "utf8");
const NOW = Date.parse("2026-12-29T12:00:00+08:00");
const apk = (o = {}) => ({ unit: "D85179", unit_id: "u1", tanggal: "2026-12-29", tanggal_kalender: "2026-12-29", shift: 1, jam: "07:05:38",
  volume: 40, hm: 7886.6, ft: "FT2522", lokasi: "B11", fuelman: "A", input_by: "1", created: "2026-12-29 07:05:38", status: "TERINPUT", source_id: "c1", ...o });
const ss6 = (o = {}) => ({ transaction_id: "DA03/1", unit: "D85179", unit_id: "u1", tanggal: "2026-12-29", shift: 1, jam: "08:46:37",
  volume: 40, hm: null, ft: "FT2522", lokasi: "B11", fuelman: "", input_by: "MOB", owner: "PPA", ...o });

test("input lewat Portal (HM kosong, jam pengiriman beda) dipasangkan dengan baris portal", () => {
  const out = matchRefuelTransactions([apk()], [ss6()], [], NOW);
  assert.equal(out.rows[0].id_sumber, "SS6");
  assert.equal(out.rows[0].transaction_id, "DA03/1");
  assert.equal(out.rows[0].hm, 7886.6);
});
test("diedit admin di portal: jam sama, volume/FT beda, angka portal dipakai", () => {
  const out = matchRefuelTransactions([apk({ volume: 258 })], [ss6({ jam: "07:05:50", volume: 300, ft: "FT52520AMM", hm: 7886.6 })], [], NOW);
  assert.equal(out.rows[0].id_sumber, "SS6");
  assert.equal(out.rows[0].volume, 300);
  assert.equal(out.rows[0].diedit_portal, true);
});
test("tidak ada di portal: ditandai belum_portal, tapi tidak untuk data baru, baris nol, atau hari tanpa data portal", () => {
  const other = ss6({ unit: "LAIN", unit_id: "u9" });
  assert.equal(matchRefuelTransactions([apk()], [other], [], NOW).rows[0].belum_portal, true);
  assert.equal(matchRefuelTransactions([apk({ jam: "11:50:00" })], [other], [], NOW).rows[0].belum_portal, false);
  assert.equal(matchRefuelTransactions([apk()], [ss6({ unit: "LAIN", unit_id: "u9", tanggal: "2026-12-20" })], [], NOW).rows[0].belum_portal, false);
  const nol = matchRefuelTransactions([apk()], [other], [{ transaction_id: "DA03/0", unit: "D85179", unit_id: "u1", tanggal: "2026-12-29", shift: 1, jam: "07:05:40" }], NOW).rows[0];
  assert.equal(nol.belum_portal, false); assert.equal(nol.batal_portal, true);
  assert.equal(matchRefuelTransactions([apk({ status: "TERTAHAN" })], [other], [], NOW).rows[0].belum_portal, false);
});
test("satu baris portal tidak dipakai dua kali; rincian tidak dobel", () => {
  const out = matchRefuelTransactions([apk(), apk({ source_id: "c2" })], [ss6()], [], NOW);
  assert.equal(out.rows.filter((x) => x.id_sumber === "SS6").length, 1);
  assert.equal(dedupeRefuelTransactions([apk()], [ss6()]).length, 1);
});
test("Daftar Belum Terkirim memuat TIDAK ADA DI PORTAL dan Portal boleh mengirimnya", () => {
  const rv = read("../src/review.js");
  assert.match(rv, /refuelBelumDiPortal/);
  assert.match(rv, /TIDAK ADA DI PORTAL/);
  assert.match(rv, /belumPortalSatu\(req, id, cfg, hilang\)/);
  assert.match(read("../public/js/main.js"), /FuelCenter &middot; belum di portal/);
});
