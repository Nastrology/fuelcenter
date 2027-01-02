// Stock BIB: kategori monitor BIB (kode lama GA), ENVIRO (=HBSM, HBSM tidak dimonitor sendiri), ASI (termasuk AUGER).
// Baris historis HBSM turunan tetap di DB, tidak ditampilkan/dihitung lagi supaya tidak dobel dengan ENVIRO.
// Akses ADMIN/SCM/GL Mode General saja.
import { Router } from "express";
import { Bad, isDate } from "./util.js";
import { KATEGORI, STOK_AWAL, BULAN, bulanDariNama, ringkasKategori, ringkasRentang, bulananKategori, totalTanpaHbsm } from "./stock_bib_core.js";

const KEY = "STOCK_BIB_CFG";   // settings: { stokAwal: {GA,ENVIRO,ASI,HBSM} }
const KATEGORI_MONITOR = ["GA", "ENVIRO", "ASI"];   // tampil BIB, ENVIRO, ASI
const S = (v, n = 200) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, n);

export function stockBibRouter({ pool, auth, wrap }) {
  const r = Router();
  const bad = (res, m, c = 400) => res.status(c).json({ error: m });
  const umum = (req, res, next) => (req.user.mode !== "GENERAL" ? bad(res, "Login dengan Mode General untuk Stock BIB.", 403) : next());
  const staf = [auth("ADMIN", "SCM", "GL"), umum];

  let siap = null;
  async function ensure() {
    if (siap) return;
    try {
      const ada = (await pool.query("SELECT to_regclass('stock_bib_movements') t")).rows[0].t;
      if (!ada) throw new Error("belum ada");
      siap = true;
    } catch (e) {
      console.error("stock_bib ensure", e.message);
      throw new Bad("Tabel Stock BIB belum ada di database. Jalankan db/037_stock_bib.sql di server.");
    }
  }
  const w = (fn) => wrap(async (req, res) => { try { await ensure(); await fn(req, res); } catch (e) { if (e instanceof Bad) return bad(res, e.message, e.kode || 400); throw e; } });
  const audit = (q, req, aksi, id, data) => q.query("INSERT INTO audit_log (user_id, aksi, tabel, record_id, data) VALUES ($1,$2,'stock_bib_movements',$3,$4)", [req.user.id, aksi, String(id), data]);
  const cfgBaca = async () => {
    const x = (await pool.query("SELECT value FROM settings WHERE key=$1", [KEY])).rows[0];
    return { stokAwal: { ...STOK_AWAL, ...((x && x.value && x.value.stokAwal) || {}) } };
  };

  const barisDb = async () => (await pool.query(
    `SELECT id, kategori, jenis, to_char(tanggal,'YYYY-MM-DD') tanggal, tahun, bulan, periode, periode_teks,
            ft, pengembalian_ke, mat_doc, qty::float qty, keterangan, sumber, oleh,
            to_char(created_at AT TIME ZONE 'Asia/Makassar','YYYY-MM-DD HH24:MI') dibuat
       FROM stock_bib_movements WHERE deleted_at IS NULL ORDER BY tahun, bulan, tanggal NULLS LAST, id`)).rows;

  r.get("/init", ...staf, w(async (req, res) => {
    const tahun = Number(req.query.tahun) || 0, bulan = Number(req.query.bulan) || 0;
    const dari = isDate(S(req.query.dari, 10)) ? S(req.query.dari, 10) : "", sampai = isDate(S(req.query.sampai, 10)) ? S(req.query.sampai, 10) : "";
    const dariKey = dari ? Number(dari.slice(0, 4)) * 100 + Number(dari.slice(5, 7)) : 0;
    const sampaiKey = sampai ? Number(sampai.slice(0, 4)) * 100 + Number(sampai.slice(5, 7)) : 0;
    const q = S(req.query.q, 60).toLowerCase(), katMentah = S(req.query.kategori, 10).toUpperCase(), kat = katMentah === "BIB" ? "GA" : katMentah === "AUGER" ? "ASI" : KATEGORI_MONITOR.includes(katMentah) ? katMentah : "";
    const cfg = await cfgBaca(), rows = await barisDb();
    const ringkas = {}, bulanan = {};
    for (const k of KATEGORI_MONITOR) {
      const rk = rows.filter((x) => x.kategori === k);
      ringkas[k] = (dariKey || sampaiKey) ? ringkasRentang(rk, cfg.stokAwal[k], dariKey, sampaiKey) : ringkasKategori(rk, cfg.stokAwal[k], tahun, bulan);
      bulanan[k] = bulananKategori(rk, cfg.stokAwal[k]).filter((m) => (!tahun || m.tahun === tahun) && (!bulan || m.bulan === bulan) && (!dariKey || m.tahun * 100 + m.bulan >= dariKey) && (!sampaiKey || m.tahun * 100 + m.bulan <= sampaiKey));
    }
    let detail = rows.filter((x) => x.kategori !== "HBSM" && (!kat || x.kategori === kat) && (!tahun || x.tahun === tahun) && (!bulan || x.bulan === bulan)
      && (!dari || (x.tanggal ? x.tanggal >= dari : x.tahun * 100 + x.bulan >= dariKey))
      && (!sampai || (x.tanggal ? x.tanggal <= sampai : x.tahun * 100 + x.bulan <= sampaiKey)));
    if (q) detail = detail.filter((x) => [x.ft, x.mat_doc, x.keterangan, x.periode_teks, x.sumber].some((v) => String(v || "").toLowerCase().includes(q)));
    res.json({ kategori: ["BIB", "ENVIRO", "ASI"], stokAwalCfg: cfg.stokAwal, ringkas, totalTanpaHbsm: totalTanpaHbsm(ringkas), bulanan, rows: detail.slice(-600).reverse(), totalBaris: detail.length });
  }));

  function bacaBaris(b) {
    const kategoriMentah = S(b.kategori, 10).toUpperCase(), jenis = S(b.jenis, 10).toLowerCase();
    const kategori = kategoriMentah === "BIB" || kategoriMentah === "GA" ? "GA" : kategoriMentah === "HBSM" ? "ENVIRO" : kategoriMentah === "AUGER" ? "ASI" : kategoriMentah;
    if (!KATEGORI_MONITOR.includes(kategori)) throw new Bad("Kategori harus BIB, ENVIRO, atau ASI.");
    if (!["terima", "pakai"].includes(jenis)) throw new Bad("Jenis harus terima atau pakai.");
    const qty = Number(b.qty);
    if (!Number.isFinite(qty) || qty < 0 || qty > 10000000) throw new Bad("QTY harus angka 0 sampai 10.000.000 liter.");
    let tanggal = S(b.tanggal, 10) || null, tahun = Number(b.tahun) || 0, bulan = Number(b.bulan) || bulanDariNama(b.periode);
    if (tanggal) { if (!isDate(tanggal)) throw new Bad("Tanggal tidak valid."); tahun = Number(tanggal.slice(0, 4)); bulan = Number(tanggal.slice(5, 7)); }
    if (!tahun || tahun < 2020 || tahun > 2100 || bulan < 1 || bulan > 12) throw new Bad("Tahun dan bulan/periode wajib valid.");
    return { kategori, jenis, tanggal, tahun, bulan, periode: BULAN[bulan - 1], periode_teks: S(b.periode_teks, 80) || null,
      ft: S(b.ft, 40) || null, pengembalian_ke: S(b.pengembalian_ke, 20) || null, mat_doc: S(b.mat_doc, 30) || null,
      qty, keterangan: S(b.keterangan, 120) || null };
  }

  r.post("/simpan", ...staf, w(async (req, res) => {
    const b = req.body || {}, x = bacaBaris(b), alasan = S(b.alasan, 200), oleh = S(req.user.nama) || S(req.user.nrp);
    if (b.id) {
      if (!alasan) throw new Bad("Alasan edit wajib diisi.");
      const lama = (await pool.query("SELECT * FROM stock_bib_movements WHERE id=$1 AND deleted_at IS NULL", [Number(b.id)])).rows[0];
      if (!lama) throw new Bad("Baris tidak ditemukan.");
      await pool.query(`UPDATE stock_bib_movements SET kategori=$2,jenis=$3,tanggal=$4,tahun=$5,bulan=$6,periode=$7,periode_teks=$8,ft=$9,
          pengembalian_ke=$10,mat_doc=$11,qty=$12,keterangan=$13,oleh=$14,updated_at=now() WHERE id=$1`,
        [lama.id, x.kategori, x.jenis, x.tanggal, x.tahun, x.bulan, x.periode, x.periode_teks, x.ft, x.pengembalian_ke, x.mat_doc, x.qty, x.keterangan, oleh]);
      await audit(pool, req, "EDIT", lama.id, { alasan, dari: { kategori: lama.kategori, jenis: lama.jenis, qty: lama.qty }, ke: x });
      return res.json({ ok: true, id: lama.id });
    }
    const dup = x.mat_doc && (await pool.query(
      "SELECT id FROM stock_bib_movements WHERE kategori=$1 AND jenis=$2 AND mat_doc=$3 AND deleted_at IS NULL", [x.kategori, x.jenis, x.mat_doc])).rows[0];
    if (dup) throw new Bad(`Mat.Doc ${x.mat_doc} sudah ada di ${x.kategori}. Tidak disimpan dobel.`);
    const id = (await pool.query(`INSERT INTO stock_bib_movements
        (kategori,jenis,tanggal,tahun,bulan,periode,periode_teks,ft,pengembalian_ke,mat_doc,qty,keterangan,sumber,oleh)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,'INPUT WEB',$13) RETURNING id`,
      [x.kategori, x.jenis, x.tanggal, x.tahun, x.bulan, x.periode, x.periode_teks, x.ft, x.pengembalian_ke, x.mat_doc, x.qty, x.keterangan, oleh])).rows[0].id;
    await audit(pool, req, "TAMBAH", id, x);
    res.json({ ok: true, id });
  }));

  r.post("/hapus", ...staf, w(async (req, res) => {
    const b = req.body || {}, alasan = S(b.alasan, 200);
    if (!alasan) throw new Bad("Alasan hapus wajib diisi.");
    const lama = (await pool.query("SELECT * FROM stock_bib_movements WHERE id=$1 AND deleted_at IS NULL", [Number(b.id)])).rows[0];
    if (!lama) throw new Bad("Baris tidak ditemukan.");
    await pool.query("UPDATE stock_bib_movements SET deleted_at=now(), oleh=$2 WHERE id=$1", [lama.id, S(req.user.nama) || S(req.user.nrp)]);
    await audit(pool, req, "HAPUS", lama.id, { alasan, baris: { kategori: lama.kategori, jenis: lama.jenis, qty: lama.qty, mat_doc: lama.mat_doc } });
    res.json({ ok: true });
  }));

  // Upload Excel: frontend membaca file (format BIBWOOO) jadi baris, server preview lalu simpan yang lolos.
  r.post("/upload", ...staf, w(async (req, res) => {
    const b = req.body || {}, masuk = Array.isArray(b.rows) ? b.rows.slice(0, 2000) : [];
    if (!masuk.length) throw new Bad("Tidak ada baris di file upload.");
    const ada = await barisDb();
    const kunci = (x) => x.mat_doc ? [x.kategori, x.jenis, "MAT", x.mat_doc].join("|")
      : [x.kategori, x.jenis, x.tahun, x.bulan, x.qty, x.keterangan || "", x.periode_teks || ""].join("|");
    const sudah = new Set(ada.map(kunci)), lolos = [], ditolak = [];
    masuk.forEach((raw, i) => {
      try {
        const x = bacaBaris(raw), k = kunci(x);
        if (sudah.has(k)) ditolak.push({ baris: i + 1, alasan: "Sudah ada (dedupe Mat.Doc/isi sama)", ringkas: `${x.kategori} ${x.jenis} ${x.qty}` });
        else { sudah.add(k); lolos.push(x); }
      } catch (e) { ditolak.push({ baris: i + 1, alasan: e.message, ringkas: S(JSON.stringify(raw), 80) }); }
    });
    if (!b.simpan) return res.json({ preview: true, lolos: lolos.length, ditolak });
    const oleh = S(req.user.nama) || S(req.user.nrp);
    for (const x of lolos) await pool.query(`INSERT INTO stock_bib_movements
        (kategori,jenis,tanggal,tahun,bulan,periode,periode_teks,ft,pengembalian_ke,mat_doc,qty,keterangan,sumber,oleh)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,'UPLOAD EXCEL',$13)`,
      [x.kategori, x.jenis, x.tanggal, x.tahun, x.bulan, x.periode, x.periode_teks, x.ft, x.pengembalian_ke, x.mat_doc, x.qty, x.keterangan, oleh]);
    await audit(pool, req, "UPLOAD", null, { tersimpan: lolos.length, ditolak: ditolak.length });
    res.json({ ok: true, tersimpan: lolos.length, ditolak });
  }));
  return r;
}
