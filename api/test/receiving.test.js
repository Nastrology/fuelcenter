import test from "node:test";
import assert from "node:assert/strict";
import { computeReceiving, cleanReceiving, saveReceiving, noBaAuto, supplierCode, isGlUser, namaNorm } from "../src/receiving.js";
import { teraCode, teraQty, teraFill, teraTable } from "../src/tera.js";
import { toNum, toTime, Bad } from "../src/util.js";

const near = (a, b, e = 1e-6) => assert.ok(Math.abs(a - b) < e, `${a} !~ ${b}`);

test("receiving formulas match the UNLOADING sheet", () => {
  const c = computeReceiving({ kapasitas: 32000, tera_depan: 170.5, t2_depan: 170.3, kepekaan_depan: 0.2,
    tera_belakang: 170.6, t2_belakang: 170.7, kepekaan_belakang: 0.25, flow_awal: 100, flow_akhir: 32100 });
  near(c.selisih_depan, 0.2); near(c.selisih_belakang, -0.1); near(c.selisih, 0.1);
  near(c.vol_tera, 32006);                    // 32000 + (0.2/0.2)*10 + (-0.1/0.25)*10
  assert.equal(c.qty_flow, 32000);
  near(c.dev_actual, 6); // tera 32.006 - flow 32.000
  assert.equal(c.dev_do, 0); near(c.dev_tera_do, 6);
  near(c.lost_pct, 6 / 32000); assert.equal(c.dev_do_pct, 0);
});

test("tanda deviasi, patokan tera site: enam aturan Josep", () => {
  const h = (tera, flow, DO) => computeReceiving({ kapasitas: DO, tera_depan: 100 + (tera - DO) / 100, t2_depan: 100, kepekaan_depan: 0.1,
    tera_belakang: 100, t2_belakang: 100, kepekaan_belakang: 0.1, flow_awal: 0, flow_akhir: flow });
  near(h(20040, 20000, 20000).dev_actual, 40, 1e-3);    // tera > flow = plus
  near(h(19960, 20000, 20000).dev_actual, -40, 1e-3);   // tera < flow = minus
  near(h(20040, 20000, 20000).dev_tera_do, 40, 1e-3);   // tera > DO = plus
  near(h(19960, 20000, 20000).dev_tera_do, -40, 1e-3);  // tera < DO = minus
  assert.equal(h(20000, 19970, 20000).dev_do, -30);     // DO > flow = minus
  assert.equal(h(20000, 20030, 20000).dev_do, 30);      // DO < flow = plus
});

test("zero/missing sensitivity falls back to capacity (sheet IFERROR); missing flow gives null", () => {
  const a = computeReceiving({ kapasitas: 20000, tera_depan: 1, t2_depan: 0, kepekaan_depan: 0, tera_belakang: 1, t2_belakang: 0, kepekaan_belakang: 0.2 });
  assert.equal(a.vol_tera, 20000);
  assert.equal(a.qty_flow, null); assert.equal(a.dev_actual, null); assert.equal(a.dev_do, null); assert.equal(a.lost_pct, 0);
  const b = computeReceiving({ kapasitas: 20000, kepekaan_depan: 0.2, kepekaan_belakang: 0.2 });   // no tera readings: selisih 0, not -T2
  assert.equal(b.selisih, 0); assert.equal(b.vol_tera, 20000);
});

test("cleanReceiving: aliases, 'not sent = unchanged', formats", () => {
  const o = cleanReceiving({ TANGGAL: "2026-11-01T00:00:00", SHIFT: "2", NOPOL: "kt 8703 zu", Tandon: "fs11", qty_do: "32.000,5",
    start_flow: "100", end_flow: "5.100", JAM_START: "7.30", no_dokumen: "  DO   123 " });
  assert.equal(o.tanggal, "2026-11-01"); assert.equal(o.shift, 2); assert.equal(o.nopol, "KT8703ZU"); assert.equal(o.storage, "FS11");
  assert.equal(o.kapasitas, 32000.5); assert.equal(o.flow_awal, 100); assert.equal(o.flow_akhir, 5.1);   // "5.100" is a decimal point here (no comma)
  assert.equal(o.jam_start, "07:30"); assert.equal(o.no_dokumen, "DO 123");
  assert.ok(!("driver" in o) && !("temp" in o));                    // not sent -> absent -> kept from old row
  assert.throws(() => cleanReceiving({ jam_start: "25:00" }), Bad);
  assert.throws(() => cleanReceiving({ kapasitas: "abc" }), Bad);
  assert.throws(() => cleanReceiving({ tanggal: "2026-13-40" }), Bad);
});

test("saveReceiving refuses new receivings while the admin hold is on", async () => {
  const rec = { no_dokumen: "HOLD-1", tanggal: "2026-12-06", shift: 1 };
  const held = { query: async (sql) => ({ rows: sql.includes("APP_CFG") ? [{ value: { tahanPenerimaan: true } }] : [] }) };
  await assert.rejects(() => saveReceiving(held, rec, { id: "u1" }, {}), /ditahan/);
  const open = { query: async (sql) => ({ rows: sql.includes("APP_CFG") ? [{ value: {} }] : [] }) };
  await assert.rejects(() => saveReceiving(open, rec, { id: "u1" }, {}), /STORAGE/);   // passes the hold, fails later on the missing storage
});

