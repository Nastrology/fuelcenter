import test from "node:test"; import assert from "node:assert/strict";
import fs from "node:fs"; import { clClean, clDashboard, clFlowmeterCheck, clTotaliserCheck, clGantiJalurCheck, clDobel, clSetting, clGantiPass } from "../src/cleanliness_core.js";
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
  assert.deepEqual(d.transportir.mtd,[21,19.5,17.5]); // data asli satu desimal; 05 Des di luar periode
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
test("fuel pass + cost Rp/L: 36jt / 1,2jt L = 30/L, target jalur 36 FT 10, data lama -",()=>{
  const rec=[{id:"a",jenis:"GANTI_FILTER",tanggal:"2026-11-01",shift:1,lokasi:"JALUR 1",biaya:30000000,flowmeter:1000000,jumlahFilter:4},
    {id:"b",jenis:"GANTI_FILTER",tanggal:"2026-12-10",shift:1,lokasi:"JALUR 1",biaya:36000000,flowmeter:2200000,jumlahFilter:4},
    {id:"c",jenis:"GANTI_FILTER",tanggal:"2026-12-05",shift:1,lokasi:"FT2505",biaya:5000000}]; // lama: tanpa flowmeter
  const d=clDashboard(rec,"2026-12-28",1);
  assert.equal(d.jalurDetail[0].fuelPass,1200000);
  assert.equal(d.jalurDetail[0].costRpL,30);
  assert.equal(d.jalurDetail[0].target,36); assert.equal(d.jalurDetail[0].capaiTarget,true);
  assert.equal(d.jalurDetail[0].totalFilter,4);
  assert.equal(d.ftDetail.fuelPass,null); assert.equal(d.ftDetail.costRpL,null);
  assert.equal(d.ftDetail.target,10); assert.equal(d.costFt.costRpL,null);
  assert.equal(d.costJalur.costRpL,30);
  const main=fs.readFileSync(new URL("../public/js/main.js",import.meta.url),"utf8");
  assert.match(main,/id="clFlowmeter"/); assert.match(main,/id="clJmlFilter"/);
  assert.match(main,/Flowmeter saat ganti/); assert.match(main,/clRpL\(d\.costJalur\.costRpL\)/);});
test("flowmeter lebih kecil ditolak kecuali alasan; jumlah filter valid",()=>{
  const rec=[{id:"a",jenis:"GANTI_FILTER",tanggal:"2026-12-01",shift:1,lokasi:"JALUR 1",biaya:1,flowmeter:2200000}];
  const turun=clClean({jenis:"GANTI_FILTER",tanggal:"2026-12-20",lokasi:"JALUR 1",biaya:1,flowmeter:2000000});
  assert.match(clFlowmeterCheck(rec,turun),/lebih kecil/);
  assert.equal(clFlowmeterCheck(rec,{...turun,alasanFlowmeter:"meter diganti"}),null);
  assert.equal(clClean({jenis:"GANTI_FILTER",tanggal:"2026-12-20",lokasi:"JALUR 1",biaya:1,flowmeter:-1}),null);
  assert.equal(clClean({jenis:"GANTI_FILTER",tanggal:"2026-12-20",lokasi:"JALUR 1",biaya:1,jumlahFilter:0}),null);
  assert.equal(clClean({jenis:"GANTI_FILTER",tanggal:"2026-12-20",lokasi:"JALUR 1",biaya:1}).flowmeter,null);});
test("edit mengubah rata-rata dashboard, hapus mengurangi sample",()=>{
  const rec=[{id:"1",jenis:"UNIT",tanggal:"2026-12-28",shift:1,lokasi:"FT2505",nilai:[10,10,10]},
    {id:"2",jenis:"UNIT",tanggal:"2026-12-28",shift:1,lokasi:"FT2506",nilai:[20,20,20]}];
  let d=clDashboard(rec,"2026-12-28",1);
  assert.deepEqual(d.unit.daily,[15,15,15]); assert.equal(d.unit.sampleHariIni,2);
  rec[0]={...rec[0],nilai:[16,16,16]}; // edit
  d=clDashboard(rec,"2026-12-28",1);
  assert.deepEqual(d.unit.daily,[18,18,18]);
  rec.splice(1,1); // hapus
  d=clDashboard(rec,"2026-12-28",1);
  assert.deepEqual(d.unit.daily,[16,16,16]); assert.equal(d.unit.sampleHariIni,1);});
