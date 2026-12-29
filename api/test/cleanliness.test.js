import test from "node:test"; import assert from "node:assert/strict";
import fs from "node:fs"; import { clClean, clDashboard } from "../src/cleanliness_core.js";
test("cleanliness input tiga angka + foto",()=>{
  assert.deepEqual(clClean({jenis:"UNIT",tanggal:"2026-12-29",shift:1,lokasi:"ft2505",nilai:[16,15,11],foto:"cleanliness/2026/12/a.jpg"}).nilai,[16,15,11]);
  assert.equal(clClean({jenis:"UNIT",tanggal:"2026-12-29",lokasi:"FT1",nilai:[99,1,1]}),null);
  assert.equal(clClean({jenis:"JALUR",tanggal:"2026-12-29",lokasi:"",nilai:[1,1,1]}),null);});
test("dashboard bawah hanya unit update tanggal+shift",()=>{
  const rec=[{jenis:"UNIT",tanggal:"2026-12-29",shift:1,lokasi:"FT2505",nilai:[16,15,11]},
    {jenis:"UNIT",tanggal:"2026-12-29",shift:2,lokasi:"FT2506",nilai:[19,17,13]},
    {jenis:"TRANSPORTIR",tanggal:"2026-12-29",shift:1,lokasi:"TRANSPORTIR",nilai:[22,21,18]},
    {jenis:"GANTI_FILTER",tanggal:"2026-12-10",shift:1,lokasi:"JALUR 1",biaya:1000}];
  const d=clDashboard(rec,"2026-12-29",1);
  assert.deepEqual(d.unitUpdate.map(x=>x.lokasi),["FT2505"]);
  assert.deepEqual(d.transportir.daily,[22,21,18]); assert.equal(d.costJalur.totalBiaya,1000);});
test("receiver tidak diubah, form upload foto ada",()=>{
  const main=fs.readFileSync(new URL("../public/js/main.js",import.meta.url),"utf8");
  assert.match(main,/Foto kebersihan solar/); assert.match(main,/Form Input CL Maintank/);
  assert.doesNotMatch(fs.readFileSync(new URL("../public/fc-recv.js",import.meta.url),"utf8"),/cleanliness/i);});
