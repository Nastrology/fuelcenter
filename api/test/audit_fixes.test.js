// Unit tests for the security-audit fixes (no database: pure functions and a fake query object).
import test from "node:test";
import assert from "node:assert/strict";
import { computeReceiving, truckSisa } from "../src/receiving.js";
import { clean, roleAllows, transferModeDateOk } from "../src/fuel.js";
import { transferEnforce, TRANSFER_META } from "../src/transfer.js";
import { csvCell } from "../src/dbview.js";
import { baNomor, baSuffix } from "../src/ba.js";
import { Bad, clientIp, INTERNAL_KEY, makassarToday, rangeError } from "../src/util.js";

test("M9: two-compartment truck with one tera reading missing -> vol_tera / dev_actual null", () => {
  const base = { kapasitas: 32000, t2_depan: 170.3, t2_belakang: 170.7, kepekaan_depan: 0.2, kepekaan_belakang: 0.25, flow_awal: 100, flow_akhir: 32100 };
  const a = computeReceiving({ ...base, tera_depan: 170.5 });                 // belakang missing
  assert.equal(a.vol_tera, null); assert.equal(a.dev_actual, null); assert.equal(a.lost_pct, 0);
  assert.equal(a.qty_flow, 32000); assert.equal(a.dev_do, 0);               // flow-based values are still known
  const b = computeReceiving({ ...base, tera_belakang: 170.6 });              // depan missing
  assert.equal(b.vol_tera, null); assert.equal(b.dev_actual, null);
  const c = computeReceiving({ ...base, tera_depan: 170.5, tera_belakang: 170.6 });   // both present: unchanged formula
  assert.ok(Math.abs(c.vol_tera - 32006) < 1e-6);
  const d = computeReceiving(base);                                           // no reading at all: capacity fallback as before
  assert.equal(d.vol_tera, 32000);
  // one-compartment truck (no T2 belakang): only the front reading is needed
  const e = computeReceiving({ ...base, t2_belakang: null, kepekaan_belakang: null, tera_depan: 170.5 });
  assert.equal(e.vol_tera, 32000);   // kepekaan belakang missing -> capacity (sheet IFERROR), but not null
});

test("L4: calibration days left are counted from the WITA date", () => {
  const t = Date.parse("2026-11-19T17:30:00Z");          // 2026-11-20 01:30 WITA (UTC date is still the 19th)
  assert.equal(makassarToday(t), "2026-11-20");
  assert.equal(truckSisa("2026-11-20", t), 0);
  assert.equal(truckSisa("2026-11-19", t), -1);
  assert.equal(truckSisa("2026-12-20", t), 30);
  assert.equal(truckSisa(null, t), null);
});

test("roles: VIEWER read-only; FUELMAN transfer/flowmeter only; master tables and deletes for ADMIN/SCM/GL", () => {
  for (const tbl of ["TRANSFER", "FT", "LOKASI", "SOUNDING", "STORAGE", "PO", "STOCK_AWAL"]) {
    assert.equal(roleAllows("VIEWER", tbl, false), false, tbl);
    assert.equal(roleAllows("VIEWER", tbl, true), false, tbl);
    for (const r of ["ADMIN", "SCM", "GL"]) { assert.equal(roleAllows(r, tbl, false), true); assert.equal(roleAllows(r, tbl, true), true); }
  }
  assert.equal(roleAllows("FUELMAN", "FT", false), true);
  assert.equal(roleAllows("FUELMAN", "STORAGE", false), false);
  assert.equal(roleAllows("FUELMAN", "TRANSFER", true), false);
  assert.equal(roleAllows("SOMETHING", "TRANSFER", false), false);
});

test("storage codes: same rule as the JALUR & TANDON screen", () => {
  assert.equal(clean("STORAGE", { kode: " fs16 ", jenis: "FT" }).kode, "FS16");
  assert.equal(clean("STORAGE", { kode: "A-502", jenis: "FT" }).kode, "A-502");
  for (const k of ["X", "FS 16", "FS_16", "-FS", "ABCDEFGHIJKLM", "FS/1", "<b>"]) assert.throws(() => clean("STORAGE", { kode: k, jenis: "FT" }), Bad, k);
});

