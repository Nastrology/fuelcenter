// Dashboard Tangki Maintank: agregat read-only per maintank aktif.
// Plan: docs/dashboard-tangki-maintank-plan.md (§1 definisi angka, §3 guard, §4 backend).
//
// Keputusan yang dikunci di sini:
// 1. Stock acuan = akhir ledger hari ini (slot shift terakhir) + dev sounding
//    terakhir. Tidak ada hitung mutasi manual per komponen; komponen periode
//    hanya rincian dan tidak dipakai menghitung acuan.
// 2. Reset stock opening sesudah sounding (tanggal sounding < opening <= hari
//    ini) membatalkan dev: acuan = akhir ledger saja. Opening hari yang sama
//    dengan sounding, opening masa depan, dan opening terhapus tidak membatalkan.
// 3. Tanpa sounding yang sah (qty tidak NULL, tidak terhapus, slot <= slot
//    sekarang): stockAcuan/sisaKosong/persen null. Stock buku tetap tampil.
// 4. Kapasitas hanya tampil bila resmi (dashCfg validity.capResmi && cap > 0).
//    Belum resmi -> kapasitas/sisaKosong/persenTerisi/persenBar null, agar
//    frontend tidak bisa menampilkan kapasitas default sistem.
// 5. Filter periode/shift hanya mengubah angka scope periode (masuk, ritase,
//    masukNonPo, transferMasuk, terimaLain, keluar). Stock/sisa/persen tetap.
// 6. Daftar maintank = storages jenis MAINTANK dan aktif, difilter lokal di
//    modul ini sebelum ledger(). maintankCodes() global tidak diubah.
// Kode peringatan final (disamakan dengan frontend tgBadge):
// kapasitas_belum_resmi, sounding_belum_ada, sounding_kuning (umur 3-6 slot),
// sounding_merah (umur >6 slot), sounding_shift_berjalan (perkiraan),
// selisih_besar, melebihi_kapasitas, stock_buku_negatif,
// stock_acuan_negatif, acuan_dari_stock_awal.
import { ledger, keyAdd, effectiveOpenings } from "./ledger.js";
import { toLedgerInput } from "./fuel.js";
import { dashCfg } from "./presisi.js";
import { fieldReceiver } from "./receiving.js";
import { validateRecvDashQuery } from "./recv_dashboard.js";
import { appCfg, shiftOf, nowWaktu, APP_DEFAULT } from "./appcfg.js";
import { Bad, makassarToday } from "./util.js";

const numOrNull = (v) => {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};
const num = (v) => numOrNull(v) ?? 0;
const code = (v) => String(v === null || v === undefined ? "" : v).trim().toUpperCase();
const dayNum = (s) => Math.round(Date.parse(`${s}T00:00:00Z`) / 86400000);
const slotIndex = (tanggal, shift) => dayNum(tanggal) * 2 + (Number(shift) - 1);

/** Guard §3 persis: penerima lapangan, atau mode GENERAL dengan role baca. */
export function bolehLihatTangki(u) {
  return fieldReceiver(u)
    || (!!u && u.mode === "GENERAL" && ["ADMIN", "SCM", "GL", "VIEWER"].includes(u.role));
}

/**
 * Batas rentang fieldReceiver §3: from >= today-30 dan to <= today (WITA).
 * Rentang lama berpanjang pendek tetap ditolak. GENERAL tidak dibatasi di
 * sini (maks 366 hari lewat validateRecvDashQuery). Null = lolos.
 */
export function tangkiFieldRangeError(u, query, today = makassarToday()) {
  if (!fieldReceiver(u)) return null;
  const { from, to } = query || {};
  const minFrom = keyAdd(today, -30);
  if (from < minFrom) return `Rentang untuk penerima lapangan maksimal 30 hari ke belakang (dari ${minFrom}).`;
  if (to > today) return "Tanggal akhir tidak boleh melewati hari ini (WITA).";
  return null;
}

/** Umur sounding dalam slot (1 hari = 2 slot) dari slot sounding ke slot sekarang. */
export function umurSlot(sounding, slotSekarang) {
  return slotIndex(slotSekarang.tanggal, slotSekarang.shift) - slotIndex(sounding.tanggal, sounding.shift);
}

/** Persen untuk bar terisi: di-clamp 0..100; persenTerisi mentah tetap dikirim apa adanya. */
export const clampBar = (persen) => (persen === null || persen === undefined ? null : Math.min(100, Math.max(0, persen)));

