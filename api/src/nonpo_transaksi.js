// Non-PO "Form Transaksi": enam jenis (kategori) di satu form, approve GL, BA otomatis setelah approve. Migrasi db/040.
//
// Satu kejadian = satu baris non_po_movements. Pilihan di form disimpan di `kategori`, sedangkan `jenis` menentukan
// pengaruh stok, supaya ledger, dashboard dan laporan yang sudah ada membaca baris baru tanpa diubah:
//   TRANSFER dari -> ke | PASOK hanya menambah ke | LIMBAH / KELUAR hanya mengurangi dari | CATATAN tanpa pengaruh stok.
//
// Dua flowmeter yang berbeda, jangan dicampur:
//   flow_awal/flow_akhir + jalur       = meter JALUR, ikut rantai flow jalur (lastFlow di jalur.js).
//   flow_ft + flow_ft_awal/_akhir      = meter FT asal, tidak ikut rantai jalur.
// Jalur yang hanya disebut tanpa flow jalur disimpan di detail.jl dan tidak menggeser flow awal penerimaan berikutnya.
import { Bad, isDate, toNum, code, text, uuidRe } from "./util.js";
import { canonFt } from "./ftalias.js";
import { resolveJalur } from "./jalur.js";
import { fieldReceiver, isGlUser } from "./receiving.js";

export const KATEGORI = ["PENERIMAAN", "TRANSFER", "KURAS", "IBC", "SESUAI", "LIMBAH"];
export const KATEGORI_BIB = ["GA", "ENVIRO", "ASI", "HBSM"];
const LABEL = { PENERIMAAN: "Penerimaan Non PO", TRANSFER: "Transfer FT-FS", KURAS: "Pengurasan FT", IBC: "Pengembalian IBC", SESUAI: "Penyesuaian", LIMBAH: "Limbah" };
const JALUR_BONGKAR = ["Jalur 5", "Jalur 6", "Jalur 7"];
const ROMAWI = ["I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X", "XI", "XII"];

/** Isian form yang disimpan apa adanya di detail (untuk edit dan tampilan). Kunci lain dibuang. */
const DETAIL = ["asal", "tujuan", "sumber", "src", "tuj", "bentuk", "arah", "adaflow", "ibc", "unit", "trs", "jl", "vis", "fa", "fe",
  "kap", "matdoc", "keke", "np", "lb", "drv", "td", "tb", "den", "tmp", "t2d", "t2b", "kd", "kb", "j1", "j2", "bagian"];

const COLS = ["tanggal", "shift", "jenis", "dari", "ke", "jalur", "flow_awal", "flow_akhir", "qty", "no_dokumen", "sumber", "unit_sumber",
  "alasan", "keterangan", "flow_prev", "rev_alasan", "rev_gl", "kategori", "kategori_bib", "detail", "flow_ft", "flow_ft_awal", "flow_ft_akhir"];

const kosong = (v) => v === null || v === undefined || String(v).trim() === "";
const bulat2 = (v) => Math.round(v * 100) / 100;
const staffGeneral = (u) => !!u && u.mode === "GENERAL" && ["ADMIN", "SCM", "GL"].includes(u.role);

function cleanDetail(d) {
  const o = {};
  for (const k of DETAIL) if (d && !kosong(d[k])) o[k] = String(d[k]).replace(/\s+/g, " ").trim().slice(0, 200);
  return o;
}

/**
 * Isian form -> kolom baris. Murni kecuali `storage(kode)` (async: {kode, jenis, aktif} | null) dan `sudahDiFlowmeter`
 * (async (ft, tanggal, shift, awal, akhir) -> boolean: rentang flow itu sudah ada di Laporan FT).
 */
