import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { sapSave, sapList, SAP_FALLBACK_KEYS, _sapResetForTest } from "../src/fuel.js";

const read = (p) => fs.readFileSync(new URL(p, import.meta.url), "utf8");

// Pool palsu: DDL ditolak (42501) seperti server, settings jalan, tabel asli
// bisa "muncul" belakangan untuk membuktikan data fallback tetap terbaca.
function fakePool() {
  const settings = new Map(), tables = { gr_sap: null, trf_sap: null };
  const q = async (sql, params = []) => {
    if (/CREATE TABLE|ALTER TABLE|CREATE UNIQUE|DELETE FROM gr_sap|DELETE FROM trf_sap/.test(sql)) {
      const t = sql.includes("trf_sap") ? "trf_sap" : "gr_sap";
      if (!tables[t]) { const e = new Error("permission denied"); e.code = "42501"; throw e; }
      return { rows: [] };
    }
    if (sql.startsWith("SELECT value FROM settings")) {
      const v = settings.get(params[0]);
      return { rows: v === undefined ? [] : [{ value: JSON.parse(v) }] };
    }
    if (sql.startsWith("INSERT INTO settings")) { settings.set(params[0], params[1]); return { rows: [] }; }
    if (/^INSERT INTO (gr_sap|trf_sap)/.test(sql)) {
      const t = sql.includes("trf_sap") ? "trf_sap" : "gr_sap";
      const cols = sql.match(/\(([^)]+)\) VALUES/)[1].split(",");
      for (let i = 0; i < params.length; i += cols.length) {
        const o = Object.fromEntries(cols.map((c, j) => [c, params[i + j]]));
        tables[t].set(`${o.md}|${o.item}`, o);
      }
      return { rows: [] };
    }
    if (/^SELECT .* FROM (gr_sap|trf_sap)( WHERE .*)?$/.test(sql.trim())) {
      const t = sql.includes("trf_sap") ? "trf_sap" : "gr_sap";
      return { rows: [...tables[t].values()] };
    }
    return { rows: [] };   // BEGIN/COMMIT/advisory lock
  };
  return { query: q, connect: async () => ({ query: q, release() {} }), settings, tables };
}
const res = () => ({ body: null, status() { return this; }, json(b) { this.body = b; return this; } });
const GR = ["md", "item", "tanggal", "no_po", "storage", "qty", "amount", "movement", "material", "teks"];

test("upload GR SAP tanpa tabel: masuk fallback settings, terbaca lagi", async () => {
  const pool = fakePool(), r = res();
  await sapSave(pool, r, "gr_sap", GR, [
    ["5001", "1", "2026-12-25", "4000741959", "FS15", 24962, 474494421, "101", "SOLAR", null],
    ["5001", "1", "2026-12-25", "4000741959", "FS15", 25000, 475000000, "101", "SOLAR", null],  // md|item sama: terakhir menang
    ["5002", "1", "2026-12-24", "4000741959", "FS11", -100, null, "102", "SOLAR", null],
  ]);
  assert.equal(r.body.saved, 2);
  assert.ok(pool.settings.has(SAP_FALLBACK_KEYS.gr_sap));
  const rows = await sapList(pool, "gr_sap", "2026-12-25", "2026-12-25");
  assert.equal(rows.length, 1);
  assert.equal(rows[0].qty, 25000);
  assert.equal(rows[0].amount, 475000000);
  // upload ulang mengganti (replace), bukan dobel
  await sapSave(pool, res(), "gr_sap", GR, [["5001", "1", "2026-12-25", "4000741959", "FS15", 26000, 1, "101", "SOLAR", null]]);
  const all = await sapList(pool, "gr_sap");
  assert.equal(all.length, 2);
  assert.equal(all.find((x) => x.md === "5001").qty, 26000);
});

test("tabel asli muncul belakangan: fallback tetap terbaca, tabel menang, upload baru ke tabel", async () => {
  const pool = fakePool();
  await sapSave(pool, res(), "trf_sap",
    ["md", "item", "tanggal", "storage", "qty", "movement", "material", "fm", "shift", "teks"],
    [["9001", "1", "2026-12-25", "FS11", -5000, "311", "SOLAR", "1", "1", null],
     ["9001", "2", "2026-12-25", "2545", 5000, "311", "SOLAR", "1", "1", null]]);
  assert.equal((await sapList(pool, "trf_sap")).length, 2);
  _sapResetForTest();   // di server cek ulang otomatis tiap 60 detik
  pool.tables.trf_sap = new Map([["9001|1", { md: "9001", item: "1", tanggal: "2026-12-25", storage: "FS11", qty: -5100, movement: "311", material: "SOLAR", fm: "1", shift: "1", teks: null }]]);
  const rows = await sapList(pool, "trf_sap");
  assert.equal(rows.length, 2);                       // fallback item 2 tidak hilang
  assert.equal(rows.find((x) => x.item === "1").qty, -5100);   // tabel asli menang
});

test("tidak ada lagi pesan minta migrasi Nanas untuk SAP", () => {
  const fuel = read("../src/fuel.js");
  assert.doesNotMatch(fuel, /Minta Nanas jalankan migrasi db\/02[45]/);
  assert.match(fuel, /GR_SAP_ROWS/);
  assert.match(fuel, /TRF_SAP_ROWS/);
});

test("adapter RPC baca retry koneksi putus, tulis tidak diulang", () => {
  const adapter = read("../public/fc-adapter.js");
  assert.match(adapter, /var tries = FC_READ\[fn\] \? 3 : 1/);
  assert.match(adapter, /apiTrfSapList/);
  assert.match(adapter, /Tidak dapat terhubung ke server/);
  const fuel = read("../src/fuel.js");
  assert.match(fuel, /tanggal >= \$/);
  assert.match(fuel, /tanggal <= \$/);
});
