// Tarik breakdown unit SS6 portal (base_control/new_report_breakdown) ke ss6_breakdown,
// ikut setiap update data portal SS6 (tarikPortal). Aturan nanas 2027-01-01:
// tarik dulu 2 bulan terakhir, update berikutnya hanya menimpa hari itu,
// data 2 bulan terakhir disisakan (rolling, yang lebih tua dihapus).
// Jalan di latar: kegagalan breakdown tidak menggagalkan update SS6.
import { portalBreakdown } from "./portal.js";

export const statusBreakdown = { jalan: false, terakhir: null, ok: null, pesan: null, dari: null, sampai: null, hari_ditimpa: 0, baris: 0, total_tersimpan: null, oleh: null };

const wita = () => new Date(Date.now() + 8 * 3600e3).toISOString();
export const geserHari = (tgl, n) => new Date(Date.parse(tgl + "T00:00:00Z") + n * 864e5).toISOString().slice(0, 10);
/** Awal jendela 2 bulan terakhir: tanggal yang sama 2 bulan sebelumnya. */
export function awalDuaBulan(hariIni) {
  const [y, m, d] = hariIni.split("-").map(Number);
  const t = new Date(Date.UTC(y, m - 1 - 2, 1));
  const last = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() + 1, 0)).getUTCDate();
  t.setUTCDate(Math.min(d, last));
  return t.toISOString().slice(0, 10);
}
const num = (v) => { const n = Number(v); return v === null || v === undefined || v === "" || !Number.isFinite(n) ? null : n; };
const txt = (v) => { const s = String(v ?? "").trim(); return s || null; };
const ts = (v) => { const s = String(v ?? "").trim(); return /^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}(:\d{2})?$/.test(s) ? s.replace("T", " ") : null; };

/** Satu baris breakdown portal -> baris ss6_breakdown, atau null bila tidak lengkap. */
export function barisBreakdown(x) {
  const id = txt(x && x.id), bd = ts(x && x.breakdown_date);
  if (!id || !bd) return null;
  return { id, cn: txt(x.cn), model: txt(x.model), problem: txt(x.problem_report), created_by: txt(x.created_by),
    nama_pelapor: txt(x.nama_pelapor), nrp_pelapor: txt(x.nrp_pelapor), dept_pelapor: txt(x.dept_pelapor),
    category: txt(x.category), hm_bd: num(x.hm_bd), hm_rfu: num(x.hm_rfu), hm_used: num(x.hm_used),
    downtime: num(x.downtime), wo: txt(x.wo), status: num(x.status), status_text: txt(x.status_text),
    breakdown_date: bd, rfu_date: ts(x.rfu_date), lokasi: txt(x.lokasi) };
}

const KOLOM = ["id", "cn", "model", "problem", "created_by", "nama_pelapor", "nrp_pelapor", "dept_pelapor", "category",
  "hm_bd", "hm_rfu", "hm_used", "downtime", "wo", "status", "status_text", "breakdown_date", "rfu_date", "lokasi"];

/** Timpa satu hari: hapus baris tanggal itu, masukkan baris portal tanggal itu, catat cakupan. */
async function timpaHari(client, tanggal, rows) {
  const unik = new Map();
  for (const x of rows) { const b = barisBreakdown(x); if (b && b.breakdown_date.slice(0, 10) === tanggal) unik.set(b.id, b); }
  const baris = [...unik.values()];
  await client.query("DELETE FROM ss6_breakdown WHERE breakdown_date::date = $1", [tanggal]);
  for (let i = 0; i < baris.length; i += 500) {
    const p = baris.slice(i, i + 500), col = (f) => p.map((b) => b[f]);
    await client.query(
      `INSERT INTO ss6_breakdown (${KOLOM.join(",")})
       SELECT * FROM unnest($1::text[],$2::text[],$3::text[],$4::text[],$5::text[],$6::text[],$7::text[],$8::text[],$9::text[],
         $10::numeric[],$11::numeric[],$12::numeric[],$13::numeric[],$14::text[],$15::int[],$16::text[],$17::timestamp[],$18::timestamp[],$19::text[])
       ON CONFLICT (id) DO UPDATE SET cn=EXCLUDED.cn, model=EXCLUDED.model, problem=EXCLUDED.problem,
         created_by=EXCLUDED.created_by, nama_pelapor=EXCLUDED.nama_pelapor, nrp_pelapor=EXCLUDED.nrp_pelapor,
         dept_pelapor=EXCLUDED.dept_pelapor, category=EXCLUDED.category, hm_bd=EXCLUDED.hm_bd, hm_rfu=EXCLUDED.hm_rfu,
         hm_used=EXCLUDED.hm_used, downtime=EXCLUDED.downtime, wo=EXCLUDED.wo, status=EXCLUDED.status,
         status_text=EXCLUDED.status_text, breakdown_date=EXCLUDED.breakdown_date, rfu_date=EXCLUDED.rfu_date,
         lokasi=EXCLUDED.lokasi, ditarik_pada=now()`,
      KOLOM.map(col));
  }
  await client.query(
    `INSERT INTO ss6_breakdown_sync (tanggal, jumlah, pada) VALUES ($1,$2,now())
     ON CONFLICT (tanggal) DO UPDATE SET jumlah=EXCLUDED.jumlah, pada=now()`, [tanggal, baris.length]);
  return baris.length;
}