export async function susunTransaksi(rec0, user, { storage, sudahDiFlowmeter }) {
  const rec = {};
  for (const [k, v] of Object.entries(rec0 || {})) rec[String(k).toLowerCase()] = v;
  const kat = code(rec.kategori);
  if (!KATEGORI.includes(kat)) throw new Bad("Jenis transaksi tidak dikenal.");
  const tanggal = kosong(rec.tanggal) ? "" : String(rec.tanggal).slice(0, 10);
  if (!isDate(tanggal)) throw new Bad("Tanggal wajib diisi.");
  const shift = Number(rec.shift);
  if (shift !== 1 && shift !== 2) throw new Bad("Shift harus 1 atau 2.");
  const d = cleanDetail(rec.detail);
  const o = Object.fromEntries(COLS.map((k) => [k, null]));
  Object.assign(o, { tanggal, shift, kategori: kat, alasan: text(rec.alasan), keterangan: text(rec.keterangan) });

  const ambil = async (v, label, { asal = false, jenis = "" } = {}) => {
    const k = canonFt(code(v));
    if (!k) throw new Bad(`Pilih ${label} dulu.`);
    const s = await storage(k);
    if (!s) throw new Bad(`Storage ${k} belum terdaftar.`);
    if (!s.aktif && !(asal && staffGeneral(user))) throw new Bad(`Storage ${k} sedang nonaktif.`);
    const mt = s.jenis === "MAINTANK";
    if (jenis === "FT" && mt) throw new Bad(`${label} harus FT.`);
    if (jenis === "FS" && !mt) throw new Bad(`${label} harus maintank (FS).`);
    return { kode: s.kode, mt };
  };
  const angka = (v, label) => { const n = toNum(v); if (n === null) return null; if (!Number.isFinite(n) || n < 0) throw new Bad(`${label} tidak valid.`); return n; };
  const fa = angka(rec.flow_awal, "Flow awal"), fe = angka(rec.flow_akhir, "Flow akhir");
  if ((fa === null) !== (fe === null)) throw new Bad("Flow awal dan flow akhir harus diisi dua-duanya.");
  const adaFlow = fa !== null;
  if (adaFlow && !(fe > fa)) throw new Bad("Flow akhir harus lebih besar dari flow awal.");
  const qtyFlow = adaFlow ? bulat2(fe - fa) : null;
  const wajibFlow = () => { if (!adaFlow) throw new Bad("Isi flow awal dan flow akhir."); return qtyFlow; };
  const qtyBebas = () => { const q = adaFlow ? qtyFlow : angka(rec.qty, "Qty"); if (!(q > 0)) throw new Bad("Qty harus lebih dari 0."); return q; };
  const jl = kosong(rec.jalur) ? null : String(rec.jalur).trim();
  if (jl && !JALUR_BONGKAR.includes(jl)) throw new Bad("Jalur Non-PO hanya Jalur 5, Jalur 6 atau Jalur 7.");
  const meterFt = (ft) => { if (adaFlow) Object.assign(o, { flow_ft: ft, flow_ft_awal: fa, flow_ft_akhir: fe }); };
  const meterJalur = () => { if (jl && adaFlow) Object.assign(o, { jalur: jl, flow_awal: fa, flow_akhir: fe, flow_prev: angka(rec.flow_prev, "Flow sebelumnya"), rev_alasan: text(rec.rev_alasan), rev_gl: text(rec.rev_gl) }); };

  if (kat !== "PENERIMAAN" && !o.alasan) throw new Bad("Alasan wajib diisi.");

  /* asal FT yang keluarnya sudah ada di flowmeter FT tidak boleh dipotong lagi: tujuan tetap bertambah, asal dibiarkan */
  const keluarDari = async (asal, ke) => {
    let sudah = false;
    if (!asal.mt) {
      const centang = [true, 1, "1", "true", "ya"].includes(rec.sudah_flowmeter);
      if (centang && !staffGeneral(user)) throw new Bad("Centang sudah tercatat di flowmeter hanya untuk ADMIN/SCM/GL Mode General.");
      sudah = centang || (!!o.flow_ft && await sudahDiFlowmeter(asal.kode, tanggal, shift, fa, fe));
    }
    if (sudah) {
      const tanda = `[Sudah tercatat di flowmeter ${asal.kode}]`;
      if (!String(o.keterangan || "").includes(tanda)) o.keterangan = `${tanda} ${o.keterangan || ""}`.trim();
      if (ke) Object.assign(o, { jenis: "PASOK", sumber: "UNIT", unit_sumber: asal.kode, ke: ke.kode });
      else Object.assign(o, { jenis: "CATATAN", dari: asal.kode });
      d.sudah = "1";
    } else {
      if (ke) Object.assign(o, { jenis: "TRANSFER", dari: asal.kode, ke: ke.kode });
      else Object.assign(o, { jenis: kat === "LIMBAH" ? "LIMBAH" : "KELUAR", dari: asal.kode });
      o.keterangan = String(o.keterangan || "").replace(/\[Sudah tercatat di flowmeter [^\]]*\]\s*/g, "").trim() || null;
    }
  };
  const nama = (s) => (s.mt || s.kode === "FS10" ? s.kode : `FT ${s.kode}`);

  if (kat === "PENERIMAAN") {
    const bib = d.sumber !== "LAIN", ke = await ambil(rec.ke, "storage tujuan");
    o.no_dokumen = text(rec.no_dokumen);
    if (!o.no_dokumen) throw new Bad("No. BA / dokumen wajib diisi.");
    if (!jl) throw new Bad("Pilih jalur dulu.");
    o.qty = wajibFlow(); meterJalur();
    o.jenis = "PASOK"; o.ke = ke.kode; o.alasan = o.alasan || o.keterangan || "Penerimaan Non PO";
    if (bib) {
      o.sumber = "BIB"; o.kategori_bib = code(rec.kategori_bib);
      if (!KATEGORI_BIB.includes(o.kategori_bib)) throw new Bad("Pilih kategori BIB (GA, ENVIRO, ASI atau HBSM).");
    } else {
      if (!d.trs) throw new Bad("Isi nama bagian / transportir.");
      o.sumber = "UNIT"; o.unit_sumber = d.trs;
    }
    d.asal = bib ? `BIB · ${o.kategori_bib}` : d.trs; d.tujuan = nama(ke);
  } else if (kat === "TRANSFER") {
    const asal = await ambil(rec.dari, "FT asal", { asal: true, jenis: "FT" }), ke = await ambil(rec.ke, "FS tujuan", { jenis: "FS" });
    if (!jl) throw new Bad("Pilih jalur dulu.");
    o.qty = wajibFlow(); meterFt(asal.kode); await keluarDari(asal, ke);
    d.asal = nama(asal); d.tujuan = nama(ke);
  } else if (kat === "KURAS") {
    const keFs = d.tuj === "FS", ke = keFs ? await ambil(rec.ke, "FS tujuan", { jenis: "FS" }) : null;
    if (keFs && !jl) throw new Bad("Pilih jalur dulu.");
    if (d.src === "UNIT") {
      if (!d.unit) throw new Bad("Isi unit sumber.");
      const milik = await storage(canonFt(code(d.unit.replace(/^FT\s*-?\s*/i, ""))));
      if (milik) throw new Bad(`${milik.kode} adalah FT/tangki kita. Pilih Sumber FT supaya stoknya ikut berkurang.`);
      o.qty = qtyBebas();
      if (ke) Object.assign(o, { jenis: "PASOK", sumber: "UNIT", unit_sumber: d.unit, ke: ke.kode });
      else Object.assign(o, { jenis: "CATATAN", unit_sumber: d.unit });
      d.asal = d.unit;
    } else {
      const asal = await ambil(rec.dari, "FT sumber", { asal: true, jenis: "FT" });
      o.qty = wajibFlow(); meterFt(asal.kode); await keluarDari(asal, ke);
      d.asal = nama(asal);
    }
    d.tujuan = ke ? nama(ke) : "IBC";
  } else if (kat === "IBC") {
    const ke = await ambil(rec.ke, "tujuan FS / FT");
    if (ke.mt && !jl) throw new Bad("Pilih jalur dulu.");
    o.qty = qtyBebas(); if (ke.mt) meterJalur();
    Object.assign(o, { jenis: "PASOK", sumber: "UNIT", unit_sumber: d.ibc && /IBC/i.test(d.ibc) ? d.ibc : `IBC ${d.ibc || ""}`.trim(), ke: ke.kode });
    d.asal = "IBC"; d.tujuan = nama(ke);
  } else if (kat === "SESUAI") {
    if (d.bentuk === "KOREKSI") {
      const st = await ambil(rec.dari, "FT / FS yang dikoreksi", { asal: true });
      o.qty = angka(rec.qty, "Qty"); if (!(o.qty > 0)) throw new Bad("Qty harus lebih dari 0.");
      if (d.arah === "KURANG") { Object.assign(o, { jenis: "KELUAR", dari: st.kode }); d.asal = nama(st); d.tujuan = "Koreksi −"; }
      else { Object.assign(o, { jenis: "PASOK", sumber: "UNIT", unit_sumber: "Koreksi stok", ke: st.kode }); d.asal = "Koreksi +"; d.tujuan = nama(st); }
    } else {
      const asal = await ambil(rec.dari, "asal", { asal: true }), ke = await ambil(rec.ke, "tujuan");
      if (asal.kode === ke.kode) throw new Bad("Dari dan Ke tidak boleh sama.");
      if (asal.mt && !ke.mt) throw new Bad("FS ke FT pakai menu Transfer Stock, bukan Non-PO.");
      o.qty = qtyBebas();
      if (asal.mt) meterJalur(); else meterFt(asal.kode);
      await keluarDari(asal, ke);
      d.asal = nama(asal); d.tujuan = nama(ke);
    }
  } else {   // LIMBAH
    if (d.adaflow === "TIDAK") { o.qty = angka(rec.qty, "Qty"); if (adaFlow || !(o.qty > 0)) throw new Bad("Qty harus lebih dari 0."); } else o.qty = wajibFlow();
    if (code(rec.dari) === "IBC") { Object.assign(o, { jenis: "CATATAN", unit_sumber: "IBC" }); d.asal = "IBC"; }
    else {
      const asal = await ambil(rec.dari, "asal limbah", { asal: true });
      if (!asal.mt) meterFt(asal.kode);
      await keluarDari(asal, null); d.asal = nama(asal);
    }
    d.tujuan = "LIMBAH";
  }
  if (jl && !(kat === "SESUAI" && d.bentuk === "KOREKSI") && kat !== "LIMBAH" && !(kat === "KURAS" && d.tuj !== "FS")) d.jl = jl; else delete d.jl;
  if (adaFlow) { d.fa = String(fa); d.fe = String(fe); } else { delete d.fa; delete d.fe; }
  o.detail = d;
  return o;
}

