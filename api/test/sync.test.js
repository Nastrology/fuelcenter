import test from "node:test";
import assert from "node:assert/strict";
import { shiftOf, parseWaktu, validHm, APP_DEFAULT } from "../src/sync.js";

const at = (w, cfg) => { const r = shiftOf(w, cfg); return `${r.tanggal}|${r.shift}`; };

test("shift rules proven on the real SS6 data: shift 1 = 05:00-16:59, shift 2 = 17:00-04:59 (previous day's date after midnight)", () => {
  assert.equal(at("2026-11-02 04:59:59"), "2026-11-01|2");
  assert.equal(at("2026-11-02 05:00:00"), "2026-11-02|1");
  assert.equal(at("2026-11-02 16:59:59"), "2026-11-02|1");
  assert.equal(at("2026-11-02 17:00:00"), "2026-11-02|2");
  assert.equal(at("2026-11-02 23:59:59"), "2026-11-02|2");
  assert.equal(at("2026-11-02 00:00:00"), "2026-11-01|2");
});
test("after midnight crosses month and year boundaries correctly (and leap day)", () => {
  assert.equal(at("2026-12-01 02:00:00"), "2026-11-30|2"); assert.equal(at("2027-01-01 00:30:00"), "2026-12-31|2");
  assert.equal(at("2028-03-01 01:00:00"), "2028-02-29|2"); assert.equal(at("2026-03-01 01:00:00"), "2026-02-28|2");
});
test("custom hours from the admin settings are honoured", () => {
  const c = { shift: { s1: "06:30", s2: "18:15" } };
  assert.equal(at("2026-11-02 06:29:00", c), "2026-11-01|2"); assert.equal(at("2026-11-02 06:30:00", c), "2026-11-02|1");
  assert.equal(at("2026-11-02 18:14:00", c), "2026-11-02|1"); assert.equal(at("2026-11-02 18:15:00", c), "2026-11-02|2");
});
test("waktu formats: seconds optional, 'T' separator ok, junk refused with a readable message", () => {
  assert.equal(at("2026-11-02 08:30"), "2026-11-02|1"); assert.equal(at("2026-11-02T08:30:15"), "2026-11-02|1");
  for (const bad of ["kemarin", "", null, undefined, "2026-13-01 10:00:00", "2026-11-32 10:00:00", "2026-11-02 24:00:00", "2026-11-02 10:61:00", "02/11/2026 10:00"]) assert.throws(() => parseWaktu(bad), /Waktu tidak valid/, String(bad));
});
test("validHm", () => {
  for (const ok of ["05:00", "5:00", "00:00", "23:59"]) assert.equal(validHm(ok), true, ok);
  for (const bad of ["24:00", "05:60", "5pm", "", "05", "05:0", "-1:00"]) assert.equal(validHm(bad), false, bad);
});
test("defaults match what the field app assumed when the server sent nothing", () => {
  assert.deepEqual(APP_DEFAULT, { toleransi: 0.5, jedaKembar: 5, blokirKembar: false, tahanPenerimaan: false, tahanBBM: false, shift: { s1: "05:00", s2: "17:00" } });
});

/* ---------- sync hardening (audit fixes) ---------- */
import fs from "node:fs"; import os from "node:os"; import path from "node:path";
import { numOrNull, R, clockNotes, checkPhoto, badReason, takeQuota, pgSafe, writePhotoOnce, pickAkhirSlot, pickAwalSlot, processEvent } from "../src/sync.js";
import { pickAwal } from "../src/jalur.js";
import { Bad } from "../src/util.js";

