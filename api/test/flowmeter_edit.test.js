import test from "node:test"; import assert from "node:assert/strict";
import fs from "node:fs";
import { validasiEdit } from "../src/flowmeter_ft.js";
const baca=(p)=>fs.readFileSync(new URL(p,import.meta.url),"utf8");
test("edit flowmeter qty otomatis, akhir<awal ditolak",()=>{
  assert.deepEqual(validasiEdit({flow_awal:100,flow_akhir:350}),{awal:100,akhir:350,qty:250});
  assert.throws(()=>validasiEdit({flow_awal:350,flow_akhir:100}),/lebih kecil/);
  assert.throws(()=>validasiEdit({flow_awal:-1,flow_akhir:100}),/Flow awal/);});
test("edit hanya ADMIN/SCM/GL, FT/tanggal/shift terkunci, audit, sounding",()=>{
  const be=baca("../src/flowmeter_ft.js");
  assert.match(be,/r\.post\("\/edit\/:id",auth\(\),staf/);
  assert.match(be,/UPDATE flowmeter_ft SET flow_awal=/);
  assert.doesNotMatch(be,/UPDATE flowmeter_ft SET[^`]*\bft=/);
  assert.match(be,/flowmeter_ft_edit/); assert.match(be,/foto_sounding_depan/); assert.match(be,/foto_sounding_belakang/);
  assert.match(be,/status:Math\.abs\(selisihSs6\)<0\.5\?"Cocok":"Selisih"/);
  assert.match(baca("../src/server.js"),/\/api\/flowmeter-ft\/edit\/:id", "18mb"/);});
test("klik baris modal bukan tombol edit, layout tetap, cache mp5 gabung ss17 ag1",()=>{
  const fe=baca("../public/fc-flowmeter.js"), idx=baca("../public/index.html");
  assert.match(fe,/data-fmrow/); assert.doesNotMatch(fe,/data-fmedit/);
  assert.match(fe,/FT \(terkunci\)/); assert.match(fe,/Tanggal \(terkunci\)/); assert.match(fe,/Shift \(terkunci\)/);
  assert.match(fe,/SS6 DA03 \(terkunci\)/); assert.match(fe,/Qty Flow \(otomatis\)/);
  assert.match(fe,/Flowmeter Akhir/); assert.match(fe,/Sounding Depan/); assert.match(fe,/Sounding Belakang/);
  assert.match(fe,/Flow Awal \(otomatis Rekap Fuel Transaksi, terkunci\)/);
  assert.match(fe,/id="fmCsv">Export</); assert.doesNotMatch(fe,/Export CSV/);
  assert.match(idx,/fc-flowmeter\.js\?v=20270101mp6/);
  assert.match(idx,/fc-rekapdaily\.js\?v=20261231ss17/);
  assert.match(idx,/js\/main\.js\?v=20270101ms2/);});
