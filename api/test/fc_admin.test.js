// Tests of public/fc-admin.js (pure helpers + form glue) and of the patches that wire it into the built page.
import test from "node:test";
import { pageSource } from "./page_source.js";
import assert from "node:assert/strict";
import fs from "node:fs";
const src = fs.readFileSync(new URL("../public/fc-admin.js", import.meta.url), "utf8");
const page = pageSource();
const esc = (v) => String(v == null ? "" : v).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const mk = () => new Function("esc", "n0", `var JALUR_ALL=['Jalur 1','Jalur 2'], JALUR_TRF=JALUR_ALL, JALUR_RCV=['Jalur 2'];
  ${src}; return { applyJalur, FCjalurOpts, FCjalurVal, FCjalurShow, FCjalurRep, FCjalurDefault, FCjalurTag, jalurTandonOf, FCjalurTandon, settingTandonRows, settingJalurRows, settingProblemRows, trfPrepText, lists: () => ({ ALL: JALUR_ALL, TRF: JALUR_TRF, RCV: JALUR_RCV }) };`)(esc, (v) => Number(v).toLocaleString("en-US"));

const INIT = { jalur: [
  { kode: "Jalur 1", aktif: true, transfer: true, bongkar: false, tandon: "FS11" },
  { kode: "Jalur 2", aktif: true, transfer: true, bongkar: true, tandon: "" },
  { kode: "Jalur 8", aktif: true, transfer: false, bongkar: true, tandon: "TK16" },
  { kode: "Jalur 9", aktif: false, transfer: true, bongkar: true, tandon: "FS12" },        // switched off by the admin
] };

test("applyJalur: reports list every jalur, forms only the active ones of the right kind", () => {
  const m = mk(); m.applyJalur(INIT);
  assert.deepEqual(m.lists().ALL, ["Jalur 1", "Jalur 2", "Jalur 8", "Jalur 9"]);
  assert.deepEqual(m.lists().TRF, ["Jalur 1", "Jalur 2"]);                 // Jalur 8 is bongkar-only, Jalur 9 inactive
  assert.deepEqual(m.lists().RCV, ["Jalur 2", "Jalur 8"]);
});
test("applyJalur keeps the page defaults when the server sends no list (old server / empty)", () => {
  const m = mk(); m.applyJalur({}); m.applyJalur({ jalur: [] }); m.applyJalur(null);
  assert.deepEqual(m.lists().ALL, ["Jalur 1", "Jalur 2"]);
});
test("jalurTandonOf", () => {
  const m = mk(); m.applyJalur(INIT);
  assert.equal(m.jalurTandonOf("Jalur 1"), "FS11"); assert.equal(m.jalurTandonOf("Jalur 2"), ""); assert.equal(m.jalurTandonOf("nope"), "");
});

function fakeForm(options, jalur, dari) {   // minimal stand-ins for the two form controls
  const L = { jalur: {}, from: {} };
  const jalurInput = { value: jalur, addEventListener: (t, f) => { (L.jalur[t] = L.jalur[t] || []).push(f); } };
  const fromSel = { value: dari, addEventListener: (t, f) => { (L.from[t] = L.from[t] || []).push(f); }, querySelector: (sel) => (options.some((o) => sel.includes(`"${o}"`)) ? {} : null) };
  const fire = (who, t) => (L[who][t] || []).forEach((f) => f());
  return { jalurInput, fromSel, fire };
}
test("new transfer: Dari follows the jalur's default tandon until the user picks Dari by hand", () => {
  const m = mk(); m.applyJalur(INIT);
  const f = fakeForm(["FS11", "FS12", "TK16"], "Jalur 1", "");
  m.FCjalurTandon(f.jalurInput, f.fromSel, true, false);
  assert.equal(f.fromSel.value, "FS11");                                   // initial pre-selection (no Dari yet)
  f.jalurInput.value = "Jalur 8"; f.fire("jalur", "input"); assert.equal(f.fromSel.value, "TK16");
  f.fromSel.value = "FS12"; f.fire("from", "change");                      // user chooses by hand
  f.jalurInput.value = "Jalur 1"; f.fire("jalur", "input"); assert.equal(f.fromSel.value, "FS12");   // no longer overridden
});
test("a remembered Dari is not overwritten on open; a jalur without default tandon changes nothing", () => {
  const m = mk(); m.applyJalur(INIT);
  const f = fakeForm(["FS11", "FS12"], "Jalur 1", "FS12");
  m.FCjalurTandon(f.jalurInput, f.fromSel, true, true); assert.equal(f.fromSel.value, "FS12");
  f.jalurInput.value = "Jalur 2"; f.fire("jalur", "input"); assert.equal(f.fromSel.value, "FS12");   // Jalur 2 has no default tandon
});
test("editing an existing transfer never changes Dari automatically; unknown/inactive tandon option is skipped", () => {
  const m = mk(); m.applyJalur(INIT);
  const e = fakeForm(["FS11"], "Jalur 1", "FS12"); m.FCjalurTandon(e.jalurInput, e.fromSel, false, true);
  e.jalurInput.value = "Jalur 1"; e.fire("jalur", "input"); assert.equal(e.fromSel.value, "FS12");
  const n = fakeForm(["FS11"], "Jalur 8", ""); m.FCjalurTandon(n.jalurInput, n.fromSel, true, false); assert.equal(n.fromSel.value, "");   // TK16 is not an option
});

