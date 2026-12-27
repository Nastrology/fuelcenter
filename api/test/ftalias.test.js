import test from "node:test";
import assert from "node:assert/strict";
import { canonFt, isFtAlias, FT_26 } from "../src/ftalias.js";
import { clean } from "../src/fuel.js";
import { teraCode } from "../src/tera.js";

test("alias FT dipetakan ke 26 unit fisik", () => {
  assert.equal(FT_26.length, 26);
  assert.equal(new Set(FT_26).size, 26);
  for (const [alias, canon] of [["2538","5602"],["FT2538","5602"],["52520AMM","A520"],
    ["FT52528AMM","A528"],["52531AMM","A531"],["52533AMM","A533"],
    ["52534AMM","A534"],["52541AMM","A541"]]) {
    assert.equal(canonFt(alias), canon);
    assert.equal(isFtAlias(alias), true);
  }
  assert.equal(canonFt("FT2544"), "2544");
  assert.equal(canonFt("FS10"), "FS10");
});

test("input web alias tersimpan kanonis", () => {
  const trf = clean("TRANSFER", { tanggal:"2026-12-25", shift:1, pengisian:1, dari:"FS11", ke:"FT52520AMM", flow_awal:1, flow_akhir:2 });
  assert.equal(trf.ke, "A520");
  const ft = clean("FT", { tanggal:"2026-12-25", shift:1, pengisian:1, ft:"52528AMM" });
  assert.equal(ft.ft, "A528");
});

test("tera alias memakai tabel unit kanonis", () => {
  assert.equal(teraCode("52520AMM"), "52520");
  assert.equal(teraCode("2538"), "2538");
});
