// BBM review queue: when APP_CFG.tahanBBM is on, /sync refuel-family events are held here
// for admin review in the Google Sheet (tab INPUT TAHAN) instead of refuel_mirror.
// The field app is told the event was received (it stops retrying); the truth lives in the
// sheet queue. Approve happens in the sheet (FUEL menu -> SS6 API); the Apps Script POSTs
// back to /api/review/bbm/done with REVIEW_KEY, which marks the row TERKIRIM/DITOLAK here
// and, for TERKIRIM, writes the refuel_mirror row.
import { Router } from "express";
import crypto from "node:crypto";
import { Bad } from "./util.js";
import { shiftOf, parseWaktu, appCfg } from "./appcfg.js";
import { portalKirim } from "./portal.js";
import { tarikPortal, statusTarik } from "./portal_sync.js";
import { refuelBelumDiPortal } from "./report_routes.js";
import { sudahDihapusAdmin } from "./tombstone.js";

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
  // Tombstone bisa hanya ada di refuel_mirror (data tertahan 5 jam tidak selalu punya bbm_review);
  // tanpa cek ini, event refuel ulang membuat antrean review MENUNGGU baru.
  if (type !== "hapus") {
    const mir = (await client.query("SELECT status FROM refuel_mirror WHERE client_id=$1", [id])).rows[0];
    if ((existing && existing.status === "DIBATALKAN") || (mir && String(mir.status || "").toUpperCase() === "DIHAPUS ADMIN"))
      return { queued: true, forward: false, note: "Input BBM sudah dihapus admin — tidak dimasukkan lagi" };
    if (tanggal && await sudahDihapusAdmin(client, { cn: str(rec.cn), ft: str(rec.ft), volume: rec.volume, tanggal }))
      return { queued: true, forward: false, note: "Sama dengan data yang sudah dihapus admin — tidak dimasukkan lagi" };
  }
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
  // Audit hapus adalah tombstone permanen walau baris mirror/review sudah tidak ada.
  const aud = (await pool.query("SELECT DISTINCT record_id AS client_id FROM audit_log WHERE tabel=$2 AND aksi=$3 AND record_id = ANY($1)", [want, "belum_terkirim", "HAPUS"])).rows;
  for (const a of aud) out[a.client_id] = { aksi: "hapus", edit_admin: true, alasan: "Dihapus admin di web Belum Terkirim" };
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
    const rows = (await pool.query("SELECT client_id FROM bbm_review WHERE status='MENUNGGU' AND NOT sheet_sent AND client_id NOT LIKE 'SRN-%' ORDER BY created_at")).rows;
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
    // Hanya input hari ini (WITA). Besok daftar kosong untuk hari lama, dan baris yang sudah TERINPUT
    // atau dihapus (di mirror) tidak muncul lagi walau antreannya masih MENUNGGU.
    const HARI_INI = `((now() AT TIME ZONE 'Asia/Makassar')::date)`;
    const rev = (await db.query(
      `SELECT r.client_id, r.ft, r.cn, r.lokasi, r.hm, r.volume, r.nrp, r.waktu_isi, r.status, r.record, r.created_at, r.tanggal, r.shift, r.sheet_sent, r.sheet_error
         FROM bbm_review r
        WHERE r.status='MENUNGGU' AND r.client_id NOT LIKE 'SRN-%'   -- pengisian sarana punya tab sendiri (sarana.js)
          AND (coalesce(r.waktu_isi, r.created_at) AT TIME ZONE 'Asia/Makassar')::date = ${HARI_INI}
          AND NOT EXISTS (SELECT 1 FROM refuel_mirror x WHERE x.client_id=r.client_id
                AND upper(coalesce(x.status,'')) IN ('TERINPUT','DIHAPUS ADMIN','DIHAPUS DI HP'))
        ORDER BY r.waktu_isi NULLS LAST, r.created_at`)).rows;
    // Input yang di aplikasi sudah TERINPUT tetapi tidak ada di portal (hari ini, setelah data portal ditarik).
    const hilang = new Set(await refuelBelumDiPortal(db, 1));
    const mir = (await db.query(
      `SELECT m.client_id, m.ft, m.cn, m.lokasi, m.hm, m.volume, m.nrp, m.waktu_isi, m.status, u.nama
         FROM refuel_mirror m LEFT JOIN users u ON u.nrp = m.nrp
        WHERE (upper(coalesce(m.status,'')) = ANY($1) OR m.client_id = ANY($2::text[]))
          AND (m.waktu_isi AT TIME ZONE 'Asia/Makassar')::date = ${HARI_INI}
          AND NOT EXISTS (SELECT 1 FROM bbm_review r WHERE r.client_id=m.client_id AND r.status IN ('MENUNGGU','DIBATALKAN'))
        ORDER BY m.waktu_isi NULLS LAST`, [BELUM_MIRROR, [...hilang]])).rows;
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
      ...mir.map((r) => ({ client_id: r.client_id, sumber: "APK", status: hilang.has(String(r.client_id)) ? "TIDAK ADA DI PORTAL" : r.status, ft: r.ft, cn: r.cn,
        lokasi: r.lokasi, hm: r.hm, volume: r.volume, nrp: r.nrp, nama: r.nama || null, waktu_isi: r.waktu_isi,
        tanggal: null, shift: null, edit_admin: String(r.status || "").toUpperCase() === "EDIT ADMIN",
        alasan: hilang.has(String(r.client_id)) ? "Terinput di APK tapi tidak ada di portal · klik Portal"
          : alasanApk(r.status, recApk[String(r.client_id)]) })),
    ];
    // Input sebelumnya unit yang sama (FT, liter, jam): dari refuel_mirror dan upload SS6, 24 jam ke belakang.
    const cari = rows.filter((r) => r.cn && r.waktu_isi);
    if (cari.length) {
      const prev = (await db.query(
        `WITH t AS (SELECT * FROM unnest($1::text[], $2::text[], $3::timestamptz[]) AS x(id, cn, waktu)),
          m AS (SELECT t.id, p.ft, p.volume::float volume, p.waktu_isi AS waktu, 'APK'::text sumber
                  FROM t CROSS JOIN LATERAL (SELECT ft, volume, waktu_isi FROM refuel_mirror p
                    WHERE p.client_id<>t.id AND regexp_replace(upper(coalesce(p.cn,'')),'[^A-Z0-9]','','g')=regexp_replace(upper(t.cn),'[^A-Z0-9]','','g')
                      AND p.waktu_isi < t.waktu AND p.waktu_isi > t.waktu - interval '24 hours'
                      AND upper(coalesce(p.status,'')) NOT IN ('DIHAPUS DI HP','DIHAPUS ADMIN') AND coalesce(p.volume,0)<>0
                    ORDER BY p.waktu_isi DESC LIMIT 1) p),
          s AS (SELECT t.id, p.ft, p.volume::float volume, p.waktu, 'SS6'::text sumber
                  FROM t CROSS JOIN LATERAL (SELECT gas_station AS ft, volume, ((tanggal + coalesce(jam,'00:00'::time)) AT TIME ZONE 'Asia/Makassar') AS waktu FROM ss6_transactions p
                    WHERE p.tanggal BETWEEN (t.waktu AT TIME ZONE 'Asia/Makassar')::date - 1 AND (t.waktu AT TIME ZONE 'Asia/Makassar')::date
                      AND regexp_replace(upper(p.unit_raw),'[^A-Z0-9]','','g')=regexp_replace(upper(t.cn),'[^A-Z0-9]','','g')
                      AND ((p.tanggal + coalesce(p.jam,'00:00'::time)) AT TIME ZONE 'Asia/Makassar') < t.waktu
                      AND ((p.tanggal + coalesce(p.jam,'00:00'::time)) AT TIME ZONE 'Asia/Makassar') > t.waktu - interval '24 hours'
                      AND coalesce(p.volume,0)<>0 AND p.transaction_id NOT LIKE 'APK-%'
                    ORDER BY p.tanggal DESC, p.jam DESC LIMIT 1) p)
         SELECT DISTINCT ON (id) id, u.ft, u.volume, to_char(u.waktu AT TIME ZONE 'Asia/Makassar','YYYY-MM-DD HH24:MI') waktu_txt,
                (extract(epoch FROM (t2.waktu - u.waktu))/60)::int AS selisih_menit, u.sumber
           FROM (SELECT * FROM m UNION ALL SELECT * FROM s) u JOIN t t2 USING (id)
          ORDER BY id, u.waktu DESC`,
        [cari.map((r) => String(r.client_id)), cari.map((r) => String(r.cn)), cari.map((r) => r.waktu_isi)]).catch((e) => { console.error('belum sebelumnya', e.message); return { rows: [] }; })).rows;
      const byId = new Map(prev.map((p) => [p.id, p]));
      for (const r of rows) {
        const p = byId.get(String(r.client_id));
        if (p) r.sebelumnya = { ft: p.ft, volume: p.volume, waktu: p.waktu_txt, selisih_menit: p.selisih_menit, sumber: p.sumber };
      }
    }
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
      let alasanSarana = null;
      if (id.startsWith("SRN-")) {
        const log = (await client.query("SELECT rek::float rek FROM sarana_log WHERE client_id=$1 FOR UPDATE", [id])).rows[0];
        if (!log) { await client.query("ROLLBACK"); return bad(res, "Data pengisian sarana tidak ditemukan.", 404); }
        alasanSarana = str(b.alasan) || null;
        if (v.hm === null || !Number.isInteger(v.hm)) { await client.query("ROLLBACK"); return bad(res, "KM harus angka bulat."); }
        if (v.volume > 1000) { await client.query("ROLLBACK"); return bad(res, "Actual pengisian harus 1 sampai 1.000 liter."); }
        const ftAktif = (await client.query("SELECT kode FROM storages WHERE aktif AND jenis IN ('FT','FS10') AND upper(kode)=upper($1)", [v.ft])).rows[0];
        if (!ftAktif) { await client.query("ROLLBACK"); return bad(res, "Pilih diisi dari FS10 atau FT yang aktif."); }
        v.ft = ftAktif.kode;
        if (log.rek !== null && v.volume > log.rek && !alasanSarana) { await client.query("ROLLBACK"); return bad(res, "Isi alasan, karena lebih dari rekomendasi."); }
      }
      if (rev && rev.status === "MENUNGGU") {
        const rec = { ...(rev.record || {}), cn: v.cn, ft: v.ft, lokasi: v.lokasi, hm: v.hm, volume: v.volume, _edit_admin: true,
          ...(id.startsWith("SRN-") ? { sarana: { ...((rev.record || {}).sarana || {}), alasan: alasanSarana } } : {}) };
        await client.query("UPDATE bbm_review SET cn=$2, ft=$3, lokasi=$4, hm=$5, volume=$6, record=$7, sheet_sent=false, sheet_error=NULL WHERE client_id=$1",
          [id, v.cn, v.ft, v.lokasi, v.hm, v.volume, rec]);
      }
      if (mir && BELUM_MIRROR.includes(String(mir.status || "").toUpperCase())) {
        await client.query("UPDATE refuel_mirror SET cn=$2, ft=$3, lokasi=$4, hm=$5, volume=$6, status='EDIT ADMIN' WHERE client_id=$1",
          [id, v.cn, v.ft, v.lokasi, v.hm, v.volume]);
        await client.query("UPDATE ss6_transactions SET unit_raw=$2, gas_station=$3, lokasi=$4, hm=$5, volume=$6 WHERE transaction_id=$1",
          ["APK-" + id, v.cn, v.ft, v.lokasi, v.hm, v.volume]);
      }
      if (id.startsWith("SRN-")) await client.query("UPDATE sarana_log SET alasan=$2, ft=$3 WHERE client_id=$1", [id, alasanSarana, v.ft]);
      await belumAudit(client, req, "UBAH", id, id.startsWith("SRN-") ? { ...v, alasan: alasanSarana } : v);
      await client.query("COMMIT");
      if (rev && rev.status === "MENUNGGU" && !(id.startsWith("SRN-") && !rev.sheet_sent)) forwardToSheet(pool, id).catch(() => {});   // sheet INPUT TAHAN ikut nilai baru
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
      // Baris yang sudah TERINPUT di APK tapi tidak ada di portal tampil di Belum Terkirim (TIDAK ADA DI PORTAL);
      // jika admin menghapusnya, langsung dihapus juga, tidak ditolak "Sudah Ada".
      const terinputBelumPortal = !belumAktif(rev, mir) && !rev && mir && String(mir.status || "").toUpperCase() === "TERINPUT"
        && (await refuelBelumDiPortal(client, 1)).includes(id);
      if (!belumAktif(rev, mir) && !terinputBelumPortal) { await client.query("ROLLBACK"); return { client_id: id, ok: false, status: "Sudah Ada", alasan: "Data sudah terkirim atau sudah dihapus." }; }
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

  // ---- Input Portal: kirim LANGSUNG ke portal ppa-bib.net (tanpa Apps Script) ----
  // Jalur PORTAL seperti sheet INPUT PORTAL: tanggal + shift dari data asli, TANPA NRP/HM (form portal
  // tidak punya), TIDAK kena lock 5 jam. Bila portal menjawab TERKIRIM atau SUDAH ADA, data langsung
  // ditandai terinput di Fuel Center: antrean ditahan admin jadi TERKIRIM, mirror jadi TERINPUT
  // (HP diberi tahu lewat adminUpdates, jadi tidak terkirim dobel). Gagal/Periksa: data tidak berubah.
  async function tandaiTerinputPortal(client, id, d, rec) {
    await client.query(`INSERT INTO refuel_mirror (client_id, waktu_isi, nrp, ft, cn, lokasi, hm, volume, status, cara_kirim, lat, lon)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'TERINPUT','PORTAL',$9,$10)
      ON CONFLICT (client_id) DO UPDATE SET status='TERINPUT', cara_kirim='PORTAL', volume=EXCLUDED.volume, hm=EXCLUDED.hm`,
      [id, d.waktu_isi, d.nrp, d.ft, d.cn, d.lokasi, d.hm, d.volume, num(rec.lat), num(rec.lon)]);
    if (d.cn && d.ft && d.tanggal) await client.query(
      `INSERT INTO ss6_transactions (transaction_id, unit_raw, tanggal, shift, jam, volume, hm, gas_station, lokasi, fuelman, input_by, dibuat_pada)
       VALUES ($1,$2,$3,$4,$5::time,$6,$7,$8,$9,$10,$11,now())
       ON CONFLICT (transaction_id) DO UPDATE SET volume=CASE WHEN ss6_transactions.batch_id IS NOT NULL THEN 0 ELSE EXCLUDED.volume END, hm=EXCLUDED.hm, gas_station=EXCLUDED.gas_station`,
      ["APK-" + id, d.cn, d.tanggal, d.shift, d.jam, d.volume, d.hm, d.ft, d.lokasi, str(rec.nama) || null, d.nrp]);
  }
  async function belumPortalSatu(req, id, cfg, hilang) {
    if (sinkronKunci.has(id)) return { client_id: id, ok: false, status: "Mengirim", alasan: "Data ini sedang dikirim, tunggu hasilnya." };
    sinkronKunci.add(id);
    try {
      const client = await pool.connect();
      let rev, mir;
      try { await client.query("BEGIN"); ({ rev, mir } = await belumLock(client, id)); await client.query("COMMIT"); }
      catch (e) { await client.query("ROLLBACK").catch(() => {}); throw e; } finally { client.release(); }
      if (!rev && !mir) return { client_id: id, ok: false, status: "Ditolak", alasan: "Data belum terkirim tidak ditemukan." };
      if (!belumAktif(rev, mir) && !(hilang && hilang.has(id) && mir && !rev)) return { client_id: id, ok: true, status: "Sudah Ada", alasan: "Data sudah terkirim atau sudah dihapus, tidak dikirim lagi." };
      if (rev && rev.status !== "MENUNGGU") return { client_id: id, ok: false, status: "Ditolak", alasan: "Antrean data ini sudah ditutup (dihapus admin), tidak dikirim." };
      const src = rev || mir;
      let tanggal = rev ? rev.tanggal : null, shift = rev ? rev.shift : null, jam = null;
      try {
        const s = shiftOf(new Date(src.waktu_isi).toISOString(), cfg);
        if (!rev) { tanggal = s.tanggal; shift = s.shift; }
        jam = s.ts.slice(11, 19);
      } catch { /* waktu tidak terbaca */ }
      if (tanggal instanceof Date) tanggal = tanggal.toISOString().slice(0, 10);
      const masalah = belumCekKirim(rev, mir);
      if (!rev && !tanggal) masalah.push("waktu isi tidak terbaca");
      if (masalah.length) return { client_id: id, ok: false, status: "Ditolak", alasan: "Periksa dulu: " + masalah.join(", ") + "." };
      const h = await portalKirim({ unit: src.cn, ft: src.ft, lokasi: src.lokasi, tanggal, shift, volume: Number(src.volume) });
      await belumAudit(pool, req, "INPUT_PORTAL", id, { status: h.status, pesan: h.pesan || null, dari: rev ? "Ditahan admin" : "APK" }).catch(() => {});
      if (h.status === "TERKIRIM" || h.status === "SUDAH ADA") {
        const c2 = await pool.connect();
        try {
          await c2.query("BEGIN");
          const cur = await belumLock(c2, id);
          const rec = (cur.rev && cur.rev.record) || {};
          if (cur.rev && cur.rev.status === "MENUNGGU") await c2.query("UPDATE bbm_review SET status='TERKIRIM', decided_at=now() WHERE client_id=$1", [id]);
          await tandaiTerinputPortal(c2, id, { waktu_isi: src.waktu_isi, nrp: src.nrp, ft: src.ft, cn: src.cn, lokasi: src.lokasi, hm: src.hm,
            volume: src.volume, tanggal, shift, jam }, { ...rec, nama: rec.nama || (cur.mir && cur.mir.nama) });
          await c2.query("COMMIT");
        } catch (e) {
          await c2.query("ROLLBACK").catch(() => {});
          return { client_id: id, ok: false, status: "Tertahan", alasan: "Sudah masuk portal tetapi gagal menandai di Fuel Center (" + String(e.message || e).slice(0, 120) + "). Kirim ulang aman: portal mendeteksi data sudah ada." };
        } finally { c2.release(); }
        return h.status === "TERKIRIM" ? { client_id: id, ok: true, status: "Terkirim", alasan: h.pesan } : { client_id: id, ok: true, status: "Sudah Ada", alasan: h.pesan };
      }
      if (h.status === "PERIKSA") return { client_id: id, ok: false, status: "Periksa", alasan: h.pesan };
      return { client_id: id, ok: false, status: "Tertahan", alasan: h.pesan };
    } finally { sinkronKunci.delete(id); }
  }
  r.post("/bbm/belum/portal", ...admin, wrap(async (req, res) => {
    const b = req.body || {};
    const ids = [...new Set((Array.isArray(b.client_ids) ? b.client_ids : [b.client_id]).map(str).filter(Boolean))].slice(0, 200);
    if (!ids.length) return bad(res, "Pilih data dulu.");
    if (b.confirm !== true) return bad(res, "Input Portal wajib konfirmasi dulu.");
    if (!process.env.PORTAL_NRP || !process.env.PORTAL_PASS) return bad(res, "Akun portal belum diatur di server (PORTAL_NRP / PORTAL_PASS).", 503);
    const cfg = await appCfg(pool);
    const hasil = [];
    const hilang = new Set(await refuelBelumDiPortal(pool, 3));
    for (const id of ids) hasil.push(await belumPortalSatu(req, id, cfg, hilang));
    // Setelah ada yang masuk portal, tarik ulang supaya Report Transaksi langsung memasangkannya (tidak menunggu jadwal 15 menit).
    if (hasil.some((h) => h.status === "Terkirim" || h.status === "Sudah Ada")) await tarikPortal(pool, { hari: 2, oleh: str(req.user.nama) || str(req.user.nrp) });
    res.json({ ok: true, hasil,
      terkirim: hasil.filter((h) => h.status === "Terkirim").length,
      sudah_ada: hasil.filter((h) => h.status === "Sudah Ada").length,
      tertahan: hasil.filter((h) => h.status === "Tertahan" || h.status === "Mengirim").length,
      ditolak: hasil.filter((h) => h.status === "Ditolak" || h.status === "Periksa").length });
  }));


  // ---- Input Admin di Belum Terkirim: form seperti APK (FT/unit/lokasi/HM/volume/tanggal/shift) ----
  // Fuelman = admin yang login. Kirim lewat jalur Portal resmi yang sama (cek duplikat portal),
  // HM/NRP tercatat di FuelCenter (form portal tidak punya). Gagal -> baris tetap di daftar
  // Belum Terkirim hari ini, bisa diedit/hapus/Portal lagi. Tidak ada migrasi/tabel baru.
  const normUnit = (v) => str(v).toUpperCase().replace(/[^A-Z0-9]/g, "");
  r.get("/bbm/belum/input-admin/options", ...admin, wrap(async (req, res) => {
    const ft = (await pool.query("SELECT kode FROM storages WHERE aktif AND jenis IN ('FT','FS10') ORDER BY CASE WHEN kode='FS10' THEN 0 ELSE 1 END, kode")).rows.map((x) => x.kode);
    const unit = (await pool.query("SELECT kode_standar FROM units WHERE aktif AND coalesce(kode_standar,'')<>'' ORDER BY kode_standar")).rows.map((x) => x.kode_standar);
    const lok = (await pool.query("SELECT lokasi FROM ss6_transactions WHERE tanggal > current_date - 180 AND coalesce(lokasi,'')<>'' GROUP BY lokasi ORDER BY count(*) DESC, lokasi LIMIT 60")).rows.map((x) => x.lokasi);
    if (!lok.includes("Fuel Storage")) lok.unshift("Fuel Storage");
    res.json({ ok: true, ft, unit, lokasi: lok, fuelman: str(req.user.nama) || str(req.user.nrp), nrp: str(req.user.nrp) });
  }));
  r.get("/bbm/belum/input-admin/hm", ...admin, wrap(async (req, res) => {
    const cn = str(req.query.unit); if (!cn) return bad(res, "Unit wajib diisi.");
    const k = normUnit(cn);
    const ss6 = (await pool.query(
      `SELECT hm, tanggal, shift, gas_station AS ft, volume FROM ss6_transactions
        WHERE regexp_replace(upper(unit_raw),'[^A-Z0-9]','','g')=$1 AND hm IS NOT NULL AND coalesce(volume,0)<>0
        ORDER BY tanggal DESC, jam DESC NULLS LAST LIMIT 1`, [k])).rows[0] || null;
    const mir = (await pool.query(
      `SELECT hm, waktu_isi, ft, volume FROM refuel_mirror
        WHERE regexp_replace(upper(coalesce(cn,'')),'[^A-Z0-9]','','g')=$1 AND hm IS NOT NULL
          AND upper(coalesce(status,'')) NOT IN ('DIHAPUS DI HP','DIHAPUS ADMIN') AND coalesce(volume,0)<>0
        ORDER BY waktu_isi DESC NULLS LAST LIMIT 1`, [k])).rows[0] || null;
    const tSs6 = ss6 ? new Date(String(ss6.tanggal).slice(0,10) + "T12:00:00Z").getTime() : 0;
    const tMir = mir && mir.waktu_isi ? new Date(mir.waktu_isi).getTime() : 0;
    if (mir && tMir >= tSs6) return res.json({ ok: true, hm: Number(mir.hm), sumber: "input APK terakhir", ft: mir.ft, volume: Number(mir.volume) });
    if (ss6) return res.json({ ok: true, hm: Number(ss6.hm), sumber: "data SS6 terakhir " + String(ss6.tanggal).slice(0,10) + " shift " + ss6.shift, ft: ss6.ft, volume: Number(ss6.volume) });
    res.json({ ok: true, hm: null, sumber: "belum ada HM tercatat untuk unit ini" });
  }));
  r.post("/bbm/belum/input-admin", ...admin, wrap(async (req, res) => {
    const b = req.body || {};
    const v = belumInput(b);
    if (!v.lokasi) return bad(res, "Lokasi wajib diisi.");
    const tanggal = str(b.tanggal), shift = Number(b.shift);
    const today = new Date(Date.now() + 8 * 3600e3).toISOString().slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(tanggal) || isNaN(Date.parse(tanggal))) return bad(res, "Tanggal tidak valid.");
    if (tanggal > today) return bad(res, "Tanggal tidak boleh di masa depan.");
    if (shift !== 1 && shift !== 2) return bad(res, "Shift harus 1 atau 2.");
    if (!process.env.PORTAL_NRP || !process.env.PORTAL_PASS) return bad(res, "Akun portal belum diatur di server (PORTAL_NRP / PORTAL_PASS).", 503);
    const ftOk = (await pool.query("SELECT kode FROM storages WHERE aktif AND upper(kode)=upper($1) LIMIT 1", [v.ft])).rows[0];
    if (!ftOk) return bad(res, "FT/sumber \"" + v.ft + "\" tidak ada di daftar FT aktif.");
    v.ft = ftOk.kode;
    const k = normUnit(v.cn);
    // Duplikat persis yang sudah masuk SS6: jangan kirim lagi.
    const dup = (await pool.query(
      `SELECT transaction_id FROM ss6_transactions WHERE tanggal=$1 AND shift=$2
         AND regexp_replace(upper(unit_raw),'[^A-Z0-9]','','g')=$3 AND upper(coalesce(gas_station,''))=upper($4)
         AND abs(coalesce(volume,0)-$5)<0.01 LIMIT 1`, [tanggal, shift, k, v.ft, v.volume])).rows[0];
    if (dup) return res.json({ ok: true, status: "Sudah Ada", alasan: "Sudah ada di SS6: " + dup.transaction_id + " (unit/FT/volume/tanggal/shift sama), tidak dikirim lagi.", fuelman: str(req.user.nama) });
    const pend = (await pool.query(
      `SELECT client_id FROM bbm_review WHERE status='MENUNGGU' AND tanggal=$1 AND shift=$2
         AND regexp_replace(upper(coalesce(cn,'')),'[^A-Z0-9]','','g')=$3 AND upper(coalesce(ft,''))=upper($4)
         AND abs(coalesce(volume,0)-$5)<0.01 LIMIT 1`, [tanggal, shift, k, v.ft, v.volume])).rows[0];
    if (pend) return res.json({ ok: true, status: "Tertahan", client_id: pend.client_id, alasan: "Data sama sudah ada di daftar Belum Terkirim, tidak dibuat dobel. Kirim dari daftar itu.", fuelman: str(req.user.nama) });
    // Sudah pernah dihapus admin (tanggal, FT, unit, volume sama): tidak boleh dikirim lagi.
    const bekas = await sudahDihapusAdmin(pool, { cn: v.cn, ft: v.ft, volume: v.volume, tanggal });
    if (bekas) return res.json({ ok: false, status: "Ditolak", alasan: "Unit, FT, tanggal, dan volume sama sudah pernah dihapus admin, tidak bisa dikirim lagi.", fuelman: str(req.user.nama) });
    // Lock 5 jam seperti APK untuk input hari ini: minta konfirmasi admin, bukan blokir permanen
    // (input susulan/banyak tanggal lampau tidak kena lock ini, sama seperti jalur Portal).
    if (tanggal === today && b.confirm_lock !== true) {
      const last = (await pool.query(
        `SELECT max(waktu) AS waktu FROM (
           SELECT ((tanggal + coalesce(jam,'00:00'::time)) AT TIME ZONE 'Asia/Makassar') AS waktu FROM ss6_transactions
            WHERE regexp_replace(upper(unit_raw),'[^A-Z0-9]','','g')=$1 AND coalesce(volume,0)<>0 AND transaction_id NOT LIKE 'APK-%'
           UNION ALL
           SELECT waktu_isi FROM refuel_mirror WHERE regexp_replace(upper(coalesce(cn,'')),'[^A-Z0-9]','','g')=$1
             AND upper(coalesce(status,''))='TERINPUT' AND coalesce(volume,0)<>0) x`, [k])).rows[0];
      const t = last && last.waktu ? new Date(last.waktu).getTime() : 0;
      if (t && Date.now() - t < 5 * 3600e3 && Date.now() >= t)
        return res.json({ ok: false, status: "Periksa", lock: true,
          alasan: "Unit " + v.cn + " baru diisi " + Math.max(1, Math.round((Date.now() - t) / 60000)) + " menit lalu (lock 5 jam seperti APK). Kirim tetap?",
          fuelman: str(req.user.nama) });
    }
    const id = "ADM-" + crypto.randomUUID().slice(0, 13).toUpperCase();
    const rec = { id, nrp: str(req.user.nrp), nama: str(req.user.nama), ft: v.ft, cn: v.cn, lokasi: v.lokasi,
      hm: v.hm, volume: v.volume, cara: "Input Admin Belum Terkirim", status: "BELUM TERKIRIM" };
    await pool.query(`INSERT INTO bbm_review (client_id, tipe, record, nrp, ft, cn, lokasi, hm, volume, tanggal, shift, waktu_isi)
      VALUES ($1,'refuel',$2,$3,$4,$5,$6,$7,$8,$9,$10,now())`,
      [id, rec, rec.nrp || null, v.ft, v.cn, v.lokasi, v.hm, v.volume, tanggal, shift]);
    await belumAudit(pool, req, "INPUT_ADMIN", id, { ...v, tanggal, shift }).catch(() => {});
    const cfg = await appCfg(pool);
    const h = await belumPortalSatu(req, id, cfg, new Set());
    if (h.status === "Terkirim" || h.status === "Sudah Ada")
      await tarikPortal(pool, { hari: 2, oleh: str(req.user.nama) || str(req.user.nrp) }).catch(() => {});
    res.json({ ok: h.ok, status: h.status, alasan: h.alasan, client_id: id, fuelman: str(req.user.nama), unit: v.cn, ft: v.ft, volume: v.volume, hm: v.hm });
  }));

  // ---- Tarik transaksi SS6 dari portal supaya halaman Refueling Transaction sama dengan portal (portal dianggap benar) ----
  r.post("/portal/tarik", ...admin, wrap(async (req, res) => {
    const b = req.body || {};
    const hari = Math.min(31, Math.max(1, Math.floor(Number(b.hari)) || 3));
    const tanggal = str(b.tanggal), shift = Number(b.shift);
    if (tanggal && (!/^\d{4}-\d{2}-\d{2}$/.test(tanggal) || isNaN(Date.parse(tanggal)) || (shift !== 1 && shift !== 2)))
      return bad(res, "Tanggal dan shift SS6 tidak valid.");
    const h = await tarikPortal(pool, { hari, tanggal: tanggal || null, shift: tanggal ? shift : null, oleh: str(req.user.nama) || str(req.user.nrp) });
    if (h.sibuk) return bad(res, h.pesan, 409);
    if (!h.ok) return bad(res, "Tarik dari portal gagal: " + h.pesan, 502);
    res.json(h);
  }));
  r.get("/portal/status", ...admin, wrap(async (_req, res) => res.json({ ok: true, ...statusTarik })));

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