test("table rows: escaped text, inactive rows marked, tera status, usage counts", () => {
  const m = mk();
  const t = m.settingTandonRows([{ kode: "<img src=x onerror=alert(1)>", keterangan: "a&b", kapasitas: 545000, kode_tera: "", tera_titik: 0, urut: 1, jalur: ["Jalur 1", "<b>x</b>"], aktif: false }]);
  assert.ok(!t.includes("<img") && !t.includes("<b>x</b>")); assert.match(t, /&lt;img/); assert.match(t, /class="off"/); assert.match(t, /belum ada/); assert.match(t, /Nonaktif/); assert.match(t, /545,000/);
  const t2 = m.settingTandonRows([{ kode: "FS11", kapasitas: 1, tera_titik: 7718, aktif: true, jalur: [] }]); assert.match(t2, /7,718 titik/); assert.ok(!t2.includes('class="off"'));
  const j = m.settingJalurRows([{ kode: "Jalur 5", nama: "Jalur <5>", tandon: "FS11", transfer: true, bongkar: false, n_transfer: 3, n_bongkar: 0, aktif: true, urut: 5 }]);
  assert.match(j, /Jalur &lt;5&gt;/); assert.match(j, /3 transfer · 0 bongkar/); assert.match(j, /data-ej="0"/);
  assert.equal(m.settingJalurRows(null), ""); assert.equal(m.settingTandonRows(undefined), "");
});

test("problem list: errors shown in red, notes greyed, everything escaped", () => {
  const m = mk();
  const h = m.settingProblemRows([{ waktu: "16/11 08:30", tipe: "transfer", nrp: "9999999", nama: "<script>x</script>", ft: "2505", jalur: "Jalur 8", error: "Jalur \"Jalur 99\" belum terdaftar" },
                                  { waktu: "16/11 08:31", tipe: "fm", nrp: "1", nama: "A", ft: "2505", jalur: null, catatan: "slot dibuat" }]);
  assert.ok(!h.includes("<script>")); assert.match(h, /class="neg">Jalur &quot;Jalur 99&quot; belum terdaftar/); assert.match(h, /catatan: slot dibuat/); assert.equal((h.match(/class="off"/g) || []).length, 1);
  assert.equal(m.settingProblemRows(undefined), "");
});

test("transfer banner text: FT, tandon, flow awal with its source, date, time, shift (auto/manual), fill number", () => {
  const m = mk();
  const t = m.trfPrepText({ ft: "2505", tandon: "FS11", flowAwal: 12345, sumber: "setting admin", tanggal: "2026-11-16", jam: "08:30", shift: 1, manual: false, pengisian: 2 });
  assert.equal(t, "FT 2505 · Tandon FS11 · Flow awal 12,345 (setting admin) · 16/11/2026 08:30 · Shift 1 (otomatis) · Pengisian ke-2");
  assert.match(m.trfPrepText({ ft: "2506", tandon: "FS12", flowAwal: 0, sumber: "belum ada", tanggal: "2026-11-15", jam: "02:10", shift: 2, manual: true, pengisian: 1 }), /15\/11\/2026 02:10 · Shift 2 \(dipilih manual\)/);
});
test("jalur table shows the effective flow awal and its source", () => {
  const h = mk().settingJalurRows([{ kode: "Jalur 1", nama: "J1", tandon: "FS11", transfer: true, bongkar: false, aktif: true, urut: 1, fm_awal_efektif: 50120, fm_awal_sumber: "flow akhir terakhir" },
                                   { kode: "Jalur 2", nama: "J2", tandon: "", transfer: true, bongkar: false, aktif: true, urut: 2, fm_awal_efektif: null, fm_awal_sumber: "belum ada" }]);
  assert.match(h, /50,120<br><small class="mu">flow akhir terakhir<\/small>/); assert.equal((h.match(/<span class="mu">-<\/span>/g) || []).length >= 2, true);   // no tandon and no flow awal -> dashes
});