/** Simpan satu transaksi. Pemanggil memegang transaksi + advisory lock non_po_movements. Mengembalikan id. */
export async function saveTransaksi(client, rec, user) {
  const id = rec.ID ?? rec.id;
  let old = null;
  if (!kosong(id)) {
    if (!uuidRe.test(String(id))) throw new Bad("ID Non-PO tidak valid.");
    old = (await client.query("SELECT * FROM non_po_movements WHERE id=$1 AND deleted_at IS NULL", [id])).rows[0];
    if (!old) throw new Bad("Data Non-PO tidak ditemukan (mungkin sudah dihapus).");
    if (old.approved_at) throw new Bad("Transaksi sudah di-approve, tidak bisa diubah. Minta GL batalkan approve dulu.");
    if (!old.kategori) throw new Bad("Data lama diubah lewat form lama.");
  }
  const o = await susunTransaksi(rec, user, {
    storage: async (kode) => (kode ? (await client.query("SELECT kode, jenis, aktif FROM storages WHERE kode=$1", [kode])).rows[0] || null : null),
    sudahDiFlowmeter: async (ft, tanggal, shift, awal, akhir) => (await client.query(
      `SELECT 1 FROM ft_reports WHERE deleted_at IS NULL AND ft=$1 AND tanggal=$2 AND shift=$3 AND flow_awal <= $4 AND flow_akhir >= $5 LIMIT 1`,
      [ft, tanggal, shift, awal, akhir])).rows.length > 0,
  });
  if (o.jalur) o.jalur = await resolveJalur(client, o.jalur, "nonpo", old ? old.jalur : null);
  if (o.flow_ft) {   // satu kejadian satu catatan: rentang flow FT yang sama tidak boleh dicatat dua kali
    const b = (await client.query(
      `SELECT kategori, to_char(tanggal,'DD/MM/YYYY') AS tgl, shift FROM non_po_movements
        WHERE deleted_at IS NULL AND flow_ft=$1 AND flow_ft_awal < $3 AND flow_ft_akhir > $2
          AND tanggal BETWEEN $4::date - 31 AND $4::date + 31 AND ($5::uuid IS NULL OR id <> $5) LIMIT 1`,
      [o.flow_ft, o.flow_ft_awal, o.flow_ft_akhir, o.tanggal, old ? old.id : null])).rows[0];
    if (b) throw new Bad(`Flow ${o.flow_ft} ini sudah tercatat di ${LABEL[b.kategori] || "Non-PO"} ${b.tgl} shift ${b.shift}. Satu kejadian satu catatan.`);
  }
  const vals = COLS.map((k) => o[k]);
  const row = old
    ? (await client.query(`UPDATE non_po_movements SET ${COLS.map((k, i) => `${k}=$${i + 1}`).join(",")}, updated_by=$${COLS.length + 1}, updated_at=now() WHERE id=$${COLS.length + 2} RETURNING id`, [...vals, user.id, old.id])).rows[0]
    : (await client.query(`INSERT INTO non_po_movements (${COLS.join(",")}, created_by) VALUES (${COLS.map((_, i) => `$${i + 1}`).join(",")}, $${COLS.length + 1}) RETURNING id`, [...vals, user.id])).rows[0];
  await client.query("INSERT INTO audit_log (user_id, aksi, tabel, record_id, data) VALUES ($1,$2,'non_po_movements',$3,$4)", [user.id, old ? "UBAH" : "TAMBAH", row.id, o]);
  return row.id;
}