test("edit/hapus khusus ADMIN/SCM/GL Mode General + alasan wajib + audit_log",()=>{
  const api=fs.readFileSync(new URL("../src/cleanliness.js",import.meta.url),"utf8");
  assert.match(api,/r\.put\("\/:id", write, generalOnly/);
  assert.match(api,/r\.delete\("\/:id", write, generalOnly/);
  assert.match(api,/req\.user\.mode !== "GENERAL"/);
  assert.match(api,/Alasan edit wajib/); assert.match(api,/Alasan hapus wajib/);
  assert.match(api,/cleanliness_edit/); assert.match(api,/cleanliness_delete/);
  assert.match(api,/INSERT INTO audit_log/);
  const main=fs.readFileSync(new URL("../public/js/main.js",import.meta.url),"utf8");
  assert.match(main,/Data &amp; Edit\/Hapus/); assert.match(main,/clCanEdit/);
  assert.match(main,/method:'PUT'/); assert.match(main,/method:'DELETE'/);
  assert.doesNotMatch(fs.readFileSync(new URL("../public/fc-recv.js",import.meta.url),"utf8"),/cleanliness/i);});
/* ---- form baru 31 Des 2026: jalur per shift, FT hujan/standby, ganti filter per merk, Pengaturan ---- */
const J=(id,tanggal,shift,totaliser,x={})=>({id,jenis:"JALUR",lokasi:"JALUR 1",tanggal,shift,totaliser,nilai:null,...x});
const G=(id,tanggal,flowmeter,merk="SWI/NGC")=>({id,jenis:"GANTI_FILTER",lokasi:"JALUR 1",tanggal,shift:1,flowmeter,merk,jumlahFilter:8,biaya:0});
test("jalur boleh tanpa sampling asal ada totaliser; FT hujan/standby tanpa nilai",()=>{
  const j=clClean({jenis:"JALUR",tanggal:"2026-12-31",shift:1,lokasi:"JALUR 1",totaliser:100,waterAf:""});
  assert.equal(j.totaliser,100); assert.equal(j.nilai,null); assert.equal(j.waterAf,null);
  assert.equal(clClean({jenis:"JALUR",tanggal:"2026-12-31",lokasi:"JALUR 1"}),null);
  assert.equal(clClean({jenis:"JALUR",tanggal:"2026-12-31",lokasi:"JALUR 9",totaliser:1}),null);
  assert.equal(clClean({jenis:"JALUR",tanggal:"2026-12-31",lokasi:"JALUR 1",totaliser:1,before:[1,2]}),null);
  assert.equal(clClean({jenis:"JALUR",tanggal:"2026-12-31",lokasi:"JALUR 1",totaliser:1,waterBf:120}),null);
  assert.equal(clClean({jenis:"UNIT",tanggal:"2026-12-31",lokasi:"2505",kondisi:"HUJAN"}).kondisi,"HUJAN");
  assert.equal(clClean({jenis:"UNIT",tanggal:"2026-12-31",lokasi:"2505"}),null);});
test("kode FT ikut kode unit web",()=>{
  const u=(l)=>clClean({jenis:"UNIT",tanggal:"2026-12-31",lokasi:l,nilai:[1,1,1]}).lokasi;
  assert.equal(u("FT2505"),"2505"); assert.equal(u("52528AMM"),"A528"); assert.equal(u("2538"),"5602"); assert.equal(u("FS10"),"FS10");});
test("totaliser jalur: sama, turun, lompat, melewati shift sesudah ditolak tanpa alasan",()=>{
  const r=[J("a","2026-12-30",1,1000000),J("b","2026-12-30",2,1100000),J("c","2026-12-31",2,1300000)];
  const c=(t,x)=>clTotaliserCheck(r,J(undefined,"2026-12-31",1,t,x));
  assert.equal(c(1200000),null); assert.match(c(1100000),/sama dengan/); assert.match(c(1000001),/lebih kecil/);
  assert.match(c(1400000),/sesudahnya/); assert.match(c(9000000),/500\.000/); assert.equal(c(1100000,{ket:"jalur tidak dipakai"}),null);
  assert.equal(clDobel(r,J(undefined,"2026-12-31",2,1)),true); assert.equal(clDobel(r,J("c","2026-12-31",2,1),"c"),false);});
test("totaliser ganti filter harus cocok dengan bacaan harian jalur",()=>{
  const r=[J("a","2026-11-25",2,59893710),J("b","2026-11-26",2,60045210)];
  assert.match(clGantiJalurCheck(r,G("x","2026-11-26",57143710)),/tidak cocok/);
  assert.equal(clGantiJalurCheck(r,G("x","2026-11-26",60001720)),null);
  assert.equal(clGantiJalurCheck(r,{...G("x","2026-11-26",1),alasanFlowmeter:"meter baru"}),null);});
test("cost memakai harga filter lama dari Pengaturan; belum diisi = null, bukan 0",()=>{
  const r=[G("a","2026-12-01",1000000,"HYDAC"),G("b","2026-12-10",3000000),J("s","2026-12-30",1,3900000),J("t","2026-12-30",2,4000000)];
  const set={harga:[{merk:"HYDAC",harga:5000000,mulai:"2026-01-01"}]};
  let d=clDashboard(r,"2026-12-30",1,undefined,set);
  assert.equal(d.costJalur.costRpL,20); // 8 x 5jt / 2jt L
  assert.equal(d.jalurDetail[0].fuelPassJalan,1000000); assert.equal(d.jalurDetail[0].fuelPassShift,100000);
  assert.equal(d.jalurDetail[0].costJalan,null); assert.deepEqual(d.belumHarga,["SWI/NGC"]);
  set.harga.push({merk:"SWI/NGC",harga:4500000,mulai:"2026-09-01"},{merk:"SWI/NGC",harga:9000000,mulai:"2026-12-20"});
  d=clDashboard(r,"2026-12-30",1,undefined,set);
  assert.equal(d.jalurDetail[0].costJalan,36); assert.equal(d.jalurDetail[0].dueLiter,0); // harga saat dipasang, bukan harga 20 Des
  assert.deepEqual(d.belumHarga,[]);
  assert.equal(clGantiPass(r,{harga:[]})[1].costRpL,null);});
test("MTD jalur rata-rata per jalur, achievement dari target Pengaturan",()=>{
  const n=(id,l,v)=>J(id,"2026-12-30",1,1,{lokasi:l,nilai:v});
  const r=[n("a","JALUR 1",[18,16,12]),{...n("b","JALUR 1",[20,18,14]),shift:2},n("c","JALUR 2",[22,20,16])];
  const d=clDashboard(r,"2026-12-30",1);
  assert.deepEqual(d.jalur.mtd,[20.5,18.5,14.5]); assert.equal(d.jalur.nMtd,3);
  assert.equal(Math.round(d.jalur.achMtd*10)/10,87.9); assert.equal(d.jalur.statusMtd,"Monitor Filter");
  assert.equal(clDashboard(r,"2026-12-30",1,undefined,{target:{JALUR:[21,19,15]}}).jalur.statusMtd,"Good");});
test("setting: isi rusak jatuh ke bawaan",()=>{
  const s=clSetting({harga:[{merk:"x",harga:-1,mulai:"2026-01-01"},{merk:" swi/ngc ",harga:5,mulai:"2026-01-01"}],target:{JALUR:[1,2]}});
  assert.deepEqual(s.harga,[{merk:"SWI/NGC",harga:5,mulai:"2026-01-01"}]); assert.deepEqual(s.target.JALUR,[18,16,13]);
  assert.deepEqual(s.jumlah,{JALUR:8,FT:1});});
test("halaman baru dimuat setelah main.js, setting khusus Mode General + audit",()=>{
  const h=fs.readFileSync(new URL("../public/index.html",import.meta.url),"utf8");
  assert.ok(h.indexOf("/js/cleanliness.js")>h.indexOf("/js/main.js")); assert.match(h,/\/css\/cleanliness\.css/);
  const api=fs.readFileSync(new URL("../src/cleanliness.js",import.meta.url),"utf8");
  assert.match(api,/r\.put\("\/pengaturan", write, generalOnly/); assert.match(api,/cleanliness_setting/);
  assert.ok(api.indexOf('r.put("/pengaturan"')<api.indexOf('r.put("/:id"'));});