test("H3: impossible dates and times are refused (round trip), not passed to Postgres", () => {
  for (const bad of ["2026-02-30 10:00:00", "2026-02-29 10:00:00", "2026-04-31 08:00", "2026-11-02 10:00:75", "2026-11-02 10:00:00+15:00", "0099-01-01 10:00:00"]) assert.throws(() => parseWaktu(bad), /Waktu tidak valid/, bad);
  assert.equal(parseWaktu("2028-02-29 10:00:00").iso, "2028-02-29 10:00:00");
  assert.equal(parseWaktu("2026-11-02 08:30:15.123").iso, "2026-11-02 08:30:15");
});
test("H3: an explicit offset / Z is converted to WITA instead of being dropped", () => {
  assert.equal(parseWaktu("2026-11-02T00:30:00Z").iso, "2026-11-02 08:30:00");
  assert.equal(parseWaktu("2026-11-02T08:30:00+08:00").iso, "2026-11-02 08:30:00");
  assert.equal(parseWaktu("2026-11-02T07:30:00+0700").iso, "2026-11-02 08:30:00");
  assert.equal(parseWaktu("2026-11-01T22:00:00-01:00").iso, "2026-11-02 07:00:00");
  assert.equal(at("2026-11-01T20:30:00Z"), "2026-11-01|2");                  // 04:30 WITA on the 2nd -> shift 2 of the 1st
  assert.equal(parseWaktu("2026-11-02 08:30:00").ms, Date.parse("2026-11-02T00:30:00Z"));   // no offset = WITA
});
test("H3: numbers are range-checked (Bad, never a numeric overflow in Postgres)", () => {
  assert.equal(numOrNull("1234,5", "x", R.FLOW), 1234.5); assert.equal(numOrNull("  ", "x"), null); assert.equal(numOrNull(null, "x"), null);
  for (const [v, r] of [[-1, R.FLOW], [1e10, R.FLOW], [91, R.LAT], [-180.1, R.LON], [1e6, R.AKURASI], [-0.5, R.AKURASI], [1e5, R.SND], [1e9, R.LITER]]) assert.throws(() => numOrNull(v, "x", r), (e) => e instanceof Bad && /di luar batas/.test(e.message), String(v));
  assert.throws(() => numOrNull("abc", "FM akhir"), /bukan angka/);
});
test("H3 safety net: Postgres class 22/23 errors become a stored reason, other errors stay retryable", () => {
  assert.match(badReason(Object.assign(new Error("value too long"), { code: "22001" })), /22001/);
  assert.match(badReason(Object.assign(new Error("dup"), { code: "23505", constraint: "x_key" })), /23505 x_key/);
  assert.equal(badReason(Object.assign(new Error("conn"), { code: "ECONNRESET" })), null);
  assert.equal(badReason(Object.assign(new Error("deadlock"), { code: "40P01" })), null);
  assert.equal(badReason(new Error("plain")), null);
  assert.equal(badReason(new Bad("x")), "x");
});
test("M5: phone clock more than 1 day ahead -> Bad; more than 30 days old -> accepted with a note; settings can widen it", () => {
  const now = Date.parse("2026-11-20T04:00:00Z");                          // 12:00 WITA
  assert.deepEqual(clockNotes("2026-11-21 11:00:00", now), []);
  assert.throws(() => clockNotes("2026-11-21 12:30:00", now), /Jam HP salah/);
  assert.deepEqual(clockNotes("2026-10-25 12:00:00", now), []);
  assert.match(clockNotes("2026-10-20 12:00:00", now)[0], /lebih dari 30 hari/);
  assert.deepEqual(clockNotes("2030-01-02 08:30:00", now, { maksMajuJam: 1e6 }), []);
  assert.throws(() => clockNotes("2026-02-30 10:00:00", now), /Waktu tidak valid/);
});
test("photos: checked before anything is written (size, type); data: prefix tolerated", () => {
  const jpg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(300)]);
  assert.equal(checkPhoto(""), null); assert.equal(checkPhoto(undefined), null);
  assert.equal(checkPhoto(jpg.toString("base64")).ext, "jpg");
  assert.equal(checkPhoto("data:image/jpeg;base64," + jpg.toString("base64")).ext, "jpg");
  assert.throws(() => checkPhoto(Buffer.from("hello world ".repeat(20)).toString("base64")), /bukan JPEG\/PNG/);
  assert.throws(() => checkPhoto(Buffer.from([0xff, 0xd8, 0xff]).toString("base64")), /terlalu kecil/);
  assert.throws(() => checkPhoto(Buffer.concat([jpg, Buffer.alloc(6 * 1024 * 1024)]).toString("base64")), /terlalu besar/);
  assert.throws(() => checkPhoto({}), /rusak/);
});
test("photos: never overwrite an existing file; same bytes are reused, other bytes get another name", async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "fcphoto-"));
  try {
    const a = { buf: Buffer.from("AAAA"), ext: "jpg" }, b = { buf: Buffer.from("BBBB"), ext: "jpg" };
    const p1 = await writePhotoOnce("2030/01", "ID1", "f:ID1", a, root);
    assert.equal(p1, path.join("2030", "01", "ID1.jpg"));
    assert.equal(await writePhotoOnce("2030/01", "ID1", "f:ID1", a, root), p1);          // retry of the same event: same file
    const p2 = await writePhotoOnce("2030/01", "ID1", "f:OTHER", b, root);               // id collision with other bytes
    assert.notEqual(p2, p1); assert.equal(fs.readFileSync(path.join(root, p1), "utf8"), "AAAA"); assert.equal(fs.readFileSync(path.join(root, p2), "utf8"), "BBBB");
    const p3 = await writePhotoOnce("2030/01", "ID1", "f:OTHER", { buf: Buffer.from("CCCC"), ext: "jpg" }, root);
    assert.ok(![p1, p2].includes(p3)); assert.equal(fs.readFileSync(path.join(root, p2), "utf8"), "BBBB");
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});
test("H2/M4: FM akhir picks the slot opened by its FM awal and never goes below a flow awal", () => {
  const s = (pengisian, flow_awal, flow_akhir) => ({ id: "s" + pengisian, pengisian, flow_awal: flow_awal === null ? null : String(flow_awal), flow_akhir: flow_akhir === null ? null : String(flow_akhir) });
  assert.deepEqual(pickAkhirSlot([], 10), { slot: null, mode: "new" });
  assert.equal(pickAkhirSlot([s(1, 5000, null)], 5400).mode, "fill");
  assert.equal(pickAkhirSlot([s(1, 5000, null)], 4900).mode, "below");                   // H2
  assert.equal(pickAkhirSlot([s(1, null, null)], 4900).mode, "fill");
  const two = [s(2, 6000, null), s(1, 5000, null)];
  assert.equal(pickAkhirSlot(two, 6100).slot.id, "s2"); assert.equal(pickAkhirSlot(two, 5500).slot.id, "s1");   // the open slot just below the reading
  assert.equal(pickAkhirSlot([s(2, null, null), s(1, 5000, null)], 5100).slot.id, "s1");  // the slot with a flow awal is preferred
  assert.deepEqual(pickAkhirSlot([s(1, 5000, 5400)], 5500), { slot: s(1, 5000, 5400), mode: "closed" });
});
test("M4: FM awal picks the slot waiting for it (the paired FM akhir's, closest above), else the latest empty one", () => {
  const s = (pengisian, flow_awal, flow_akhir) => ({ id: "s" + pengisian, pengisian, flow_awal: flow_awal === null ? null : String(flow_awal), flow_akhir: flow_akhir === null ? null : String(flow_akhir) });
  assert.equal(pickAwalSlot([], 1).mode, "new");
  assert.equal(pickAwalSlot([s(1, null, 7000)], 6500).mode, "fill");
  assert.equal(pickAwalSlot([s(1, null, 7000)], 8000).mode, "above");
  assert.equal(pickAwalSlot([s(2, null, 9000), s(1, null, 7000)], 6500).slot.id, "s1");
  assert.equal(pickAwalSlot([s(2, null, null), s(1, 5000, 5400)], 6000).slot.id, "s2");
  assert.equal(pickAwalSlot([s(1, 6500, 7000)], 6600).mode, "closed");
  // the pair stays together: FM awal fills slot X, then FM akhir closes the same X
  const after = [s(2, 6000, null), s(1, 5000, 5400)];
  assert.equal(pickAkhirSlot(after, 6300).slot.id, "s2");
});
test("H1: fmAwalFor's admin-vs-last decision (pure)", () => {
  const lf = { end: 900, at: new Date("2026-11-20T02:00:00Z"), ref: "Transfer", tanggal: "2026-11-20", shift: 1, id: "x" };
  assert.equal(pickAwal({ fm_awal: "10", fm_awal_at: "2026-11-20T03:00:00Z" }, lf).sumber, "setting admin");      // reset after the last reading
  assert.equal(pickAwal({ fm_awal: "10", fm_awal_at: "2026-11-20T01:00:00Z" }, lf).awal, 900);                    // reading after the reset
  assert.equal(pickAwal({ fm_awal: null, fm_awal_at: null }, lf).awal, 900);
  assert.equal(pickAwal({ fm_awal: "10", fm_awal_at: null }, null).awal, 10);
  assert.equal(pickAwal(undefined, null).sumber, "belum ada");
});
test("H1: lastFlow orders by moment of entry inside a tanggal/shift (meter reset in a shift)", async () => {
  const { lastFlow } = await import("../src/jalur.js");
  let sql = ""; await lastFlow({ query: async (q) => { sql = q; return { rows: [] }; } }, "Jalur 3");
  assert.match(sql, /ORDER BY tanggal DESC, coalesce\(shift,0\) DESC, at DESC, flow_akhir DESC/);
  assert.match(sql, /coalesce\(waktu_input, created_at\) AS at/);
});
test("limits: fixed-window quota; dry run does not count", () => {
  const m = new Map(), t = 1e9;
  assert.equal(takeQuota(m, "ip", 600, 1000, 600e3, t), true);
  assert.equal(takeQuota(m, "ip", 500, 1000, 600e3, t, true), false);
  assert.equal(takeQuota(m, "ip", 400, 1000, 600e3, t, true), true); assert.equal(m.get("ip").n, 600);
  assert.equal(takeQuota(m, "ip", 400, 1000, 600e3, t + 1), true); assert.equal(takeQuota(m, "ip", 1, 1000, 600e3, t + 2), false);
  assert.equal(takeQuota(m, "ip", 1000, 1000, 600e3, t + 600e3), true);
});
test("text Postgres cannot store (NUL, lone surrogates) is stripped from records", () => {
  assert.deepEqual(pgSafe({ a: "x\u0000y", b: ["\ud800z"], c: 1, d: "ok😀" }), { a: "xy", b: ["z"], c: 1, d: "ok😀" });
});

