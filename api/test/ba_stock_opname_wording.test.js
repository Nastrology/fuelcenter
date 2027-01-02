import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { stockOpnameRows, cleanBaWording, BA_WORDING_TYPES } from "../src/ba.js";
const baca=(p)=>readFileSync(new URL(p,import.meta.url),"utf8");
test("stock opname Start-End: awal+IN-OUT=administrasi, actual-deviasi",()=>{
  const rows=stockOpnameRows([{kode:"FT1",jenis:"FT"},{kode:"FS11",jenis:"MAINTANK"}],{
    FT1:{slots:[{d:"2026-12-01",awal:100,terima:50,keluar:30,qty:115},{d:"2026-12-02",awal:120,terima:0,keluar:20,qty:95}]},
    FS11:{slots:[{d:"2026-12-01",awal:1000,terima:500,keluar:200,qty:""}]}
  },"2026-12-01","2026-12-02");
  assert.deepEqual(rows[0],{kode:"FT1",nama:"FT1",jenis:"FT",awal:100,totalIn:50,totalOut:50,administrasi:100,actual:95,deviasi:-5});
  assert.equal(rows[1].actual,null); assert.equal(rows[1].deviasi,null);
});
test("wording bersih + jenis lengkap",()=>{
  assert.ok(BA_WORDING_TYPES.includes("stock-opname"));
  assert.ok(BA_WORDING_TYPES.includes("backcharge-bib"));
  assert.ok(BA_WORDING_TYPES.includes("she-rekap"));
  assert.deepEqual(cleanBaWording({judul:"J",perihal:"P",intro:"I",penutup:"T",sg:[["A","B"]]}),
    {judul:"J",perihal:"P",intro:"I",penutup:"T",sg:[["A","B"]]});
});
test("menu Start-End dihapus, monthly+rencana tetap, edit kata-kata server settings tanpa migrasi",()=>{
  const html=baca("../public/index.html"),main=baca("../public/js/main.js"),fe=baca("../public/fc-stockopname.js"),
    be=baca("../src/ba.js"),rpc=baca("../src/rpc.js"),server=baca("../src/server.js"),baui=baca("../public/js/ba-ui.js");
  assert.doesNotMatch(html,/data-p="tp-stock-opname"/);
  assert.match(html,/data-p="tp-8"[^>]*>MONTHLY STOCK OPNAME FUEL BIB</);
  assert.doesNotMatch(html,/fc-stockopname\.js/);
  assert.match(html,/data-p="tp-11"[^>]*>MONTHLY RENCANA DAN REALISASI FUEL</);
  assert.match(html,/main\.js\?v=20270102ap4/);
  assert.match(html,/ba-ui\.js\?v=20270102ba17/);
  for(const t of ["Nama FT","Stock Awal","Total IN","Total OUT","Administrasi","Qty Actual Sounding","Deviasi","Show","Previous","Next","Export Excel","Cetak BA","Buat BA","Edit Kata-Kata"])
    assert.match(fe+main,new RegExp(t));
  assert.match(be,/r\.get\("\/stock-opname", auth\("ADMIN", "SCM", "GL"\)/);
  assert.match(be,/BA_WORDING_V1/);
  assert.match(rpc,/apiBaStockOpname/); assert.match(rpc,/apiBaWordingSave/);
  assert.match(server,/fc-stockopname\.js/);
  assert.match(main,/Reset Default/); assert.match(main,/baWordingApplyDoc/);
  assert.doesNotMatch(baui,/\{p:'tp-stock-opname'/);
  assert.doesNotMatch(main,/pgBaStockOpname\(\)/);
});
test("edit kata-kata dipakai cetak berikutnya, reset kembali default",()=>{
  const main=baca("../public/js/main.js");
  const fn=(name)=>{const a=main.indexOf("function "+name+"(");const b=main.indexOf("\nfunction ",a+1);let body=main.slice(a,b<0?main.length:b);const e=body.indexOf("\n}\n");return eval("("+body.slice(0,e<0?body.length:e+2).replace(new RegExp("^function "+name),"function")+")");};
  globalThis.nf=new Intl.NumberFormat("id-ID");globalThis.BA_HARI=["Minggu","Senin","Selasa","Rabu","Kamis","Jumat","Sabtu"];
  globalThis.BA_BLN=["Januari","Februari","Maret","April","Mei","Juni","Juli","Agustus","September","Oktober","November","Desember"];
  globalThis.BA_LH={h:"/h",f:"/f"};globalThis.S={user:{name:"Contoh"}};globalThis.F={baWording:{}};
  const a=main.indexOf("var BA_WORDING_DEF="),b=main.indexOf("\nfunction baWordingLoad",a);
  globalThis.BA_WORDING_DEF=eval("("+main.slice(a+"var BA_WORDING_DEF=".length,b).replace(/;\s*$/,"")+")");
  globalThis.esc=(v)=>String(v==null?"":v).replace(/[&<>"]/g,(c)=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]));
  globalThis.n0=(v)=>nf.format(Math.round(v||0));globalThis.p2=(n)=>String(n).padStart(2,"0");
  globalThis.baTgl=(d)=>p2(d.getDate())+" "+BA_BLN[d.getMonth()]+" "+d.getFullYear();
  globalThis.baKey=(k,sep)=>k.slice(8,10)+sep+k.slice(5,7)+sep+k.slice(0,4);
  globalThis.baWordingGet=(type)=>(F.baWording&&F.baWording[type])||null;
  for(const n of ["baWordingCtx","baWordingText","baWordingSg","baWordingApplyDoc","bauHtml"]) globalThis[n]=fn(n);
  const mk=()=>({key:"BERITA ACARA STOCK OPNAME",judul:"BERITA ACARA STOCK OPNAME",nomor:"01/BA/I/2027",perihal:"STOCK OPNAME",tempat:"PPA SITE BIB",kota:"Tanah Bumbu",tgl:"2027-01-02",from:"2026-12-01",to:"2026-12-31",intro:"Pembuka default.",penutup:"Penutup default.",sg:[["A","Admin"],["B","GL"],["C","SH"]],table:{mode:"TABLE",cols:[{h:"Nama FT"}],rows:[{c:["FT1"]}],foot:["TOTAL"]}});
  F.baWording={"stock-opname":{judul:"JUDUL EDIT",perihal:"PERIHAL EDIT",intro:"Pembuka edit {dari}.",penutup:"Penutup edit.",sg:[["Nama Edit","Jabatan Edit"],["B","GL"],["C","SH"]]}};
  const edited=baWordingApplyDoc("stock-opname",mk());
  const html=bauHtml(edited,1);
  assert.match(html,/JUDUL EDIT/);assert.match(html,/Pembuka edit 01-12-2026/);assert.match(html,/Nama Edit/);
  F.baWording={}; const reset=baWordingApplyDoc("stock-opname",mk());
  assert.equal(reset.judul,"BERITA ACARA STOCK OPNAME");assert.match(bauHtml(reset,1),/Pembuka default/);
});
