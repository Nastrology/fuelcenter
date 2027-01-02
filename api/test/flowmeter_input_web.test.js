import test from "node:test"; import assert from "node:assert/strict";
import fs from "node:fs";
import { validasiInputWeb, validasiFlowRekap } from "../src/flowmeter_ft.js";
const baca=(p)=>fs.readFileSync(new URL(p,import.meta.url),"utf8");
test("input web flow otomatis Rekap Fuel Transaksi, tidak manual, qty otomatis, belum ada ditolak",()=>{
  assert.deepEqual(validasiInputWeb({ft:"2505",tanggal:"2026-12-31",shift:1,flow_awal:999,flow_akhir:999}),
    {ft:"2505",tanggal:"2026-12-31",shift:1});
  assert.deepEqual(validasiFlowRekap(100,350),{awal:100,akhir:350,qty:250,pengurang:0});
  assert.deepEqual(validasiFlowRekap(100,350,63),{awal:100,akhir:350,qty:187,pengurang:63});
  assert.throws(()=>validasiInputWeb({ft:"",tanggal:"2026-12-31",shift:1}),/FT wajib/);
  assert.throws(()=>validasiInputWeb({ft:"2505",tanggal:"2026-12-31",shift:3}),/Shift/);
  assert.throws(()=>validasiFlowRekap(null,350),/belum ada/);
  assert.throws(()=>validasiFlowRekap(350,100),/lebih kecil/);});
test("input web hanya ADMIN/SCM/GL General, 3 foto wajib, tidak dobel, audit",()=>{
  const be=baca("../src/flowmeter_ft.js");
  assert.match(be,/const staf=\(req,res,next\)=> \(\["ADMIN","SCM","GL"\]\.includes\(req\.user\.role\)&&req\.user\.mode==="GENERAL"\)/);
  assert.match(be,/r\.post\("\/input-web",auth\(\),staf/);
  assert.match(be,/fotoBuf\(req\.body\.foto_akhir,"flowmeter akhir"\)/);
  assert.match(be,/fotoBuf\(req\.body\.foto_sounding_depan,"sounding depan"\)/);
  assert.match(be,/fotoBuf\(req\.body\.foto_sounding_belakang,"sounding belakang"\)/);
  assert.match(be,/flowRekap\(d\.ft,d\.tanggal,d\.shift\)/); assert.match(be,/min\(flow_awal\)/); assert.match(be,/max\(flow_akhir\)/);
  assert.match(be,/Sudah Input\. Klik barisnya untuk edit, data tidak didobel\.",409/);
  assert.match(be,/pg_advisory_xact_lock/); assert.match(be,/flowmeter_ft_input_web/);
  assert.match(be,/sudahInput:true/);
  assert.equal((be.match(/transaction_id LIKE 'DA03%'/g)||[]).length,3,"SS6 Presisi Flowmeter DA03 saja, non-DA03 tidak terhitung");
  assert.match(baca("../src/server.js"),/\/api\/flowmeter-ft\/input-web", "18mb"/);});
test("Belum Input klik rincian modal input, Export satu, cache mp6",()=>{
  const fe=baca("../public/fc-flowmeter.js"), idx=baca("../public/index.html");
  assert.match(fe,/Klik untuk input/); assert.match(fe,/function fmInput\(x\)/);
  assert.match(fe,/\(edit\?'Edit':'Input'\)\+' Monitoring Presisi Flowmeter'/);
  assert.match(fe,/fmKotakFoto\('fmFotoAkhir','Flowmeter Akhir'/);
  assert.match(fe,/fmKotakFoto\('fmFotoSD','Sounding Depan'/);
  assert.match(fe,/fmKotakFoto\('fmFotoSB','Sounding Belakang'/);
  assert.match(fe,/Upload foto/); assert.match(fe,/Ganti/); assert.match(fe,/Preview/);
  assert.match(fe,/Flow Awal \(otomatis Rekap Fuel Transaksi, terkunci\)/);
  assert.match(fe,/Flow Akhir \(otomatis Rekap Fuel Transaksi, terkunci\)/);
  assert.match(fe,/Upload 3 foto wajib: Flowmeter Akhir, Sounding Depan, Sounding Belakang/);
  assert.match(fe,/Sudah Input\. '/); assert.match(fe,/'Qty '\+fmN\(R\.qty\)/); assert.match(fe,/id="fmCsv">Export</);
  assert.equal((fe.match(/>Export</g)||[]).length,1);
  assert.doesNotMatch(fe,/Export CSV/);
  assert.match(idx,/fc-flowmeter\.js\?v=20270101mp6/);});