async function ambilChunk(dari, sampai) {
  let err;
  for (let coba = 0; coba < 3; coba++) {
    try { return await portalBreakdown(dari, sampai); }
    catch (e) { err = e; await new Promise((r) => setTimeout(r, 5000 * (coba + 1))); }
  }
  throw err;
}

/**
 * Satu putaran breakdown: hari yang belum tercakup dalam 2 bulan terakhir ditarik
 * (chunk 7 hari), lalu hari target (tanggal khusus / hari ini) ditimpa.
 * Data lebih tua dari jendela 2 bulan dihapus. Tidak pernah melempar.
 */
export async function tarikBreakdown(pool, { tanggal = null, oleh = null } = {}) {
  if (statusBreakdown.jalan) return { ok: false, sibuk: true, pesan: "Penarikan breakdown sedang berjalan." };
  statusBreakdown.jalan = true;
  const hariIni = wita().slice(0, 10), dari = awalDuaBulan(hariIni);
  const target = /^\d{4}-\d{2}-\d{2}$/.test(String(tanggal || "")) ? String(tanggal) : hariIni;
  let hariDitimpa = 0, baris = 0; const gagal = [];
  try {
    const ada = new Set((await pool.query("SELECT tanggal::text t FROM ss6_breakdown_sync WHERE tanggal >= $1", [dari])).rows.map((r) => r.t));
    const kurang = [];
    for (let t = dari; t < hariIni; t = geserHari(t, 1)) if (!ada.has(t)) kurang.push(t);
    // chunk berurutan maks 7 hari dari daftar hari yang kurang
    const chunks = [];
    for (const t of kurang) {
      const c = chunks[chunks.length - 1];
      if (c && geserHari(c.sampai, 1) === t && c.hari.length < 7) { c.sampai = t; c.hari.push(t); }
      else chunks.push({ dari: t, sampai: t, hari: [t] });
    }
    for (const c of chunks) {
      try {
        const rows = await ambilChunk(c.dari, c.sampai);
        const client = await pool.connect();
        try {
          await client.query("BEGIN");
          for (const t of c.hari) { baris += await timpaHari(client, t, rows); hariDitimpa++; }
          await client.query("COMMIT");
        } catch (e) { await client.query("ROLLBACK").catch(() => {}); throw e; } finally { client.release(); }
      } catch (e) { gagal.push(`${c.dari}..${c.sampai}: ${String(e.message || e).slice(0, 80)}`); }
    }
    // hari target selalu ditimpa (update hari itu saja), kecuali target sudah ikut chunk di atas
    if (!kurang.includes(target) && target >= dari) {
      const rows = await ambilChunk(target, target);
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        baris += await timpaHari(client, target, rows); hariDitimpa++;
        await client.query("COMMIT");
      } catch (e) { await client.query("ROLLBACK").catch(() => {}); throw e; } finally { client.release(); }
    }
    await pool.query("DELETE FROM ss6_breakdown WHERE breakdown_date::date < $1", [dari]);
    await pool.query("DELETE FROM ss6_breakdown_sync WHERE tanggal < $1", [dari]);
    const total = (await pool.query("SELECT count(*)::int n FROM ss6_breakdown")).rows[0].n;
    Object.assign(statusBreakdown, { terakhir: wita().slice(0, 16).replace("T", " "), ok: !gagal.length,
      pesan: gagal.length ? "Sebagian gagal: " + gagal.join("; ") : null,
      dari, sampai: hariIni, hari_ditimpa: hariDitimpa, baris, total_tersimpan: total, oleh: oleh || "otomatis" });
    return { ok: !gagal.length, dari, sampai: hariIni, target, hari_ditimpa: hariDitimpa, baris, total_tersimpan: total, gagal };
  } catch (e) {
    const pesan = String((e && e.message) || e).slice(0, 200);
    Object.assign(statusBreakdown, { terakhir: wita().slice(0, 16).replace("T", " "), ok: false, pesan, dari, sampai: hariIni, oleh: oleh || "otomatis" });
    return { ok: false, pesan, dari, sampai: hariIni, target };
  } finally { statusBreakdown.jalan = false; }
}