test("built page: menu entry is admin-only, page registered, init applies the lists, transfer form hooks the default tandon", () => {
  assert.match(page, /<button data-p="fu-setting" data-m="fuel" class="adm">JALUR &amp; TANDON<\/button>/);
  assert.match(page, /'fu-jalur':pgJalur,'fu-setting':pgSetting,'fu-users':pgUsers,'fu-db':pgDb\}\)\[/);
  assert.match(page, /F\.init=r; try\{applyJalur\(r\);\}catch\(e\)\{\} try\{roleHide\(\);\}catch\(e\)\{\} return r;/);   // roleHide ulang: roleAsli baru diketahui setelah init
  assert.match(page, /\$\('#tJL'\)\.addEventListener\('input',function\(\)\{fl\.load\(\);qtyToggle\(\);\}\); FCjalurTandon\(\$\('#tJL'\),\$\('#tFrom'\),!r\.ID,!!r\.DARI\);/);
  assert.match(page, /<script src="\/fc-admin\.js(\?v=[^"]*)?"><\/script>/);
  assert.match(page, /applyMode\(\); FCftHeader\(\);/);                                 // FT shown in the header
  assert.match(page, /FCjalurTandon\(\$\('#tJL'\),\$\('#tFrom'\),!r\.ID,!!r\.DARI\); FCtrfSimple\(r\);/);   // locked Transfer form
  assert.match(page, /\.then\(function\(sv\)\{ var s0=sv&&sv\[0\]; if\(s0\)\{ rec\.TANGGAL=s0\.TANGGAL/);   // list follows the server-decided date
  assert.match(page, /\(r\.JAM\?' · '\+esc\(r\.JAM\):''\)/);                         // input time on the transfer cards
});

test("jalur form: 'meter direset' checkbox, unticked by default, sends fm_awal_reset", () => {
  assert.match(src, /<input type="checkbox" id="yFmReset"[^>]*><span>Meter direset \/ diganti \(pakai flow awal ini mulai sekarang\)<\/span>/);
  assert.ok(!/id="yFmReset"[^>]*checked/.test(src));
  assert.match(src, /fm_awal: \$\('#yFm'\)\.value, fm_awal_reset: \$\('#yFmReset'\)\.checked \}/);
});

test("forced password change keeps the session: the new token from apiChangePassword is stored", () => {
  const ad = fs.readFileSync(new URL("../public/fc-adapter.js", import.meta.url), "utf8");
  assert.match(ad, /FC\.call\('apiChangePassword'[^\n]*\.then\(function \(r\) \{\s*\/\/[^\n]*\n\s*if \(r && r\.token && window\.S\) \{ S\.token = r\.token; if \(S\.user\) S\.user\.token = r\.token; try \{ store\('tok', r\.token\); \}/);
});

/* ---- jalur parity: every list follows the admin's active / transfer / bongkar flags ---- */
test("FCjalurOpts/FCjalurVal: a stale or inactive remembered jalur is never preselected; an old row keeps its own value (marked)", () => {
  const m = mk(); m.applyJalur(INIT);
  const TRF = m.lists().TRF;
  assert.deepEqual(m.FCjalurOpts(TRF, ""), [["Jalur 1", "1"], ["Jalur 2", "2"]]);
  assert.equal(m.FCjalurVal(TRF, "", "Jalur 9"), "Jalur 1");             // last used Jalur 9 was switched off since
  assert.equal(m.FCjalurVal(TRF, "", "Jalur 2"), "Jalur 2");             // still offered: remembered
  assert.equal(m.FCjalurVal(TRF, "Jalur 9", "Jalur 2"), "Jalur 9");      // editing an old row keeps its jalur ...
  assert.deepEqual(m.FCjalurOpts(TRF, "Jalur 9").pop(), ["Jalur 9", "9 (nonaktif)"]);   // ... and shows it as inactive
  assert.deepEqual(m.FCjalurOpts([], ""), [["", "- tidak ada jalur aktif -"]]);
  assert.equal(m.FCjalurVal([], "", "Jalur 1"), "");
});
test("reports/dashboard: an inactive jalur is listed only with data; the report buttons list the active ones plus the selected one", () => {
  const m = mk(); m.applyJalur(INIT);
  assert.equal(m.FCjalurShow("Jalur 9", 0), false); assert.equal(m.FCjalurShow("Jalur 9", 3), true); assert.equal(m.FCjalurShow("Jalur 1", 0), true);
  assert.deepEqual(m.FCjalurRep(""), ["Jalur 1", "Jalur 2", "Jalur 8"]);
  assert.deepEqual(m.FCjalurRep("Jalur 9"), ["Jalur 1", "Jalur 2", "Jalur 8", "Jalur 9"]);
  assert.equal(m.FCjalurTag("Jalur 9"), " (nonaktif)"); assert.equal(m.FCjalurTag("Jalur 1"), "");
  assert.equal(m.FCjalurDefault(), "Jalur 1");
});
test("the built page uses the jalur helpers at every place that offers a jalur", () => {
  for (const frag of ["[['','Tanpa']].concat(FCjalurOpts(JALUR_TRF,r.JALUR)),r.ID?(r.JALUR||''):FCjalurVal(JALUR_TRF,r.JALUR,F.trfJalur)", "FCjalurOpts(JALUR_RCV,r.JALUR),FCjalurVal(JALUR_RCV,r.JALUR,F.lastJalurR)",
    "FCjalurShow(j,J[j].n)", "['Jalur 1','Jalur 2','Jalur 3','Jalur 5','Jalur 6','Jalur 7'].map(cardJ)", "F.jlSel||FCjalurDefault()"]) assert.ok(page.includes(frag), frag);
  assert.ok(!/JALUR_(TRF|RCV)\.map\(function\(j\)\{return \[j,j\.replace/.test(page), "no raw JALUR_TRF/RCV lists left in the forms");
});
