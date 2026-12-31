// Ringkasan Penerimaan (khusus Mode Receiving), draft penerimaan di server, filter daftar penerimaan,
// dan halaman Sounding & Stok Akhir maintank.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { computeRingkasFromRows, ringkasQueryError, RINGKAS_MAX_DAYS } from "../src/recv_ringkas.js";
import { cleanDraft, bolehUbahDraft, DRAFT_KEYS } from "../src/recv_draft.js";
import { pageSource } from "./page_source.js";

const page = pageSource();
const recvSrc = fs.readFileSync(new URL("../public/fc-recv.js", import.meta.url), "utf8");
const src = (f) => fs.readFileSync(new URL(`../src/${f}`, import.meta.url), "utf8");

const row = (o) => ({ tanggal: "2026-12-10", transportir: "PPN", jalur: "Jalur 5", storage: "FS11", no_po: "PO-1",
  kapasitas: 8000, qty_flow: 8000, vol_tera: 8000, dev_do: 0, dev_actual: 0, ...o });

test("ringkasan: total per jalur, per PO, per transportir dan deviasi per PO", () => {
  const rows = [
    row({ qty_flow: 7990, kapasitas: 8000, dev_do: -10, vol_tera: 7980, dev_actual: -10 }),
    row({ transportir: " sadp ", jalur: "Jalur 6", storage: "FS12", tanggal: "2026-12-12", qty_flow: 5100, kapasitas: 5000, dev_do: 100, vol_tera: 5100, dev_actual: 0 }),
    row({ no_po: "PO-2", jalur: "Jalur 10", qty_flow: 4000, kapasitas: 4000, dev_do: 0, vol_tera: 4000, dev_actual: 0 }),
    row({ no_po: "", jalur: "", qty_flow: null, kapasitas: 3000, dev_do: null, vol_tera: null, dev_actual: null }),
    row({ deleted_at: "2026-12-11", qty_flow: 99999 }),
  ];
  const d = computeRingkasFromRows(rows, {});
  assert.equal(d.total.ritase, 4);
  assert.equal(d.total.volume, 17090);
  assert.equal(d.total.qtyDo, 20000);
  assert.equal(d.total.devDo, 90);
  assert.equal(d.total.devTera, -10); // tera 7.980 - flow 7.990
  assert.equal(d.total.volume + d.total.devTera, 17080); // volume tera di laporan ringkas = flow + (tera - flow)
  assert.equal(d.total.lewatBatas, 1); // 100/5100 = 1,96% > 0,30%
  // jalur urut angka, (kosong) terakhir
  assert.deepEqual(d.perJalur.map((x) => x.label), ["JALUR 5", "JALUR 6", "JALUR 10", "(kosong)"]);
  assert.deepEqual(d.perTransportir.map((x) => [x.label, x.volume]), [["PPN", 11990], ["SADP", 5100]]);
  // rincian tandon per vendor: hanya tandon yang menerima
  assert.deepEqual(d.perTransportir[0].perStorage.map((x) => [x.label, x.volume]), [["FS11", 11990]]);
  assert.deepEqual(d.perTransportir[1].perStorage.map((x) => [x.label, x.volume]), [["FS12", 5100]]);
  const po1 = d.perPo.find((x) => x.label === "PO-1");
  assert.deepEqual(po1.transportir, ["PPN", "SADP"]);
  assert.equal(po1.ritase, 2);
  assert.equal(po1.awal, "2026-12-10");
  assert.equal(po1.akhir, "2026-12-12");
  // deviasi DO PO-1 = (-10 + 100) / (7990 + 5100) tertimbang qty flow
  assert.ok(Math.abs(po1.devDoPct - (90 / 13090) * 100) < 1e-9);
  assert.equal(d.deviasiPo[0].label, "PO-1"); // deviasi terbesar di atas
  assert.ok(!d.deviasiPo.some((x) => x.label === "(kosong)")); // PO tanpa qty: tidak ada deviasi
  assert.deepEqual(d.options.po, ["(kosong)", "PO-1", "PO-2"]);
});

test("ringkasan: filter jalur, transportir, tandon, PO (huruf besar/kecil sama); pilihan tetap dari semua baris", () => {
  const rows = [row({}), row({ transportir: "SADP", storage: "FS12", no_po: "PO-2", jalur: "Jalur 6", qty_flow: 5000 })];
  assert.equal(computeRingkasFromRows(rows, { transportir: "sadp" }).total.volume, 5000);
  assert.equal(computeRingkasFromRows(rows, { storage: "fs11" }).total.volume, 8000);
  assert.equal(computeRingkasFromRows(rows, { jalur: "jalur 6" }).total.ritase, 1);
  assert.equal(computeRingkasFromRows(rows, { po: "PO-1", transportir: "SADP" }).total.ritase, 0);
  const d = computeRingkasFromRows(rows, { po: "PO-2" });
  assert.deepEqual(d.options.po, ["PO-1", "PO-2"]);
  assert.deepEqual(d.options.storage, ["FS11", "FS12"]);
});

test("ringkasan: rentang tanggal wajib, sampai hari ini, maks 93 hari", () => {
  const today = "2026-12-18";
  assert.match(ringkasQueryError({}, today), /wajib/);
  assert.match(ringkasQueryError({ from: "2026-12-10", to: "2026-12-09" }, today), /sesudah/);
  assert.match(ringkasQueryError({ from: "2026-12-10", to: "2026-12-19" }, today), /hari ini/);
  assert.match(ringkasQueryError({ from: "2026-09-01", to: "2026-12-18" }, today), new RegExp(String(RINGKAS_MAX_DAYS)));
  assert.equal(ringkasQueryError({ from: "2026-12-01", to: "2026-12-18" }, today), null);
  // guard endpoint sama dengan Dashboard Tangki
  const route = src("report_routes.js").match(/r\.get\("\/penerimaan-ringkas"[\s\S]*?\n  \}\)\);/)[0];
  assert.ok(route.includes("bolehLihatTangki"));
});

