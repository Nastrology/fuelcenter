import test from "node:test";
import assert from "node:assert/strict";
import { cleanNonPo, saveNonPo, canWriteNonPo, storageDiSumber } from "../src/nonpo.js";
import { lastFlow, resolveJalur } from "../src/jalur.js";
import { ledger } from "../src/ledger.js";
import * as R from "../src/reports.js";

const NEW_ID = "11111111-2222-3333-4444-555555555555";
const USER = { id: "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee" };

/** Fake pg client: canned rows keyed by SQL fragment, every query recorded. */
function fakeClient(canned = {}) {
  const seen = [];
  const q = async (sql, p = []) => {
    seen.push({ sql, p });
    if (/SELECT kode, jenis, aktif FROM storages/.test(sql)) return { rows: Object.values(canned.storages || {}) };
    if (/FROM storages WHERE kode/.test(sql)) {
      const row = canned.storages && canned.storages[p[0]];
      return { rows: row ? [row] : [] };
    }
    if (/FROM jalur WHERE lower\(kode\)/.test(sql)) return { rows: canned.jalur ? [canned.jalur] : [] };
    if (/FROM units WHERE/.test(sql)) return { rows: canned.unit ? [canned.unit] : [] };
    if (/count\(\*\)::int AS n FROM non_po_movements/.test(sql)) return { rows: [{ n: canned.limbahCount ?? 5 }] };
    if (/INSERT INTO non_po_movements/.test(sql)) return { rows: [{ id: NEW_ID }] };
    if (/FROM non_po_movements n/.test(sql)) {
      return { rows: [{ id: NEW_ID, tanggal: "2026-12-07", shift: 1, jenis: canned.jenis || "TRANSFER", dari: "FS11", ke: "2505", qty: canned.qty ?? 500, alasan: "uji", foto_ada: false }] };
    }
    if (/INSERT INTO audit_log/.test(sql)) return { rows: [] };
    if (/pg_advisory_xact_lock|BEGIN|COMMIT|ROLLBACK/.test(sql)) return { rows: [] };
    throw new Error("unexpected query: " + String(sql).slice(0, 90));
  };
  return { query: q, seen };
}
const storages = { FS11: { kode: "FS11", aktif: true }, FS12: { kode: "FS12", aktif: true }, 2505: { kode: "2505", aktif: true }, FS10: { kode: "FS10", aktif: true } };
const insParams = (seen) => seen.find((s) => /INSERT INTO non_po_movements/.test(s.sql)).p;

test("cleanNonPo: normalisasi + validasi tanggal/angka", () => {
  const o = cleanNonPo({ TANGGAL: "2026-12-07T00:00:00", SHIFT: "2", JENIS: "pasok", DARI: "fs11", KE: "2505", QTY: "1.000,5", SUMBER: "unit", UNIT_SUMBER: " bs-1256 ", ALASAN: "  drain  unit " });
  assert.equal(o.tanggal, "2026-12-07"); assert.equal(o.shift, 2); assert.equal(o.jenis, "PASOK");
  assert.equal(o.dari, "FS11"); assert.equal(o.ke, "2505"); assert.equal(o.qty, 1000.5);
  assert.equal(o.sumber, "UNIT"); assert.equal(o.unit_sumber, "bs-1256")   // teks bebas apa adanya; assert.equal(o.alasan, "drain unit");
  assert.ok(!("keterangan" in o));   // tidak dikirim = tidak ada = dipertahankan dari baris lama
  assert.throws(() => cleanNonPo({ tanggal: "2026-13-40" }), /Tanggal tidak valid/);
});

