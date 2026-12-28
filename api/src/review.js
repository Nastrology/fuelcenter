// BBM review queue: when APP_CFG.tahanBBM is on, /sync refuel-family events are held here
// for admin review in the Google Sheet (tab INPUT TAHAN) instead of refuel_mirror.
// The field app is told the event was received (it stops retrying); the truth lives in the
// sheet queue. Approve happens in the sheet (FUEL menu -> SS6 API); the Apps Script POSTs
// back to /api/review/bbm/done with REVIEW_KEY, which marks the row TERKIRIM/DITOLAK here
// and, for TERKIRIM, writes the refuel_mirror row.
import { Router } from "express";
import crypto from "node:crypto";
import { Bad } from "./util.js";
import { shiftOf, parseWaktu } from "./appcfg.js";

export const REVIEW_SCRIPT_VERSION = 21;   // Apps Script must be at least this version to accept reviewBbm events
export const REVIEW_SEND_SCRIPT_VERSION = 22;   // v22: action reviewSend (web Sinkronisasi Sekarang -> INPUT TAHAN -> SS6)
const SCRIPT_URL = () => process.env.SHEETS_SCRIPT_URL || "<APPS_SCRIPT_URL>";
const SCRIPT_KEY = () => process.env.SHEETS_SCRIPT_KEY || "<SHEETS_SCRIPT_KEY>";

const str = (v) => (v === null || v === undefined ? "" : String(v).trim());
const num = (v) => { const n = Number(v); return Number.isFinite(n) ? n : null; };
const h256 = (s) => crypto.createHash("sha256").update(String(s)).digest();
/**
 * Alasan Belum Terkirim untuk data APK, sama dengan keterangan yang dilihat fuelman di HP.
 * HP mengirim rekaman yang sama ke sheet REFUELING dan ke /sync: pesan server SS6 ada di `message`
 * (cadangan: pesan/lastError/keterangan/alasan) dan waktu boleh-coba-lagi di `tahanSampai` (ms).
 * Rekaman itu tersimpan utuh di sync_events.payload, jadi tidak perlu kolom/migrasi baru.
 * Tanpa pesan dari HP -> teks umum per status (tidak pernah "-").
 */
const APK_MSG_KEYS = ["message", "pesan", "lastError", "keterangan", "alasan", "msg", "error", "note", "catatan"];
function jamWita(ms) {
  const n = Number(ms); if (!Number.isFinite(n) || n <= 0) return "";
  const d = new Date(n + 8 * 3600e3);   // Site BIB: WITA (UTC+8)
  const p = (x) => String(x).padStart(2, "0");
  return `${p(d.getUTCDate())}/${p(d.getUTCMonth() + 1)} ${p(d.getUTCHours())}:${p(d.getUTCMinutes())}`;
}
export function alasanApk(status, rec) {
  const st = str(status).toUpperCase(), r = rec && typeof rec === "object" ? rec : {};
  let msg = "";
  for (const k of APK_MSG_KEYS) { const v = str(r[k]); if (v && v !== "-") { msg = v; break; } }
  msg = msg.replace(/^(tertahan|ditolak server|ditolak)\s*[:·-]\s*/i, "").replace(/\s*·\s*dicoba lagi otomatis\s*$/i, "").trim();
  const lagi = jamWita(r.tahanSampai);
  if (st === "EDIT ADMIN") return "Diedit admin, menunggu HP sinkron dengan nilai admin";
  if (st === "TERTAHAN") return msg ? "Tertahan: " + msg + (lagi ? " · boleh dicoba lagi " + lagi : "")
    : "Tertahan di HP (lock 5 jam/duplikat)" + (lagi ? ", boleh dicoba lagi " + lagi : "") + ", menunggu HP sinkron";
  if (st === "DITOLAK SERVER") return msg ? "Ditolak server SS6: " + msg : "Ditolak server SS6 dari HP, menunggu perbaikan/sinkron ulang HP";
  return msg ? "Belum terkirim: " + msg : "Belum terkirim dari HP, menunggu HP sinkron";
}

const keyEq = (given, want) => { if (!want) return false; const a = h256(given || ""), b = h256(want); return a.length === b.length && crypto.timingSafeEqual(a, b); };

/**
 * Hold one refuel-family event (runs inside the event transaction, after SAVEPOINT ev).
 * Only NEW refuel inputs are queued; status updates ('pending'/'terinput') of an id that was
 * never held fall through to the mirror. A 'hapus' for a queued id closes its queue row
 * (DIBATALKAN) instead of sending a delete to SS6 — the input never reached SS6, so there
 * is nothing to delete there. Returns { queued, forward } — forward=true means the caller
 * should POST the row to the Apps Script after COMMIT.
 */
