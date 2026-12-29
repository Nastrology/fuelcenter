// Foto flowmeter akhir on transfers: field app (/sync transfer event with photoB64), web form upload route, list flag, fuel-web patch #25.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const ROOT = fs.mkdtempSync(path.join(os.tmpdir(), "trfphoto-"));
process.env.PHOTO_DIR = ROOT;                                   // before sync.js reads it
const { processEvent, APP_DEFAULT } = await import("../src/sync.js");
const { toSheet } = await import("../src/rpc.js");
const read = (p) => fs.readFileSync(new URL(p, import.meta.url), "utf8");

const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(200, 7)]).toString("base64");
function fakePool() {
  const log = [];
  const handler = (q, p) => {
    if (/INSERT INTO devices/.test(q)) return { rows: [{ id: "dev" }] };
    if (/FROM users WHERE nrp=\$1/.test(q)) return { rows: [{ id: "u1" }] };
    if (/SELECT 1 FROM storages/.test(q)) return { rows: [{}], rowCount: 1 };
    if (/SELECT kode, jenis, aktif FROM storages WHERE kode = ANY/.test(q)) return { rows: [{ kode: "2505", jenis: "FT", aktif: true }] };   // ensureFtStorage: FT already in master
    if (/SELECT count\(\*\)::int c FROM transfers/.test(q)) return { rows: [{ c: 0 }] };
    if (/INSERT INTO transfers/.test(q)) return { rows: [{ id: "trf-1" }] };
    return null;
  };
  const client = { query: async (q, p) => { log.push([q, p]); return handler(q, p) || { rows: [], rowCount: 0 }; }, release() {} };
  return { log, pool: { query: async () => ({ rows: [] }), connect: async () => client } };
}
const ev = (eid, photoB64) => ({ eid, type: "transfer", photoB64,
  record: { id: eid.slice(2), nrp: "N", tandon: "FS11", ft: "2505", fmAwal: 1, fmAkhir: 100, waktu: "2026-11-20 10:00:00" } });
const ctx = () => ({ device: "HP", cfg: APP_DEFAULT, now: Date.parse("2026-11-20T04:00:00Z") });

test("sync: a transfer event with a photo stores it under transfer/yyyy/mm and sets transfers.foto_akhir", async () => {
  const { log, pool } = fakePool();
  const o = await processEvent(pool, ev("t:FOTO1", JPEG), ctx());
  assert.equal(o.ack, true); assert.equal(o.error, undefined);
  const up = log.find(([q]) => /UPDATE transfers SET foto_akhir=\$2 WHERE id=\$1/.test(q));
  assert.ok(up, "foto_akhir is updated"); assert.equal(up[1][0], "trf-1");
  assert.equal(up[1][1], path.join("transfer", "2026", "11", "FOTO1.jpg"));
  assert.ok(fs.existsSync(path.join(ROOT, up[1][1])));
});
test("sync: a broken photo is a Bad before the transfer is inserted (acked, kept with the reason)", async () => {
  const { log, pool } = fakePool();
  const o = await processEvent(pool, ev("t:FOTO2", "AAAA"), ctx());
  assert.equal(o.ack, true); assert.match(o.error, /Foto rusak/);
  assert.ok(!log.some(([q]) => /UPDATE transfers SET foto_akhir/.test(q)));
});
test("sync: an older app (no photo) still saves the transfer, without foto_akhir", async () => {
  const { log, pool } = fakePool();
  const o = await processEvent(pool, ev("t:FOTO3", undefined), ctx());
  assert.equal(o.error, undefined);
  assert.ok(log.some(([q]) => /INSERT INTO transfers/.test(q)));
  assert.ok(!log.some(([q]) => /UPDATE transfers SET foto_akhir/.test(q)));
});
test("rpc list: only a FOTO_ADA flag leaves the API, never the server path", () => {
  const a = toSheet("TRANSFER", { id: "x", foto_akhir: "transfer/2026/11/x-akhir.jpg", waktu_input: null });
  assert.equal(a.FOTO_ADA, true); assert.equal("FOTO_AKHIR" in a, false);
  assert.equal(toSheet("TRANSFER", { id: "y", foto_akhir: null }).FOTO_ADA, false);
});
test("server + DB: migration 021, route mounted with a photo-sized body limit", () => {
  // db/ lives beside api/ in the repo; an api-only live snapshot has no db/, so there the
  // column is pinned through the route code that reads/writes transfers.foto_akhir (db/021).
  if (fs.existsSync(new URL("../../db/021_transfer_foto_akhir.sql", import.meta.url)))
    assert.match(read("../../db/021_transfer_foto_akhir.sql"), /ALTER TABLE transfers ADD COLUMN IF NOT EXISTS foto_akhir text/);
  else assert.match(read("../src/trfphoto.js"), /transfers\.foto_akhir \(db\/021\)/);
  const srv = read("../src/server.js");
  assert.match(srv, /\["\/api\/transfer-photo\/:id", "9mb"\]/);
  assert.match(srv, /app\.use\("\/api\/transfer-photo", trfPhotoRouter\(\{ pool, auth, wrap \}\)\)/);
  const r = read("../src/trfphoto.js");
  assert.match(r, /mode === "RECEIVING"/); assert.match(r, /canonFt\(row\.ke\) !== canonFt\(req\.user\.ft\)/); assert.match(r, /"ADMIN", "SCM", "GL", "FUELMAN"/);
});
test("web form: photo field in Form Transfer, uploaded after Simpan, wide layout like the other input forms", () => {
  const m = read("../public/js/main.js");
  const i = m.indexOf("function trfForm("), body = m.slice(i, m.indexOf("/* ================== LAPORAN FT", i));
  assert.match(body, /FCtrfPhotoHtml\(\)/); assert.match(body, /FCtrfPhotoBind\(/); assert.match(body, /FCtrfPhotoUpload\(/);
  assert.match(body, /classList\.add\('m-lg'\)/); assert.match(body, /'<div class="tf-g4">'\+fldH\('tSA'/);
  const ph = read("../public/fc-ftphoto.js");
  assert.match(ph, /\/api\/transfer-photo\//);
  assert.match(read("../public/index.html"), /fc-ftphoto\.js\?v=20261229sb/);
});
test("fuel-web patch #25 (photo required) is baked into the live build the patch tool now starts from", (t) => {
  // tools/ lives beside api/ in the repo; an api-only live snapshot has no tools/ to check.
  if (!fs.existsSync(new URL("../../tools/patch_fuelweb.py", import.meta.url))) return t.skip("no ../../tools in this layout");
  const py = read("../../tools/patch_fuelweb.py");
  // Live patch tool: V9EA14 (already #0-#24) applies only #25; newer V6EAD sources
  // already carry it and apply #27-#29 without re-applying #25.
  assert.match(py, /V9EA14: the live build 9ea14c9ef877 \(already contains #0-#24/);
  assert.match(py, /Applies ONLY patch #25/);
  assert.match(py, /V6EAD =/);
});
test("Form Non-PO: same wide layout as the other input forms", () => {
  const m = read("../public/js/main.js");
  const i = m.indexOf("modal(r.ID?'EDIT NON-PO':'FORM NON-PO'"), body = m.slice(i, m.indexOf("var jenis=function()", i));
  assert.match(body, /classList\.add\('m-lg'\)/);
  assert.match(body, /<div class="tf-g3">'\+\s*fldH\('nBA'/);
});
