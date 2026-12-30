// Tests the patched page's transfer-form dropdown grouping by running the page's own functions against a fake storage list.
import test from "node:test";
import { pageSource } from "./page_source.js";
import assert from "node:assert/strict";
import fs from "node:fs";
const html = pageSource();
function grab(name) {                       // extract "function name(...) {...}" by brace matching
  const i = html.indexOf("function " + name + "("); assert.ok(i >= 0, name + " missing in the page");
  let d = 0, j = html.indexOf("{", i);
  for (let k = j; k < html.length; k++) { if (html[k] === "{") d++; else if (html[k] === "}" && --d === 0) return html.slice(i, k + 1); }
  throw new Error("unbalanced " + name);
}
const STORAGES = [
  ...["FS11", "FS12", "FS13", "FS14", "FS15"].map((k) => ({ kode: k, jenis: "MAINTANK", aktif: true })),
  { kode: "FS10", jenis: "FS10", aktif: true }, { kode: "2505", jenis: "FT", aktif: true }, { kode: "2506", jenis: "FT", aktif: true },
  { kode: "2519", jenis: "FT", aktif: false },   // deactivated
];
const mk = () => new Function(`var F={init:{storages:${JSON.stringify(STORAGES)},maintank:["FS11","FS12","FS13","FS14","FS15"]}};
  ${grab("esc")}; ${grab("opt")}; function stoList(f){ return (F.init.storages||[]).filter(f||function(){return true;}); }
  ${grab("mtCodes")}; ${grab("ftCodes")}; ${grab("optGroups")}; return optGroups;`)();
const groups = (h) => [...h.matchAll(/<optgroup label="([^"]+)">(.*?)<\/optgroup>/g)].map((m) => [m[1], [...m[2].matchAll(/value="([^"]+)"/g)].map((x) => x[1])]);

test("dropdown is grouped Maintank / Fuel Truck (FT) & FS10 (FS10 together with the trucks), active storages only", () => {
  assert.deepEqual(groups(mk()("")), [["Maintank", ["FS11", "FS12", "FS13", "FS14", "FS15"]], ["Fuel Truck (FT) & FS10", ["FS10", "2505", "2506"]]]);
});
test("current value is preselected inside its group", () => {
  const h = mk()("2506"); assert.equal((h.match(/ selected/g) || []).length, 1); assert.match(h, /<option value="2506" selected>/);
});
test("a value saved earlier but no longer active (editing an old transfer) stays selectable under 'Lainnya'", () => {
  const g = groups(mk()("2519")); assert.deepEqual(g[g.length - 1], ["Lainnya", ["2519"]]); assert.match(mk()("2519"), /<option value="2519" selected>/);
});
test("both selects of the transfer form use the grouped list, and nothing else was changed", () => {
  assert.match(html, /<select id="tFrom">'\+optGroups\(r\.DARI\)\+'<\/select>/);
  assert.match(html, /<select id="tTo">'\+optGroups\(r\.KE\|\|\(ftCodes\(false\)\[0\]\)\)\+'<\/select>/);
  assert.equal(html.includes("opt(allCodes()"), false);
});