test("canWriteNonPo: ADMIN/SCM/GL mode GENERAL + penerima lapangan RECEIVING", () => {
  assert.equal(canWriteNonPo({ role: "ADMIN", mode: "GENERAL" }), true);
  assert.equal(canWriteNonPo({ role: "SCM", mode: "GENERAL" }), true);
  assert.equal(canWriteNonPo({ role: "GL", mode: "GENERAL" }), true);
  assert.equal(canWriteNonPo({ role: "ADMIN", mode: "TRANSFER" }), false);
  assert.equal(canWriteNonPo({ role: "ADMIN", mode: "RECEIVING" }), false);
  assert.equal(canWriteNonPo({ role: "FUELMAN", mode: "GENERAL" }), false);
  assert.equal(canWriteNonPo({ role: "FUELMAN", mode: "RECEIVING", boleh_terima: true }), true);   // teman penerimaan input Non-PO/penyedotan
  assert.equal(canWriteNonPo({ role: "FUELMAN", mode: "RECEIVING", boleh_terima: false }), false);
  assert.equal(canWriteNonPo({ role: "VIEWER", mode: "GENERAL" }), false);
});

test("saveNonPo TRANSFER tanpa jalur: qty langsung, insert + audit", async () => {
  const c = fakeClient({ storages });
  const row = await saveNonPo(c, { tanggal: "2026-12-07", shift: 1, jenis: "TRANSFER", dari: "FS11", ke: "2505", qty: 500, alasan: "uji" }, USER);
  assert.equal(row.id, NEW_ID);
  const p = insParams(c.seen);
  assert.equal(p[8], 500);                       // qty (COLS[8])
  assert.equal(p[2], "TRANSFER"); assert.equal(p[3], "FS11"); assert.equal(p[4], "2505");
  assert.ok(c.seen.some((s) => /INSERT INTO audit_log/.test(s.sql) && s.p[1] === "TAMBAH"));
});

test("saveNonPo menolak dari = ke dan storage yang tidak terdaftar", async () => {
  const c = fakeClient({ storages });
  await assert.rejects(() => saveNonPo(c, { tanggal: "2026-12-07", shift: 1, jenis: "TRANSFER", dari: "FS11", ke: "FS11", qty: 100, alasan: "x" }, USER), /tidak boleh sama/);
  await assert.rejects(() => saveNonPo(c, { tanggal: "2026-12-07", shift: 1, jenis: "TRANSFER", dari: "FS99", ke: "2505", qty: 100, alasan: "x" }, USER), /belum terdaftar/);
});

test("saveNonPo PASOK BIB: No. BA wajib, tanpa storage asal", async () => {
  const c = fakeClient({ storages });
  await assert.rejects(() => saveNonPo(c, { tanggal: "2026-12-07", shift: 1, jenis: "PASOK", ke: "FS11", qty: 1000, sumber: "BIB", alasan: "x" }, USER), /No\. BA/);
  await saveNonPo(c, { tanggal: "2026-12-07", shift: 1, jenis: "PASOK", ke: "FS11", qty: 1000, sumber: "BIB", no_dokumen: "BA-1", alasan: "x" }, USER);
  const p = insParams(c.seen);
  assert.equal(p[3], null);                       // dari = NULL untuk PASOK
  assert.equal(p[9], "BA-1"); assert.equal(p[10], "BIB"); assert.equal(p[11], null);
});

test("saveNonPo PASOK UNIT: dari/sumber teks bebas wajib isi, tidak perlu terdaftar", async () => {
  const c = fakeClient({ storages });
  await assert.rejects(() => saveNonPo(c, { tanggal: "2026-12-07", shift: 1, jenis: "PASOK", ke: "FS11", qty: 100, sumber: "UNIT", no_dokumen: "BA-2", alasan: "x" }, USER), /dari\/sumber/);
  for (const dari of ["ember", "tank", "IBC", "XX-9999"]) {
    const ok = fakeClient({ storages });
    await saveNonPo(ok, { tanggal: "2026-12-07", shift: 1, jenis: "PASOK", ke: "FS11", qty: 100, sumber: "UNIT", unit_sumber: dari, no_dokumen: "BA-2", alasan: "sedot" }, USER);
    assert.equal(insParams(ok.seen)[11], dari);
  }
});