/**
 * Filter lokal D.sto ke maintank aktif sebelum ledger() (pola `only` route
 * /stock), agar ledger tidak menghitung semua FT. Baris transaksi tidak
 * diubah; hasil maintank sama dengan ledger tanpa filter (dites).
 */
export function filterLedgerInputMaintank(D, codes) {
  const set = new Set((codes || []).map(code));
  const alive = (rows) => (rows || []).filter((r) => !(r.deleted_at ?? r.DELETED_AT));
  return {
    ...D,
    sto: (D.sto || []).filter((s) => s.jenis === "MAINTANK" && s.aktif && set.has(code(s.kode))),
    // toLedgerInput sudah menyaring deleted_at; saringan ini menjaga fungsi
    // murni tetap benar bila diberi baris mentah (sounding/opening terhapus).
    trf: alive(D.trf), pen: alive(D.pen), ft: alive(D.ft),
    snd: alive(D.snd), lok: alive(D.lok), awal: alive(D.awal),
  };
}

// Baris sounding/opening diterima dalam bentuk DB (storage/tanggal/...) maupun
// bentuk ledger toLedgerInput (STORAGE/TANGGAL/...). Di jalur DB keduanya dari
// D.snd/D.awal yang sudah menyaring deleted_at; saringan di sini membuat
// fungsi murni tetap benar untuk baris mentah.
const normSounding = (r) => ({
  storage: code(r.storage ?? r.STORAGE),
  tanggal: r.tanggal ?? r.TANGGAL,
  shift: Number(r.shift ?? r.SHIFT),
  qty: numOrNull(r.qty ?? r.QTY),
  terimaLain: num(r.terima_lain ?? r.TERIMA_LAIN),
  keluarLain: num(r.keluar_lain ?? r.KELUAR_LAIN),
  deleted: !!(r.deleted_at ?? r.DELETED_AT),
});
const normOpening = (r) => ({
  storage: code(r.storage ?? r.STORAGE),
  tanggal: r.tanggal ?? r.TANGGAL,
  keterangan: r.keterangan ?? r.KETERANGAN ?? "",
  deleted: !!(r.deleted_at ?? r.DELETED_AT),
});
// Hanya opening yang benar-benar me-reset ledger (lihat effectiveOpenings):
// baris tengah bulan tanpa keterangan opname tidak membatalkan dev sounding.
const effectiveOpeningRows = (rows) => {
  const by = {};
  rows.filter((o) => !o.deleted && o.tanggal).forEach((o) => { (by[o.storage] || (by[o.storage] = [])).push(o); });
  return Object.values(by).flatMap((list) => effectiveOpenings(list.sort((a, b) => (a.tanggal < b.tanggal ? -1 : 1))));
};

function resolveNow(opts) {
  const cfg = opts.cfg || APP_DEFAULT;
  let nowMs;
  if (opts.now !== undefined && opts.now !== null) {
    nowMs = opts.now instanceof Date ? opts.now.getTime()
      : typeof opts.now === "number" ? opts.now : Date.parse(opts.now);
  } else if (opts.today) {
    nowMs = Date.parse(`${opts.today}T12:00:00+08:00`); // tengah hari WITA: slot shift 1 hari itu
  } else {
    nowMs = Date.now();
  }
  const today = opts.today || makassarToday(nowMs);
  const slot = shiftOf(nowWaktu(nowMs), cfg);
  const generatedAt = `${nowWaktu(nowMs).replace(" ", "T")}+08:00`;
  return { cfg, today, slotSekarang: { tanggal: slot.tanggal, shift: slot.shift }, generatedAt };
}

/**
 * Rekap penerimaan periode (semua tandon, bukan hanya maintank aktif): total, per transportir, per jalur.
 * Volume = qty_flow (NULL = ritase tetap dihitung, volume 0), sama dengan angka "Masuk". Baris terhapus tidak ikut.
 * Transportir/jalur dirapikan (huruf besar, spasi tunggal) agar "ppn" dan "PPN " jadi satu baris; kosong = "(kosong)".
 */
