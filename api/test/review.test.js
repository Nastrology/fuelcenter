// BBM review queue (tahanBBM): queueBbm holds /sync refuel-family events in bbm_review
// instead of the mirror; forwardToSheet posts them to the Apps Script (tab INPUT TAHAN).
import test from "node:test";
import assert from "node:assert/strict";
import { queueBbm, forwardToSheet, REVIEW_SCRIPT_VERSION } from "../src/review.js";

const fakeClient = (selectRows) => {
  const calls = [];
  return { calls, query: async (sql, params) => { calls.push({ sql, params }); return { rows: /SELECT status.*FROM bbm_review/.test(sql) ? selectRows : [] }; } };
};
const rec = (over = {}) => ({ id: "RF-TEST-1", waktuIsi: "2026-12-06 06:30:00", nrp: "00000000", nama: "UJI", ft: "FT2505", cn: "HD78185", lokasi: "BIB", hm: 30000, volume: 120, cara: "Aplikasi", ...over });
const ctx = { device: "HP-UJI", cfg: { shift: { s1: "05:00", s2: "17:00" } } };

test("queueBbm inserts a new refuel row and asks for a sheet forward", async () => {
  const c = fakeClient([]);
  const q = await queueBbm(c, "refuel", rec(), ctx);
  assert.equal(q.queued, true); assert.equal(q.forward, true);
  assert.match(q.note, /antrean review BBM/);
  const ins = c.calls.find((x) => /INSERT INTO bbm_review/.test(x.sql));
  assert.ok(ins, "expected an INSERT into bbm_review");
  assert.equal(ins.params[0], "RF-TEST-1");
  assert.equal(ins.params[9], "2026-12-06");   // tanggal from waktuIsi (shift 1, 06:30)
  assert.equal(ins.params[10], 1);
});

test("queueBbm derives shift 2 after 17:00 and the previous day before 05:00", async () => {
  const c1 = fakeClient([]);
  await queueBbm(c1, "refuel", rec({ waktuIsi: "2026-12-06 18:30:00" }), ctx);
  assert.equal(c1.calls.find((x) => /INSERT INTO bbm_review/.test(x.sql)).params[10], 2);
  const c2 = fakeClient([]);
  const q2 = await queueBbm(c2, "refuel", rec({ id: "RF-TEST-2", waktuIsi: "2026-12-06 03:00:00" }), ctx);
  const ins2 = c2.calls.find((x) => /INSERT INTO bbm_review/.test(x.sql));
  assert.equal(ins2.params[9], "2026-12-05"); assert.equal(ins2.params[10], 2);
  assert.equal(q2.queued, true);
});

test("queueBbm lets a status update of an id that was never held fall through to the mirror", async () => {
  const c = fakeClient([]);
  const q = await queueBbm(c, "pending", rec(), ctx);
  assert.equal(q.queued, false); assert.equal(q.forward, false);
  assert.equal(c.calls.filter((x) => /INSERT INTO bbm_review|UPDATE bbm_review/.test(x.sql)).length, 0);
});

test("queueBbm closes a waiting row on hapus (no delete is sent to SS6)", async () => {
  const c = fakeClient([{ status: "MENUNGGU" }]);
  const q = await queueBbm(c, "hapus", rec(), ctx);
  assert.equal(q.queued, true); assert.equal(q.forward, true);
  const up = c.calls.find((x) => /UPDATE bbm_review SET status='DIBATALKAN'/.test(x.sql));
  assert.ok(up, "expected the DIBATALKAN update");
});

test("forwardToSheet refuses a script older than the review version and records the error", async () => {
  const row = { client_id: "RF-TEST-1", tipe: "refuel", record: rec(), nrp: "00000000", ft: "FT2505", cn: "HD78185", lokasi: "BIB", hm: 30000, volume: 120, tanggal: "2026-12-06", shift: 1, waktu_isi: "2026-12-06 06:30:00+08", status: "MENUNGGU" };
  const pool = { query: async (sql) => { if (/SELECT \* FROM bbm_review/.test(sql)) return { rows: [row] }; return { rows: [] }; } };
  const realFetch = globalThis.fetch;
  globalThis.fetch = async () => ({ ok: true, json: async () => ({ ok: true, version: 20, done: ["RF-TEST-1"] }) });
  try {
    const o = await forwardToSheet(pool, "RF-TEST-1");
    assert.equal(o.ok, false);
    assert.match(o.error, new RegExp(`versi ${REVIEW_SCRIPT_VERSION}`));
  } finally { globalThis.fetch = realFetch; }
});

test("forwardToSheet marks the row sent when the script confirms it", async () => {
  const row = { client_id: "RF-TEST-1", tipe: "refuel", record: rec(), nrp: "00000000", ft: "FT2505", cn: "HD78185", lokasi: "BIB", hm: 30000, volume: 120, tanggal: "2026-12-06", shift: 1, waktu_isi: "2026-12-06 06:30:00+08", status: "MENUNGGU" };
  const updates = [];
  const pool = { query: async (sql, params) => { if (/SELECT \* FROM bbm_review/.test(sql)) return { rows: [row] }; updates.push({ sql, params }); return { rows: [] }; } };
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (_url, opt) => {
    const body = JSON.parse(opt.body);
    assert.equal(body.events[0].type, "reviewBbm");
    assert.equal(body.events[0].record.client_id, "RF-TEST-1");
    assert.equal(body.events[0].record.tanggal, "2026-12-06");
    return { ok: true, json: async () => ({ ok: true, version: REVIEW_SCRIPT_VERSION, done: ["RF-TEST-1"] }) };
  };
  try {
    const o = await forwardToSheet(pool, "RF-TEST-1");
    assert.equal(o.ok, true);
    assert.ok(updates.some((u) => /SET sheet_sent=true/.test(u.sql)), "expected the sheet_sent update");
  } finally { globalThis.fetch = realFetch; }
});
