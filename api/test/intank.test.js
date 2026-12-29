import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

const src = (p) => fs.readFileSync(new URL("../" + p, import.meta.url), "utf8");

function load() {
  const ctx = { window: {}, document: { getElementById: () => ({}), createElement: () => ({}), head: { appendChild() {} } } };
  vm.createContext(ctx);
  vm.runInContext(src("public/fc-intank.js"), ctx);
  return ctx.window;
}

test("intank: sensor dari snap, persen dari kapasitas, tanpa administrasi", () => {
  const w = load();
  const html = w.FCintankHTML(
    [{ kode: "FS11", cap: 545000, admin: 600546, sensor: 292587, sensorWaktu: "14.29" },
     { kode: "FS15", cap: 545000, admin: 542933, sensor: { liter: 490163, waktu: "14.04", status: "offline" } }],
    {});
  assert.match(html, /Monitoring Intank/);
  assert.match(html, /khusus sensor live/);
  assert.match(html, /292\.587 L/);
  assert.match(html, /53,7%/);
  assert.match(html, /Sensor live 14\.29/);
  assert.match(html, /Sensor offline · terakhir 14\.04/);
  assert.doesNotMatch(html, /600\.546|542\.933|administrasi|Perlu dicek/);
  assert.match(html, /itk-wave/); // solar bergelombang bergerak
});

test("intank: sensor dari daftar respons + belum terhubung jujur", () => {
  const w = load();
  const html = w.FCintankHTML(
    [{ kode: "FS12", cap: 545000 }, { kode: "FS13", cap: 545000 }],
    { intank: [{ kode: "FS12", liter: 510707, waktu: "2026-12-29T14:29:00" }] });
  assert.match(html, /510\.707 L/);
  assert.match(html, /Sensor live 14\.29/);
  assert.match(html, /Sensor belum terhubung/);
});

test("intank: desimal titik sensor tidak jadi 100x lipat", () => {
  const w = load();
  // angka layar Ocep 29 Des 15.46: FS12 tampil 51.092.397 L / 9374,8%
  // karena 510923.97 titik desimalnya dibuang; benarnya 510.924 L / 93,7%
  const html = w.FCintankHTML(
    [{ kode: "FS12", cap: 545000, sensor: 510923.97, sensorWaktu: "15.46" },
     { kode: "FS11", cap: 545000, sensor: "296478.91", sensorWaktu: "15.46" },
     { kode: "FS13", cap: 545000, sensor: "535.751,65", sensorWaktu: "15.46" },
     { kode: "FS14", cap: 545000, sensor: "547.725", sensorWaktu: "15.46" }],
    {});
  assert.match(html, /510\.924 L/);
  assert.match(html, /93,7%/);
  assert.match(html, /296\.479 L/);
  assert.match(html, /54,4%/);
  assert.match(html, /535\.752 L/);
  assert.match(html, /547\.725 L/);
  assert.doesNotMatch(html, /51\.092\.397|9374/);
});

test("dashboard: Posisi stock khusus administrasi, Intank di bawahnya, cache si", () => {
  const main = src("public/js/main.js");
  assert.match(main, /Posisi stock<small>khusus administrasi/);
  assert.match(main, /FCintankHTML\(MT,R\)/);
  const head = main.slice(main.indexOf("function dashHead"), main.indexOf("function svgComboOutDev"));
  assert.doesNotMatch(head, /Perlu dicek|perlu dicek/);
  assert.match(src("public/index.html"), /fc-intank\.js\?v=20261230b/);
  assert.match(src("public/index.html"), /main\.js\?v=20261230b/);
  // jarak antar card dashboard konsisten: Intank tidak nempel card grafik,
  // scoped #dsHead saja supaya receiver tidak berubah
  assert.match(src("public/css/theme.css"),
    /#dsHead \.intank3d\{margin-top:var\(--s2\);margin-bottom:var\(--s2\)\}/);
});

test("route fc-intank ada di repo, script aman WebView lama (tanpa ??)", () => {
  assert.match(src("src/server.js"), /app\.get\("\/fc-intank\.js", sendPage\("fc-intank\.js"\)\)/);
  assert.doesNotMatch(src("public/fc-intank.js"), /\?\?/);
});

test("receiving: Intank 3D di atas Posisi per maintank penerima lapangan, refresh 15 detik", () => {
  const main = src("public/js/main.js");
  const tg = main.slice(main.indexOf("function tgRenderBody"), main.indexOf("function pgTangki"));
  // hanya penerima lapangan; kapasitas resmi tangki jadi cap tangki 3D,
  // field sensor per tangki / daftar intank respons diteruskan apa adanya
  assert.match(tg, /tgFieldReceiver\(\)&&typeof FCintankHTML==='function'/);
  assert.match(tg, /cap:t\.kapasitas\|\|t\.cap\|\|0/);
  assert.match(tg, /intankH\+'<div class="sec-l">Posisi per maintank<\/div>'/); // di atas Posisi per maintank
  assert.doesNotMatch(tg, /tgTable\(list,st\)\+intankH/);
  // refresh live 15 detik halaman tangki penerima, gagal diam-diam data lama tetap
  assert.match(main, /var LIVE_MS=15000/);
  assert.match(main, /S\.page==='fu-tangki'\) \{\s*if\(!tgFieldReceiver\(\)\) return false;/);
  assert.match(main, /tgLoad\(true,true\)/);
  assert.match(tg, /if\(silent&&TG\.data\) return;/);
  // Dashboard Penerimaan General tidak dibuka untuk receiving di perubahan ini
  assert.doesNotMatch(src("public/fc-recv.js"), /DASHBOARD PENERIMAAN/);
  assert.match(src("public/fc-recv.js"), /\['fu-recv', 'PENERIMAAN SOLAR'\], \['fu-trf', 'TRANSFER STOCK'\], \['fu-nonpo', 'NON-PO'\], \['fu-tangki', 'DASHBOARD'\]/);
});

test("intank render 3D Claudia: gambar tangki + solar ada, level ikut sensor", () => {
  const w = load();
  const html = w.FCintankHTML([{ kode: "FS12", cap: 545000, sensor: 510923.97, sensorWaktu: "15.46" }], {});
  assert.match(html, /\/img\/intank-kosong\.webp/);
  assert.match(html, /\/img\/intank-solar\.webp/);
  assert.match(html, /93,7%/);
  for (const f of ["public/img/intank-kosong.webp", "public/img/intank-solar.webp"]) {
    const b = fs.readFileSync(new URL("../" + f, import.meta.url));
    assert.equal(b.subarray(0, 4).toString(), "RIFF", f);
    assert.ok(b.length > 1000, f);
  }
});