export function rekapPenerimaan(rows, inPeriod = () => true) {
  const total = { volume: 0, ritase: 0 };
  const tr = new Map(), jl = new Map();
  const key = (v) => String(v === null || v === undefined ? "" : v).replace(/\s+/g, " ").trim().toUpperCase() || "(kosong)";
  const add = (m, k, q) => { const o = m.get(k) || { label: k, volume: 0, ritase: 0 }; o.volume += q; o.ritase += 1; m.set(k, o); };
  for (const r of rows || []) {
    if (r.deleted_at || !inPeriod(r.tanggal, r.shift)) continue;
    const q = num(r.qty_flow);
    total.volume += q; total.ritase += 1;
    add(tr, key(r.transportir), q);
    add(jl, key(r.jalur), q);
  }
  const sortV = (m) => [...m.values()].sort((a, b) => b.volume - a.volume || b.ritase - a.ritase || (a.label < b.label ? -1 : 1));
  // jalur dibaca berurutan (Jalur 1, Jalur 2 ... Jalur 10), bukan menurut volume
  const sortJ = (m) => [...m.values()].sort((a, b) => {
    const na = /(\d+)/.exec(a.label), nb = /(\d+)/.exec(b.label);
    if (a.label === "(kosong)" || b.label === "(kosong)") return a.label === "(kosong)" ? 1 : -1;
    if (na && nb && +na[1] !== +nb[1]) return +na[1] - +nb[1];
    return a.label < b.label ? -1 : a.label > b.label ? 1 : 0;
  });
  return { total, perTransportir: sortV(tr), perJalur: sortJ(jl) };
}

/**
 * Agregasi murni (tanpa DB) agar semua aturan §1 bisa dites.
 * data: { maintank: [kode|{kode}], receivings, nonPo, ledgerInput,
 *         soundings?, openings?, cap, capResmi, receivingsAll? }
 * receivingsAll: semua penerimaan periode (tandon apa pun) untuk blok rekap penerimaan; bawaan = receivings.
 * soundings/openings bawaan dari ledgerInput.snd/awal (sumber yang sama
 * dengan ledger, jadi dev dan sounding terpilih tidak bisa beda baris).
 * opts: { today?, now?, cfg? } — today/now bisa diinjeksi untuk tes WITA.
 */
