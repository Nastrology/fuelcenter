// SLA Pengisian HD (keputusan Joseph 2026-12-26): ketercapaian pengisian
// HD/H5/SRT per shift per cluster (Camar/Falcon/Elang/Muray/Rajawali/Nuri),
// beda dari SLA Unit (standar liter/HM boros/tidak). Lokasi unit di-upload
// Joseph tiap awal shift lewat card Upload (LOKASI HD); unit terisi dibaca
// otomatis dari ss6_transactions (input teman/APK + upload SS6). Estimasi
// mati dari kapasitas tangki 1.130 liter dan liter/HM antar pengisian full.
// Tabel lokasi dibuat otomatis dari kode; bila DDL ditolak izin, fallback
// settings SLA_HD_LOKASI supaya Nanas cukup deploy biasa, tanpa migrasi.
import { Router } from "express";
import { blockReceivingMode } from "./util.js";

export const SLAHD_CLUSTERS = ["Camar", "Falcon", "Elang", "Muray", "Rajawali", "Nuri"];
export const SLAHD_KAPASITAS = 1130;
const FALLBACK_KEY = "SLA_HD_LOKASI";

export const slahdToday = (now = Date.now()) => new Date(now + 8 * 3600e3).toISOString().slice(0, 10);
export const slahdNorm = (s) => String(s == null ? "" : s).toUpperCase().replace(/[\s\-_./]/g, "");
/** Mulai HD/H5/SRT saja (PC2000/dozer menyusul, keputusan Joseph). */
export const slahdIsUnit = (s) => /^(HD|H5|SRT)[0-9]/.test(slahdNorm(s));
const isDate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(String(s || ""));
const bad = (res, msg, code = 400) => res.status(code).json({ error: msg });
const r1 = (v) => Math.round(v * 10) / 10;
const addDays = (k, n) => { const d = new Date(k + "T00:00:00Z"); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const median = (a) => { if (!a.length) return null; const s = [...a].sort((x, y) => x - y); return s[Math.floor(s.length / 2)]; };

/** Baris upload lokasi dibersihkan: cluster harus 6 nama resmi, unit
 *  HD/H5/SRT, satu unit satu cluster (baris terakhir menang). */
export function slahdClusterName(v) {
  const raw = String(v == null ? "" : v).trim().replace(/\s+/g, " ").slice(0, 40);
  if (!raw) return "";
  const known = SLAHD_CLUSTERS.find((c) => c.toUpperCase() === raw.toUpperCase());
  return known || raw.toLowerCase().replace(/(^|\s)([a-z])/g, (_, a, b) => a + b.toUpperCase());
}
/** Pilih snapshot lokasi: yang dipakai = terbaru pada/sebelum tanggal+shift
 *  diminta; lokasiTerakhir = upload paling baru keseluruhan (bisa sesudah
 *  tanggal yang sedang dilihat, mis. upload pagi ini tanggal 27 sedangkan
 *  dashboard masih membuka 26 — dulu tampilannya cuma "belum diupload").
 *  Sumber tabel menang atas fallback settings untuk tanggal+shift sama. */
export function slahdPickSnapshot(snaps, tanggal, shift) {
  const key = (s) => s.tanggal + "|" + s.shift;
  const byKey = new Map();
  for (const s of snaps || []) {
    if (!s || !isDate(s.tanggal) || ![1, 2].includes(Number(s.shift))) continue;
    const cur = byKey.get(key(s));
    if (!cur || (s.source === "table" && cur.source !== "table"))
      byKey.set(key(s), { tanggal: s.tanggal, shift: Number(s.shift), rows: Array.isArray(s.rows) ? s.rows : [], source: s.source });
  }
  const all = [...byKey.values()].sort((a, b) => key(a).localeCompare(key(b)));
  const eligible = all.filter((s) => s.tanggal < tanggal || (s.tanggal === tanggal && s.shift <= Number(shift)));
  return { snap: eligible[eligible.length - 1] || null, latest: all[all.length - 1] || null };
}
export function slahdCleanRows(raw) {
  const byUnit = new Map(), skipped = [];
  (Array.isArray(raw) ? raw : []).forEach((x, i) => {
    const cluster = slahdClusterName(x && x.cluster);
    const unit = String(x && x.unit || "").trim().toUpperCase().replace(/\s+/g, "");
    if (!cluster) { skipped.push({ baris: i + 2, unit, alasan: "Nama sheet / CLUSTER wajib diisi (nama lokasi)" }); return; }
    if (!slahdIsUnit(unit)) { skipped.push({ baris: i + 2, unit, alasan: "UNIT harus HD/H5/SRT" }); return; }
    byUnit.set(slahdNorm(unit), { cluster, unit });
  });
  return { rows: [...byUnit.values()], skipped };
}

/** Liter/HM + sisa estimasi satu unit dari riwayat pengisian (dianggap full
 *  tiap isi, catat HM): liter/HM = volume isi berikutnya / selisih HM
 *  (median 5 pasangan terakhir yang masuk akal). Sisa sekarang diestimasi
 *  dari kapasitas 1.130 dikurangi pemakaian sejak isi terakhir
 *  (HM per hari dari riwayat × hari berlalu × liter/HM). */
export function slahdEstimasi(txns, tanggal) {
  const rows = [...(txns || [])].sort((a, b) =>
    (a.tanggal + " " + (a.jam || "")).localeCompare(b.tanggal + " " + (b.jam || "")));
  const last = rows[rows.length - 1] || null;
  const lhmList = [], hmPerHariList = [];
  for (let i = 1; i < rows.length; i++) {
    const dHm = Number(rows[i].hm) - Number(rows[i - 1].hm);
    const vol = Number(rows[i].volume) || 0;
    const hari = (new Date(rows[i].tanggal + "T00:00:00Z") - new Date(rows[i - 1].tanggal + "T00:00:00Z")) / 86400000;
    if (dHm > 0 && dHm <= 500 && vol > 0) {
      const lhm = vol / dHm;
      if (lhm >= 0.5 && lhm <= 60) lhmList.push(lhm);
      if (hari > 0) hmPerHariList.push(dHm / hari);
    }
  }
  const literPerHm = median(lhmList.slice(-5));
  if (!last || literPerHm == null) return { last, literPerHm: null, sisa: null, sisaPersen: null, estimasiMatiHm: null };
  const hmPerHari = median(hmPerHariList.slice(-5)) || 20;
  const hariLalu = Math.max(0, (new Date(tanggal + "T00:00:00Z") - new Date(last.tanggal + "T00:00:00Z")) / 86400000);
  const sisa = Math.max(0, Math.min(SLAHD_KAPASITAS, SLAHD_KAPASITAS - literPerHm * hmPerHari * hariLalu));
  return { last, literPerHm: r1(literPerHm), sisa: Math.round(sisa),
    sisaPersen: Math.round((sisa / SLAHD_KAPASITAS) * 100),
    estimasiMatiHm: Math.round(sisa / literPerHm) };
}

/** Hitung dashboard satu tanggal+shift dari snapshot lokasi + transaksi SS6
 *  (60 hari terakhir untuk estimasi, 7 hari untuk grafik). */
export function slahdCompute({ assignments, txns, tanggal, shift }) {
  const units = (assignments || []).map((a) => ({ cluster: a.cluster, unit: a.unit, norm: slahdNorm(a.unit) }));
  const byNorm = new Map(units.map((u) => [u.norm, u]));
  const hist = new Map();   // norm -> [txn]
  const filledShift = new Set();
  const filledDay = new Map();   // tanggal -> Set(norm)
  for (const t of txns || []) {
    const norm = slahdNorm(t.unit_raw);
    if (!byNorm.has(norm) || !(Number(t.volume) > 0)) continue;
    if (!hist.has(norm)) hist.set(norm, []);
    hist.get(norm).push(t);
    if (!filledDay.has(t.tanggal)) filledDay.set(t.tanggal, new Set());
    filledDay.get(t.tanggal).add(norm);
    if (t.tanggal === tanggal && String(t.shift) === String(shift)) filledShift.add(norm);
  }
  const clusterNames = [...new Set(units.map((u) => u.cluster))].sort((a, b) => {
    const ia = SLAHD_CLUSTERS.indexOf(a), ib = SLAHD_CLUSTERS.indexOf(b);
    return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib) || a.localeCompare(b);
  });
  const clusters = clusterNames.map((nama) => {
    const list = units.filter((u) => u.cluster === nama);
    const sudah = list.filter((u) => filledShift.has(u.norm));
    const belum = list.filter((u) => !filledShift.has(u.norm));
    return { nama, total: list.length, sudah: sudah.length, belum: belum.length,
      persen: list.length ? Math.round((sudah.length / list.length) * 100) : 0,
      belumUnits: belum.map((u) => u.unit).sort() };
  });
  const total = units.length, sudah = filledShift.size, belum = total - sudah;
  const grafik = [];
  for (let i = 6; i >= 0; i--) {
    const tgl = addDays(tanggal, -i);
    const n = (filledDay.get(tgl) || new Set()).size;
    grafik.push({ tanggal: tgl, terisi: n, persen: total ? Math.round((n / total) * 100) : 0 });
  }
  const kritis = units.filter((u) => !filledShift.has(u.norm)).map((u) => {
    const e = slahdEstimasi(hist.get(u.norm) || [], tanggal);
    return { unit: u.unit, cluster: u.cluster,
      terakhirIsi: e.last ? { tanggal: e.last.tanggal, shift: e.last.shift } : null,
      literPerHm: e.literPerHm, sisa: e.sisa, sisaPersen: e.sisaPersen,
      estimasiMatiHm: e.estimasiMatiHm,
      status: e.sisaPersen == null ? "BELUM" : e.sisaPersen <= 40 ? "KRITIS" : e.sisaPersen <= 60 ? "WASPADA" : "BELUM" };
  }).sort((a, b) => (a.estimasiMatiHm == null ? 1e9 : a.estimasiMatiHm) - (b.estimasiMatiHm == null ? 1e9 : b.estimasiMatiHm));
  return { tanggal, shift: Number(shift), kapasitas: SLAHD_KAPASITAS,
    total, sudah, belum,
    persenTidakIsi: total ? Math.round((belum / total) * 100) : 0,
    persenTerisi: total ? Math.round((sudah / total) * 100) : 0,
    unitKritis: kritis.filter((k) => k.status === "KRITIS").length,
    clusters, grafik, kritis: kritis.slice(0, 30) };
}