test("number and time parsing", () => {
  assert.equal(toNum("5.000,5"), 5000.5); assert.equal(toNum("12,5"), 12.5); assert.equal(toNum(""), null);
  assert.equal(toTime("0730"), "07:30"); assert.equal(toTime("7:5"), "07:05"); assert.equal(toTime(0.5), "12:00");
});

test("tera code mapping", () => {
  assert.equal(teraCode("fs11"), "FS11"); assert.equal(teraCode("FS10"), "FS10"); assert.equal(teraCode("5601"), "52505");
  assert.equal(teraCode("5602"), "2538"); assert.equal(teraCode("A502"), "52502"); assert.equal(teraCode("2505"), "2505");
  assert.equal(teraCode("FT52528AMM"), "52528"); assert.equal(teraCode("A528"), "52528"); assert.equal(teraCode("FT52505AMM"), "52505");
});

const fake = (koef, table, keraOf) => ({ query: async (sql, p) => {
  if (sql.includes("FROM storages")) return { rows: keraOf && keraOf[p[0]] ? [{ kode_tera: keraOf[p[0]] }] : [] };
  if (sql.includes("tera_coefficients")) return { rows: koef === null ? [] : [{ koefisien: koef }] };
  if (sql.includes("ORDER BY dip_cm")) return { rows: Object.keys(table).map((i) => ({ dip_cm: i / 10, liter: table[i] })) };
  const i = Math.round(Number(p[1]) * 10); return { rows: table[i] === undefined ? [] : [{ liter: table[i] }] };
} });

test("tera liters: coefficient, 0.1 cm index, rounding, temperature factor", async () => {
  const q = fake(0.05, { 123: 4567.4, 124: 4600 });
  assert.equal(await teraQty(q, "2505", 12.34, null), 4567);               // idx floor((12.34+0.05)*10)=123
  assert.equal(await teraQty(q, "2505", 12.34, 40), 4568);                 // 4567 * (1 + 0.0000348*6)
  assert.equal(await teraQty(q, "2505", 99, null), null);                  // outside table
  assert.equal(await teraQty(q, "2505", "", null), null);
  assert.equal(await teraQty(fake(null, { 8: 100 }), "2505", 0.7999999999999999, null), 100);   // float epsilon (+1e-6) like the sheet
});

test("tera table as array indexed by 0.1 cm, gaps are null", async () => {
  const t = await teraTable(fake(0.1, { 0: 10, 2: 30 }), "fs11");
  assert.deepEqual(t.vals, [10, null, 30]); assert.equal(t.tera, "FS11"); assert.equal(t.koef, 0.1);
});

test("tera fill on save: only when liters were not sent", async () => {
  const q = fake(null, { 100: 5000, 105: 5100 });
  let o = { ft: "2505", sounding: 10 };            await teraFill(q, "FT", { sounding: 10 }, o);                           assert.equal(o.sounding_qty, 5000);
  o = { ft: "2505", sounding: 10, sounding_qty: 4900 }; await teraFill(q, "FT", { sounding: 10, sounding_qty: 4900 }, o);  assert.equal(o.sounding_qty, 4900);
  o = { ke: "2505", snd_awal: 10, snd_akhir: 10.5 };    await teraFill(q, "TRANSFER", { snd_awal: 10, snd_akhir: 10.5 }, o); assert.equal(o.qty_awal, 5000); assert.equal(o.qty_akhir, 5100);
  o = { storage: "FS11", sounding: 10, temp: null };    await teraFill(q, "SOUNDING", {}, o);                               assert.equal(o.qty, 5000);
  o = { ft: "ZZ", sounding: 999 };                      await teraFill(q, "FT", { sounding: 999 }, o);                      assert.equal(o.sounding_qty, undefined);   // not in table: untouched, no error
});

test("noBaAuto: nomor saja dilengkapi vendor + bulan romawi/tahun; format lengkap tidak diubah", () => {
  assert.equal(noBaAuto("33587", "PPN", "2026-12-24"), "33587/PPN/XII/2026");
  assert.equal(noBaAuto("33587", "PT. SINARALAM DUTAPERDANA II", "2027-01-05"), "33587/SADP/I/2027");
  assert.equal(noBaAuto("00123", "PETRO PERKASA INDONESIA (PPI)", "2026-06-01"), "00123/PPI/VI/2026");
  assert.equal(noBaAuto("33587/PPN/XII/2026", "SADP", "2027-01-05"), "33587/PPN/XII/2026");   // sudah lengkap: jangan digandakan
  assert.equal(noBaAuto("DO-123", "PPN", "2026-12-24"), "DO-123");
  assert.equal(noBaAuto("33587", "", "2026-12-24"), "33587");   // vendor belum dikenal: apa adanya
  assert.equal(supplierCode("PERTAMINA PATRA NIAGA"), "PPN");
});

test("isGlUser/namaNorm: semua GL Fuel termasuk role ADMIN jabatan GL FUEL", () => {
  assert.equal(isGlUser({ role: "GL", jabatan: "" }), true);
  assert.equal(isGlUser({ role: "ADMIN", jabatan: "GL FUEL" }), true);
  assert.equal(isGlUser({ role: "SCM", jabatan: "Group Leader Fuel" }), true);
  assert.equal(isGlUser({ role: "FUELMAN", jabatan: "FUELMAN" }), false);
  assert.equal(namaNorm("  Bagus   Prayogo "), namaNorm("BAGUS PRAYOGO"));
});
