import test from "node:test";
import assert from "node:assert/strict";
import { saveFuelBatch, transferUploadKey, sameTransferUploadKey, Conflict } from "../src/fuel.js";
import { nowWaktu, pickShift } from "../src/appcfg.js";

const USER = { id: "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee", role: "ADMIN", mode: "GENERAL" };
const uuid = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const base = (over = {}) => ({ tanggal: "2026-12-11", shift: 1, pengisian: 1, dari: "FS11", ke: "2505",
  jalur: "Jalur 1", flow_awal: 100, flow_akhir: 600, keterangan: "awal", ...over });

/** Small in-memory transfers table: enough SQL shape for saveFuelBatch, no production DB. */
function fakeDb(seed = []) {
  const rows = seed.map((r, i) => ({ id: uuid(i + 1), created_at: new Date(Date.UTC(2026, 0, i + 1)),
    created_by: USER.id, deleted_at: null, snd_awal: null, qty_awal: null, snd_akhir: null, qty_akhir: null,
    approval_gl: null, alasan_gl: null, flow_prev: null, rev_alasan: null, rev_gl: null, ...r }));
  const audit = [];
  let seq = rows.length;
  const active = () => rows.filter((r) => !r.deleted_at);
  const query = async (sql, p = []) => {
    const s = String(sql).replace(/\s+/g, " ").trim();
    if (/SELECT kode FROM jalur WHERE lower\(kode\)/.test(s) || /SELECT kode, aktif, transfer, bongkar FROM jalur/.test(s))
      return { rows: [{ kode: "Jalur 1", aktif: true, transfer: true, bongkar: false }] };
    if (/j\.tandon_default AS tandon/.test(s)) return { rows: [{ tandon: "FS11", aktif: true, jenis: "MAINTANK" }] };
    if (/FROM settings/.test(s)) return { rows: [] };
    if (/fm_awal, fm_awal_at FROM jalur/.test(s)) return { rows: [{ kode: "Jalur 1", fm_awal: 100, fm_awal_at: new Date("2026-01-01") }] };
    if (/UNION ALL/.test(s)) return { rows: [] };
    if (/count\(\*\)::int c FROM transfers/.test(s)) return { rows: [{ c: 0 }] };
    if (/round\(flow_akhir-flow_awal,2\)/.test(s)) {
      const want = { tanggal: p[0], ke: p[1], flowAwal: p[2], flowAkhir: p[3], totalQty: p[4] };
      return { rows: active().filter((r) => sameTransferUploadKey(transferUploadKey(r), want))
        .sort((a, b) => a.created_at - b.created_at || a.id.localeCompare(b.id)) };
    }
    if (/jalur IS NOT DISTINCT FROM/.test(s)) {
      const hit = active().filter((r) => r.tanggal === p[0] && r.dari === p[1] && (r.jalur || null) === p[2] &&
        Math.round(Number(r.flow_awal) * 100) / 100 === p[3] && (!p[4] || r.id !== p[4]))
        .sort((a, b) => a.created_at - b.created_at || a.id.localeCompare(b.id))[0];
      return { rows: hit ? [hit] : [] };
    }
    if (/^SELECT \* FROM transfers WHERE id=\$1/.test(s)) return { rows: active().filter((r) => r.id === p[0]) };
    if (/^SELECT \* FROM transfers WHERE tanggal=\$1 AND dari=\$2/.test(s)) {
      // generic manual natural-key lookup: tanggal, dari, jalur, flow_awal (jalur may be IS NULL)
      const jalur = /jalur IS NULL/.test(s) ? null : p[2];
      const flow = /jalur IS NULL/.test(s) ? p[2] : p[3];
      return { rows: active().filter((r) => r.tanggal === p[0] && r.dari === p[1] && (r.jalur || null) === jalur && Number(r.flow_awal) === Number(flow)) };
    }
    if (/^UPDATE transfers SET /.test(s)) {
      const id = p[p.length - 1];
      const row = rows.find((r) => r.id === id);
      const assigns = s.slice("UPDATE transfers SET ".length, s.indexOf(" WHERE id=")).split(",");
      for (const a of assigns) {
        const m = a.trim().match(/^(\w+)=\$(\d+)$/);
        if (m) row[m[1]] = p[Number(m[2]) - 1];
        else if (/updated_at=now\(\)/.test(a)) row.updated_at = new Date();
      }
      return { rows: [row] };
    }
    if (/^INSERT INTO transfers \(/.test(s)) {
      const cols = s.slice(s.indexOf("(") + 1, s.indexOf(")")).split(",").map((x) => x.trim());
      const row = { id: uuid(++seq), created_at: new Date(Date.UTC(2026, 1, seq)), deleted_at: null };
      cols.forEach((c, i) => { row[c] = p[i]; });
      rows.push(row);
      return { rows: [row] };
    }
    if (/^SELECT x\.\*, cu\.nama/.test(s)) {
      const row = rows.find((r) => r.id === p[0]);
      return { rows: row ? [{ ...row, created_by_name: "Admin", updated_by_name: "Admin" }] : [] };
    }
    if (/^INSERT INTO audit_log/.test(s)) { audit.push({ user_id: p[0], aksi: p[1], tabel: p[2], record_id: p[3], data: p[4] }); return { rows: [] }; }
    throw new Error("unexpected SQL: " + s.slice(0, 120));
  };
  return { query, rows, audit };
}

test("upload transfer: kunci lima unsur, total qty turunan, pembulatan 2 desimal", () => {
  assert.deepEqual(transferUploadKey(base({ ke: " 2505 ", flow_awal: 100.004, flow_akhir: 600.004 })),
    { tanggal: "2026-12-11", ke: "2505", totalQty: 500, flowAwal: 100, flowAkhir: 600 });
  assert.equal(transferUploadKey(base({ flow_akhir: null })), null);
});

test("upload transfer dua kali: satu baris, id tetap, nilai terbaru, audit replace", async () => {
  const db = fakeDb();
  const a = await saveFuelBatch(db, USER, "TRANSFER", [base()], { upload: true });
  const b = await saveFuelBatch(db, USER, "TRANSFER",
    [base({ shift: 2, pengisian: 2, dari: "FS12", jalur: null, keterangan: "terbaru" })], { upload: true });
  assert.equal(db.rows.length, 1);
  assert.equal(b.saved[0].id, a.saved[0].id);
  assert.equal(db.rows[0].keterangan, "terbaru");
  assert.equal(db.rows[0].dari, "FS12");
  assert.deepEqual([a.summary.inserted, a.summary.replaced, b.summary.inserted, b.summary.replaced], [1, 0, 0, 1]);
  assert.equal(db.audit.at(-1).aksi, "UBAH");
  assert.equal(db.audit.at(-1).record_id, a.saved[0].id);
  assert.equal(db.audit.at(-1).data._upload_action, "replace");
  assert.deepEqual(db.audit.at(-1).data._upload_key,
    { tanggal: "2026-12-11", ke: "2505", totalQty: 500, flowAwal: 100, flowAkhir: 600 });
});

test("upload transfer: beda satu unsur kunci menjadi baris baru", async () => {
  const variants = [
    base({ tanggal: "2026-12-10" }),                    // tanggal beda
    base({ ke: "2506" }),                               // FT beda (kunci lama sama: tetap baris baru)
    base({ flow_awal: 101, flow_akhir: 601 }),          // flow awal+akhir beda, total sama
    base({ flow_akhir: 601 }),                          // flow akhir + total qty beda
  ];
  for (const v of variants) {
    const db = fakeDb([base()]);
    const r = await saveFuelBatch(db, USER, "TRANSFER", [v], { upload: true });
    assert.equal(db.rows.length, 2, JSON.stringify(v));
    assert.equal(r.summary.inserted, 1);
    assert.equal(r.summary.replaced, 0);
  }
});

test("upload transfer: duplikat dalam satu file, baris terakhir menang", async () => {
  const db = fakeDb();
  const r = await saveFuelBatch(db, USER, "TRANSFER",
    [base({ keterangan: "pertama" }), base({ shift: 2, keterangan: "terakhir" })], { upload: true });
  assert.equal(db.rows.length, 1);
  assert.equal(db.rows[0].keterangan, "terakhir");
  assert.deepEqual([r.summary.inserted, r.summary.replaced], [1, 1]);
});

test("upload transfer multi-match: replace tertua, sisanya dilaporkan tidak diubah", async () => {
  const db = fakeDb([base({ keterangan: "tertua" }), base({ dari: "FS12", jalur: null, keterangan: "ekstra" })]);
  const r = await saveFuelBatch(db, USER, "TRANSFER", [base({ keterangan: "baru" })], { upload: true });
  assert.equal(db.rows.length, 2);
  assert.equal(db.rows[0].keterangan, "baru");
  assert.equal(db.rows[1].keterangan, "ekstra");
  assert.equal(r.summary.multiMatch, 1);
  assert.match(r.summary.warnings[0], /cocok dengan 2 baris aktif/);
  assert.equal(db.audit.at(-1).data._upload_multi_match_extra, 1);
});

test("manual General tanpa upload: kunci lama tetap update, bukan kunci replace", async () => {
  const db = fakeDb([base()]);
  const r = await saveFuelBatch(db, USER, "TRANSFER", [base({ ke: "2506", flow_akhir: 700, keterangan: "manual" })]);
  assert.equal(db.rows.length, 1);               // tanggal+dari+jalur+flow_awal sama -> baris lama
  assert.equal(db.rows[0].ke, "2506");
  assert.equal(r.summary.replaced, 1);
  assert.equal(db.audit.at(-1).data._upload, undefined);
});

test("manual edit menabrak kunci lama baris lain: conflict, tidak menulis", async () => {
  const db = fakeDb([base(), base({ dari: "FS12", jalur: null, ke: "2506", flow_awal: 200, flow_akhir: 700 })]);
  await assert.rejects(
    saveFuelBatch(db, USER, "TRANSFER", [{ id: db.rows[0].id, ...base({ dari: "FS12", jalur: null, flow_awal: 200, flow_akhir: 600 }) }]),
    (e) => e instanceof Conflict && e.status === 409);
  assert.equal(db.rows[0].dari, "FS11");
});

test("mode Transfer baru menabrak kunci lama: conflict seperti perilaku lama", async () => {
  // Transfer mode decides tanggal itself (today's shift date), so seed the colliding row on that date,
  // not base()'s fixed date — otherwise the test only passed on 2026-12-11.
  const db = fakeDb([base({ tanggal: pickShift(nowWaktu()).tanggal })]);
  const fm = { ...USER, role: "FUELMAN", mode: "TRANSFER", ft: "2505" };
  await assert.rejects(saveFuelBatch(db, fm, "TRANSFER", [{ jalur: "Jalur 1", flow_akhir: 650 }]),
    (e) => e instanceof Conflict && /sudah ada/.test(e.message));
  assert.equal(db.rows.length, 1);
});
