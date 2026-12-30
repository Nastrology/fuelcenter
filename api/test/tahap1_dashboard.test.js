// Tahap 1 (Des 2026): tanggal tutup data, kartu ritase di luar ±0,30%, grafik dashboard.
// Posisi stock, tombol header dan semua tabel dashboard tidak boleh berubah.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
const app = fs.readFileSync(new URL("../public/js/main.js", import.meta.url), "utf8");
const css = fs.readFileSync(new URL("../public/css/theme.css", import.meta.url), "utf8");
const srv = fs.readFileSync(new URL("../src/presisi.js", import.meta.url), "utf8");

const fnSrc = (name) => {
  const i = app.indexOf(`function ${name}(`); assert.ok(i >= 0, name);
  let d = 0, j = app.indexOf("{", i);
  for (let k = j; k < app.length; k++) { if (app[k] === "{") d++; else if (app[k] === "}") { d--; if (!d) return app.slice(i, k + 1); } }
  throw new Error(name);
};
const stubs = `var esc=function(s){return String(s==null?'':s);}, n0=function(v){return String(Math.round(v));}, dev=function(v){return (v>0?'+':'')+v;},
  fdate=function(k){return 'F'+k;}, sdate=function(k){return 'S'+k;}, uiEmpty=function(t){return '<e>'+t+'</e>';}, modeOk=function(){return true;};`;
const load = (names, extra = "") => new Function(`${stubs}${extra}${names.map(fnSrc).join("\n")}; return {${names.join(",")}};`)(); // eslint-disable-line no-new-func

test("tutup data = shift lengkap terakhir dari sounding dan SS6; SAP tidak ikut syarat", () => {
  const { dashCut, dashCutAfter } = load(["dashCut", "dashCutAfter"]);
  const R = { to: "2026-12-27", pos: { d: "2026-12-26", s: 2 }, context: { ss6Max: { d: "2026-12-26", s: 2 }, sapMax: "2026-12-24", penMax: "2026-12-27", trfMax: "2026-12-27" } };
  const C = dashCut(R);
  assert.equal(C.d, "2026-12-26"); assert.equal(C.s, 2); assert.equal(C.tmp, true);
  assert.equal(dashCutAfter(C, "2026-12-27", 1), true);
  assert.equal(dashCutAfter(C, "2026-12-26", 2), false);
  // SS6 tertinggal: tutup data ikut SS6
  const C2 = dashCut({ ...R, context: { ...R.context, ss6Max: { d: "2026-12-25", s: 1 } } });
  assert.equal(C2.d, "2026-12-25"); assert.equal(C2.s, 1);
  // periode yang berhenti di tutup data tidak diberi label sementara
  assert.equal(dashCut({ ...R, to: "2026-12-26" }).tmp, false);
});

