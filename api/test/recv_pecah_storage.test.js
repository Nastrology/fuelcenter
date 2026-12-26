import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { saveReceiving } from "../src/receiving.js";

const main = readFileSync(new URL("../public/js/main.js", import.meta.url), "utf8");

test("form penerimaan: urutan Dokumen, Unit, Tera, Jalur/Visual/Density/Temp, Storage", () => {
  const form = main.slice(main.indexOf("function recvForm(r){"), main.indexOf("function dtUnitForm"));
  const at = (x) => form.indexOf(x);
  assert.ok(at(">Dokumen<") < at(">Unit<"));
  assert.ok(at(">Unit<") < at("Sounding tera site"));
  assert.ok(at("Sounding tera site") < at("segH('pJL','Jalur'"));
  assert.ok(at("segH('pJL','Jalur'") < at("segH('pVIS','Visual'"));
  assert.ok(at("segH('pVIS','Visual'") < at("fldH('pDEN','Density"));
  assert.ok(at("fldH('pDEN','Density") < at("fldH('pTMP','Temp."));
  assert.ok(at("fldH('pTMP','Temp.") < at(">Storage<"));
  assert.ok(at(">Storage<") < at("Foto bukti"));
});

test("baris Storage: Storage | Flow awal | Flow akhir | Qty | Jam input awal | Jam input akhir, tanpa catatan", () => {
  const row = main.slice(main.indexOf("var stoRowHtml"), main.indexOf("var stoExtra"));
  const labels = ["<label>Storage</label>", "<label>Flow awal</label>", "<label>Flow akhir</label>",
    "<label>Qty (L)</label>", "<label>Jam input awal</label>", "<label>Jam input akhir</label>"];
  labels.forEach((l, i) => assert.ok(row.indexOf(l) >= 0 && (i === 0 || row.indexOf(l) > row.indexOf(labels[i - 1])), l));
  assert.match(main, /\+ Tambah Storage/);
  assert.match(main, /'Simpan '\+st\.n\+' baris'/);
  assert.doesNotMatch(main, /Qty diinput, Flow akhir otomatis/);
  assert.doesNotMatch(main, /Klik Tambah Storage, muncul baris/);
  assert.doesNotMatch(main, /PECAH \d+ STORAGE/);
});

/* Fake DB secukupnya untuk saveReceiving: receivings stateful, sisanya jawaban tetap. */
function fakeDb() {
  const rows = [];
  const client = { query: async (sql, p = []) => { const r = await run(sql, p); return { rowCount: r.rows.length, ...r }; } };
  const run = async (sql, p = []) => {
    if (sql.includes("APP_CFG")) return { rows: [{ value: {} }] };
    if (sql.includes("lower(no_dokumen)")) return { rowCount: 1, rows: rows.filter((r) => String(r.no_dokumen).toLowerCase() === p[0] && !r.deleted_at) };
    if (sql.includes("FROM receivings WHERE id=")) return { rows: rows.filter((r) => r.id === p[0]) };
    if (sql.includes("FROM transport_trucks")) return { rows: [{ id: "truck1", nopol: p[0], no_lambung: "FT-1", t2_depan: 170, t2_belakang: 170, kepekaan_depan: 0.25, kepekaan_belakang: 0.25 }] };
    if (sql.includes("FROM storages")) return { rows: [{ kode: p[0] }] };
    if (sql.includes("FROM jalur")) return { rows: [{ kode: "Jalur 6", aktif: true, bongkar: true, transfer: false }] };
    if (sql.startsWith("INSERT INTO receivings")) {
      const cols = sql.match(/\(([^)]+)\) VALUES/)[1].split(",").map((x) => x.trim());
      const row = { id: "00000000-0000-4000-8000-" + String(rows.length + 1).padStart(12, "0"), created_at: new Date(Date.now() + rows.length) };
      cols.forEach((c, i) => { row[c] = p[i]; });
      rows.push(row);
      return { rows: [{ id: row.id }] };
    }
    if (sql.startsWith("UPDATE receivings SET approval_status")) return { rows: [] };
    if (sql.startsWith("UPDATE receivings SET")) {
      const row = rows.find((r) => r.id === p[p.length - 1]);
      const cols = [...sql.matchAll(/(\w+)=\$\d+/g)].map((m) => m[1]);
      cols.forEach((c, i) => { if (c !== "updated_at") row[c] = p[i]; });
      return { rows: [{ id: row.id }] };
    }
    if (sql.includes("WHERE r.id=")) {
      const row = rows.find((r) => r.id === p[0]);
      return { rows: [{ ...row, nopol: "KT1", no_lambung: "FT-1", jam_start_t: null, jam_stop_t: null, foto_count: 0 }] };
    }
    return { rows: [] };
  };
  return { client, rows };
}

const base = { tanggal: "2026-12-26", shift: 1, transportir: "PPN", driver: "A", nopol: "KT 1", no_dokumen: "56461/PPN/XII/2026",
  kapasitas: 15000, tera_depan: 170.5, tera_belakang: 170.5, visual: "BERSIH", density: 845, temp: 30, jalur: "Jalur 6" };

test("pecah storage: dokumen sama jadi dua baris, flow nyambung", async () => {
  const { client, rows } = fakeDb();
  const user = { id: "u1" };
  const a = await saveReceiving(client, { ...base, pecah: 1, storage: "FS15", flow_awal: 56120400, flow_akhir: 56135400, jam_start: "08:15", jam_stop: "08:42" }, user, {});
  const b = await saveReceiving(client, { ...base, pecah: 1, kapasitas: 9975, storage: "FS13", flow_awal: 56135400, flow_akhir: 56145375, jam_start: "08:42", jam_stop: "09:05" }, user, {});
  assert.equal(rows.length, 2);
  assert.notEqual(a.id, b.id);
  assert.deepEqual(rows.map((r) => r.storage), ["FS15", "FS13"]);
  assert.equal(rows[1].flow_awal, rows[0].flow_akhir);
  assert.equal(rows[0].no_dokumen, rows[1].no_dokumen);
});

test("tanpa tanda pecah dokumen sama tetap update baris lama; edit baris pecahan bisa", async () => {
  const { client, rows } = fakeDb();
  const user = { id: "u1" };
  await saveReceiving(client, { ...base, pecah: 1, storage: "FS15", flow_awal: 100, flow_akhir: 15100 }, user, {});
  const b = await saveReceiving(client, { ...base, pecah: 1, kapasitas: 9975, storage: "FS13", flow_awal: 15100, flow_akhir: 25075 }, user, {});
  await saveReceiving(client, { ...base, storage: "FS15", flow_awal: 100, flow_akhir: 15100 }, user, {});
  assert.equal(rows.length, 2); // update, bukan baris ketiga
  const edited = await saveReceiving(client, { ...base, id: b.id, kapasitas: 9975, storage: "FS13", flow_awal: 15100, flow_akhir: 25080 }, user, {});
  assert.equal(edited.id, b.id);
  assert.equal(rows.length, 2);
  assert.equal(rows[1].flow_akhir, 25080);
});

test("pecah beda tanggal ditolak sebagai dokumen lain", async () => {
  const { client, rows } = fakeDb();
  const user = { id: "u1" };
  await saveReceiving(client, { ...base, pecah: 1, storage: "FS15", flow_awal: 100, flow_akhir: 15100 }, user, {});
  await saveReceiving(client, { ...base, pecah: 1, tanggal: "2026-12-25", storage: "FS13", flow_awal: 15100, flow_akhir: 25075 }, user, {});
  assert.equal(rows.length, 1); // bukan sibling: jatuh ke update baris lama, tidak jadi baris baru
});