export function computeTangkiFromData(data, query, opts = {}) {
  const err = validateRecvDashQuery(query);
  if (err) throw new Bad(err);
  const from = query.from, to = query.to, shift = String(query.shift ?? "");
  const shiftOk = (s) => shift === "" || Number(s) === Number(shift);
  const inPeriod = (tanggal, s) => tanggal >= from && tanggal <= to && shiftOk(s);
  const { today, slotSekarang, generatedAt } = resolveNow(opts);

  const codes = (data.maintank || []).map((m) => code(typeof m === "string" ? m : m.kode)).filter(Boolean);
  const codeSet = new Set(codes);
  const D = data.ledgerInput || { sto: [], trf: [], pen: [], ft: [], snd: [], lok: [], awal: [] };
  const soundings = (data.soundings || D.snd || []).map(normSounding).filter((s) => codeSet.has(s.storage));
  const openings = effectiveOpeningRows((data.openings || D.awal || []).map(normOpening).filter((o) => codeSet.has(o.storage)));

  // Sounding terakhir per tangki: qty sah, tidak terhapus, slot 1/2 dan
  // slot <= slot sekarang (sounding hari ini shift 2 saat masih shift 1
  // tidak terpilih). Baris slot yang sama: yang terakhir menang, sama
  // seperti sndRec di ledger().
  const lastSounding = {};
  for (const s of soundings) {
    if (s.deleted || s.qty === null || ![1, 2].includes(s.shift) || !s.tanggal) continue;
    if (slotIndex(s.tanggal, s.shift) > slotIndex(slotSekarang.tanggal, slotSekarang.shift)) continue;
    const cur = lastSounding[s.storage];
    if (!cur || slotIndex(s.tanggal, s.shift) >= slotIndex(cur.tanggal, cur.shift)) lastSounding[s.storage] = s;
  }

  // Jendela ledger dikunci: fromKey <= slot sounding terakhir tertua dan
  // <= awal periode, agar dev sounding sebelum periode tidak hilang.
  // toKey menutup hari ini (stock) dan akhir periode bila periode ke depan.
  let fromKey = from < today ? from : today;
  for (const s of Object.values(lastSounding)) if (s.tanggal < fromKey) fromKey = s.tanggal;
  const toKey = to > today ? to : today;
  const L = ledger(filterLedgerInputMaintank(D, codes), fromKey, toKey);

  // Angka scope periode dari receivings / Non-PO PASOK.
  const per = Object.fromEntries(codes.map((c) => [c, { masuk: 0, ritase: 0, masukNonPo: 0, ritaseNonPo: 0 }]));
  for (const r of data.receivings || []) {
    const c = code(r.storage);
    if (!codeSet.has(c) || r.deleted_at || !inPeriod(r.tanggal, r.shift)) continue;
    per[c].ritase += 1;                       // qty_flow NULL tetap ritase, volume 0
    per[c].masuk += num(r.qty_flow);
  }
  for (const r of data.nonPo || []) {
    const c = code(r.ke);
    if (!codeSet.has(c) || r.deleted_at || (r.jenis && r.jenis !== "PASOK") || !inPeriod(r.tanggal, r.shift)) continue;
    per[c].ritaseNonPo += 1;
    per[c].masukNonPo += num(r.qty);
  }
  const terimaLainPer = Object.fromEntries(codes.map((c) => [c, 0]));
  for (const s of soundings) {
    if (!s.deleted && [1, 2].includes(s.shift) && inPeriod(s.tanggal, s.shift)) terimaLainPer[s.storage] += s.terimaLain;
  }

  const capMap = Object.fromEntries(Object.entries(data.cap || {}).map(([k, v]) => [code(k), v]));
  const capResmiMap = Object.fromEntries(Object.entries(data.capResmi || {}).map(([k, v]) => [code(k), v]));
  const capOf = (c) => numOrNull(capMap[c]);
  const capResmiOf = (c) => !!capResmiMap[c];

  const tangki = codes.map((kode) => {
    const slots = (L[kode] || { slots: [] }).slots;
    let transferMasuk = 0, keluar = 0;
    for (const o of slots) {
      if (!inPeriod(o.d, o.s)) continue;
      transferMasuk += num(o.terimaFT);       // sudah termasuk Non-PO TRANSFER + maintank->maintank
      keluar += num(o.keluar);                // transfer ke FT, Non-PO keluar, maintank->maintank, keluar_lain
    }
    const stockSlot = slots.find((o) => o.d === today && o.s === 2)
      || [...slots].reverse().find((o) => o.d <= today) || null;
    const stockBuku = stockSlot ? num(stockSlot.akhir) : 0;

    const snd = lastSounding[kode] || null;
    let selisih = null, stockAcuan = null, acuanSumber = null, stockAwalTanggal = null;
    const peringatan = [];
    if (!snd) {
      peringatan.push("sounding_belum_ada");
    } else {
      const sndSlot = slots.find((o) => o.d === snd.tanggal && o.s === snd.shift);
      selisih = sndSlot && sndSlot.dev !== "" && sndSlot.dev !== null && sndSlot.dev !== undefined
        ? num(sndSlot.dev) : snd.qty - (sndSlot ? num(sndSlot.akhir) : stockBuku);
      const reset = openings
        .filter((o) => o.storage === kode && !o.deleted && o.tanggal > snd.tanggal && o.tanggal <= today)
        .sort((a, b) => (a.tanggal < b.tanggal ? -1 : 1)).pop();
      if (reset) {
        stockAcuan = stockBuku;
        acuanSumber = "stock_awal";
        stockAwalTanggal = reset.tanggal;
        peringatan.push("acuan_dari_stock_awal");
      } else {
        stockAcuan = stockBuku + selisih;
        acuanSumber = "sounding";
      }
      const umur = umurSlot(snd, slotSekarang);
      if (umur > 6) peringatan.push("sounding_merah");
      else if (umur >= 3) peringatan.push("sounding_kuning");
      if (snd.tanggal === slotSekarang.tanggal && snd.shift === slotSekarang.shift) {
        peringatan.push("sounding_shift_berjalan"); // diasumsikan akhir shift: sisa = perkiraan
      }
      if (selisih !== 0 && (stockAcuan === 0 || Math.abs(selisih) > 0.05 * Math.abs(stockAcuan))) {
        peringatan.push("selisih_besar");
      }
    }
    if (stockBuku < 0) peringatan.push("stock_buku_negatif");
    if (stockAcuan !== null && stockAcuan < 0) peringatan.push("stock_acuan_negatif");

    const cap = capOf(kode);
    const kapasitasResmi = capResmiOf(kode) && cap !== null && cap > 0;
    const kapasitas = kapasitasResmi ? cap : null;
    if (!kapasitasResmi) peringatan.push("kapasitas_belum_resmi");
    const sisaKosong = kapasitas !== null && stockAcuan !== null ? kapasitas - stockAcuan : null;
    const persenTerisi = kapasitas !== null && stockAcuan !== null ? (stockAcuan / kapasitas) * 100 : null;
    if (kapasitas !== null && stockAcuan !== null && stockAcuan > kapasitas) peringatan.push("melebihi_kapasitas");
    /* Stok administrasi (buku) di atas kapasitas = perlu dicek, walau acuan sounding masih di bawah kapasitas. */
    if (kapasitas !== null && stockBuku > kapasitas) peringatan.push("stock_buku_melebihi_kapasitas");

    return {
      kode,
      masuk: per[kode].masuk, ritase: per[kode].ritase,
      masukNonPo: per[kode].masukNonPo, ritaseNonPo: per[kode].ritaseNonPo,
      transferMasuk, terimaLain: terimaLainPer[kode], keluar,
      sounding: snd ? { qty: snd.qty, tanggal: snd.tanggal, shift: snd.shift, umurSlot: umurSlot(snd, slotSekarang) } : null,
      stockBuku, selisih, stockAcuan, acuanSumber, stockAwalTanggal, acuanTanggal: stockAwalTanggal,
      kapasitas, kapasitasResmi, sisaKosong, persenTerisi, persenBar: clampBar(persenTerisi),
      peringatan,
    };
  });

  return {
    generatedAt,
    today,
    slotSekarang,
    periode: { from, to, shift },
    tangki,
    penerimaan: rekapPenerimaan(data.receivingsAll || data.receivings || [], inPeriod),
  };
}