test("draft: hanya kolom form, draft kosong ditolak, hak ubah", () => {
  const d = cleanDraft({ TANGGAL: "2026-12-18", SHIFT: 1, NOPOL: "  KT  1 ", EVIL: "x", KAPASITAS: "" });
  assert.deepEqual(d, { TANGGAL: "2026-12-18", SHIFT: "1", NOPOL: "KT 1" });
  assert.throws(() => cleanDraft({ TANGGAL: "2026-12-18", SHIFT: 1, VISUAL: "BERSIH" }), /kosong/);
  assert.throws(() => cleanDraft(null), /kosong/);
  assert.equal(DRAFT_KEYS.length, 36); // + STO_ROWS + 15 kunci draft Non-PO (KATEGORI, TRX = Form Transaksi)
  const own = { created_by: "u1" };
  assert.equal(bolehUbahDraft({ id: "u1", role: "FUELMAN", mode: "RECEIVING", boleh_terima: true }, own), true);
  // draft bersama: penerima lapangan lain (Alfan) boleh melanjutkan draft Yogi
  assert.equal(bolehUbahDraft({ id: "u2", role: "FUELMAN", mode: "RECEIVING", boleh_terima: true }, own), true);
  assert.equal(bolehUbahDraft({ id: "u2", role: "FUELMAN", mode: "RECEIVING", boleh_terima: false }, own), false);
  assert.equal(bolehUbahDraft({ id: "u2", role: "FUELMAN", mode: "TRANSFER", boleh_terima: true }, own), false);
  assert.equal(bolehUbahDraft({ id: "u3", role: "SCM", mode: "GENERAL" }, own), true);
  assert.equal(bolehUbahDraft({ id: "u3", role: "SCM", mode: "TRANSFER" }, own), false);
  // simpan final dengan draft_id menghapus draft dalam transaksi yang sama
  const rcv = src("receiving.js");
  assert.ok(rcv.indexOf("dropDraftAfterSave(client") > 0 && rcv.indexOf("dropDraftAfterSave(client") < rcv.indexOf('"COMMIT"', rcv.indexOf("dropDraftAfterSave(client")));
  const mig = fs.readFileSync(new URL("../../db/022_receiving_drafts.sql", import.meta.url), "utf8");
  assert.match(mig, /CREATE TABLE IF NOT EXISTS receiving_drafts/);
});

test("frontend: form penerimaan baru punya Simpan draft; daftar draft; filter jalur/transportir/tandon/PO", () => {
  assert.match(page, /id="pDraft"/);
  assert.match(page, /if\(r\._DRAFT_ID\) rec\.DRAFT_ID=r\._DRAFT_ID;/);
  assert.match(page, /FCdraftSave\(r,draft\(\),this\)/);
  for (const id of ["rvFjl", "rvFtr", "rvFst", "rvFpo"]) assert.ok(page.includes(`id="${id}"`), id);
  assert.match(recvSrc, /run\('apiRecvDraftSave'/);
  assert.match(recvSrc, /run\('apiRecvDraftList'/);
  assert.match(recvSrc, /run\('apiRecvDraftDelete'/);
});

test("frontend: Ringkasan & Sounding hanya menu Mode Receiving", () => {
  assert.match(page, /class="sb-it rcv-only" data-p="fu-rcv-sum"/);
  assert.match(page, /class="sb-it rcv-only" data-p="fu-rcv-snd"/);
  assert.match(page, /if\(S\.mode!=='RECEIVING'\) nav\.querySelectorAll\('\.rcv-only'\)/);
  assert.match(page, /'fu-rcv-sum':FCpgRcvSum,'fu-rcv-snd':FCpgRcvSnd/);
  assert.match(recvSrc, /run\('apiRecvRingkas'/);
  // sounding: backend closing yang sama dengan tombol "Stok akhir shift"
  assert.match(recvSrc, /run\('apiClosingInfo'/);
  assert.match(recvSrc, /run\('apiClosingSave', S\.token, rec\)/);
});

test("layout penerima lapangan: layout HP hanya di layar <=900px, komputer pakai sidebar", async () => {
  const vm = await import("node:vm");
  const mk = (narrow, user) => {
    const cls = new Set();
    const body = { classList: { toggle: (c, on) => { if (on === undefined ? !cls.has(c) : on) cls.add(c); else cls.delete(c); }, add: (c) => cls.add(c), contains: (c) => cls.has(c) } };
    const ctx = { location: { search: "" }, document: { body, addEventListener() {} },
      matchMedia: (q) => ({ matches: q === "(max-width:900px)" && narrow, addEventListener() {} }) };
    ctx.window = ctx; ctx.S = { user, mode: user && user.mode };
    vm.createContext(ctx); vm.runInContext(recvSrc, ctx);
    ctx.FCbodyClasses();
    return cls;
  };
  const field = { role: "FUELMAN", mode: "RECEIVING" };
  assert.deepEqual([...mk(true, field)].sort(), ["md-field", "md-trf"]);
  assert.deepEqual([...mk(false, field)], ["md-field"]);
  assert.deepEqual([...mk(true, { role: "ADMIN", mode: "RECEIVING" })], []);
  const css = fs.readFileSync(new URL("../public/css/theme.css", import.meta.url), "utf8");
  assert.match(css, /body\.md-field\.md-trf main\{max-width:none\}/);
  assert.match(css, /body:not\(\.md-trf\) \.seg\.rcv-tabs\{display:none!important\}/);
  assert.match(recvSrc, /'<div class="snd-g">' \+ rows/);
});
