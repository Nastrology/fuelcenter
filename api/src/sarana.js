// Pengisian Sarana (menu Input Sarana): jatah liter dari KM, simpan actual, lalu masuk Belum Terkirim tab Pengisian Sarana.
// Antreannya memakai bbm_review yang sama dengan Belum Terkirim lain (client_id SRN-...), jadi edit, hapus, kirim SS6 dan Input Portal
// lewat jalur yang sudah ada di review.js. Rumus ada di sarana_core.js.
import { Router } from "express";
import crypto from "node:crypto";
import { Bad, isDate, makassarToday } from "./util.js";
import { appCfg, shiftOf, nowWaktu } from "./appcfg.js";
import { STANDAR, kunciUnit, refSarana, bacaRef, olahSheet, hitungJatah } from "./sarana_core.js";

export const AWALAN = "SRN-";
const KEY = "SARANA_CFG";   // settings: { sheet, standar, unit: [{kode,kat}], peta: {SAP: SS6}, tarik: {waktu, oleh, db, sap, sampai} }
const S = (v, n = 200) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, n);

/** Tarikan dari sheet: nama sheet + kolom yang dibaca. Sheet lain di file itu (termasuk daftar akun) tidak pernah diminta. */
export const TARIKAN = {
  list: ["LIST", "select A,B where A is not null"],
  standar: ["LIST", "select H,I where H is not null"],
  peta: ["DATABASE", "select AA,AB where AA is not null"],
  db: ["DATABASE", "select A,B,C,D,E where A is not null"],
  sap: ["MB51", "select E,I,J,M,O where M is not null"],
};
export function idSheet(link) {
  const m = String(link || "").trim().match(/^https:\/\/docs\.google\.com\/spreadsheets\/d\/([A-Za-z0-9_-]{20,80})(?:[/?#]|$)/);
  if (!m) throw new Bad("Link harus link Google Sheet (https://docs.google.com/spreadsheets/d/...).");
  return m[1];
}
export async function ambilSheet(id, fetchFn = fetch) {
  const satu = async ([sheet, tq]) => {
    const r = await fetchFn(`https://docs.google.com/spreadsheets/d/${id}/gviz/tq?tqx=out:csv&headers=1&sheet=${encodeURIComponent(sheet)}&tq=${encodeURIComponent(tq)}`,
      { signal: AbortSignal.timeout(300000) });
    const t = await r.text();
    if (!r.ok || !/text\/csv/i.test(r.headers.get("content-type") || "")) throw new Bad(`Sheet ${sheet} tidak bisa dibuka. Pastikan filenya bisa dilihat lewat link selama ditarik.`);
    return t;
  };
  const k = Object.keys(TARIKAN), v = await Promise.all(k.map((x) => satu(TARIKAN[x])));
  return Object.fromEntries(k.map((x, i) => [x, v[i]]));
}

/** Baris sesudah Reset KM: tanggal sesudahnya, atau hari yang sama dengan KM yang sudah mengikuti angka baru. */
export const sesudahReset = (r, x) => !x || r.tanggal > x.tanggal || (r.tanggal === x.tanggal && r.km !== null && r.km >= x.km && r.km - x.km < 2000);

export function saranaRouter({ pool, auth, wrap, fetchFn }) {
  const r = Router();
  const bad = (res, m, c = 400) => res.status(c).json({ error: m });
  const umum = (req, res, next) => (req.user.mode !== "GENERAL" ? bad(res, "Login dengan Mode General untuk Input Sarana.", 403) : next());
  const staf = [auth("ADMIN", "SCM", "GL"), umum], admin = [auth("ADMIN", "SCM"), umum];

  let siap = null;
  async function ensure() {
    if (siap) return;
    try {
      const ada = (await pool.query("SELECT to_regclass('sarana_log') t")).rows[0].t;
      if (!ada) {
        await pool.query(`CREATE TABLE IF NOT EXISTS sarana_log (id bigserial PRIMARY KEY, sumber text NOT NULL CHECK (sumber IN ('SAP','DB','WEB','RESET')),
          unit text NOT NULL, tanggal date NOT NULL, shift smallint, km integer, qty numeric(10,2), ref text, rek numeric(10,2), alasan text, ft text,
          client_id text UNIQUE, oleh text, waktu timestamptz NOT NULL DEFAULT now())`);
        await pool.query("CREATE INDEX IF NOT EXISTS sarana_log_unit ON sarana_log (unit, sumber, id)");
      }
      siap = true;
    } catch (e) {
      console.error("sarana ensure", e.message);
      throw new Bad("Tabel Input Sarana belum ada di database. Jalankan db/036_sarana.sql di server.");
    }
  }
  const w = (fn) => wrap(async (req, res) => { try { await ensure(); await fn(req, res); } catch (e) { if (e instanceof Bad) return bad(res, e.message, e.kode || 400); throw e; } });
  const cfgBaca = async (q = pool) => { const x = (await q.query("SELECT value FROM settings WHERE key=$1", [KEY])).rows[0]; return (x && x.value) || {}; };
  const cfgTulis = (q, v) => q.query("INSERT INTO settings (key,value) VALUES ($1,$2::jsonb) ON CONFLICT (key) DO UPDATE SET value=EXCLUDED.value", [KEY, JSON.stringify(v)]);
  const audit = (q, req, aksi, id, data) => q.query("INSERT INTO audit_log (user_id, aksi, tabel, record_id, data) VALUES ($1,$2,'sarana_log',$3,$4)", [req.user.id, aksi, id, data]);
  const unitCfg = (cfg, kode) => {
    const u = (cfg.unit || []).find((x) => x.kode === kode);
    if (!u) throw new Bad(`Unit ${kode || "-"} belum ada di daftar sarana.`);
    return u;
  };

  /** Semua yang dibutuhkan untuk menghitung satu unit. */
  async function dataUnit(q, kode) {
    const rows = (await q.query(`SELECT l.id, l.sumber, to_char(coalesce(CASE WHEN l.sumber='WEB' THEN b.tanggal END, l.tanggal),'YYYY-MM-DD') tanggal,
        coalesce(CASE WHEN l.sumber='WEB' THEN b.shift END, l.shift)::int shift,
        (CASE WHEN l.sumber='WEB' AND b.client_id IS NOT NULL THEN b.hm ELSE l.km END)::int km,
        (CASE WHEN l.sumber='WEB' AND b.client_id IS NOT NULL THEN b.volume ELSE l.qty END)::float qty,
        coalesce(CASE WHEN l.sumber='WEB' THEN b.ft END, l.ft) ft, l.rek::float rek, l.alasan, l.oleh, b.status
      FROM sarana_log l LEFT JOIN bbm_review b ON b.client_id = l.client_id WHERE l.unit=$1 AND coalesce(b.status,'') <> 'DIBATALKAN' ORDER BY l.id`, [kode])).rows;
    const reset = rows.filter((x) => x.sumber === "RESET").pop() || null, pakai = rows.filter((x) => x.sumber !== "RESET" && sesudahReset(x, reset));
    const sap = pakai.filter((x) => x.sumber === "SAP"), D = sap.reduce((m, x) => (x.tanggal > m ? x.tanggal : m), "");
    // Sesudah data sheet: lanjut dari SAP yang diupload ke web (Presisi). Hari terakhir di sheet dicek per baris supaya tidak dobel.
    const web = (await q.query(`SELECT to_char(doc_date,'YYYY-MM-DD') tanggal, (-qty)::float qty, reference, text, header_text FROM sap_movements
      WHERE upper(trim(unit_raw))=$1 AND doc_date IS NOT NULL AND ($2='' OR doc_date >= nullif($2,'')::date) ORDER BY doc_date, entry_date, time_of_entry, material_document, doc_item`, [kode, D])).rows;
    const ada = new Map(); sap.filter((x) => x.tanggal === D).forEach((x) => { const k = x.km + "|" + x.qty; ada.set(k, (ada.get(k) || 0) + 1); });
    for (const x of web) {
      const f = bacaRef(x.reference) || bacaRef(x.text) || bacaRef(x.header_text), y = { tanggal: x.tanggal, shift: f && f.shift, km: f ? f.km : null, qty: x.qty };
      if (y.tanggal === D) { const k = y.km + "|" + y.qty, n = ada.get(k) || 0; if (n) { ada.set(k, n - 1); continue; } }
      if (sesudahReset(y, reset)) sap.push(y);
    }
    const harian = pakai.filter((x) => (x.sumber === "DB" || x.sumber === "WEB") && x.km !== null);
    const akhir = (s) => harian.filter((x) => x.sumber === s).pop() || null, a = akhir("DB"), b = akhir("WEB");
    const urut = (x) => x.tanggal + "|" + x.shift, db = !a || (b && urut(b) >= urut(a)) ? b || a : a;
    return { sap, db, reset: reset ? reset.km : null, harian };
  }
  const hitung = (cfg, u, d, km) => hitungJatah({ kat: u.kat, standar: cfg.standar || STANDAR, sap: d.sap, db: d.db, reset: d.reset, kmSekarang: km });
  const kmMasuk = (v) => { if (v === "" || v === null || v === undefined) return null; const n = Number(v); if (!Number.isInteger(n) || n < 0 || n > 9999999) throw new Bad("KM harus angka bulat."); return n; };

  r.get("/init", ...staf, w(async (req, res) => {
    const cfg = await cfgBaca(), jam = shiftOf(nowWaktu(), await appCfg(pool));
    const ft = (await pool.query("SELECT kode FROM storages WHERE aktif AND jenis IN ('FT','FS10') ORDER BY CASE WHEN kode='FS10' THEN 0 ELSE 1 END, kode")).rows.map((x) => x.kode);
    res.json({ unit: cfg.unit || [], ft, tanggal: jam.tanggal, shift: jam.shift, tarik: cfg.tarik || null, admin: ["ADMIN", "SCM"].includes(req.user.role), adaSheet: !!cfg.sheet });
  }));

  r.get("/unit", ...staf, w(async (req, res) => {
    const cfg = await cfgBaca(), u = unitCfg(cfg, kunciUnit(req.query.unit)), d = await dataUnit(pool, u.kode), km = kmMasuk(req.query.km);
    const urut = d.harian.map((x, i) => [x, i]).sort((a, b) => (b[0].tanggal + b[0].shift).localeCompare(a[0].tanggal + a[0].shift) || b[1] - a[1]).slice(0, 30);
    res.json({ unit: u.kode, ...hitung(cfg, u, d, km), rekap: urut.map(([x]) => ({ tanggal: x.tanggal, shift: x.shift, ft: x.ft || null, km: x.km, rek: x.rek, act: x.qty,
      ref: refSarana(x.shift, x.km), alasan: x.alasan || null, oleh: x.oleh || null, status: x.sumber === "DB" ? "SHEET" : x.status || "MENUNGGU" })) });
  }));

  /** Nama unit di SS6 (portal menolak nama lain): transaksi SS6 terakhir unit itu, lalu daftar nama di sheet, lalu kode unitnya. */
  async function namaSs6(q, kode, cfg) {
    const x = (await q.query(`SELECT s.unit_raw FROM ss6_transactions s WHERE s.unit_id IN
        (SELECT unit_id FROM unit_aliases WHERE upper(trim(alias))=$1 UNION SELECT id FROM units WHERE upper(trim(kode_standar))=$1)
        AND s.transaction_id NOT LIKE 'APK-%' ORDER BY s.tanggal DESC, s.jam DESC NULLS LAST LIMIT 1`, [kode])).rows[0];
    return (x && x.unit_raw) || (cfg.peta && cfg.peta[kode]) || kode;
  }

  r.post("/simpan", ...staf, w(async (req, res) => {
    const b = req.body || {}, km = kmMasuk(b.km), act = Number(b.actual), shift = Number(b.shift), tanggal = S(b.tanggal, 10), alasan = S(b.alasan);
    if (km === null) throw new Bad("KM sekarang wajib diisi.");
    if (!(act > 0) || act > 1000) throw new Bad("Actual pengisian harus 1 sampai 1.000 liter.");
    if (!isDate(tanggal) || tanggal > makassarToday()) throw new Bad("Tanggal tidak valid atau di masa depan.");
    if (shift !== 1 && shift !== 2) throw new Bad("Shift harus 1 atau 2.");
    const c = await pool.connect();
    try {
      await c.query("BEGIN");
      const cfg = await cfgBaca(c), u = unitCfg(cfg, kunciUnit(b.unit));
      await c.query("SELECT pg_advisory_xact_lock(hashtext($1))", ["sarana|" + u.kode]);   // dua orang menyimpan unit yang sama: yang kedua dihitung ulang
      const ft = (await c.query("SELECT kode FROM storages WHERE aktif AND jenis IN ('FT','FS10') AND upper(kode)=upper($1)", [S(b.ft, 20)])).rows[0];
      if (!ft) throw new Bad("Pilih diisi dari FS10 atau FT yang aktif.");
      const h = hitung(cfg, u, await dataUnit(c, u.kode), km), f = (n) => Number(n).toLocaleString("id-ID");
      if (h.masalah === "kecil") throw new Bad(`KM lebih kecil dari yang terakhir (${f(h.kmTerakhir)}). Kalau KM unit di-reset, minta admin klik Reset KM.`);
      if (h.masalah === "sama") throw new Bad("KM ini sudah pernah diinput. Cek lagi, takutnya dobel.");
      const rek = h.rekomendasi;
      if (rek !== null && act > rek && !alasan) throw new Bad(`Isi alasan, karena lebih dari rekomendasi ${f(rek)} L.`);
      const cn = await namaSs6(c, u.kode, cfg);
      const lok = (await c.query("SELECT lokasi FROM ss6_transactions WHERE upper(gas_station)=upper($1) AND coalesce(lokasi,'')<>'' ORDER BY tanggal DESC, jam DESC NULLS LAST LIMIT 1", [ft.kode])).rows[0];
      const lokasi = (lok && lok.lokasi) || "Fuel Storage", id = AWALAN + crypto.randomUUID().slice(0, 13).toUpperCase(), oleh = S(req.user.nama) || S(req.user.nrp);
      const rec = { id, nrp: S(req.user.nrp), nama: oleh, ft: ft.kode, cn, lokasi, hm: km, volume: act, cara: "Input Sarana", status: "BELUM TERKIRIM", sarana: { unit: u.kode, rek, alasan: alasan || null } };
      await c.query(`INSERT INTO bbm_review (client_id, tipe, record, nrp, ft, cn, lokasi, hm, volume, tanggal, shift, waktu_isi)
        VALUES ($1,'refuel',$2,$3,$4,$5,$6,$7,$8,$9,$10,now())`, [id, rec, rec.nrp || null, ft.kode, cn, lokasi, km, act, tanggal, shift]);
      await c.query(`INSERT INTO sarana_log (sumber, unit, tanggal, shift, km, qty, ref, rek, alasan, ft, client_id, oleh) VALUES ('WEB',$1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
        [u.kode, tanggal, shift, km, act, refSarana(shift, km), rek, alasan || null, ft.kode, id, oleh]);
      await audit(c, req, "TAMBAH", id, { unit: u.kode, km, rek, actual: act, ft: ft.kode, tanggal, shift });
      await c.query("COMMIT");
      res.json({ ok: true, id, unit: u.kode, actual: act, rekomendasi: rek });
    } catch (e) { await c.query("ROLLBACK").catch(() => {}); throw e; } finally { c.release(); }
  }));

  r.post("/reset", ...admin, w(async (req, res) => {
    const b = req.body || {}, km = kmMasuk(b.km), alasan = S(b.alasan), u = unitCfg(await cfgBaca(), kunciUnit(b.unit));
    if (km === null) throw new Bad("KM baru wajib diisi.");
    if (!alasan) throw new Bad("Alasan reset wajib diisi.");
    const id = (await pool.query("INSERT INTO sarana_log (sumber, unit, tanggal, km, alasan, oleh) VALUES ('RESET',$1,$2,$3,$4,$5) RETURNING id", [u.kode, makassarToday(), km, alasan, S(req.user.nama)])).rows[0].id;
    await audit(pool, req, "RESET_KM", String(id), { unit: u.kode, km, alasan });
    res.json({ ok: true });
  }));

  r.get("/belum", ...staf, w(async (_req, res) => {
    const rows = (await pool.query(`SELECT b.client_id, to_char(b.tanggal,'YYYY-MM-DD') tanggal, b.shift::int shift, to_char(b.created_at AT TIME ZONE 'Asia/Makassar','HH24:MI') jam,
        b.ft, b.cn, b.lokasi, b.hm::float hm, b.volume::float volume, l.unit, l.rek::float rek, l.alasan, l.oleh, b.sheet_sent
      FROM bbm_review b JOIN sarana_log l ON l.client_id=b.client_id WHERE b.status='MENUNGGU' ORDER BY b.created_at DESC`)).rows;
    res.json({ rows: rows.map((x) => ({ ...x, ref: refSarana(x.shift, x.hm) })) });
  }));

  // ---- Tarik semua data dari sheet. Jalan di belakang karena sheetnya besar; layar menanyakan statusnya. ----
  let jalan = null;   // { mulai, tahap } selama menarik; { gagal } atau { selesai } sesudahnya
  async function tarik(id, link, user) {
    const o = olahSheet(await ambilSheet(id, fetchFn));
    if (!o.unit.length || !o.db.length || !o.sap.length) throw new Bad("Isi sheet LIST, DATABASE atau MB51 kosong. Data lama tidak diubah.");
    jalan.tahap = "Menyimpan " + (o.db.length + o.sap.length).toLocaleString("id-ID") + " baris";
    const c = await pool.connect();
    try {
      await c.query("BEGIN");
      await c.query("SELECT pg_advisory_xact_lock(hashtext('sarana_tarik'))");
      const lama = (await c.query("SELECT count(*) FILTER (WHERE sumber='DB')::int db, count(*) FILTER (WHERE sumber='SAP')::int sap FROM sarana_log")).rows[0];
      if (o.db.length < lama.db * 0.8 || o.sap.length < lama.sap * 0.8) throw new Bad(`Isi sheet sekarang jauh lebih sedikit dari data di web (DATABASE ${o.db.length} dari ${lama.db}, MB51 ${o.sap.length} dari ${lama.sap}). Data lama tidak diubah.`);
      await c.query("DELETE FROM sarana_log WHERE sumber IN ('DB','SAP')");
      for (const [sumber, L] of [["SAP", o.sap], ["DB", o.db]]) for (let i = 0; i < L.length; i += 5000) {
        const p = L.slice(i, i + 5000), k = (n) => p.map((x) => x[n]);
        await c.query(`INSERT INTO sarana_log (sumber, unit, tanggal, shift, km, qty, ref)
          SELECT $1, * FROM unnest($2::text[],$3::date[],$4::smallint[],$5::int[],$6::numeric[],$7::text[])`, [sumber, k("unit"), k("tanggal"), k("shift"), k("km"), k("qty"), k("ref")]);
      }
      const maks = (L) => L.reduce((m, x) => (x.tanggal > m ? x.tanggal : m), "");
      const info = { waktu: new Date().toISOString(), oleh: S(user.nama), db: o.db.length, sap: o.sap.length, unit: o.unit.length, sampai: maks(o.db), sampaiSap: maks(o.sap), lewat: o.lewat };
      await cfgTulis(c, { ...(await cfgBaca(c)), sheet: link, standar: o.standar, unit: o.unit, peta: o.peta, tarik: info });
      await audit(c, { user }, "TARIK_SHEET", null, info);
      await c.query("COMMIT");
      return info;
    } catch (e) { await c.query("ROLLBACK").catch(() => {}); throw e; } finally { c.release(); }
  }
  r.post("/tarik", ...admin, w(async (req, res) => {
    if (jalan && jalan.mulai) throw new Bad("Data sedang ditarik, tunggu sampai selesai.");
    jalan = { mulai: Date.now(), tahap: "Membaca sheet" };   // kunci dulu sebelum await, dua klik bersamaan tidak dua-duanya jalan
    let id;
    try { id = idSheet(S((req.body || {}).link, 300) || (await cfgBaca()).sheet); }
    catch (e) { jalan = null; throw e; }
    tarik(id, "https://docs.google.com/spreadsheets/d/" + id + "/edit", req.user).then((info) => { jalan = { selesai: info }; })
      .catch((e) => { console.error("sarana tarik", e.message); jalan = { gagal: e instanceof Bad ? e.message : "Tarik data gagal. Data lama tidak diubah. Coba lagi." }; });
    res.json({ ok: true });
  }));
  r.get("/tarik", ...admin, w(async (_req, res) => res.json(jalan || {})));
  return r;
}