/** Jalur DB: maintank aktif lokal + baris periode + ledger + kapasitas resmi.
 * Tabel/kolom yang belum ada di server (42P01/42703/42501, mis. transfers.qty baru
 * yang ALTER-nya ditolak) degradasi kosong/default, bukan 500 — pola sama
 * Monitoring PO dan dashboard umum. Error lain tetap dilempar. */
const missingRel = (e) => e && (e.code === "42P01" || e.code === "42703" || e.code === "42501");
const safe = async (fn, fallback) => {
  try { return await fn(); }
  catch (e) { if (missingRel(e)) { console.error("tangkiDashboard degradasi", e.message); return fallback; } throw e; }
};
export async function computeTangkiDashboard(pool, query, opts = {}) {
  const err = validateRecvDashQuery(query);
  if (err) throw new Bad(err);
  const codes = await safe(async () => (await pool.query(
    "SELECT kode FROM storages WHERE jenis='MAINTANK' AND aktif ORDER BY urut NULLS LAST, kode")).rows.map((r) => r.kode), []);
  const [recv, nonPo, D, cfg, app] = await Promise.all([
    safe(() => pool.query(
      `SELECT storage, to_char(tanggal,'YYYY-MM-DD') AS tanggal, shift, qty_flow::float AS qty_flow, transportir, jalur
       FROM receivings
       WHERE deleted_at IS NULL AND tanggal BETWEEN $1 AND $2`,
      [query.from, query.to]), { rows: [] }),
    safe(() => pool.query(
      `SELECT ke, to_char(tanggal,'YYYY-MM-DD') AS tanggal, shift, qty::float AS qty
       FROM non_po_movements
       WHERE deleted_at IS NULL AND jenis='PASOK' AND tanggal BETWEEN $1 AND $2 AND ke = ANY($3::text[])`,
      [query.from, query.to, codes]), { rows: [] }),
    safe(() => toLedgerInput(pool), { sto: [], trf: [], pen: [], ft: [], snd: [], lok: [], awal: [] }),
    safe(() => dashCfg(pool), { cap: {}, validity: { capResmi: {} } }),
    safe(() => appCfg(pool), APP_DEFAULT),
  ]);
  return computeTangkiFromData({
    maintank: codes,
    receivings: recv.rows.filter((r) => codes.includes(r.storage)),
    receivingsAll: recv.rows,
    nonPo: nonPo.rows,
    ledgerInput: D,
    cap: cfg.cap,
    capResmi: cfg.validity.capResmi,
  }, query, { cfg: app, ...opts });
}