test("Transfer-mode dates: today or yesterday (WITA) only", () => {
  assert.equal(transferModeDateOk("2026-11-20", "2026-11-20"), true);
  assert.equal(transferModeDateOk("2026-11-19", "2026-11-20"), true);
  assert.equal(transferModeDateOk("2026-11-18", "2026-11-20"), false);
  assert.equal(transferModeDateOk("2026-11-21", "2026-11-20"), false);
  assert.equal(transferModeDateOk("2026-03-01", "2026-03-02"), true);
  assert.equal(transferModeDateOk("2026-02-28", "2026-03-01"), true);
});

// fake db for transferEnforce / transferPrep / fmAwalFor
const fakeQ = ({ fmAwal = 1000, old = null } = {}) => ({ query: async (sql) => {
  if (sql.includes("FROM transfers WHERE id=")) return { rows: old ? [old] : [] };
  if (sql.includes("SELECT kode, aktif, transfer, bongkar FROM jalur")) return { rows: [{ kode: "Jalur 1", aktif: true, transfer: true, bongkar: true }] };
  if (sql.includes("j.tandon_default AS tandon")) return { rows: [{ tandon: "FS11", aktif: true, jenis: "MAINTANK" }] };
  if (sql.includes("FROM settings")) return { rows: [] };
  if (sql.includes("fm_awal, fm_awal_at FROM jalur")) return { rows: [{ kode: "Jalur 1", fm_awal: fmAwal, fm_awal_at: fmAwal === null ? null : new Date("2026-01-01") }] };
  if (sql.includes("UNION ALL")) return { rows: [] };
  if (sql.includes("count(*)::int c FROM transfers")) return { rows: [{ c: 0 }] };
  throw new Error("unexpected SQL: " + sql);
} });
const FM = { id: "11111111-1111-4111-8111-111111111111", ft: "2505" };

test("Transfer mode: only whitelisted fields pass; server extras ride on a Symbol, never on the body", async () => {
  const rec = { jalur: "jalur 1", flow_akhir: "1500", snd_akhir: "10", qty_akhir: "900", keterangan: "ok",
    approval_gl: "BOS", alasan_gl: "x", rev_gl: "BOS", flow_prev: 1, rev_alasan: "y", dari: "FS99", ke: "9999", flow_awal: 5, tanggal: "2000-01-01",
    _waktu: "1999-01-01 00:00+08", _manualShift: true, created_by: "evil" };
  const f = await transferEnforce(fakeQ(), FM, rec);
  for (const k of ["approval_gl", "alasan_gl", "rev_gl", "flow_prev", "rev_alasan", "_waktu", "_manualShift", "created_by"]) assert.ok(!(k in f), k);
  assert.equal(f.dari, "FS11"); assert.equal(f.ke, "2505"); assert.equal(f.flow_awal, 1000); assert.equal(f.jalur, "Jalur 1");
  assert.notEqual(f.tanggal, "2000-01-01");
  assert.match(f.keterangan, /^ok \[deviasi: x; GL dipilih: BOS; belum diapprove\]$/);
  // the server's own moment of entry (UTC ISO with milliseconds, so it sorts correctly against jalur.fm_awal_at), never the body's _waktu
  assert.ok(f[TRANSFER_META] && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(f[TRANSFER_META].waktu) && Math.abs(Date.parse(f[TRANSFER_META].waktu) - Date.now()) < 60e3, f[TRANSFER_META] && f[TRANSFER_META].waktu);
  assert.equal(JSON.parse(JSON.stringify({ [TRANSFER_META]: 1 }))[TRANSFER_META], undefined);   // a JSON body can never carry it
});