test("storageDiSumber: alias FT + FS terdeteksi, IBC/ember + angka lolos", () => {
  for (const [teks, kode] of [["FT52505", "5601"], ["52505", "5601"], ["FT 52502", "A502"], ["52520", "A520"],
    ["FT52520AMM", "A520"], ["FT 2538 (5602)", "5602"], ["2553", "2553"], ["dari 2553", "2553"],
    ["FS10", "FS10"], ["FS 12", "FS12"], ["sumber FS15", "FS15"], ["A541", "A541"]])
    assert.equal(storageDiSumber(teks), kode, teks);
  for (const teks of ["IBC 2553", "ember 2505", "tank 2553", "unit 2553", "XX-9999", "ember", "IBC"])
    assert.equal(storageDiSumber(teks), null, teks);
});

test("saveNonPo PASOK UNIT: sumber storage kita ditolak, pesan menyebut dua kasus flowmeter", async () => {
  const st = { ...storages, 2553: { kode: "2553", jenis: "FT", aktif: true }, 5601: { kode: "5601", jenis: "FT", aktif: true },
    A502: { kode: "A502", jenis: "FT", aktif: true }, A520: { kode: "A520", jenis: "FT", aktif: true }, 5602: { kode: "5602", jenis: "FT", aktif: true } };
  const rec = (unit_sumber) => ({ tanggal: "2026-12-30", shift: 1, jenis: "PASOK", ke: "FS12", qty: 14200, sumber: "UNIT", unit_sumber, no_dokumen: "BA-3", alasan: "sedot" });
  for (const [teks, kode] of [["FT 2553", "2553"], ["2553", "2553"], ["ft2553", "2553"], ["FT52505", "5601"], ["52505", "5601"],
    ["FT52502", "A502"], ["52520", "A520"], ["FS10", "FS10"], ["FS12", "FS12"], ["FT 2538 (5602)", "5602"]]) {
    const c = fakeClient({ storages: st });
    await assert.rejects(() => saveNonPo(c, rec(teks), USER),
      new RegExp(`Sumber ${kode} adalah storage kita[\\s\\S]*BELUM tercatat di flowmeter ${kode}[\\s\\S]*SUDAH tercatat di flowmeter, jangan TRANSFER karena keluarnya dobel`));
    assert.ok(!c.seen.some((x) => /INSERT INTO non_po_movements/.test(x.sql)), teks);
  }
  for (const teks of ["IBC 2553", "ember 2505"]) {
    const ok = fakeClient({ storages: st });
    await saveNonPo(ok, rec(teks), USER);
    assert.equal(insParams(ok.seen)[11], teks);
  }
  const ok = fakeClient({ storages: st });
  await saveNonPo(ok, { tanggal: "2026-12-30", shift: 1, jenis: "TRANSFER", dari: "2553", ke: "FS12", qty: 14200, alasan: "sedot" }, USER);
  assert.equal(insParams(ok.seen)[3], "2553");
});

test("saveNonPo PASOK sumber FT + sudah_flowmeter: khusus ADMIN/SCM/GL, audit + penanda keterangan", async () => {
  const st = { ...storages, 2553: { kode: "2553", jenis: "FT", aktif: true } };
  const rec = { tanggal: "2026-12-30", shift: 1, jenis: "PASOK", ke: "FS12", qty: 14200, sumber: "UNIT",
    unit_sumber: "FT 2553", no_dokumen: "BA-3", alasan: "sedot", keterangan: "keluar di flowmeter", sudah_flowmeter: true };
  const staff = { ...USER, role: "SCM", mode: "GENERAL" };
  const c = fakeClient({ storages: st });
  await saveNonPo(c, rec, staff);
  assert.match(insParams(c.seen)[13], /^\[Sudah tercatat di flowmeter 2553\] keluar di flowmeter$/);
  const audit = c.seen.find((x) => /INSERT INTO audit_log/.test(x.sql));
  assert.equal(audit.p[3].sudah_flowmeter, true);
  await assert.rejects(() => saveNonPo(fakeClient({ storages: st }), rec,
    { ...USER, role: "FUELMAN", mode: "RECEIVING", boleh_terima: true }), /hanya untuk ADMIN\/SCM\/GL/);
});

