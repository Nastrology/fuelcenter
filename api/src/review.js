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
const SCRIPT_URL = () => process.env.SHEETS_SCRIPT_URL || "<APPS_SCRIPT_URL>";
const SCRIPT_KEY = () => process.env.SHEETS_SCRIPT_KEY || "<SHEETS_SCRIPT_KEY>";

const str = (v) => (v === null || v === undefined ? "" : String(v).trim());
const num = (v) => { const n = Number(v); return Number.isFinite(n) ? n : null; };
const h256 = (s) => crypto.createHash("sha256").update(String(s)).digest();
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
      `SELECT client_id, ft, cn, lokasi, hm, volume, nrp, waktu_isi, status, record, created_at
         FROM bbm_review WHERE status='MENUNGGU' ORDER BY waktu_isi NULLS LAST, created_at`)).rows;
    const mir = (await db.query(
      `SELECT m.client_id, m.ft, m.cn, m.lokasi, m.hm, m.volume, m.nrp, m.waktu_isi, m.status
         FROM refuel_mirror m
        WHERE upper(coalesce(m.status,'')) = ANY($1)
          AND NOT EXISTS (SELECT 1 FROM bbm_review r WHERE r.client_id=m.client_id AND r.status IN ('MENUNGGU','DIBATALKAN'))
        ORDER BY m.waktu_isi NULLS LAST`, [BELUM_MIRROR])).rows;
    const rows = [
      ...rev.map((r) => ({ client_id: r.client_id, sumber: "Ditahan admin", status: r.status, ft: r.ft, cn: r.cn,
        lokasi: r.lokasi, hm: r.hm, volume: r.volume, nrp: r.nrp, nama: str(r.record && r.record.nama) || null, waktu_isi: r.waktu_isi })),
      ...mir.map((r) => ({ client_id: r.client_id, sumber: "APK", status: r.status, ft: r.ft, cn: r.cn,
        lokasi: r.lokasi, hm: r.hm, volume: r.volume, nrp: r.nrp, nama: null, waktu_isi: r.waktu_isi })),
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
  r.post("/bbm/belum/hapus", ...admin, wrap(async (req, res) => {
    const b = req.body || {}, id = str(b.client_id);
    if (!id) return bad(res, "client_id wajib.");
    if (b.confirm !== true) return bad(res, "Hapus wajib konfirmasi dulu.");
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const { rev, mir } = await belumLock(client, id);
      if (!rev && !mir) { await client.query("ROLLBACK"); return bad(res, "Data belum terkirim tidak ditemukan.", 404); }
      if (!belumAktif(rev, mir)) { await client.query("ROLLBACK"); return bad(res, "Data sudah terkirim atau sudah dihapus.", 409); }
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
      res.json({ ok: true, client_id: id, status: "DIHAPUS ADMIN" });
    } catch (e) { await client.query("ROLLBACK").catch(() => {}); throw e; } finally { client.release(); }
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