export function slaHdRouter({ pool, auth, wrap }) {
  const r = Router();
  let tableOk = null;
  async function ensure() {
    if (tableOk !== null) return tableOk;
    try {
      await pool.query(`CREATE TABLE IF NOT EXISTS sla_hd_lokasi (
        tanggal date NOT NULL, shift int NOT NULL, cluster text NOT NULL,
        unit text NOT NULL, unit_norm text NOT NULL,
        updated_by text, updated_at timestamptz DEFAULT now(),
        PRIMARY KEY (tanggal, shift, unit_norm))`);
      tableOk = true;
    } catch (e) {
      console.error("sla_hd ensure (fallback settings):", e.message);
      tableOk = false;
    }
    return tableOk;
  }
  /** Snapshot lokasi dari tabel DAN fallback settings digabung: upload yang
   *  tersimpan di fallback (DDL pernah ditolak) tetap tampil walau tabel
   *  kemudian bisa dibuat, dan sebaliknya. */
  async function snapshots(tanggal, shift) {
    const snaps = [];
    if (await ensure()) {
      try {
        const heads = (await pool.query(
          `SELECT to_char(tanggal,'YYYY-MM-DD') tanggal, shift FROM (
             (SELECT tanggal, shift FROM sla_hd_lokasi
               WHERE tanggal < $1 OR (tanggal = $1 AND shift <= $2)
               ORDER BY tanggal DESC, shift DESC LIMIT 1)
             UNION
             (SELECT tanggal, shift FROM sla_hd_lokasi
               ORDER BY tanggal DESC, shift DESC LIMIT 1)
           ) h`, [tanggal, shift])).rows;
        for (const head of heads) {
          const rows = (await pool.query(
            "SELECT cluster, unit FROM sla_hd_lokasi WHERE tanggal=$1 AND shift=$2 ORDER BY cluster, unit",
            [head.tanggal, head.shift])).rows;
          snaps.push({ tanggal: head.tanggal, shift: head.shift, rows, source: "table" });
        }
      } catch (e) { console.error("sla_hd snapshot tabel gagal, fallback:", e.message); tableOk = false; }
    }
    try {
      const row = (await pool.query("SELECT value FROM settings WHERE key=$1", [FALLBACK_KEY])).rows[0];
      const saved = row && row.value && typeof row.value === "object" ? row.value : {};
      for (const [k, rows] of Object.entries(saved)) {
        const [t, sh] = k.split("|");
        snaps.push({ tanggal: t, shift: Number(sh), rows: Array.isArray(rows) ? rows : [], source: "settings" });
      }
    } catch (e) { console.error("sla_hd snapshot settings gagal:", e.message); }
    return slahdPickSnapshot(snaps, tanggal, shift);
  }
  async function saveSnapshot(tanggal, shift, rows, oleh) {
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      await client.query("SELECT pg_advisory_xact_lock(hashtext('sla_hd_lokasi'))");
      if (await ensure()) {
        await client.query("DELETE FROM sla_hd_lokasi WHERE tanggal=$1 AND shift=$2", [tanggal, shift]);
        for (const x of rows) await client.query(
          `INSERT INTO sla_hd_lokasi (tanggal,shift,cluster,unit,unit_norm,updated_by)
           VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT (tanggal,shift,unit_norm)
           DO UPDATE SET cluster=EXCLUDED.cluster, unit=EXCLUDED.unit, updated_by=EXCLUDED.updated_by, updated_at=now()`,
          [tanggal, shift, x.cluster, x.unit, slahdNorm(x.unit), oleh]);
      } else {
        const row = (await client.query("SELECT value FROM settings WHERE key=$1", [FALLBACK_KEY])).rows[0];
        const snaps = row && row.value && typeof row.value === "object" ? row.value : {};
        snaps[tanggal + "|" + shift] = rows;
        await client.query(
          "INSERT INTO settings (key,value) VALUES ($1,$2::jsonb) ON CONFLICT (key) DO UPDATE SET value=EXCLUDED.value",
          [FALLBACK_KEY, JSON.stringify(snaps)]);
      }
      await client.query("COMMIT");
    } catch (e) {
      await client.query("ROLLBACK").catch(() => {});
      throw e;
    } finally { client.release(); }
  }

  r.get("/", auth(), wrap(async (req, res) => {
    if (blockReceivingMode(req, res)) return;
    const tanggal = isDate(req.query.tanggal) ? req.query.tanggal : slahdToday();
    const shift = String(req.query.shift) === "2" ? 2 : 1;
    const { snap, latest } = await snapshots(tanggal, shift);
    let txns = [];
    try {
      txns = (await pool.query(
        `SELECT unit_raw, to_char(tanggal,'YYYY-MM-DD') tanggal, shift,
                to_char(jam,'HH24:MI:SS') jam, volume::float volume, hm::float hm
           FROM ss6_transactions
          WHERE coalesce(volume,0) > 0 AND tanggal BETWEEN $1 AND $2
          ORDER BY tanggal, jam, transaction_id`, [addDays(tanggal, -60), tanggal])).rows;
    } catch (e) { console.error("sla_hd txns degrade:", e.message); }
    res.json({ ...slahdCompute({ assignments: snap ? snap.rows : [], txns, tanggal, shift }),
      lokasi: snap ? { tanggal: snap.tanggal, shift: snap.shift, unit: snap.rows.length } : null,
      lokasiTerakhir: latest ? { tanggal: latest.tanggal, shift: latest.shift, unit: latest.rows.length } : null,
      clustersNama: SLAHD_CLUSTERS });
  }));

  /** Upload lokasi dari card Upload: baris TANGGAL/SHIFT/CLUSTER/UNIT,
   *  satu file boleh beberapa tanggal+shift; tiap kelompok mengganti
   *  snapshot tanggal+shift itu (daftar lengkap awal shift). */
  r.post("/lokasi", auth("ADMIN", "SCM", "GL"), wrap(async (req, res) => {
    const raw = Array.isArray((req.body || {}).rows) ? req.body.rows : [];
    if (!raw.length) return bad(res, "Tidak ada baris lokasi HD yang bisa diupload.");
    if (raw.length > 3000) return bad(res, "Maksimal 3.000 baris per upload lokasi HD.");
    const groups = new Map(), errors = [];
    raw.forEach((x, i) => {
      const tanggal = String(x && (x.tanggal || x.TANGGAL) || "").slice(0, 10);
      const shiftRaw = String(x && (x.shift != null ? x.shift : x.SHIFT) == null ? "" : (x.shift != null ? x.shift : x.SHIFT)).trim();
      const shift = /^[12]$/.test(shiftRaw) ? Number(shiftRaw) : (/shift\s*([12])/i.test(shiftRaw) ? Number(shiftRaw.match(/shift\s*([12])/i)[1]) : NaN);
      if (!isDate(tanggal) || ![1, 2].includes(shift)) {
        errors.push({ baris: i + 2, unit: String(x && (x.unit || x.UNIT) || ""), alasan: "TANGGAL/SHIFT tidak valid" });
        return;
      }
      const k = tanggal + "|" + shift;
      if (!groups.has(k)) groups.set(k, []);
      groups.get(k).push({ cluster: x.cluster || x.CLUSTER, unit: x.unit || x.UNIT });
    });
    let saved = 0;
    for (const [k, rows] of groups) {
      const [tanggal, shift] = k.split("|");
      const clean = slahdCleanRows(rows);
      errors.push(...clean.skipped);
      if (!clean.rows.length) continue;
      await saveSnapshot(tanggal, Number(shift), clean.rows, req.user.nama);
      saved += clean.rows.length;
    }
    if (!saved) return bad(res, "Tidak ada baris lokasi HD yang valid. " +
      (errors[0] ? `Baris ${errors[0].baris}: ${errors[0].alasan}` : ""));
    res.json({ saved, errors });
  }));
  return r;
}