test("saveNonPo: baris PASOK lama bersumber FT, edit keterangan boleh, qty/ke/tanggal berubah ditolak", async () => {
  const old = { id: NEW_ID, tanggal: "2026-12-12", shift: 1, jenis: "PASOK", dari: null, ke: "2505", qty: 7064, sumber: "UNIT", unit_sumber: "FT 2538 (5602)", no_dokumen: "MD 1", alasan: "x", jalur: null, flow_awal: null, flow_akhir: null };
  const buat = () => { const c = fakeClient({ storages: { ...storages, 5602: { kode: "5602", jenis: "FT", aktif: true }, 2553: { kode: "2553", jenis: "FT", aktif: true } } }), q = c.query;
    c.query = async (sql, p) => /^SELECT \* FROM non_po_movements/.test(sql) ? { rows: [old] } : /^UPDATE non_po_movements/.test(sql) ? { rows: [{ id: NEW_ID }] } : q(sql, p); return c; };
  await saveNonPo(buat(), { id: NEW_ID, keterangan: "sudah di flowmeter" }, USER);
  await assert.rejects(() => saveNonPo(buat(), { id: NEW_ID, unit_sumber: "FT 2553" }, USER), /jangan TRANSFER karena keluarnya dobel/);
  await assert.rejects(() => saveNonPo(buat(), { id: NEW_ID, qty: 8000 }, USER), /jangan TRANSFER karena keluarnya dobel/);
  await assert.rejects(() => saveNonPo(buat(), { id: NEW_ID, ke: "FS12" }, USER), /jangan TRANSFER karena keluarnya dobel/);
  await assert.rejects(() => saveNonPo(buat(), { id: NEW_ID, tanggal: "2026-12-13" }, USER), /jangan TRANSFER karena keluarnya dobel/);
  await saveNonPo(buat(), { id: NEW_ID, qty: 8000, sudah_flowmeter: true }, { ...USER, role: "GL", mode: "GENERAL" });
});

test("saveNonPo TRANSFER dari FT nonaktif: ADMIN/SCM/GL boleh, penerima lapangan tidak", async () => {
  const st = { ...storages, 2553: { kode: "2553", jenis: "FT", aktif: false } };
  const rec = { tanggal: "2026-12-30", shift: 1, jenis: "TRANSFER", dari: "2553", ke: "FS12", qty: 100, alasan: "kosongkan" };
  await saveNonPo(fakeClient({ storages: st }), rec, { ...USER, role: "ADMIN", mode: "GENERAL" });
  await assert.rejects(() => saveNonPo(fakeClient({ storages: st }), rec,
    { ...USER, role: "FUELMAN", mode: "RECEIVING", boleh_terima: true }), /nonaktif/);
});

test("ledger: TRANSFER FT ke maintank mengurangi FT dan menambah maintank", () => {
  const t = (dari, ke, q) => ({ TANGGAL: "2026-12-30", SHIFT: 1, PENGISIAN: 1, DARI: dari, KE: ke, START_FLOW: 0, END_FLOW: q });
  const X = ledger({ sto: [{ kode: "FS12", jenis: "MAINTANK" }, { kode: "2553", jenis: "FT" }], pen: [], snd: [], lok: [], ft: [],
    awal: [{ STORAGE: "2553", TANGGAL: "2026-12-30", QTY: 16000 }, { STORAGE: "FS12", TANGGAL: "2026-12-30", QTY: 1000 }], trf: [t("2553", "FS12", 14200)] }, "2026-12-30", "2026-12-30");
  assert.equal(X["2553"].slots.filter((s) => s.s === 1).at(-1).akhir, 1800);
  assert.equal(X.FS12.slots.filter((s) => s.s === 1).at(-1).akhir, 15200);
});