/* processEvent against a scripted client: SAVEPOINT handling and acknowledgement */
function fakePool(handler) {
  const log = [];
  const client = { query: async (q, p) => { log.push(q); const r = await handler(q, p); return r || { rows: [], rowCount: 0 }; }, release() {} };
  return { log, pool: { query: async (q, p) => { log.push(q); return { rows: [] }; }, connect: async () => client } };
}
const cfgCtx = (now = Date.parse("2026-11-20T04:00:00Z")) => ({ device: "HP", cfg: APP_DEFAULT, now });
const baseHandler = (q, p) => {
  if (/FROM storages WHERE kode = ANY/.test(q)) return { rows: [{ kode: (p[0].at(-1) || "2505"), jenis: "FT", aktif: true }] };
  if (/INSERT INTO storages/.test(q)) return { rows: [{ kode: p[0] }] };
  if (/INSERT INTO devices/.test(q)) return { rows: [{ id: "dev" }] };
  if (/FROM users WHERE nrp=\$1/.test(q)) return { rows: [{ id: "u1" }] };
  return null;
};
test("processEvent: Bad (impossible date) -> rolled back to the savepoint, stored with the reason, acknowledged", async () => {
  const { log, pool } = fakePool(baseHandler);
  const o = await processEvent(pool, { eid: "t:1", type: "transfer", record: { id: "1", nrp: "N", waktu: "2026-02-30 10:00:00" } }, cfgCtx());
  assert.equal(o.ack, true); assert.match(o.error, /Waktu tidak valid/);
  assert.ok(log.includes("SAVEPOINT ev") && log.includes("ROLLBACK TO SAVEPOINT ev") && log.at(-1) === "COMMIT");
  assert.ok(log.some((q) => /UPDATE sync_events SET diproses=now\(\), error=\$2/.test(q)));
});
test("processEvent: phone clock in the future -> Bad 'Jam HP salah', acknowledged", async () => {
  const { pool } = fakePool(baseHandler);
  const o = await processEvent(pool, { eid: "f:2", type: "fm", record: { id: "2", nrp: "N", ft: "2505", fmAkhir: 1, waktu: "2026-11-25 10:00:00" } }, cfgCtx());
  assert.equal(o.ack, true); assert.match(o.error, /Jam HP salah/);
});
test("processEvent: a Postgres data error (22003) inside the handler is acknowledged with the reason", async () => {
  const { log, pool } = fakePool((q, p) => {
    if (/SELECT 1 FROM storages/.test(q)) return { rows: [{}], rowCount: 1 };
    if (/INSERT INTO flowmeter_readings/.test(q)) throw Object.assign(new Error("numeric field overflow"), { code: "22003" });
    return baseHandler(q, p);
  });
  const o = await processEvent(pool, { eid: "f:3", type: "fm", record: { id: "3", nrp: "N", ft: "2505", fmAkhir: 5, waktu: "2026-11-20 10:00:00" } }, cfgCtx());
  assert.equal(o.ack, true); assert.match(o.error, /22003/); assert.ok(log.includes("ROLLBACK TO SAVEPOINT ev"));
});
test("processEvent: a connection error is NOT acknowledged (the phone retries)", async () => {
  const { log, pool } = fakePool((q, p) => {
    if (/FROM storages WHERE kode = ANY/.test(q)) throw Object.assign(new Error("Connection terminated"), { code: undefined });
    return baseHandler(q, p);
  });
  await assert.rejects(processEvent(pool, { eid: "f:4", type: "fm", record: { id: "4", nrp: "N", ft: "2505", fmAkhir: 5, waktu: "2026-11-20 10:00:00" } }, cfgCtx()), /Connection terminated/);
  assert.equal(log.at(-1), "ROLLBACK");
});
test("processEvent: transfer without flow awal and without jalur -> Bad (never stored as 0 L)", async () => {
  const { pool } = fakePool((q, p) => (/SELECT 1 FROM storages/.test(q) ? { rows: [{}], rowCount: 1 } : baseHandler(q, p)));
  const o = await processEvent(pool, { eid: "t:5", type: "transfer", record: { id: "5", nrp: "N", tandon: "FS11", ft: "2505", fmAwal: "", fmAkhir: 100, waktu: "2026-11-20 10:00:00" } }, cfgCtx());
  assert.match(o.error, /FM awal kosong/);
});
test("processEvent: a transfer takes the same advisory lock as the web saves, and a re-sent record id changes nothing", async () => {
  const { log, pool } = fakePool((q) => (/FROM transfers WHERE client_id/.test(q) ? { rows: [{ id: "x", flow_awal: 1, flow_akhir: 100 }], rowCount: 1 } : baseHandler(q)));
  const o = await processEvent(pool, { eid: "t:6b", type: "transfer", record: { id: "6", nrp: "N", tandon: "FS11", ft: "2505", fmAwal: 1, fmAkhir: 100, waktu: "2026-11-20 10:00:00" } }, cfgCtx());
  assert.equal(o.ack, true); assert.equal(o.error, undefined);
  assert.ok(log.includes("SELECT pg_advisory_xact_lock(hashtext('transfers'))"));
  assert.ok(!log.some((q) => /INSERT INTO transfers/.test(q)));
});
test("fix 14: a reading from an NRP that is not a registered active user is a Bad (acked, kept), never attributed to APK-SYNC", async () => {
  const { log, pool } = fakePool((q) => (/FROM users WHERE nrp=\$1/.test(q) ? { rows: [] } : baseHandler(q)));
  const o = await processEvent(pool, { eid: "t:7", type: "transfer", record: { id: "7", nrp: "9999999", tandon: "FS11", ft: "2505", fmAwal: 1, fmAkhir: 100, waktu: "2026-11-20 10:00:00" } }, cfgCtx());
  assert.equal(o.ack, true); assert.match(o.error, /NRP 9999999 tidak terdaftar \/ nonaktif/);
  assert.ok(!log.some((q) => /APK-SYNC/.test(q)));
  const { pool: p2 } = fakePool((q) => (/FROM users/.test(q) ? { rows: [] } : baseHandler(q)));
  const r = await processEvent(p2, { eid: "h:8", type: "hapus", record: { id: "8", nrp: "9999999" } }, cfgCtx());
  assert.deepEqual(r, { ack: true });                                                       // mirror events need no user
});
test("BBM hold: queued id is the record id, not the sync event eid (app eids look like r:<id>:TERINPUT)", async () => {
  const { pool } = fakePool(baseHandler);
  const ctx = { device: "HP", cfg: { ...APP_DEFAULT, tahanBBM: true }, now: Date.parse("2026-11-20T04:00:00Z") };
  const o = await processEvent(pool, { eid: "r:TEST123:TERINPUT", type: "refuel", record: { id: "TEST123", nrp: "00000000", ft: "FS10", cn: "UJI-1", lokasi: "BIB", hm: 100, volume: 50, waktuIsi: "2026-11-20 06:30:00" } }, ctx);
  assert.equal(o.ack, true);
  assert.equal(o.queued, "TEST123");   // was the event eid "r:TEST123:TERINPUT": forwardToSheet then found no bbm_review row and silently skipped, so held rows never reached the sheet
});
test("NRP format beda (nol depan/spasi/strip) tetap dikenali; duplikat transfer yang sama bukan gagal", async () => {
  const { normalizeNrp, sameTransferReading } = await import("../src/sync.js");
  assert.equal(normalizeNrp(" 08123-0107 "), "81230107");
  assert.equal(normalizeNrp("81230107"), "81230107");
  assert.equal(sameTransferReading({ ke: "2505", flow_akhir: "65744.29" }, "2505", 65744.29), true);
  assert.equal(sameTransferReading({ ke: "2514", flow_akhir: "65744.29" }, "2505", 65744.29), false);
  assert.equal(sameTransferReading({ ke: "2505", flow_akhir: "65744.30" }, "2505", 65744.29), false);
  // userFor fallback: exact miss, normalized hit (single)
  const { pool } = fakePool((q, p) => {
    if (/FROM users WHERE nrp=\$1/.test(q)) return { rows: [] };
    if (/FROM users WHERE aktif/.test(q)) return { rows: [{ id: "u9", nrp: "81230107" }] };
    if (/SELECT 1 FROM storages/.test(q)) return { rows: [{}], rowCount: 1 };
    if (/FROM transfers WHERE client_id/.test(q)) return { rows: [{ id: "x", flow_awal: 1, flow_akhir: 100 }], rowCount: 1 };
    return baseHandler(q, p);
  });
  const o = await processEvent(pool, { eid: "t:9", type: "transfer", record: { id: "9", nrp: "081230107", tandon: "FS12", ft: "2505", fmAwal: 1, fmAkhir: 100, waktu: "2026-11-20 10:00:00" } }, cfgCtx());
  assert.equal(o.ack, true); assert.equal(o.error, undefined);
});
test("reprocessSyncEvent: event gagal diproses ulang dari payload tersimpan", async () => {
  const { reprocessSyncEvent } = await import("../src/sync.js");
  const client = { query: async (q) => {
    if (/INSERT INTO devices/.test(q)) return { rows: [{ id: "dev" }] };
    if (/FROM users WHERE nrp=\$1/.test(q)) return { rows: [{ id: "u1" }] };
    if (/FROM transfers WHERE client_id/.test(q)) return { rows: [{ id: "x", flow_awal: 1, flow_akhir: 100 }], rowCount: 1 };
    return { rows: [], rowCount: 0 };
  }, release() {} };
  const pool = { connect: async () => client, query: async (q) => {
    if (/FROM sync_events WHERE eid/.test(q)) return { rows: [{ eid: "t:10", tipe: "transfer", payload: { type: "transfer", record: { id: "10", nrp: "81230107", tandon: "FS12", ft: "2505", fmAwal: 1, fmAkhir: 100, waktu: "2026-11-20 10:00:00" } }, foto_path: null, error: "NRP tidak terdaftar" }] };
    if (/FROM settings/.test(q)) return { rows: [] };
    return { rows: [], rowCount: 0 };
  } };
  const o = await reprocessSyncEvent(pool, "t:10");
  assert.equal(o.ack, true); assert.equal(o.error, undefined);
});
test("FT aplikasi belum terdaftar: daftar otomatis aktif, transfer masuk; FT2545 cocok ke master 2545", async () => {
  const { ensureFtStorage } = await import("../src/sync.js");
  const inserted = [];
  const client = { query: async (q, p) => {
    if (/FROM storages WHERE kode = ANY/.test(q)) return { rows: p[0].includes("2545") ? [{ kode: "2545", jenis: "FT", aktif: true }] : [] };
    if (/INSERT INTO storages/.test(q)) { inserted.push(p[0]); return { rows: [{ kode: p[0] }] }; }
    return { rows: [], rowCount: 0 };
  } };
  assert.equal((await ensureFtStorage(client, "FT2545")).kode, "2545");
  assert.deepEqual(inserted, []);
  // alias ke depan saja: FT52505AMM dicatat sebagai kode master 5601, bukan storage baru 52505AMM
  const baru = await ensureFtStorage(client, "FT52505AMM");
  assert.equal(baru.kode, "5601"); assert.deepEqual(inserted, ["5601"]);
  assert.match(baru.note, /dicatat sebagai 5601/);
});
test("alias kode unit APK ke master: FT52xxAMM -> A5xx/5601/5602, A541 daftar otomatis", async () => {
  const { ensureFtStorage, masterFtCode } = await import("../src/sync.js");
  assert.equal(masterFtCode("FT52528AMM"), "A528");
  assert.equal(masterFtCode("A528"), "A528");          // teman pilih A528 langsung: unit yang sama
  assert.equal(masterFtCode("FT2538"), "5602");
  assert.equal(masterFtCode("FT2545"), "2545");        // tanpa alias: tetap seperti dulu
  const inserted = [];
  const client = { query: async (q, p) => {
    if (/FROM storages WHERE kode = ANY/.test(q)) return { rows: p[0].includes("A528") ? [{ kode: "A528", jenis: "FT", aktif: true }] : [] };
    if (/INSERT INTO storages/.test(q)) { inserted.push(p[0]); return { rows: [{ kode: p[0] }] }; }
    return { rows: [], rowCount: 0 };
  } };
  assert.equal((await ensureFtStorage(client, "FT52528AMM")).kode, "A528");
  assert.deepEqual(inserted, []);                      // master ada: tidak daftar duplikat 52528AMM
  assert.equal((await ensureFtStorage(client, "FT52541AMM")).kode, "A541");
  assert.deepEqual(inserted, ["A541"]);                // A541 belum di master: daftar otomatis, tanpa migrasi
});
test("transfer FT baru masuk; yang sudah diinput manual tidak dobel saat proses ulang", async () => {
  const mk = (manualRow) => {
    const seen = { storages: [], transfers: [] };
    const { pool } = fakePool((q, p) => {
      if (/SELECT 1 FROM storages/.test(q)) return { rows: [{}], rowCount: 1 };
      if (/FROM storages WHERE kode = ANY/.test(q)) return { rows: [] };
      if (/INSERT INTO storages/.test(q)) { seen.storages.push(p[0]); return { rows: [{ kode: p[0] }] }; }
      if (/FROM jalur WHERE/.test(q)) return { rows: [{ kode: "Jalur 2", aktif: true, transfer: true }] };
      if (/SELECT tandon_default FROM jalur/.test(q)) return { rows: [{ tandon_default: "FS12" }] };
      if (/count\(\*\)::int c FROM transfers/.test(q)) return { rows: [{ c: 0 }] };
      if (/FROM transfers WHERE tanggal=\$1 AND dari=\$2 AND round\(flow_awal/.test(q)) return { rows: manualRow ? [manualRow] : [] };
      if (/FROM transfers\s+WHERE tanggal/.test(q)) return { rows: [] };
      if (/INSERT INTO transfers/.test(q)) { seen.transfers.push(p); return { rows: [{ id: "tr1" }] }; }
      return baseHandler(q, p);
    });
    return { pool, seen };
  };
  const rec = { id: "11", nrp: "N", tandon: "FS12", ft: "FT9999", jalur: "Jalur 2", fmAwal: 100, fmAkhir: 5100, waktu: "2026-11-20 10:00:00" };
  const a = mk(null);
  const o1 = await processEvent(a.pool, { eid: "t:11", type: "transfer", record: rec }, cfgCtx());
  assert.equal(o1.error, undefined); assert.deepEqual(a.seen.storages, ["9999"]);
  assert.equal(a.seen.transfers.length, 1); assert.equal(a.seen.transfers[0][4], "9999");
  const b = mk({ id: "manual1", ke: "9999", flow_akhir: "5100", foto_akhir: null });
  const o2 = await processEvent(b.pool, { eid: "t:11b", type: "transfer", record: rec }, cfgCtx());
  assert.equal(o2.error, undefined); assert.equal(b.seen.transfers.length, 0);
});
test("sounding transfer APK: tangkiTera berawalan FT cocok dengan kode master tanpa awalan", async () => {
  const { transferSounding } = await import("../src/sync.js");
  // APK: tangkiTera = FT login (FT2545), master/Daftar transfer: 2545 — dulu beda, sounding terbuang
  assert.deepEqual(
    transferSounding({ tangkiTera: "FT2545", teraAwal: 90, teraAkhir: 120, teraAwalL: "", teraAkhirL: "" }, "2545"),
    { a: 90, qa: null, b: 120, qb: null, note: null });
  assert.equal(transferSounding({ tangkiTera: "FT52528AMM", teraAwal: 10, teraAkhir: 20 }, "52528AMM").a, 10);
  // alias: tangkiTera FT52528AMM adalah FT tujuan A528, sounding masuk kolom FT
  assert.equal(transferSounding({ tangkiTera: "FT52528AMM", teraAwal: 10, teraAkhir: 20 }, "A528").a, 10);
  assert.equal(transferSounding({ tangkiTera: "FT52541AMM", teraAwal: 10, teraAkhir: 20 }, "A541").b, 20);
  assert.equal(transferSounding({ tangkiTera: "2545", teraAwal: 10, teraAkhir: 20, teraAwalL: "100", teraAkhirL: "200" }, "2545").qb, 200);
  // sounding tangki lain (tandon) tidak masuk kolom FT, hanya catatan
  const lain = transferSounding({ tangkiTera: "FS13", teraAwal: 100.5, teraAkhir: 98 }, "2545");
  assert.equal(lain.a, null); assert.match(lain.note, /FS13/);
  assert.deepEqual(transferSounding({ tangkiTera: "FT2545", teraAwal: null, teraAkhir: "" }, "2545"),
    { a: null, qa: null, b: null, qb: null, note: null });
});

test("config master BIB ft: dropdown FT tidak kosong bila SS6 tidak terjangkau dari HP", async () => {
  const { FT_BIB_FALLBACK, ftBibList, buildConfig } = await import("../src/sync.js");
  assert.equal(FT_BIB_FALLBACK.length, 36);
  assert.ok(FT_BIB_FALLBACK.includes("FT2545") && FT_BIB_FALLBACK.includes("FS10"));
  // SS6 mati -> fallback terakhir, bukan daftar kosong
  const mati = await ftBibList(async () => { throw new Error("network"); });
  assert.ok(mati.length >= 10 && mati.includes("FT2545"));
  // buildConfig mengirim master.BIB.ft (format yang dibaca useList aplikasi: master[site][list])
  const pool = { query: async (sql) => {
    if (/FROM jalur/.test(sql)) return { rows: [] };
    if (/app_settings|settings/.test(sql)) return { rows: [] };
    return { rows: [] };
  } };
  const cfg = await buildConfig(pool, "FT2545");
  assert.ok(Array.isArray(cfg.master.BIB.ft) && cfg.master.BIB.ft.length >= 10);
});