export const canApproveNonPo = (u) => !!u && u.mode === "GENERAL" && isGlUser(u);

/**
 * Approve GL: nomor BA dibuat di sini, bukan saat simpan. Nomor NN/BA/PPA-FA-LOG/<bulan romawi>/<tahun> melanjutkan
 * nomor terbesar tahun itu (termasuk BA limbah lama). batal=true melepas approve; nomornya tetap dan dipakai lagi.
 */
export async function approveTransaksi(client, id, user, batal = false) {
  const r = (await client.query("SELECT id, tanggal::text AS tanggal, kategori, no_ba, approved_at FROM non_po_movements WHERE id=$1 AND deleted_at IS NULL", [id])).rows[0];
  if (!r) throw new Bad("Data Non-PO tidak ditemukan (mungkin sudah dihapus).");
  if (!r.kategori) throw new Bad("Data lama tidak memakai approve.");
  if (batal ? !r.approved_at : r.approved_at) throw new Bad(batal ? "Transaksi ini belum di-approve." : "Transaksi ini sudah di-approve.");
  if (batal) {
    await client.query(`UPDATE non_po_movements SET approved_at=NULL, approved_by=NULL${r.kategori === "LIMBAH" ? ", rev_gl=NULL" : ""} WHERE id=$1`, [id]);
  } else {
    const th = r.tanggal.slice(0, 4);
    if (!r.no_ba) {
      const n = (await client.query(
        `SELECT coalesce(max(split_part(x,'/',1)::int),0)::int AS n FROM (
           SELECT no_ba AS x FROM non_po_movements UNION ALL SELECT no_dokumen FROM non_po_movements WHERE jenis='LIMBAH' AND deleted_at IS NULL) t
          WHERE x ~ ('^[0-9]{1,6}/BA/PPA-FA-LOG/[IVX]+/' || $1::text || '$')`, [th])).rows[0].n;
      r.no_ba = `${String(n + 1).padStart(2, "0")}/BA/PPA-FA-LOG/${ROMAWI[Number(r.tanggal.slice(5, 7)) - 1]}/${th}`;
    }
    // limbah: nomor dan GL ikut kolom lama supaya template BA limbah dan Arsip BA yang ada langsung membacanya
    await client.query(`UPDATE non_po_movements SET approved_at=now(), approved_by=$2, no_ba=$3${r.kategori === "LIMBAH" ? ", no_dokumen=$3, rev_gl=$4" : ""} WHERE id=$1`,
      r.kategori === "LIMBAH" ? [id, user.id, r.no_ba, user.nama || "GL Fuel"] : [id, user.id, r.no_ba]);
  }
  await client.query("INSERT INTO audit_log (user_id, aksi, tabel, record_id, data) VALUES ($1,$2,'non_po_movements',$3,$4)", [user.id, batal ? "BATAL_APPROVE" : "APPROVE", id, { no_ba: r.no_ba }]);
  return r.no_ba;
}

/** Data tanda tangan QR untuk BA Non-PO: hanya transaksi yang sudah di-approve. null = tidak ada / belum approve. */
export async function ttdNonPo(pool, id, peran) {
  const r = (await pool.query(
    `SELECT n.no_ba, n.kategori, n.created_at, n.approved_at, cu.nama AS dibuat, au.nama AS gl FROM non_po_movements n
      LEFT JOIN users cu ON cu.id=n.created_by LEFT JOIN users au ON au.id=n.approved_by
      WHERE n.id=$1 AND n.deleted_at IS NULL AND n.approved_at IS NOT NULL`, [id])).rows[0];
  if (!r) return null;
  const perihal = `Berita Acara ${LABEL[r.kategori] || "Non-PO"}`;
  return peran === "gl" ? { no: r.no_ba, perihal, nama: r.gl || "", jabatan: "GL Fuel", waktu: r.approved_at }
    : { no: r.no_ba, perihal, nama: r.dibuat || "", jabatan: "Admin Fuel", waktu: r.created_at };
}