test("ledger: sudah flowmeter + TRANSFER = keluar dobel 14.200 dua kali", () => {
  const base = { sto: [{ kode: "FS12", jenis: "MAINTANK" }, { kode: "2553", jenis: "FT" }], pen: [], snd: [], lok: [],
    ft: [{ FT: "2553", TANGGAL: "2026-12-30", SHIFT: 1, PENGISIAN: 1, FLOW_AWAL: 100000, FLOW_AKHIR: 114200 }],
    awal: [{ STORAGE: "2553", TANGGAL: "2026-12-30", QTY: 16000 }, { STORAGE: "FS12", TANGGAL: "2026-12-30", QTY: 1000 }] };
  const pasok = ledger({ ...base, pen: [{ TANGGAL: "2026-12-30", SHIFT: 1, STORAGE: "FS12", START_FLOW: 0, END_FLOW: 14200 }], trf: [] }, "2026-12-30", "2026-12-30");
  assert.equal(pasok["2553"].slots.find((s) => s.s === 1 && s.p === 1).akhir, 1800);   // keluar sekali via flowmeter
  assert.equal(pasok.FS12.slots.find((s) => s.s === 1).akhir, 15200);
  const dobel = ledger({ ...base, trf: [{ TANGGAL: "2026-12-30", SHIFT: 1, PENGISIAN: 1, DARI: "2553", KE: "FS12", START_FLOW: 0, END_FLOW: 14200 }] }, "2026-12-30", "2026-12-30");
  const slot = dobel["2553"].slots.find((s) => s.s === 1 && s.p === 1);
  assert.equal(slot.qtyFlow, 14200); assert.equal(slot.transferOut, 14200); assert.equal(slot.keluar, 28400);
  assert.equal(slot.akhir, -12400);
});

test("saveNonPo ber-jalur: qty dihitung server dari flow; tanpa flow ditolak", async () => {
  const c = fakeClient({ storages, jalur: { kode: "Jalur 1", aktif: true, transfer: true, bongkar: false } });
  await saveNonPo(c, { tanggal: "2026-12-07", shift: 1, jenis: "TRANSFER", dari: "FS11", ke: "2505", jalur: "Jalur 1", flow_awal: 100, flow_akhir: 600, qty: 999, alasan: "x" }, USER);
  assert.equal(insParams(c.seen)[8], 500);       // qty dikirim 999 diabaikan: 600-100
  await assert.rejects(() => saveNonPo(c, { tanggal: "2026-12-07", shift: 1, jenis: "TRANSFER", dari: "FS11", ke: "2505", jalur: "Jalur 1", flow_awal: 100, alasan: "x" }, USER), /Flowmeter awal dan akhir wajib/);
  await assert.rejects(() => saveNonPo(c, { tanggal: "2026-12-07", shift: 1, jenis: "TRANSFER", dari: "FS11", ke: "2505", jalur: "Jalur 1", flow_awal: 600, flow_akhir: 100, alasan: "x" }, USER), /lebih kecil dari awal/);
});

test("resolveJalur kind nonpo: jalur bongkar (5-7) boleh dipakai; yang nonaktif ditolak", async () => {
  const q = { query: async () => ({ rows: [{ kode: "Jalur 5", aktif: true, transfer: false, bongkar: true }] }) };
  assert.equal(await resolveJalur(q, "Jalur 5", "nonpo", null), "Jalur 5");
  const qOff = { query: async () => ({ rows: [{ kode: "Jalur 5", aktif: false, transfer: false, bongkar: true }] }) };
  await assert.rejects(() => resolveJalur(qOff, "Jalur 5", "nonpo", null), /dinonaktifkan/);
});

test("lastFlow ikut rantai: baris Non-PO ber-jalur jadi flow awal berikutnya", async () => {
  const q = { query: async () => ({ rows: [{ id: NEW_ID, tanggal: "2026-12-07", shift: 1, flow_akhir: 600, ref: "Non-PO FS11 > 2505", at: "2026-12-07T10:00:00Z" }] }) };
  const lf = await lastFlow(q, "Jalur 1", {});
  assert.equal(lf.end, 600); assert.equal(lf.ref, "Non-PO FS11 > 2505");
});

