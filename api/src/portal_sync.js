// Tarik transaksi SS6 dari portal (ppa-bib.net, rpt_refueling) ke ss6_transactions supaya halaman Refueling Transaction
// sama dengan portal. Portal dianggap benar: baris baru ditambah, baris yang dikoreksi admin di portal diperbarui.
// Update khusus tanggal+shift (Rekap Daily): basis SS6 saja, baris batch SS6 slot itu yang
// tidak ada lagi di portal dinonaktifkan (volume=0, data tetap, bisa hidup lagi bila portal memuatnya).
// Tarik otomatis rentang hari tidak menonaktifkan. Satu putaran = satu upload_batches.
import { portalLaporan } from "./portal.js";
import { canonFt } from "./ftalias.js";
import { tandaiSudahDiPortal } from "./report_routes.js";
import { tarikBreakdown, statusBreakdown } from "./breakdown_sync.js";

export const statusTarik = { terakhir: null, ok: null, pesan: null, dibaca: 0, baru: 0, diperbarui: 0, dinonaktifkan: 0, jalan: false, oleh: null, dari: null, sampai: null, tanggal: null, shift: null, breakdown: statusBreakdown };

const LOKAL = { "52505AMM": "5601" };   // alias FT yang belum ada di ftalias.js
const bare = (v) => String(v ?? "").trim().toUpperCase().replace(/\s+/g, "").replace(/^FT(?=\d)/, "");
const num = (s) => { const n = Number(String(s ?? "").replace(/\./g, "").replace(",", ".")); return String(s ?? "").trim() === "" || !Number.isFinite(n) ? null : n; };
const wita = () => new Date(Date.now() + 8 * 3600e3).toISOString();
const geser = (tgl, n) => new Date(Date.parse(tgl + "T00:00:00Z") + n * 864e5).toISOString().slice(0, 10);

/** Satu baris laporan portal -> baris SS6, atau null bila tidak lengkap. Kolom: id, unit, tgl(mm-dd), shift, jam, vol, hm, FT, lokasi, FM, input by, dibuat. */
export function barisDari(x, tahunDefault) {
  const id = String(x[0] || "").trim(), unit = String(x[1] || "").trim();
  const md = /^(\d{2})-(\d{2})$/.exec(String(x[2] || "").trim());
  const shift = Number(x[3]), vol = num(x[5]);
  if (!id || !unit || !md || (shift !== 1 && shift !== 2) || vol === null || vol <= 0) return null; // volume 0 = baris dibatalkan/dikoreksi di portal, jangan cerminkan
  const cr = /^(\d{4})-(\d{2})-\d{2}[ T](\d{2}:\d{2}:\d{2})/.exec(String(x[11] || ""));
  // ID portal DA03/FLO/2612/... = tahun-bulan transaksi (26=2026, 12=Des). Pakai itu dulu:
  // koreksi Des yang dibuat/ditarik Jan tahun berikutnya tidak boleh jadi Des tahun berikutnya
  // (created kosong di portal, tahunDefault = tahun tanggal tarik). Terbukti 5 koreksi 30-31 Des 2026.
  const idYm = /\/(\d{2})(\d{2})\//.exec(id);
  let thn = idYm && idYm[2] === md[1] ? 2000 + Number(idYm[1]) : cr ? Number(cr[1]) : Number(tahunDefault);
  if (!idYm && cr && md[1] === "12" && cr[2] === "01") thn -= 1; // shift 2 tanggal 31 Des yang dibuat setelah tengah malam
  const jam = /^\d{2}:\d{2}:\d{2}$/.test(String(x[4] || "")) ? String(x[4]) : cr ? cr[3] : null;
  const hm = x[6] === null || x[6] === undefined || String(x[6]).trim() === "" ? null : Number(String(x[6]).replace(",", "."));
  return { id, unit, tanggal: `${thn}-${md[1]}-${md[2]}`, shift, jam, vol, hm: Number.isFinite(hm) ? hm : null,
    ft: String(x[7] || "").trim(), lokasi: String(x[8] || "").trim() || null, fm: String(x[9] || "").trim() || null, by: String(x[10] || "").trim() || null };
}

/** Kode FT gaya FuelCenter dari nama FT portal: kebiasaan data yang sudah ada (peta) dulu, lalu alias bawaan. */
export function kodeFt(ftPortal, peta) {
  const b = bare(ftPortal);
  if (peta && peta.has(b)) return peta.get(b);
  return LOKAL[b] || canonFt(ftPortal);
}

