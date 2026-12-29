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
test("dashboard urutan spreadsheet, kosong tidak dikarang, unit kosong hidden",()=>{
  const rec=[{jenis:"TRANSPORTIR",tanggal:"2026-12-28",shift:1,lokasi:"TRANSPORTIR",nilai:[22,21,18]},
    {jenis:"JALUR",tanggal:"2026-12-28",shift:1,lokasi:"JALUR 1",nilai:[20,18,13]},
    {jenis:"UNIT",tanggal:"2026-12-28",shift:1,lokasi:"FT2505",nilai:[16,15,11]},
    {jenis:"GANTI_FILTER",tanggal:"2026-12-10",shift:1,lokasi:"JALUR 1",biaya:209196048}];
  const d=clDashboard(rec,"2026-12-28",1);
  assert.equal(d.transportir.statusDaily,"Monitor Compartement");
  assert.equal(d.jalur.statusDaily,"Monitor Filter"); assert.equal(d.unit.statusDaily,"Good");
  assert.equal(d.jalur.sampleHariIni,1); assert.equal(d.unit.sampleHariIni,1);
  assert.deepEqual(d.dailyJalur[0],[20,18,13]); assert.equal(d.dailyJalur[1],null);
  assert.deepEqual(d.dailySupplier,[[22,21,18]]);
  assert.equal(d.jalurDetail[0].totalBiaya,209196048);
  assert.equal(d.jalurDetail[0].gantiTerakhir,"2026-12-10");
  assert.equal(d.jalurDetail[0].fuelPass,null); assert.equal(d.ftDetail.gantiTerakhir,null);
  assert.deepEqual(d.costPerUnit.map(x=>x.lokasi),["FT2505"]);
  const main=fs.readFileSync(new URL("../public/js/main.js",import.meta.url),"utf8");
  const urut=["DASHBOARD CLEANLINESS FUEL","Transportir (FS Inlet)","Fuel Storage (Outlet Jalur)",
    "Fuel Truck &amp; FS10","Overview cost filter outlet jalur","Overview Cost Filter","Cost Filter per Unit"];
  urut.reduce((pos,t)=>{ const i=main.indexOf(t,pos); assert.ok(i>pos,t); return i; },0);
  assert.match(main,/Sample hari ini/); assert.match(main,/Jalur tersample/); assert.match(main,/Unit tersample/);
  assert.match(main,/Cleanliness Daily Supplier/); assert.match(main,/belum ada data/);});
test("filter tanggal dari-sampai: angka periode ikut terpilih, form tetap",()=>{
  const rec=[{jenis:"TRANSPORTIR",tanggal:"2026-12-05",shift:1,lokasi:"TRANSPORTIR",nilai:[30,30,30]},
    {jenis:"TRANSPORTIR",tanggal:"2026-12-20",shift:1,lokasi:"TRANSPORTIR",nilai:[20,18,17]},
    {jenis:"TRANSPORTIR",tanggal:"2026-12-28",shift:1,lokasi:"TRANSPORTIR",nilai:[22,21,18]},
    {jenis:"GANTI_FILTER",tanggal:"2026-12-05",shift:1,lokasi:"JALUR 1",biaya:111},
    {jenis:"GANTI_FILTER",tanggal:"2026-12-20",shift:1,lokasi:"JALUR 1",biaya:222},
    {jenis:"UNIT",tanggal:"2026-12-20",shift:1,lokasi:"FT2505",nilai:[16,15,11]},
    {jenis:"UNIT",tanggal:"2026-12-28",shift:1,lokasi:"FT2506",nilai:[19,17,13]}];
  const d=clDashboard(rec,"2026-12-28",1,"2026-12-15");
  assert.deepEqual(d.periode,{dari:"2026-12-15",sampai:"2026-12-28"});
  assert.deepEqual(d.transportir.mtd,[21,20,18]); // 05 Des di luar periode
  assert.deepEqual(d.transportir.daily,[22,21,18]);
  assert.equal(d.costJalur.totalBiaya,222); assert.equal(d.costJalur.kali,1);
  assert.equal(d.jalurDetail[0].gantiTerakhir,"2026-12-20");
  assert.deepEqual(d.unitUpdate.map(x=>x.lokasi),["FT2506"]);
  const d0=clDashboard(rec,"2026-12-28",1); // tanpa dari = MTD tanggal 1
  assert.equal(d0.periode.dari,"2026-12-01"); assert.equal(d0.costJalur.totalBiaya,333);
  const main=fs.readFileSync(new URL("../public/js/main.js",import.meta.url),"utf8");
  assert.match(main,/id="clDari"/); assert.match(main,/id="clSampai"/);
  assert.match(main,/\/api\/cleanliness\?dari=/);
  assert.match(main,/Form Input CL Maintank/); // form tetap
  assert.doesNotMatch(fs.readFileSync(new URL("../public/fc-recv.js",import.meta.url),"utf8"),/cleanliness/i);});