/* ---- ledger + laporan: bentuk baris yang dihasilkan toLedgerInput untuk Non-PO ---- */
const d = "2030-01-05";
const D = {
  sto: [{ kode: "FS11", jenis: "MAINTANK", aktif: true }, { kode: "FS12", jenis: "MAINTANK", aktif: true }, { kode: "2505", jenis: "FT", aktif: true }],
  awal: [{ STORAGE: "FS11", TANGGAL: d, QTY: 10000 }, { STORAGE: "2505", TANGGAL: d, QTY: 0 }],
  // TRANSFER FS11 -> FS12 300 (tanpa jalur: START 0 / END qty); PASOK 1000 ke FS11; PASOK 200 ke FT 2505
  pen: [{ TANGGAL: d, SHIFT: 1, STORAGE: "FS11", START_FLOW: 0, END_FLOW: 1000, SUPPLIER: "NON-PO", TRANSPORTIR: "NON-PO" },
        { TANGGAL: d, SHIFT: 1, STORAGE: "2505", START_FLOW: 0, END_FLOW: 200, SUPPLIER: "NON-PO", TRANSPORTIR: "NON-PO" }],
  trf: [{ TANGGAL: d, SHIFT: 1, PENGISIAN: 1, DARI: "FS11", KE: "FS12", START_FLOW: 0, END_FLOW: 300 },
        { TANGGAL: d, SHIFT: 1, PENGISIAN: 1, DARI: "NONPO", KE: "2505", START_FLOW: 0, END_FLOW: 200 }],
  ft: [], snd: [], lok: [],
};
const L = ledger(D, d, d);

test("ledger: TRANSFER antar maintank + PASOK ke maintank dan ke FT", () => {
  const fs11 = L.FS11.slots.find((s) => s.d === d && s.s === 1);
  assert.deepEqual([fs11.awal, fs11.terima, fs11.keluar, fs11.akhir], [10000, 1000, 300, 10700]);
  const fs12 = L.FS12.slots.find((s) => s.d === d && s.s === 1);
  assert.deepEqual([fs12.awal, fs12.terima, fs12.akhir], [0, 300, 300]);
  const ft = L["2505"].slots.find((s) => s.d === d && s.s === 1 && s.p === 1);
  assert.equal(ft.terima, 200); assert.equal(ft.akhir, 200);   // PASOK ke FT masuk sebagai transfer-in
});

test("toLedgerInput: baris Non-PO masuk ledger dengan kunci yang benar (TRANSPORTIR, bukan TRANSPORTER)", async () => {
  const { toLedgerInput } = await import("../src/fuel.js");
  const npoRows = [
    { tanggal: d, shift: 1, jenis: "TRANSFER", dari: "FS11", ke: "FS12", flow_awal: null, flow_akhir: null, qty: 300, ke_jenis: "MAINTANK" },
    { tanggal: d, shift: 1, jenis: "PASOK", dari: null, ke: "FS11", flow_awal: null, flow_akhir: null, qty: 1000, ke_jenis: "MAINTANK" },
    { tanggal: d, shift: 1, jenis: "PASOK", dari: null, ke: "2505", flow_awal: null, flow_akhir: null, qty: 200, ke_jenis: "FT" },
  ];
  const fakePool = { query: async (sql) => {
    if (/FROM non_po_movements/.test(sql)) return { rows: npoRows };
    if (/FROM storages/.test(sql)) return { rows: D.sto.map((s) => ({ kode: s.kode, jenis: s.jenis, aktif: true, urut: 1 })) };
    return { rows: [] };
  } };
  const inp = await toLedgerInput(fakePool);
  assert.equal(inp.trf.length, 2);   // TRANSFER + PASOK-ke-FT (dari NONPO)
  assert.deepEqual([inp.trf[0].DARI, inp.trf[0].KE, inp.trf[0].START_FLOW, inp.trf[0].END_FLOW], ["FS11", "FS12", 0, 300]);
  assert.deepEqual([inp.trf[1].DARI, inp.trf[1].KE, inp.trf[1].END_FLOW], ["NONPO", "2505", 200]);
  assert.equal(inp.pen.length, 2);
  for (const p of inp.pen) { assert.equal(p.SUPPLIER, "NON-PO"); assert.equal(p.TRANSPORTIR, "NON-PO"); assert.equal(p.TRANSPORTER, undefined); }
  assert.equal(inp.pen[0].STORAGE, "FS11"); assert.equal(inp.pen[0].END_FLOW, 1000);
  // ujung ke ujung: monthly dari hasil toLedgerInput menampilkan kolom NON-PO
  const m = R.monthly({ ...D, pen: inp.pen, trf: inp.trf }, ledger({ ...D, pen: inp.pen, trf: inp.trf }, "2030-01-01", "2030-01-31"), "2030-01", {}, {});
  assert.ok(m.suppliers.includes("NON-PO"));
  assert.equal(m.rows[4].sup["NON-PO"], 1200);
});