const UPSERT = `INSERT INTO ss6_transactions AS t (transaction_id, unit_raw, tanggal, shift, jam, volume, hm, gas_station, lokasi, fuelman, input_by, batch_id)
  SELECT a,b,c::date,d,e::time,f,g,h,i,j,k,$12::uuid FROM unnest($1::text[],$2::text[],$3::text[],$4::int[],$5::text[],$6::numeric[],$7::numeric[],$8::text[],$9::text[],$10::text[],$11::text[]) AS u(a,b,c,d,e,f,g,h,i,j,k)
  ON CONFLICT (transaction_id) DO UPDATE SET unit_raw=EXCLUDED.unit_raw, tanggal=EXCLUDED.tanggal, shift=EXCLUDED.shift, jam=EXCLUDED.jam,
    volume=EXCLUDED.volume, hm=EXCLUDED.hm, gas_station=EXCLUDED.gas_station, lokasi=COALESCE(EXCLUDED.lokasi,t.lokasi),
    fuelman=COALESCE(EXCLUDED.fuelman,t.fuelman), input_by=COALESCE(EXCLUDED.input_by,t.input_by), batch_id=EXCLUDED.batch_id
  WHERE (t.unit_raw, t.tanggal, t.shift, t.jam, t.volume, t.hm, t.gas_station) IS DISTINCT FROM
        (EXCLUDED.unit_raw, EXCLUDED.tanggal, EXCLUDED.shift, EXCLUDED.jam, EXCLUDED.volume, EXCLUDED.hm, EXCLUDED.gas_station)
  RETURNING (xmax = 0) AS ins, transaction_id`;