export async function queueBbm(client, type, rec, ctx) {
  const id = str(rec.id); if (!id) throw new Bad("Refuel tanpa id");
  const cfg = (ctx && ctx.cfg) || undefined;
  let tanggal = null, shift = null, waktuIso = null;
  try { const s = shiftOf(rec.waktuIsi, cfg); tanggal = s.tanggal; shift = s.shift; waktuIso = s.ts; } catch { /* keep nulls */ }
  let waktuTs = null;
  try { waktuTs = parseWaktu(rec.waktuIsi).iso + "+08"; } catch { /* keep null */ }
  const existing = (await client.query("SELECT status, record FROM bbm_review WHERE client_id=$1", [id])).rows[0];
  // Admin sudah menghapus dari web Belum Terkirim: kiriman ulang HP tidak boleh menghidupkan lagi.
  if (existing && existing.status === "DIBATALKAN" && type !== "hapus") return { queued: true, forward: false, note: "Input BBM sudah dihapus admin — tidak dimasukkan lagi" };
  if (type === "hapus") {
    if (!existing || existing.status !== "MENUNGGU") return { queued: false, forward: false };
    await client.query("UPDATE bbm_review SET status='DIBATALKAN', decided_at=now(), record=$2 WHERE client_id=$1", [id, rec]);
    return { queued: true, forward: true, note: "Input BBM dibatalkan (dihapus di HP) — antrean review ditutup" };
  }
  if (existing) {
    if (existing.status !== "MENUNGGU") return { queued: false, forward: false };
    if (existing.record && existing.record._edit_admin) return { queued: true, forward: false, note: "Input BBM sudah diedit admin — nilai admin dipertahankan" };
    await client.query("UPDATE bbm_review SET tipe=$2, record=$3, nrp=$4, ft=$5, cn=$6, lokasi=$7, hm=$8, volume=$9, tanggal=$10, shift=$11, waktu_isi=$12 WHERE client_id=$1",
      [id, type, rec, str(rec.nrp) || null, str(rec.ft) || null, str(rec.cn) || null, str(rec.lokasi) || null,
       num(rec.hm), num(rec.volume), tanggal, shift, waktuTs]);
    return { queued: true, forward: false, note: "Input BBM masih dalam antrean review (ditahan admin)" };
  }
  if (type !== "refuel") return { queued: false, forward: false };
  await client.query(`INSERT INTO bbm_review (client_id, tipe, record, nrp, ft, cn, lokasi, hm, volume, tanggal, shift, waktu_isi)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
    [id, type, rec, str(rec.nrp) || null, str(rec.ft) || null, str(rec.cn) || null, str(rec.lokasi) || null,
     num(rec.hm), num(rec.volume), tanggal, shift, waktuTs]);
  return { queued: true, forward: true, note: "Masuk antrean review BBM (ditahan admin) — belum masuk mirror, menunggu review di sheet INPUT TAHAN" };
}

/** Row payload the Apps Script expects for a 'reviewBbm' event (see tools/apps-script-ss6.gs). */
function sheetRecord(row) {
  const r = row.record || {};
  return { client_id: row.client_id, tipe: row.tipe, tanggal: row.tanggal, shift: row.shift,
    nrp: row.nrp, nama: str(r.nama) || null, ft: row.ft, cn: row.cn, lokasi: row.lokasi,
    hm: row.hm === null || row.hm === undefined ? null : Number(row.hm),
    volume: row.volume === null || row.volume === undefined ? null : Number(row.volume),
    waktuIsi: str(r.waktuIsi) || null, device: str(r.device) || null,
    lat: num(r.lat), lon: num(r.lon), akurasi: num(r.akurasi), status: row.status };
}

/**
 * Forward one queued row to the Apps Script (best-effort, never throws). The script must be
 * at least REVIEW_SCRIPT_VERSION, otherwise the event is silently ignored there — that is
 * recorded as sheet_error so the admin retry can send it after the script is updated.
 */
export async function forwardToSheet(pool, clientId) {
  let row;
  try {
    row = (await pool.query("SELECT * FROM bbm_review WHERE client_id=$1", [clientId])).rows[0];
    if (!row || row.status !== "MENUNGGU") { console.error("bbm review forward skipped:", clientId, row ? row.status : "no row"); return { ok: false, skipped: true }; }
    const ctl = new AbortController(); const to = setTimeout(() => ctl.abort(), 30000);
    let res, body;
    try {
      res = await fetch(SCRIPT_URL(), { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ key: SCRIPT_KEY(), events: [{ type: "reviewBbm", eid: clientId, record: sheetRecord(row) }] }), signal: ctl.signal });
      body = await res.json().catch(() => ({}));
    } finally { clearTimeout(to); }
    if (!res.ok) throw new Error(`Script sheet menjawab HTTP ${res.status}`);
    if (Number(body.version || 0) < REVIEW_SCRIPT_VERSION) throw new Error(`Script sheet masih versi ${body.version || "?"} — perbarui ke versi ${REVIEW_SCRIPT_VERSION} dulu (tempel tools/apps-script-ss6.gs)`);
    if (!Array.isArray(body.done) || !body.done.includes(clientId)) throw new Error("Script sheet tidak mengonfirmasi baris ini");
    await pool.query("UPDATE bbm_review SET sheet_sent=true, sheet_error=NULL WHERE client_id=$1", [clientId]);
    return { ok: true };
  } catch (e) {
    const msg = String((e && e.message) || e).slice(0, 300);
    try { await pool.query("UPDATE bbm_review SET sheet_sent=false, sheet_error=$2 WHERE client_id=$1", [clientId, msg]); } catch { /* keep the queue row */ }
    console.error("bbm review forward failed:", clientId, msg);
    return { ok: false, error: msg };
  }
}

/**
 * Protokol edit/hapus admin -> HP (APK baru membaca ini; APK lama mengabaikan).
 * HP memanggil /sync action "adminUpdates" dengan ids antreannya, atau menerima
 * admin_updates menempel di balasan batch event. Aturan HP: terapkan edit/hapus
 * admin SEBELUM mengirim data itu ke SS6; qty hasil edit admin yang dikirim.
 */
export async function adminUpdatesFor(pool, ids) {
  const want = [...new Set((Array.isArray(ids) ? ids : []).map(str).filter(Boolean))].slice(0, 200);
  if (!want.length) return {};
  const out = {};
  const rev = (await pool.query("SELECT client_id, status, record, cn, ft, lokasi, hm, volume FROM bbm_review WHERE client_id = ANY($1)", [want])).rows;
  for (const r of rev) {
    if (r.status === "DIBATALKAN") out[r.client_id] = { aksi: "hapus", edit_admin: true, alasan: "Dihapus admin di web Belum Terkirim" };
    else if (r.status === "TERKIRIM") out[r.client_id] = { aksi: "terkirim", edit_admin: !!(r.record && r.record._edit_admin), alasan: "Sudah terkirim ke SS6 lewat review admin" };
    else if (r.status === "MENUNGGU" && r.record && r.record._edit_admin)
      out[r.client_id] = { aksi: "edit", edit_admin: true, cn: r.cn, ft: r.ft, lokasi: r.lokasi,
        hm: r.hm === null ? null : Number(r.hm), volume: r.volume === null ? null : Number(r.volume),
        alasan: "Diedit admin di web Belum Terkirim" };
  }
  const mir = (await pool.query("SELECT client_id, status, cn, ft, lokasi, hm, volume FROM refuel_mirror WHERE client_id = ANY($1)", [want])).rows;
  for (const m of mir) {
    const st = String(m.status || "").toUpperCase();
    if (st === "DIHAPUS ADMIN") out[m.client_id] = { aksi: "hapus", edit_admin: true, alasan: "Dihapus admin di web Belum Terkirim" };
    else if (st === "EDIT ADMIN" && !out[m.client_id])
      out[m.client_id] = { aksi: "edit", edit_admin: true, cn: m.cn, ft: m.ft, lokasi: m.lokasi,
        hm: m.hm === null ? null : Number(m.hm), volume: m.volume === null ? null : Number(m.volume),
        alasan: "Diedit admin di web Belum Terkirim" };
    else if (st === "TERINPUT" && !out[m.client_id])
      out[m.client_id] = { aksi: "terkirim", edit_admin: false, alasan: "Sudah terinput di SS6" };
  }
  return out;
}

export function reviewRouter({ pool, auth, wrap }) {
  const r = Router();
  const bad = (res, m, c = 400) => res.status(c).json({ error: m });
  // like the other admin actions: ADMIN/SCM/GL accounts, General mode only
  const admin = [auth("ADMIN", "SCM", "GL"), (req, res, next) => (req.user.mode !== "GENERAL" ? bad(res, "Login dengan Mode General untuk mengubah pengaturan.", 403) : next())];

  r.get("/bbm/count", ...admin, wrap(async (_req, res) => {
    const x = (await pool.query("SELECT count(*) FILTER (WHERE status='MENUNGGU')::int menunggu, count(*) FILTER (WHERE status='MENUNGGU' AND NOT sheet_sent AND sheet_error IS NOT NULL)::int gagal_sheet FROM bbm_review")).rows[0];
    res.json(x);
  }));

  // Re-send every waiting row that has not reached the sheet yet (e.g. after the script update).
  r.post("/bbm/resend", ...admin, wrap(async (_req, res) => {
    const rows = (await pool.query("SELECT client_id FROM bbm_review WHERE status='MENUNGGU' AND NOT sheet_sent ORDER BY created_at")).rows;
    let sent = 0; const failed = [];
    for (const { client_id } of rows) { const o = await forwardToSheet(pool, client_id); if (o.ok) sent++; else failed.push({ client_id, error: o.error }); }
    res.json({ sent, failed });
  }));


  // ---- Kontrol admin Belum Terkirim: semua input APK all FT yang belum masuk SS6 ----
  // Sumber: antrean review MENUNGGU (ditahan admin) + refuel_mirror BELUM TERKIRIM/
  // TERTAHAN/DITOLAK SERVER/EDIT ADMIN. Yang masih murni di antrean lokal HP dan belum
  // pernah sampai server tidak terlihat di sini (tidak ada datanya di server).
  const BELUM_MIRROR = ["BELUM TERKIRIM", "TERTAHAN", "DITOLAK SERVER", "EDIT ADMIN"];
  async function belumRows(db) {
    const rev = (await db.query(
      `SELECT client_id, ft, cn, lokasi, hm, volume, nrp, waktu_isi, status, record, created_at, tanggal, shift, sheet_sent, sheet_error
         FROM bbm_review WHERE status='MENUNGGU' ORDER BY waktu_isi NULLS LAST, created_at`)).rows;
    const mir = (await db.query(
      `SELECT m.client_id, m.ft, m.cn, m.lokasi, m.hm, m.volume, m.nrp, m.waktu_isi, m.status, u.nama
         FROM refuel_mirror m LEFT JOIN users u ON u.nrp = m.nrp
        WHERE upper(coalesce(m.status,'')) = ANY($1)
          AND NOT EXISTS (SELECT 1 FROM bbm_review r WHERE r.client_id=m.client_id AND r.status IN ('MENUNGGU','DIBATALKAN'))
        ORDER BY m.waktu_isi NULLS LAST`, [BELUM_MIRROR])).rows;
    // keterangan dari HP: rekaman refuel terbaru per id di sync_events (baca saja; dibatasi 30 hari lewat index diterima)
    const recApk = {};
    if (mir.length) {
      const evs = (await db.query(
        `SELECT payload->'record' AS rec FROM sync_events
          WHERE diterima > now() - interval '30 days' AND payload->'record'->>'id' = ANY($1)
          ORDER BY diterima DESC`, [mir.map((m) => String(m.client_id))]).catch(() => ({ rows: [] }))).rows;
      for (const e of evs) { const id = e.rec && str(e.rec.id); if (id && !recApk[id]) recApk[id] = e.rec; }
    }
    const rows = [
      ...rev.map((r) => ({ client_id: r.client_id, sumber: "Ditahan admin", status: r.status, ft: r.ft, cn: r.cn,
        lokasi: r.lokasi, hm: r.hm, volume: r.volume, nrp: r.nrp, nama: str(r.record && r.record.nama) || null, waktu_isi: r.waktu_isi,
        tanggal: r.tanggal, shift: r.shift, edit_admin: !!(r.record && r.record._edit_admin),
        alasan: r.sheet_error ? "Belum sampai sheet INPUT TAHAN: " + r.sheet_error
          : r.sheet_sent ? "Ditahan admin, sudah di sheet INPUT TAHAN, menunggu sinkronisasi"
          : "Ditahan admin, menunggu dikirim ke sheet INPUT TAHAN" })),
      ...mir.map((r) => ({ client_id: r.client_id, sumber: "APK", status: r.status, ft: r.ft, cn: r.cn,
        lokasi: r.lokasi, hm: r.hm, volume: r.volume, nrp: r.nrp, nama: r.nama || null, waktu_isi: r.waktu_isi,
        tanggal: null, shift: null, edit_admin: String(r.status || "").toUpperCase() === "EDIT ADMIN",
        alasan: alasanApk(r.status, recApk[String(r.client_id)]) })),
    ];
    const perFt = {};
    for (const r of rows) { const k = str(r.ft) || "-"; perFt[k] = perFt[k] || { ft: k, jumlah: 0, liter: 0 };
      perFt[k].jumlah++; perFt[k].liter += Number(r.volume) || 0; }
    return { rows, rekap_ft: Object.values(perFt).sort((a, b) => String(a.ft).localeCompare(String(b.ft), "id", { numeric: true })),
      total: rows.length, liter: rows.reduce((a, r) => a + (Number(r.volume) || 0), 0) };
  }
  r.get("/bbm/belum", ...admin, wrap(async (_req, res) => { res.json(await belumRows(pool)); }));

  function belumInput(b) {
    const cn = str(b.cn), ft = str(b.ft), lokasi = str(b.lokasi) || null;
    const volume = num(b.volume), hm = b.hm === "" || b.hm == null ? null : num(b.hm);
    if (!cn) throw new Bad("Unit wajib diisi.");
    if (!ft) throw new Bad("FT wajib diisi.");
    if (volume === null || volume <= 0 || volume > 100000) throw new Bad("Volume harus lebih dari 0 liter.");
    if (hm !== null && hm < 0) throw new Bad("HM tidak boleh minus.");
    return { cn, ft, lokasi, volume, hm };
  }
  async function belumLock(client, id) {
    const rev = (await client.query("SELECT * FROM bbm_review WHERE client_id=$1 FOR UPDATE", [id])).rows[0] || null;
    const mir = (await client.query("SELECT * FROM refuel_mirror WHERE client_id=$1 FOR UPDATE", [id])).rows[0] || null;
    return { rev, mir };
  }
  function belumAktif(rev, mir) {
    return (rev && rev.status === "MENUNGGU") ||
      (mir && BELUM_MIRROR.includes(String(mir.status || "").toUpperCase()));
  }
  async function belumAudit(client, req, aksi, id, data) {
    try { await client.query("INSERT INTO audit_log (user_id, aksi, tabel, record_id, data) VALUES ($1,$2,'belum_terkirim',$3,$4)",
      [req.user && req.user.id, aksi, id, data]); } catch { /* audit tidak menggagalkan aksi */ }
  }

  r.post("/bbm/belum/edit", ...admin, wrap(async (req, res) => {
    const b = req.body || {}, id = str(b.client_id);
    if (!id) return bad(res, "client_id wajib.");
    const v = belumInput(b);
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const { rev, mir } = await belumLock(client, id);
      if (!rev && !mir) { await client.query("ROLLBACK"); return bad(res, "Data belum terkirim tidak ditemukan.", 404); }
      if (!belumAktif(rev, mir)) { await client.query("ROLLBACK"); return bad(res, "Data sudah terkirim atau sudah dihapus, tidak bisa diedit.", 409); }
      if (rev && rev.status === "MENUNGGU") {
        const rec = { ...(rev.record || {}), cn: v.cn, ft: v.ft, lokasi: v.lokasi, hm: v.hm, volume: v.volume, _edit_admin: true };
        await client.query("UPDATE bbm_review SET cn=$2, ft=$3, lokasi=$4, hm=$5, volume=$6, record=$7, sheet_sent=false, sheet_error=NULL WHERE client_id=$1",
          [id, v.cn, v.ft, v.lokasi, v.hm, v.volume, rec]);
      }
      if (mir && BELUM_MIRROR.includes(String(mir.status || "").toUpperCase())) {
        await client.query("UPDATE refuel_mirror SET cn=$2, ft=$3, lokasi=$4, hm=$5, volume=$6, status='EDIT ADMIN' WHERE client_id=$1",
          [id, v.cn, v.ft, v.lokasi, v.hm, v.volume]);
        await client.query("UPDATE ss6_transactions SET unit_raw=$2, gas_station=$3, lokasi=$4, hm=$5, volume=$6 WHERE transaction_id=$1",
          ["APK-" + id, v.cn, v.ft, v.lokasi, v.hm, v.volume]);
      }
      await belumAudit(client, req, "UBAH", id, v);
      await client.query("COMMIT");
      if (rev && rev.status === "MENUNGGU") forwardToSheet(pool, id).catch(() => {});   // sheet INPUT TAHAN ikut nilai baru
      res.json({ ok: true, client_id: id, ...v });
    } catch (e) { await client.query("ROLLBACK").catch(() => {}); throw e; } finally { client.release(); }
  }));

  // Hapus hanya dengan konfirmasi eksplisit dari web; baris jadi tombstone
  // (DIBATALKAN / DIHAPUS ADMIN) supaya kiriman ulang HP tidak menghidupkan lagi.
  async function belumHapusSatu(req, id) {
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const { rev, mir } = await belumLock(client, id);
      if (!rev && !mir) { await client.query("ROLLBACK"); return { client_id: id, ok: false, status: "Ditolak", alasan: "Data belum terkirim tidak ditemukan." }; }
      if (!belumAktif(rev, mir)) { await client.query("ROLLBACK"); return { client_id: id, ok: false, status: "Sudah Ada", alasan: "Data sudah terkirim atau sudah dihapus." }; }
      if (rev && rev.status === "MENUNGGU")
        await client.query("UPDATE bbm_review SET status='DIBATALKAN', decided_at=now() WHERE client_id=$1", [id]);
      if (mir) {
        await client.query("UPDATE refuel_mirror SET status='DIHAPUS ADMIN', volume=0 WHERE client_id=$1", [id]);
      } else if (rev) {
        await client.query(`INSERT INTO refuel_mirror (client_id, waktu_isi, nrp, ft, cn, lokasi, hm, volume, status)
          VALUES ($1,$2,$3,$4,$5,$6,$7,0,'DIHAPUS ADMIN') ON CONFLICT (client_id) DO UPDATE SET status='DIHAPUS ADMIN', volume=0`,
          [id, rev.waktu_isi, rev.nrp, rev.ft, rev.cn, rev.lokasi, rev.hm]);
      }
      await client.query("UPDATE ss6_transactions SET volume=0 WHERE transaction_id=$1", ["APK-" + id]);
      await belumAudit(client, req, "HAPUS", id, { cn: (rev || mir).cn, ft: (rev || mir).ft, volume: (rev || mir).volume });
      await client.query("COMMIT");
      return { client_id: id, ok: true, status: "DIHAPUS ADMIN", alasan: "Dihapus admin; HP menerima tanda hapus saat cek server berikutnya." };
    } catch (e) { await client.query("ROLLBACK").catch(() => {}); throw e; } finally { client.release(); }
  }
  r.post("/bbm/belum/hapus", ...admin, wrap(async (req, res) => {
    const b = req.body || {}, id = str(b.client_id);
    if (!id) return bad(res, "client_id wajib.");
    if (b.confirm !== true) return bad(res, "Hapus wajib konfirmasi dulu.");
    const o = await belumHapusSatu(req, id);
    if (!o.ok) return bad(res, o.alasan, o.status === "Sudah Ada" ? 409 : 404);
    res.json({ ok: true, client_id: id, status: "DIHAPUS ADMIN" });
  }));
  // Hapus Terpilih: hanya id yang dicentang admin; yang tidak dipilih tetap tertahan.
  r.post("/bbm/belum/hapus-banyak", ...admin, wrap(async (req, res) => {
    const b = req.body || {};
    const ids = [...new Set((Array.isArray(b.client_ids) ? b.client_ids : []).map(str).filter(Boolean))].slice(0, 200);
    if (!ids.length) return bad(res, "Pilih data dulu.");
    if (b.confirm !== true) return bad(res, "Hapus wajib konfirmasi dulu.");
    const hasil = [];
    for (const id of ids) hasil.push(await belumHapusSatu(req, id));
    res.json({ ok: true, hasil, terhapus: hasil.filter((h) => h.ok).length });
  }));

  // ---- Sinkronisasi Sekarang / Sinkronisasi Terpilih ----
  // Ditahan admin: pastikan baris ada di sheet INPUT TAHAN, lalu minta Apps Script
  // (action reviewSend, v22) mencentang + mengirimnya ke SS6 dengan cek duplikat,
  // unit/FT/lokasi, dan lock 5 jam yang sama seperti menu sheet. Script lama (<v22)
  // tidak bisa dipicu dari web: data tetap Tertahan di INPUT TAHAN, alasan jujur.
  // APK mirror: server tidak bisa memaksa HP; hasil Tertahan + edit/hapus admin
  // tercatat untuk diterapkan HP saat cek server (adminUpdates). Kunci per data
  // mencegah klik dobel / dua admin mengirim data yang sama bersamaan.
  const sinkronKunci = new Set();
  async function scriptReviewSend(ids) {
    const ctl = new AbortController(); const to = setTimeout(() => ctl.abort(), 120000);
    try {
      const res = await fetch(SCRIPT_URL(), { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ key: SCRIPT_KEY(), action: "reviewSend", ids }), signal: ctl.signal });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(`Script sheet menjawab HTTP ${res.status}`);
      return body;
    } finally { clearTimeout(to); }
  }
  function belumCekKirim(rev, mir) {
    const r = rev || mir, masalah = [];
    if (!str(r.cn)) masalah.push("unit kosong");
    if (!str(r.ft)) masalah.push("FT kosong");
    if (!(Number(r.volume) > 0)) masalah.push("volume tidak valid");
    if (rev && !rev.tanggal) masalah.push("tanggal tidak terbaca");
    if (rev && rev.shift !== 1 && rev.shift !== 2) masalah.push("shift tidak terbaca");
    return masalah;
  }
  async function belumSinkronSatu(req, id) {
    if (sinkronKunci.has(id)) return { client_id: id, ok: false, status: "Mengirim", alasan: "Data ini sedang dikirim, tunggu hasilnya." };
    sinkronKunci.add(id);
    try {
      const client = await pool.connect();
      let rev, mir;
      try {
        await client.query("BEGIN");
        ({ rev, mir } = await belumLock(client, id));
        await client.query("COMMIT");
      } catch (e) { await client.query("ROLLBACK").catch(() => {}); throw e; } finally { client.release(); }
      if (!rev && !mir) return { client_id: id, ok: false, status: "Ditolak", alasan: "Data belum terkirim tidak ditemukan." };
      if (!belumAktif(rev, mir)) return { client_id: id, ok: true, status: "Sudah Ada", alasan: "Data sudah terkirim atau sudah dihapus, tidak dikirim lagi." };
      const masalah = belumCekKirim(rev, mir);
      if (masalah.length) return { client_id: id, ok: false, status: "Ditolak", alasan: "Periksa dulu: " + masalah.join(", ") + "." };
      if (!rev || rev.status !== "MENUNGGU") {
        await belumAudit(pool, req, "SINKRON", id, { sumber: "APK" }).catch(() => {});
        return { client_id: id, ok: false, status: "Tertahan",
          alasan: "Data APK: server tidak bisa memaksa HP. Edit/hapus admin sudah tercatat dan diterapkan HP saat cek server; sinkron ke SS6 tetap dari HP." };
      }
      // duplikat yang sudah terinput di SS6 (mirror TERINPUT id lain, unit+FT+volume sama, hari sama)
      const dup = (await pool.query(
        `SELECT client_id FROM refuel_mirror WHERE client_id<>$1 AND upper(coalesce(status,''))='TERINPUT'
           AND upper(coalesce(cn,''))=upper($2) AND upper(coalesce(ft,''))=upper($3)
           AND abs(coalesce(volume,0)-$4)<0.01 AND waktu_isi::date = coalesce($5::date, waktu_isi::date) LIMIT 1`,
        [id, rev.cn, rev.ft, Number(rev.volume), rev.tanggal])).rows[0];
      if (dup) return { client_id: id, ok: true, status: "Sudah Ada", alasan: "Sudah ada data terinput unit/FT/volume sama hari itu, tidak dikirim lagi." };
      const fwd = await forwardToSheet(pool, id);
      if (!fwd.ok) return { client_id: id, ok: false, status: "Tertahan", alasan: "Belum sampai sheet INPUT TAHAN: " + (fwd.error || "gagal") };
      let body;
      try { body = await scriptReviewSend([id]); }
      catch (e) { return { client_id: id, ok: false, status: "Tertahan", alasan: "Sudah di sheet INPUT TAHAN, script belum menjawab: " + String(e.message || e).slice(0, 200) }; }
      if (Number(body.version || 0) < REVIEW_SEND_SCRIPT_VERSION)
        return { client_id: id, ok: false, status: "Tertahan",
          alasan: `Sudah di sheet INPUT TAHAN. Script sheet masih versi ${body.version || "?"}; perbarui ke versi ${REVIEW_SEND_SCRIPT_VERSION} agar tombol Sinkronisasi bisa mengirim ke SS6, atau kirim dari menu FUEL di sheet.` };
      const h = (Array.isArray(body.hasil) ? body.hasil : []).find((x) => String(x.client_id) === id);
      if (!h) return { client_id: id, ok: false, status: "Tertahan", alasan: "Script tidak memberi hasil untuk data ini; cek sheet INPUT TAHAN." };
      await belumAudit(pool, req, "SINKRON", id, { status: h.status, pesan: h.pesan || null }).catch(() => {});
      const st = String(h.status || "").toUpperCase();
      if (st === "TERKIRIM") return { client_id: id, ok: true, status: "Terkirim", alasan: h.pesan || "Terkirim ke SS6." };
      if (st === "SUDAH ADA") return { client_id: id, ok: true, status: "Sudah Ada", alasan: h.pesan || "Sudah ada di SS6, tidak dikirim lagi." };
      if (st === "DITOLAK SERVER") return { client_id: id, ok: false, status: "Ditolak", alasan: h.pesan || "Ditolak server SS6." };
      return { client_id: id, ok: false, status: "Tertahan", alasan: h.pesan || ("Status sheet: " + st) };
    } finally { sinkronKunci.delete(id); }
  }
  r.post("/bbm/belum/sinkron", ...admin, wrap(async (req, res) => {
    const b = req.body || {};
    const ids = [...new Set((Array.isArray(b.client_ids) ? b.client_ids : [b.client_id]).map(str).filter(Boolean))].slice(0, 200);
    if (!ids.length) return bad(res, "Pilih data dulu.");
    if (b.confirm !== true) return bad(res, "Sinkronisasi wajib konfirmasi dulu.");
    const hasil = [];
    for (const id of ids) hasil.push(await belumSinkronSatu(req, id));
    res.json({ ok: true, hasil,
      terkirim: hasil.filter((h) => h.status === "Terkirim").length,
      sudah_ada: hasil.filter((h) => h.status === "Sudah Ada").length,
      tertahan: hasil.filter((h) => h.status === "Tertahan" || h.status === "Mengirim").length,
      ditolak: hasil.filter((h) => h.status === "Ditolak").length });
  }));

  // Called by the Apps Script (not by a logged-in user): a reviewed row was sent to SS6
  // (TERKIRIM) or rejected by SS6 (DITOLAK). Auth is REVIEW_KEY from the server .env, stored
  // in the script's Script Properties. TERKIRIM also writes the refuel_mirror row.
  r.post("/bbm/done", wrap(async (req, res) => {
    const b = req.body || {};
    if (!process.env.REVIEW_KEY) return bad(res, "REVIEW_KEY belum diatur di server.", 503);
    if (!keyEq(b.key, process.env.REVIEW_KEY)) return bad(res, "Kunci review salah.", 403);
    const clientId = str(b.client_id); if (!clientId) return bad(res, "client_id wajib.");
    const status = String(b.status || "").toUpperCase();
    if (status !== "TERKIRIM" && status !== "DITOLAK") return bad(res, "status harus TERKIRIM atau DITOLAK.");
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const row = (await client.query("SELECT * FROM bbm_review WHERE client_id=$1 FOR UPDATE", [clientId])).rows[0];
      if (!row) { await client.query("ROLLBACK"); return bad(res, "Antrean review tidak ditemukan.", 404); }
      if (row.status === "DIBATALKAN") { await client.query("ROLLBACK"); return bad(res, "Antrean sudah dihapus admin, tidak dimasukkan lagi.", 409); }
      await client.query("UPDATE bbm_review SET status=$2, decided_at=now() WHERE client_id=$1", [clientId, status]);
      if (status === "TERKIRIM") {
        const rec = row.record || {};
        await client.query(`INSERT INTO refuel_mirror (client_id, waktu_isi, nrp, ft, cn, lokasi, hm, volume, status, cara_kirim, lat, lon)
          VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'TERINPUT',$9,$10,$11)
          ON CONFLICT (client_id) DO UPDATE SET status='TERINPUT', volume=EXCLUDED.volume, hm=EXCLUDED.hm`,
          [clientId, row.waktu_isi, row.nrp, row.ft, row.cn, row.lokasi, row.hm, row.volume,
           str(rec.cara) || null, num(rec.lat), num(rec.lon)]);
        if (row.cn && row.ft && row.tanggal) await client.query(
          `INSERT INTO ss6_transactions (transaction_id, unit_raw, tanggal, shift, jam, volume, hm, gas_station, lokasi, fuelman, input_by, dibuat_pada)
           VALUES ($1,$2,$3,$4,$5::time,$6,$7,$8,$9,$10,$11,now())
           ON CONFLICT (transaction_id) DO UPDATE SET volume=CASE WHEN ss6_transactions.batch_id IS NOT NULL THEN 0 ELSE EXCLUDED.volume END, hm=EXCLUDED.hm, gas_station=EXCLUDED.gas_station`,
          ["APK-" + clientId, row.cn, row.tanggal, row.shift,
           row.waktu_isi ? new Date(row.waktu_isi).toISOString().slice(11,19) : null,
           row.volume, row.hm, row.ft, row.lokasi, str(rec.nama) || null, row.nrp]);
      }
      await client.query("COMMIT");
      res.json({ ok: true, client_id: clientId, status });
    } catch (e) { await client.query("ROLLBACK"); throw e; } finally { client.release(); }
  }));
  return r;
}