test("closing: split supplier NON-PO; monthly: kolom NON-PO terpisah dari total terima vendor", () => {
  const c = R.closing(D, L, d);
  assert.equal(c.shifts[0].supplier["NON-PO"], 1200);   // 1000 (FS11) + 200 (FT 2505), shift 1
  assert.equal(c.shifts[0].supplier.PPN, 0);
  const m = R.monthly(D, ledger(D, "2030-01-01", "2030-01-31"), "2030-01", {}, {});
  assert.ok(m.suppliers.includes("NON-PO"));
  const row = m.rows[4];   // 2030-01-05
  assert.equal(row.sup["NON-PO"], 1200); assert.equal(row.terima, 0); assert.equal(row.terimaNonPo, 1200);
  assert.equal(R.daily(D, L, d).groups.MAINTANK.find((x) => x.kode === "FS11").terima, 1000);
});

test("saveNonPo LIMBAH: dari FS/FT, ke null, qty manual, alasan default", async () => {
  const c = fakeClient({ storages, jenis: "LIMBAH" });
  await saveNonPo(c, { tanggal: "2026-12-07", shift: 2, jenis: "LIMBAH", dari: "2505", ke: "FS11", jalur: "Jalur 1", qty: 1100, rev_gl: "Bagus Prayogo" }, USER);
  const p = insParams(c.seen);
  assert.equal(p[2], "LIMBAH"); assert.equal(p[3], "2505"); assert.equal(p[4], null);
  assert.equal(p[5], null); assert.equal(p[8], 1100); assert.equal(p[12], "Pembuangan limbah biosolar"); assert.equal(p[16], "Bagus Prayogo"); // rev_gl = GL terpilih BA limbah
  assert.equal(p[9], "06/BA/PPA-FA-LOG/XII/2026"); // nomor BA otomatis urut per tahun, bulan romawi
  await assert.rejects(() => saveNonPo(fakeClient({ storages }), { tanggal: "2026-12-07", shift: 1, jenis: "LIMBAH", qty: 10, rev_gl: "Bagus Prayogo" }, USER), /DARI/);
});

test("ledger LIMBAH: stok Dari berkurang, tujuan tidak bertambah", () => {
  const D2 = { ...D, pen: [], trf: [
    { TANGGAL: d, SHIFT: 1, PENGISIAN: 1, DARI: "FS11", KE: "LIMBAH", START_FLOW: 0, END_FLOW: 400 },
    { TANGGAL: d, SHIFT: 1, PENGISIAN: 1, DARI: "2505", KE: "LIMBAH", START_FLOW: 0, END_FLOW: 100 },
  ] };
  const L2 = ledger(D2, d, d);
  assert.equal(L2.FS11.slots.find((s) => s.s === 1).akhir, 9600);
  assert.equal(L2["2505"].slots.find((s) => s.s === 1 && s.p === 1).akhir, -100);
  assert.equal(L2.FS12.slots.find((s) => s.s === 1).akhir, 0);
});