/** Tarik `hari` hari terakhir (1..31) dari portal. Tidak pernah melempar: hasil { ok, pesan, ... }. */
export async function tarikPortal(pool, { hari = 3, oleh = null, tanggal = null, shift = null } = {}) {
  if (statusTarik.jalan) return { ok: false, sibuk: true, pesan: "Penarikan lain sedang berjalan, coba lagi sebentar." };
  statusTarik.jalan = true;
  try {
    if (!process.env.PORTAL_NRP || !process.env.PORTAL_PASS) throw new Error("Akun portal belum diatur di server (PORTAL_NRP / PORTAL_PASS).");
    hari = Math.min(31, Math.max(1, Math.floor(Number(hari)) || 3));
    const khusus = /^\d{4}-\d{2}-\d{2}$/.test(String(tanggal || "")) && (Number(shift) === 1 || Number(shift) === 2);
    if (tanggal && !khusus) throw new Error("Tanggal dan shift SS6 tidak valid.");
    const sampai = khusus ? String(tanggal) : wita().slice(0, 10), dari = khusus ? sampai : geser(sampai, -(hari - 1));
    const data = await portalLaporan(dari, sampai);
    const seen = new Map();
    for (const x of data) { const b = barisDari(x, sampai.slice(0, 4));
      if (b && (!khusus || (b.tanggal === sampai && b.shift === Number(shift)))) seen.set(b.id, b); }
    const baris = [...seen.values()];
    const dilewati = data.length - baris.length;
    let baru = 0, diperbarui = 0, dinonaktifkan = 0;
    if (baris.length) {
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        if (!(await client.query("SELECT pg_try_advisory_xact_lock(hashtext('portal_tarik')) ok")).rows[0].ok) { await client.query("ROLLBACK"); return { ok: false, sibuk: true, pesan: "Penarikan lain sedang berjalan." }; }
        const vote = new Map();
        for (const x of (await client.query("SELECT t.transaction_id, t.gas_station FROM ss6_transactions t WHERE t.transaction_id = ANY($1)", [baris.map((b) => b.id)])).rows) {
          const p = seen.get(x.transaction_id); if (!p || !x.gas_station) continue;
          const k = bare(p.ft), m = vote.get(k) || new Map(); m.set(x.gas_station, (m.get(x.gas_station) || 0) + 1); vote.set(k, m);
        }
        const peta = new Map([...vote].map(([k, m]) => [k, [...m].sort((a, b) => b[1] - a[1])[0][0]]));
        const bid = (await client.query("INSERT INTO upload_batches (jenis, nama_file) VALUES ('SS6',$1) RETURNING id", [`Portal ppa-bib (${oleh || "otomatis"}) ${khusus ? `${sampai} shift ${Number(shift)}` : `${dari} s/d ${sampai}`}`])).rows[0].id;
        const ubah = [];
        for (let i = 0; i < baris.length; i += 500) {
          const p = baris.slice(i, i + 500), col = (f) => p.map(f);
          const { rows } = await client.query(UPSERT, [col((b) => b.id), col((b) => b.unit), col((b) => b.tanggal), col((b) => b.shift), col((b) => b.jam),
            col((b) => b.vol), col((b) => b.hm), col((b) => kodeFt(b.ft, peta)), col((b) => b.lokasi), col((b) => b.fm), col((b) => b.by), bid]);
          for (const o of rows) { o.ins ? baru++ : diperbarui++; ubah.push(o.transaction_id); }
        }
        if (khusus) {
          // Basis SS6 saja untuk slot ini: baris SS6 lama yang tidak ada di
          // jawaban portal (dihapus/dinolkan/dipindah admin portal) tidak ikut
          // hitung lagi. Mirror APK tidak disentuh. Portal kosong tidak
          // menonaktifkan apa pun (jaga-jaga jawaban portal bermasalah).
          const non = await client.query(
            `UPDATE ss6_transactions SET volume=0 WHERE tanggal=$1 AND shift=$2
             AND coalesce(volume,0) <> 0 AND batch_id IS NOT NULL
             AND transaction_id NOT LIKE 'APK-%' AND NOT (transaction_id = ANY($3))`,
            [sampai, Number(shift), baris.map((b) => b.id)]);
          dinonaktifkan = non.rowCount || 0;
        }
        if (ubah.length) {
          await client.query("UPDATE ss6_transactions t SET unit_id=a.unit_id FROM unit_aliases a WHERE t.transaction_id = ANY($1) AND a.alias = t.unit_raw", [ubah]);
          await client.query("UPDATE upload_batches SET jumlah_baris=$2, baru=$3, diperbarui=$4 WHERE id=$1", [bid, baris.length, baru, diperbarui]);
        } else if (dinonaktifkan) {
          await client.query("UPDATE upload_batches SET jumlah_baris=$2, baru=0, diperbarui=0 WHERE id=$1", [bid, baris.length]);
        } else await client.query("DELETE FROM upload_batches WHERE id=$1", [bid]);
        await client.query("COMMIT");
      } catch (e) { await client.query("ROLLBACK").catch(() => {}); throw e; } finally { client.release(); }
    }
    // Breakdown unit portal ikut ditarik (latar, tidak menggagalkan update SS6):
    // awal 2 bulan terakhir, berikutnya hanya menimpa hari itu, 2 bulan disisakan.
    tarikBreakdown(pool, { tanggal: khusus ? sampai : null, oleh: oleh || "otomatis" }).catch(() => {});
    // Belum Terkirim hari ini yang sudah masuk portal dibersihkan otomatis (tidak dihapus, hanya ditandai terinput/terkirim).
    const sudahPortal = await tandaiSudahDiPortal(pool, 1);
    const dibaca = khusus ? baris.length : data.length;
    Object.assign(statusTarik, { terakhir: wita().slice(0, 16).replace("T", " "), ok: true, pesan: null, dibaca, baru, diperbarui, dinonaktifkan, oleh: oleh || "otomatis", dari, sampai,
      tanggal: khusus ? sampai : null, shift: khusus ? Number(shift) : null });
    return { ok: true, dari, sampai, tanggal: khusus ? sampai : null, shift: khusus ? Number(shift) : null, dibaca, baru, diperbarui, dinonaktifkan, dilewati, sudah_portal: sudahPortal };
  } catch (e) {
    const pesan = String((e && e.message) || e).slice(0, 200);
    Object.assign(statusTarik, { terakhir: wita().slice(0, 16).replace("T", " "), ok: false, pesan, oleh: oleh || "otomatis" });
    return { ok: false, pesan };
  } finally { statusTarik.jalan = false; }
}

/** Jadwal otomatis (PORTAL_SYNC_MENIT, bawaan 15; 0 = mati). Mulai 90 detik setelah server hidup. */
export function mulaiJadwalPortal(pool) {
  const menit = Number(process.env.PORTAL_SYNC_MENIT ?? 15);
  if (!(menit > 0)) return null;
  const jalan = () => { if (process.env.PORTAL_NRP && process.env.PORTAL_PASS) tarikPortal(pool, { hari: 3 }).catch(() => {}); };
  setTimeout(jalan, 90e3).unref();
  return setInterval(jalan, menit * 60e3).unref();
}