test("Transfer mode: jalur without any flow awal yet is refused; edits keep route and approvals", async () => {
  await assert.rejects(transferEnforce(fakeQ({ fmAwal: null }), FM, { jalur: "Jalur 1", flow_akhir: 10 }), /Flow awal jalur Jalur 1 belum diatur admin \(menu JALUR & TANDON\)/);
  const old = { id: "22222222-2222-4222-8222-222222222222", tanggal: "2026-11-20", shift: 1, pengisian: 1, dari: "FS11", ke: "2505", jalur: "Jalur 1", flow_awal: 100 };
  const f = await transferEnforce(fakeQ({ old }), FM, { id: old.id, flow_akhir: 200, approval_gl: "BOS", dari: "FS12", jalur: "Jalur 9" });
  assert.equal(f.id, old.id); assert.equal(f.dari, "FS11"); assert.equal(f.jalur, "Jalur 1"); assert.ok(!("approval_gl" in f)); assert.equal(f[TRANSFER_META], undefined);
  await assert.rejects(transferEnforce(fakeQ(), FM, { id: old.id, flow_akhir: 200 }), /tidak ditemukan/);   // stale id never becomes a new row
});

test("CSV cells: formula prefixes neutralised, numbers untouched", () => {
  assert.equal(csvCell("=HYPERLINK(1)"), "'=HYPERLINK(1)");
  assert.equal(csvCell("+1"), "'+1"); assert.equal(csvCell("-2+3"), "'-2+3"); assert.equal(csvCell("@SUM(A1)"), "'@SUM(A1)");
  assert.equal(csvCell("\tx"), "'\tx"); assert.equal(csvCell("\rx"), "\"'\rx\"");
  assert.equal(csvCell(-5), "-5"); assert.equal(csvCell("a,b"), '"a,b"'); assert.equal(csvCell(null), "");
  assert.equal(csvCell('=1,"2"'), '"\'=1,""2"""');
});

test("BA number: from max + 1, two digits minimum, never truncated", () => {
  assert.equal(baSuffix("2026-11-20 10:00:00"), "/FUEL/PPA-SITE/XI/2026");
  assert.equal(baNomor(3, "2026-11-20 10:00:00"), "03/FUEL/PPA-SITE/XI/2026");
  assert.equal(baNomor(100, "2026-01-05 10:00:00"), "100/FUEL/PPA-SITE/I/2026");
});

test("date ranges for ledger reports", () => {
  assert.equal(rangeError("2026-11-01", "2026-11-30", 93), null);
  assert.match(rangeError("2026-01-01", "2026-12-31", 93), /maksimal 93 hari/);
  assert.equal(rangeError("2026-01-01", "2026-04-03", 93), null);          // exactly 93 days
  assert.match(rangeError("2026-01-01", "2026-04-04", 93), /maksimal 93/);
  assert.match(rangeError("1900-01-01", "1900-01-01"), /Tahun/);
  assert.match(rangeError("2026-01-01", "9999-12-31", 400), /Tahun/);
});

test("client address: CF header, X-Forwarded-For only from the rpc adapter on loopback", () => {
  const req = (h, ip) => ({ get: (k) => h[k.toLowerCase()], socket: { remoteAddress: ip } });
  assert.equal(clientIp(req({ "cf-connecting-ip": "203.0.113.1" }, "172.18.0.1")), "203.0.113.1");
  assert.equal(clientIp(req({ "x-forwarded-for": "1.2.3.4" }, "172.18.0.1")), "172.18.0.1");
  assert.equal(clientIp(req({ "x-forwarded-for": "1.2.3.4" }, "127.0.0.1")), "127.0.0.1");
  assert.equal(clientIp(req({ "x-forwarded-for": "1.2.3.4", "x-fc-internal": "guess" }, "127.0.0.1")), "127.0.0.1");
  assert.equal(clientIp(req({ "x-forwarded-for": "1.2.3.4, 5.6.7.8", "x-fc-internal": INTERNAL_KEY }, "::ffff:127.0.0.1")), "1.2.3.4");
  assert.equal(clientIp(req({ "x-forwarded-for": "1.2.3.4", "x-fc-internal": INTERNAL_KEY }, "172.18.0.1")), "172.18.0.1");
});
