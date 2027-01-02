import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { awalDuaBulan, geserHari, barisBreakdown } from "../src/breakdown_sync.js";
const read = (p) => fs.readFileSync(new URL(p, import.meta.url), "utf8");

test("awalDuaBulan: jendela 2 bulan terakhir", () => {
  assert.equal(awalDuaBulan("2027-01-01"), "2026-11-01");
  assert.equal(awalDuaBulan("2027-03-31"), "2027-01-31");
  assert.equal(awalDuaBulan("2027-04-30"), "2027-02-28");
  assert.equal(geserHari("2026-12-31", 1), "2027-01-01");
});
test("barisBreakdown: petakan kolom portal, baris rusak null", () => {
  const b = barisBreakdown({ id: "KT09/OPR/RPBD/2612/1", cn: "E540", model: "PC500", problem_report: "Low power",
    created_by: "A", nama_pelapor: "A", nrp_pelapor: "1", dept_pelapor: "PRO", category: "SCHEDULE",
    hm_bd: "15041.50", hm_rfu: "15041.63", hm_used: 0.1, downtime: 0.2, wo: "WO GENERAL", status: 1,
    status_text: "RFU", breakdown_date: "2026-12-01 06:07:19", rfu_date: "2026-12-01 06:22:04", lokasi: "L109" });
  assert.equal(b.cn, "E540"); assert.equal(b.hm_bd, 15041.5); assert.equal(b.status, 1);
  assert.equal(b.breakdown_date, "2026-12-01 06:07:19");
  assert.equal(barisBreakdown({ id: "", breakdown_date: "2026-12-01 06:07:19" }), null);
  assert.equal(barisBreakdown({ id: "X", breakdown_date: null }), null);
});
test("breakdown ikut update portal: timpa hari itu, 2 bulan disisakan, token tidak dicatat", () => {
  const sync = read("../src/portal_sync.js"), bd = read("../src/breakdown_sync.js"), portal = read("../src/portal.js");
  assert.match(sync, /tarikBreakdown\(pool, \{ tanggal: khusus \? sampai : null/);
  assert.match(bd, /DELETE FROM ss6_breakdown WHERE breakdown_date::date = \$1/);
  assert.match(bd, /DELETE FROM ss6_breakdown WHERE breakdown_date::date < \$1/);
  assert.match(bd, /awalDuaBulan\(hariIni\)/);
  assert.match(portal, /all-breakdown-bystartdate/);
  assert.doesNotMatch(portal, /console\.(log|error)/);
  assert.doesNotMatch(bd, /console\.(log|error)/);
});