test("banner tanggal tutup data dan label Sementara tampil di atas kartu", () => {
  assert.match(app, /Data lengkap s\/d '\+fdate\(C\.d\)\+' · shift '\+C\.s/);
  assert.match(app, /Sementara — data belum lengkap/);
  assert.match(app, /var kpH=dashCutH\(C\)\+'<div class="kpis k4 k5">'/);
  assert.match(srv, /ss6Max: ss6Last && ss6Last\.d/);
  assert.match(srv, /sapMax: sapLast && sapLast\.d/);
  assert.doesNotMatch(srv.slice(srv.indexOf("const ss6Last"), srv.indexOf("const sapLast") + 200), /INSERT|UPDATE|DELETE/i);
});

test("kartu ritase di luar ±0,30%: rumus sama dengan Dashboard Penerimaan (Dev. actual tersimpan saja)", () => {
  assert.match(app, /var qS=Number\(r\.QTY_FLOW\)\|\|0, dS=r\.DEV_ACT===''\|\|r\.DEV_ACT==null\?null:Number\(r\.DEV_ACT\); if\(qS&&dS!=null&&isFinite\(dS\)&&Math\.abs\(dS\/qS\)>FAME\.dev\)\{ P\.rit\+\+; P\.ritQ\+=qS; \}/);
  assert.match(app, /kpiU\('Ritase di luar ±0,30%',n0\(P\.rit\),'dari '\+n0\(P\.n\)/);
  // sama dengan merahActual di Dashboard Penerimaan
  const rd = fs.readFileSync(new URL("../src/recv_dashboard.js", import.meta.url), "utf8");
  assert.match(rd, /count\(\*\) FILTER \(WHERE r\.qty_flow <> 0 AND abs\(r\.dev_actual \/ r\.qty_flow\) > \$\{FAME\.dev\}\)::int AS merah_actual/);
  // rumus lama (Dev. DO / hitung ulang) tidak dipakai di kartu
  assert.doesNotMatch(app, /kpiU\('Ritase di luar ±0,30%',n0\(P\.red\)/);
  assert.match(css, /\.kpis\.k4\.k5\{/);
});

test("perlu perhatian dikelompokkan per jenis dengan jumlahnya", () => {
  const { uiAttGroups } = load(["uiAttGroups"], fnSrc("uiAttGroups").includes("ATT_KIND") ? `var ATT_KIND=${app.match(/var ATT_KIND=(\{[\s\S]*?\});/)[1]};` : "");
  const g = uiAttGroups([{ t: "warn", k: "snd-ft" }, { t: "bad", k: "pen-na" }, { t: "bad", k: "pen-na" }, { t: "warn", k: "snd-ft" }, { t: "warn", k: "snd-ft" }]);
  assert.equal(g.n, 2);
  assert.ok(g.h.indexOf("tanpa approval") < g.h.indexOf("FT belum sounding"), "yang merah dulu");
  assert.match(g.h, />2<\/span><span class="ut">Penerimaan deviasi/);
  assert.match(g.h, />3<\/span><span class="ut">FT belum sounding/);
  assert.equal(uiAttGroups([]).n, 0);
});

test("pengeluaran dan deviasi jadi dua grafik, deviasi minus merah", () => {
  const { svgOutDevSplit } = load(["svgOutDevSplit"]);
  const h = svgOutDevSplit(["2026-12-26", "2026-12-27"], { kode: "FS12", out: [100, 50], dev: [-20, 5] }, { d: "2026-12-26", s: 2 });
  assert.equal((h.match(/<svg /g) || []).length, 2);
  assert.match(h, /class="ch-sbad"[^>]*><title>FS12 F2026-12-26 deviasi: -20/);
  assert.match(h, /class="ch-smu"[^>]*><title>FS12 F2026-12-27 deviasi: \+5/);
  assert.match(h, /class="ch-tmp"/);
});

test("grafik harian: pengeluaran shift 1 + 2 jadi satu seri harian", () => {
  assert.match(app, /name:'Pengeluaran \(shift 1 \+ 2\)',cls:'ch-sout',vals:R\.outDay\.map\(function\(x\)\{return \(x\[0\]\|\|0\)\+\(x\[1\]\|\|0\);\}\)/);
});

test("stok tangki FT: batang horizontal diurutkan, shift berjalan diberi label sementara", () => {
  const f = fnSrc("dashFtStockChart");
  assert.match(f, /return sb-sa;/);
  assert.match(f, /dashCutAfter\(F\.dsCut,d,sh\)/);
  assert.match(f, /class="fts-r"/);
});

test("yang dikunci tetap: posisi stock, tombol header, tabel dashboard", () => {
  // Posisi stock (gauge + coverage + plan order) tidak diubah
  assert.match(app, /'<div class="sec-l">Posisi stock<small>bar Actual Stock · angka sorot administrasi · '\+fdate\(R\.pos\.d\)\+' · shift '\+R\.pos\.s\+'<\/small><\/div>'/);
  assert.match(app, /over\?chip\('Melebihi kapasitas','bad'\):p<40\?chip\('Rendah','warn'\):chip\('Aman','ok'\)/);
  // tombol header
  assert.match(app, /id="dsLapRcv">Laporan<\/button>/);
  assert.match(app, /id="dsLap">Laporan Fuel<\/button>/);
  assert.match(app, /Mode TV<\/button>/);
  // tabel dashboard
  assert.match(app, /<th>Jalur<\/th><th>Flow<\/th><th>Qty \(L\)<\/th><th>Deviasi \(L\)<\/th><th>%<\/th><th>Loncat flow<\/th>/);
  assert.match(app, /<th>Storage<\/th><th>Stock awal<\/th><th>Terima<\/th><th>Keluar<\/th><th>Stok administrasi<\/th><th>Stok aktual sounding<\/th><th>Selisih<\/th>/);
  assert.match(app, /<th>FT<\/th><th>Qty flow<\/th><th>SS6<\/th><th>SAP<\/th><th>Flow − SS6<\/th><th>%<\/th>/);
  assert.match(app, /<th>Storage<\/th><th>Stok administrasi<\/th><th>Stok aktual sounding<\/th><th>Selisih<\/th>/);
});

test("SAP tampil terpisah per tanggal: belum lengkap (kuning) atau lengkap, tidak jadi syarat tutup data", () => {
  const { dashSapChip } = load(["dashSapChip"]);
  assert.equal(dashSapChip({ d: "2026-12-26", sap: "2026-12-24" }), '<span class="chip warn">SAP s/d S2026-12-24 · belum lengkap</span>');
  assert.equal(dashSapChip({ d: "2026-12-26", sap: "2026-12-26" }), '<span class="chip ok">SAP s/d S2026-12-26 · lengkap</span>');
  assert.equal(dashSapChip({ d: "2026-12-26", sap: "" }), '<span class="chip warn">SAP belum ada</span>');
  assert.match(app, /dashSapChip\(C\)/);
  // tutup data tidak berubah karena SAP
  const { dashCut } = load(["dashCut"]);
  const R = { to: "2026-12-26", pos: { d: "2026-12-26", s: 2 }, context: { ss6Max: { d: "2026-12-26", s: 2 }, sapMax: "2026-12-20" } };
  assert.equal(dashCut(R).d, "2026-12-26");
});

test("kartu Presisi SS6 vs SAP hanya Gap dan persen Gap", () => {
  assert.match(app, /'Gap '\+n0\(Math\.round\(preP\.ss6-preP\.sap\)\)\+' L '\+\(preP\.ss6\?fpct\(\(preP\.ss6-preP\.sap\)\/preP\.ss6\):'-'\)/);
});