// ---- audit fixes (escaping, viewport, cache, admin-only STOCK AWAL, FT photo retry) ----
test("viewport meta is present once (mobile layout)", () => {
  assert.equal((html.match(/<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">/g) || []).length, 1);
});
test("storage / supplier / jalur codes are escaped where the original page wrote them raw", () => {
  assert.match(html, /sup\.map\(function\(k\)\{return '<th>'\+esc\(k\)\+'<\/th>';\}\)/);
  assert.match(html, /ft\.map\(function\(k\)\{return '<th'\+\(ftUsed\[k\]\?'':' class="optc"'\)\+'>'\+esc\(k\)\+'<\/th>';\}\)/);   // idle FT columns carry class optc
  // Non-PO totals: fixed labels + formatted numbers only, no raw code reaches the pill
  assert.match(html, /<span class="pill">TRANSFER '\+n0\(totT\)\+'<\/span> <span class="pill">PENERIMAAN '\+n0\(totP\)\+'<\/span> <span class="pill">LIMBAH '\+n0\(totL\)\+'<\/span>/);
  assert.match(html, /data-j="'\+esc\(j\)\+'"><td><b>'\+esc\(j\)\+'<\/b>/);
  assert.match(html, /'<tr><td><b>'\+esc\(x\[0\]\)\+'<\/b><\/td>/);
  for (const raw of ["'<th>'+k+'</th>'", "'<span class=\"pill\">'+k+' '", "'<td><b>'+j+'</b>'", "'<b>'+x[0]+'</b>'"]) assert.equal(html.includes(raw), false, raw);
});
test("read cache key includes the session token; admin setting/user writes and login/logout empty it", () => {
  assert.match(html, /k=JSON\.stringify\(\[fn\]\.concat\(a\.slice\(1\)\)\)/);
  const re = new Function(grab("rcClear") + "; " + html.match(/var RC=\{\}, RC_WRITE=[^;]+;/)[0] + " return RC_WRITE;")();
  for (const fn of ["apiSettingJalurSave", "apiSettingTandonSave", "apiSettingAppSave", "apiUserReset", "apiUserUnlock", "apiUserActive", "apiSetFt", "apiFuelSave"]) assert.ok(re.test(fn), fn);
  for (const fn of ["apiSettingGet", "apiSettingOverview", "apiUsersList", "apiFuelList"]) assert.equal(re.test(fn), false, fn);
  assert.match(grab("logout"), /fcResetSession\(\)/);
  assert.match(grab("enterApp"), /fcResetSession\(\)/);
  assert.match(grab("fcResetSession"), /rcClear\(\)[\s\S]*closeOverlays[\s\S]*F=\{init:null\}/);
});
test("STOCK AWAL is admin-only and Edit/Hapus are hidden for roles that may not use them", () => {
  assert.match(html, /<button data-p="fu-master" data-m="fuel" class="adm">STOCK AWAL<\/button>/);
  assert.match(html, /'fu-master':pgFMasterAdm,/);
  assert.match(grab("pgFMasterAdm"), /S\.user\.role!=='ADMIN'/);
  assert.match(html, /body\.ro-nodel \.btn\[data-d\],body\.ro-viewer \.btn\[data-e\]\{display:none!important\}/);
  assert.match(grab("enterApp"), /toggle\('ro-viewer',S\.user\.role==='VIEWER'\)/);
});

// fc-ftphoto.js: a failed upload keeps the photo pending (retry), rows are matched by PENGISIAN, new ids are remembered
const ftph = fs.readFileSync(new URL("../public/fc-ftphoto.js", import.meta.url), "utf8");
function ftMod(fetchImpl) {
  return new Function("fetch", "S", `${ftph}; return { set: (v) => { FTPH = v; }, get: () => FTPH, FCftPhotoUpload, FCftPhotoPending, FCftSlotOf };`)(fetchImpl, { token: "t" });
}
test("FT photo: pending photo counts as content; slot matched by PENGISIAN", () => {
  const m = ftMod(() => Promise.resolve({ ok: true }));
  m.set({ 1: { akhir: "QUJD" } });
  assert.equal(m.FCftPhotoPending(1), true); assert.equal(m.FCftPhotoPending(0), false);
  assert.equal(m.FCftSlotOf({ PENGISIAN: 2 }, [{ p: 2 }]), 0);       // a form with only the second pengisian
  assert.equal(m.FCftSlotOf({ PENGISIAN: 2 }), 1);
});
test("FT photo: success clears the pending photo and stores the new row id; failure keeps it and rejects", async () => {
  const calls = [];
  let ok = true;
  const m = ftMod((url) => { calls.push(url); return Promise.resolve(ok ? { ok: true } : { ok: false, status: 500, json: () => Promise.resolve({ error: "disk penuh" }) }); });
  const S0 = [{ p: 1 }, { p: 2 }];
  m.set({ 0: { awal: "QQ==" }, 1: { akhir: "Qg==" } });
  ok = false;
  await assert.rejects(m.FCftPhotoUpload([{ ID: "a1", PENGISIAN: 1 }, { ID: "b2", PENGISIAN: 2 }], S0), /disk penuh/);
  assert.deepEqual(Object.keys(m.get()).sort(), ["0", "1"]);          // nothing lost
  assert.equal(S0[0].id, "a1"); assert.equal(S0[1].id, "b2");         // retry updates the same rows
  ok = true;
  assert.equal(await m.FCftPhotoUpload([{ ID: "a1", PENGISIAN: 1 }, { ID: "b2", PENGISIAN: 2 }], S0), 2);
  assert.deepEqual(m.get(), {});
  assert.deepEqual(calls.slice(-2).sort(), ["/api/ft-photo/a1/awal", "/api/ft-photo/b2/akhir"]);
});
test("FT form: photo-only slot is saved, Simpan waits for compression, failure keeps the form open", () => {
  assert.match(html, /return \(any\|\|r\.ID\|\|FCftPhotoPending\(pi\)\)\?r:null;/);
  assert.match(html, /if\(FCftPhotoBusy\(\)\)\{toast\(/);
  assert.match(html, /if\(perr\)\{ FCftPhotoFail\(M,perr\);[^}]*return; \}\s*closeModal\(\);/);
});
