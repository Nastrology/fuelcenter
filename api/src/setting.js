// Admin settings: jalur (pipelines) and tandon (maintank storages).
import { Router } from "express";
import crypto from "node:crypto";
import bcrypt from "bcryptjs";
import { Bad, toNum, blockReceivingMode } from "./util.js";
import { putSetting, dashCfg, dashCfgForSave } from "./presisi.js";
import { toNum as toNumId } from "./presisi_core.js";
import { appCfg, syncKeys, validHm, reprocessSyncEvent } from "./sync.js";
import { fmAwalFor } from "./jalur.js";
import { ensureOperatorRole } from "./kelengkapan.js";   // understands 545.000 / 545,000 (Indonesian thousands), as the old dashboard did

const flag = (v, def) => (v === undefined || v === null || v === "" ? def : !["0", "false", "tidak", "no", "n", "off"].includes(String(v).toLowerCase()));

// Tandon aktif: penerima lapangan mengubah Jalur 1/2/3 (transfer) dan 5/6/7 (bongkar),
// fuelman Mode Transfer Jalur 1/2/3, admin Mode General keduanya (FS11–FS15).
export const TANDON_AKTIF_JALUR = ["Jalur 5", "Jalur 6", "Jalur 7"];
export const TANDON_TRANSFER_JALUR = ["Jalur 1", "Jalur 2", "Jalur 3"];
export const TANDON_AKTIF_FS = ["FS11", "FS12", "FS13", "FS14", "FS15"];
export const canSetJalurTandon = (u, jalur) => {
  if (!u) return false;
  if (["ADMIN", "SCM", "GL"].includes(u.role) && u.mode === "GENERAL") return true;
  if (!jalur) return (u.role === "FUELMAN" && u.boleh_terima === true && u.mode === "RECEIVING") ||
    (u.role === "FUELMAN" && u.mode === "TRANSFER");
  if (TANDON_AKTIF_JALUR.includes(jalur)) return u.role === "FUELMAN" && u.boleh_terima === true && u.mode === "RECEIVING";
  if (TANDON_TRANSFER_JALUR.includes(jalur)) return u.role === "FUELMAN" && (u.mode === "TRANSFER" || (u.boleh_terima === true && u.mode === "RECEIVING"));
  return false;
};

export async function loadSetting(q) {
  const jalur = (await q.query(`SELECT j.kode, j.nama, j.tandon_default AS tandon, j.aktif, j.transfer, j.bongkar, j.urut, j.keterangan, j.fm_awal,
      (SELECT count(*)::int FROM transfers t WHERE t.jalur = j.kode AND t.deleted_at IS NULL) AS n_transfer,
      (SELECT count(*)::int FROM receivings r WHERE r.jalur = j.kode AND r.deleted_at IS NULL) AS n_bongkar
    FROM jalur j ORDER BY j.urut NULLS LAST, j.kode`)).rows;
  for (const j of jalur) {   // what the next transfer on this jalur will actually start from, and why
    const a = await fmAwalFor(q, j.kode);
    j.fm_awal = j.fm_awal === null || j.fm_awal === undefined ? null : Number(j.fm_awal);
    j.fm_awal_efektif = a.sumber === "belum ada" ? null : a.awal; j.fm_awal_sumber = a.sumber;
  }
  const cfg = await dashCfg(q);
  const tandon = (await q.query(`SELECT s.kode, s.keterangan, s.aktif, s.urut, s.kode_tera,
      (SELECT count(*)::int FROM tera_points p WHERE p.kode_tera = coalesce(s.kode_tera, s.kode)) AS tera_titik
    FROM storages s WHERE s.jenis = 'MAINTANK' ORDER BY s.urut NULLS LAST, s.kode`)).rows
    .map((t) => ({ ...t, kapasitas: cfg.cap[t.kode] ?? 0, kapasitasResmi: !!(cfg.validity && cfg.validity.capResmi[t.kode]),
      jalur: jalur.filter((j) => j.tandon === t.kode && j.aktif).map((j) => j.kode) }));
  return { jalur, tandon };
}

/** Tambah Massal pengguna: role lapangan saja, tidak pernah ADMIN/SCM/GL. */
const BULK_ROLES = ["OPERATOR", "FUELMAN", "VIEWER"], BULK_MAX = 100;

export function settingRouter({ pool, auth, wrap }) {
  const r = Router();
  const bad = (res, m, c = 400) => res.status(c).json({ error: m });
  // like the other admin actions: ADMIN/SCM/GL accounts, General mode only
  const admin = [auth("ADMIN", "SCM", "GL"), (req, res, next) => (req.user.mode !== "GENERAL" ? bad(res, "Login dengan Mode General untuk mengubah pengaturan.", 403) : next())];

  r.get("/", auth(), wrap(async (req, res) => { if (blockReceivingMode(req, res)) return; res.json(await loadSetting(pool)); }));

  // setting tandon aktif: Jalur 5/6/7 bongkar (penerima), Jalur 1/2/3 transfer (fuelman).
  // Hanya kolom tandon_default jalur itu yang berubah; tersimpan di server, dipakai form penerimaan/transfer.
  r.post("/jalur-tandon", auth(), wrap(async (req, res) => {
    const b = req.body || {};
    const jalurIn = String(b.jalur || "").replace(/\s+/g, " ").trim();
    const tandonIn = String(b.tandon || "").trim().toUpperCase();
    const jalur = [...TANDON_TRANSFER_JALUR, ...TANDON_AKTIF_JALUR].find((j) => j.toLowerCase() === jalurIn.toLowerCase());
    if (!jalur) return bad(res, "Jalur harus Jalur 1, 2, 3, 5, 6, atau 7.");
    if (!canSetJalurTandon(req.user, jalur)) return bad(res, TANDON_TRANSFER_JALUR.includes(jalur)
      ? "Hanya fuelman Mode Transfer atau penerima lapangan yang bisa mengubah tandon aktif Jalur 1/2/3."
      : "Hanya penerima lapangan (Mode Receiving) yang bisa mengubah tandon aktif Jalur 5/6/7.", 403);
    if (!TANDON_AKTIF_FS.includes(tandonIn)) return bad(res, "Tandon harus FS11, FS12, FS13, FS14, atau FS15.");
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      await client.query("SELECT pg_advisory_xact_lock(hashtext('setting_jalur'))");
      const untukTransfer = TANDON_TRANSFER_JALUR.includes(jalur);
      const j = (await client.query(`SELECT kode, tandon_default FROM jalur WHERE lower(kode) = lower($1) AND aktif AND ${untukTransfer ? "transfer" : "bongkar"}`, [jalur])).rows[0];
      if (!j) throw new Bad(`${jalur} tidak aktif untuk ${untukTransfer ? "transfer" : "bongkar"}. Minta admin mengaktifkannya di Jalur & Tandon.`);
      const t = (await client.query("SELECT kode FROM storages WHERE jenis='MAINTANK' AND aktif AND upper(kode) = $1", [tandonIn])).rows[0];
      if (!t) throw new Bad(`Tandon ${tandonIn} tidak aktif. Pilih tandon lain.`);
      if (j.tandon_default !== t.kode) {
        await client.query("UPDATE jalur SET tandon_default=$2 WHERE kode=$1", [j.kode, t.kode]);
        await client.query("INSERT INTO audit_log (user_id, aksi, tabel, record_id, data) VALUES ($1,'UBAH_TANDON_JALUR','jalur',$2,$3)",
          [req.user.id, j.kode, { by: req.user.nrp, tandon: t.kode, sebelumnya: j.tandon_default || null }]);
      }
      await client.query("COMMIT");
      res.json({ ok: true, jalur: j.kode, tandon: t.kode });
    } catch (e) { await client.query("ROLLBACK"); if (e instanceof Bad) return bad(res, e.message); throw e; } finally { client.release(); }
  }));

  r.post("/jalur", ...admin, wrap(async (req, res) => {
    const b = req.body || {}, client = await pool.connect();
    try {
      await client.query("BEGIN");
      await client.query("SELECT pg_advisory_xact_lock(hashtext('setting_jalur'))");
      const kodeIn = String(b.kode || "").replace(/\s+/g, " ").trim();
      if (!/^[A-Za-z0-9][A-Za-z0-9 .\-]{1,29}$/.test(kodeIn)) throw new Bad("Kode jalur 2–30 karakter (huruf, angka, spasi, titik, minus), contoh: Jalur 8.");
      const old = (await client.query("SELECT * FROM jalur WHERE lower(kode) = lower($1)", [kodeIn])).rows[0];
      // fields that are not sent keep their stored value (a partial update must never wipe the default tandon or the note)
      let tandon = b.tandon === undefined && old ? String(old.tandon_default || "") : String(b.tandon || "").trim();
      if (tandon && !(b.tandon === undefined && old)) {
        const t = (await client.query("SELECT kode, aktif FROM storages WHERE jenis='MAINTANK' AND lower(kode) = lower($1)", [tandon])).rows[0];
        if (!t) throw new Bad(`Tandon "${tandon}" tidak ada. Pilih tandon dari daftar.`);
        if (!t.aktif && !(old && old.tandon_default === t.kode)) throw new Bad(`Tandon ${t.kode} sedang nonaktif.`);
        tandon = t.kode;
      }
      const v = { nama: String(b.nama || "").trim() || (old ? old.nama : kodeIn), tandon: tandon || null, aktif: flag(b.aktif, old ? old.aktif : true),
        transfer: flag(b.transfer, old ? old.transfer : true), bongkar: flag(b.bongkar, old ? old.bongkar : true),
        keterangan: b.keterangan === undefined && old ? old.keterangan : String(b.keterangan || "").trim() || null };
      const u = b.urut === undefined || b.urut === "" || b.urut === null ? null : Math.round(toNum(b.urut));
      // starting flowmeter set by the admin: stamped with the time when the value really changes, so re-saving the form never resets the chain.
      // A second meter reset to the SAME value must be asked for explicitly: fm_awal_reset=true re-stamps it (the form always re-sends fm_awal).
      let fm; // undefined = untouched
      if (b.fm_awal !== undefined) { fm = String(b.fm_awal).trim() === "" ? null : toNumId(b.fm_awal); if (fm !== null && !(fm >= 0)) throw new Bad("Flow awal tidak boleh negatif."); }
      const fmReset = fm !== undefined && fm !== null && flag(b.fm_awal_reset, false);
      const fmChanged = fm !== undefined && (fmReset || !(old ? (fm === null ? old.fm_awal === null : old.fm_awal !== null && Number(old.fm_awal) === fm) : fm === null));
      let row;
      if (old) {   // the code itself never changes (transfers/receipts reference it)
        row = (await client.query("UPDATE jalur SET nama=$2, tandon_default=$3, aktif=$4, transfer=$5, bongkar=$6, keterangan=$7, urut=COALESCE($8, urut) WHERE kode=$1 RETURNING *",
          [old.kode, v.nama, v.tandon, v.aktif, v.transfer, v.bongkar, v.keterangan, u])).rows[0];
        if (fmChanged) await client.query("UPDATE jalur SET fm_awal=$2, fm_awal_at = CASE WHEN $2::numeric IS NULL THEN NULL ELSE now() END WHERE kode=$1", [old.kode, fm]);
      } else {
        row = (await client.query("INSERT INTO jalur (kode, nama, tandon_default, aktif, transfer, bongkar, keterangan, urut) VALUES ($1,$2,$3,$4,$5,$6,$7, COALESCE($8, (SELECT coalesce(max(urut),0)+1 FROM jalur))) RETURNING *",
          [kodeIn, v.nama, v.tandon, v.aktif, v.transfer, v.bongkar, v.keterangan, u])).rows[0];
        if (fmChanged) await client.query("UPDATE jalur SET fm_awal=$2, fm_awal_at = now() WHERE kode=$1", [row.kode, fm]);
      }
      // the forms need at least one usable jalur of each kind
      const chk = (await client.query("SELECT count(*) FILTER (WHERE aktif AND transfer)::int t, count(*) FILTER (WHERE aktif AND bongkar)::int b FROM jalur")).rows[0];
      if (chk.t < 1) throw new Bad("Minimal harus ada satu jalur aktif untuk transfer.");
      if (chk.b < 1) throw new Bad("Minimal harus ada satu jalur aktif untuk bongkar (penerimaan).");
      await client.query("INSERT INTO audit_log (user_id, aksi, tabel, record_id, data) VALUES ($1,$2,'jalur',$3,$4)", [req.user.id, old ? "UBAH" : "TAMBAH", row.kode, fmChanged ? { ...v, fm_awal: fm, fm_awal_reset: fmReset } : v]);
      await client.query("COMMIT");
      res.json({ saved: (await loadSetting(pool)).jalur.find((x) => x.kode === row.kode) });   // same shape as the list
    } catch (e) { await client.query("ROLLBACK"); if (e instanceof Bad) return bad(res, e.message); throw e; } finally { client.release(); }
  }));

  // field app (Fuel SS6): connection info for the phones, behaviour settings, and what could not be applied
  r.get("/sync", ...admin, wrap(async (req, res) => {
    const st = (await pool.query(`SELECT count(*)::int total, count(*) FILTER (WHERE error IS NOT NULL)::int errors, count(*) FILTER (WHERE catatan IS NOT NULL)::int notes,
        to_char(max(diterima) AT TIME ZONE 'Asia/Makassar','DD/MM/YYYY HH24:MI') last FROM sync_events`)).rows[0];
    const devices = (await pool.query("SELECT count(*)::int c FROM devices")).rows[0].c;
    const bbm = (await pool.query("SELECT count(*) FILTER (WHERE status='MENUNGGU')::int menunggu, count(*) FILTER (WHERE status='MENUNGGU' AND NOT sheet_sent AND sheet_error IS NOT NULL)::int gagal_sheet FROM bbm_review")).rows[0];
    const problems = (await pool.query(`SELECT eid, tipe, to_char(diterima AT TIME ZONE 'Asia/Makassar','DD/MM HH24:MI') waktu, error, catatan,
        payload->'record'->>'nrp' nrp, payload->'record'->>'nama' nama, payload->'record'->>'ft' ft, payload->'record'->>'jalur' jalur
      FROM sync_events WHERE error IS NOT NULL OR catatan IS NOT NULL ORDER BY diterima DESC LIMIT 40`)).rows;
    const host = req.get("host") || "";
    res.json({ url: `${req.get("x-forwarded-proto") || req.protocol}://${host}/sync`, key: syncKeys()[0] || null, cfg: await appCfg(pool),
      stats: { events: st.total, errors: st.errors, notes: st.notes, devices, last: st.last, bbm }, problems });
  }));
  // proses ulang kiriman aplikasi yang gagal (transfer/fm/fmawal) setelah penyebabnya diperbaiki
  r.post("/sync/reprocess", ...admin, wrap(async (req, res) => {
    const eid = String((req.body || {}).eid || "").trim();
    if (!eid) return bad(res, "eid kosong");
    try {
      const o = await reprocessSyncEvent(pool, eid);
      await pool.query("INSERT INTO audit_log (user_id, aksi, tabel, data) VALUES ($1,'UBAH','sync_events',$2)",
        [req.user.id, { reprocess: eid, error: o.error || null }]).catch(() => {});
      res.json({ ok: !o.error, error: o.error || null });
    } catch (e) { if (e instanceof Bad) return bad(res, e.message); throw e; }
  }));
  r.post("/foto-drive", ...admin, wrap(async (req, res) => {
    const url = String((req.body || {}).url || "").trim();
    if (url && !/^https:\/\/script\.google\.com\//.test(url)) return bad(res, "URL harus Apps Script script.google.com.");
    await putSetting(pool, "FOTO_DRIVE_URL", { url });
    res.json({ ok: true, url });
  }));
  r.post("/app", ...admin, wrap(async (req, res) => {
    const b = req.body || {}, cur = await appCfg(pool);
    try {
      const tol = b.toleransi === undefined ? cur.toleransi : toNumId(b.toleransi);
      if (!(tol > 0 && tol <= 10)) throw new Bad("Toleransi harus lebih dari 0 dan paling besar 10 (persen).");
      const jd = b.jedaKembar === undefined ? cur.jedaKembar : Math.round(toNumId(b.jedaKembar));
      if (!(jd >= 0 && jd <= 120)) throw new Bad("Jeda deteksi kembar 0–120 menit.");
      const s1 = String((b.shift || {}).s1 ?? cur.shift.s1).trim(), s2 = String((b.shift || {}).s2 ?? cur.shift.s2).trim();
      if (!validHm(s1) || !validHm(s2)) throw new Bad("Jam shift harus berformat JJ:MM, contoh 05:00.");
      const m = (s) => +s.split(":")[0] * 60 + +s.split(":")[1];
      if (m(s1) >= m(s2)) throw new Bad("Jam mulai shift 1 harus lebih awal dari shift 2 (shift 2 berlangsung sampai shift 1 hari berikutnya).");
      // keep the other stored keys (maksMajuJam / maksMundurHari, sync.js clock limits): this form does not show them
      const cfg = { ...cur, toleransi: tol, jedaKembar: jd, blokirKembar: b.blokirKembar === undefined ? cur.blokirKembar : flag(b.blokirKembar, false), tahanPenerimaan: b.tahanPenerimaan === undefined ? cur.tahanPenerimaan : flag(b.tahanPenerimaan, false), tahanBBM: b.tahanBBM === undefined ? cur.tahanBBM : flag(b.tahanBBM, false), shift: { s1, s2 } };
      await putSetting(pool, "APP_CFG", cfg);
      await pool.query("INSERT INTO audit_log (user_id, aksi, tabel, data) VALUES ($1,'UBAH','settings',$2)", [req.user.id, { APP_CFG: cfg }]);
      res.json(await appCfg(pool));
    } catch (e) { if (e instanceof Bad) return bad(res, e.message); throw e; }
  }));

  // dashboard admin card: what needs the admin's attention right now
  r.get("/overview", ...admin, wrap(async (_req, res) => {
    const q = (sql, p) => pool.query(sql, p).then((x) => x.rows);
    const jalurNoTandon = (await q(`SELECT j.kode FROM jalur j LEFT JOIN storages s ON s.kode = j.tandon_default AND s.jenis='MAINTANK' AND s.aktif
                                    WHERE j.aktif AND j.transfer AND s.kode IS NULL ORDER BY j.urut NULLS LAST, j.kode`)).map((x) => x.kode);
    const tandonNoTera = (await q(`SELECT s.kode FROM storages s WHERE s.jenis='MAINTANK' AND s.aktif
                                   AND NOT EXISTS (SELECT 1 FROM tera_points p WHERE p.kode_tera = coalesce(s.kode_tera, s.kode)) ORDER BY s.urut NULLS LAST, s.kode`)).map((x) => x.kode);
    // tera tables with points that cannot be physical: zero above 1 cm, a drop of more than 5% or a jump of more than 50% between neighbouring 0.1 cm points
    const teraAnomali = (await q(`WITH t AS (SELECT kode_tera, dip_cm, liter, lag(liter) OVER (PARTITION BY kode_tera ORDER BY dip_cm) pl FROM tera_points)
                                  SELECT kode_tera FROM t WHERE dip_cm > 1 AND (liter = 0 OR liter < pl * 0.95 OR (pl > 0 AND liter > pl * 1.5)) GROUP BY kode_tera ORDER BY kode_tera`)).map((x) => x.kode_tera);
    const u = (await q(`SELECT count(*)::int total, count(*) FILTER (WHERE locked_until > now())::int locked,
        count(*) FILTER (WHERE wajib_ganti_password AND aktif)::int initial_pw, count(*) FILTER (WHERE NOT aktif)::int inactive FROM users WHERE nrp <> 'APK-SYNC' AND position('#HAPUS#' in nrp) = 0`))[0];
    const s = (await q(`SELECT count(*) FILTER (WHERE error IS NOT NULL AND diterima > now() - interval '7 days')::int errors7,
        to_char(max(diterima) AT TIME ZONE 'Asia/Makassar','DD/MM HH24:MI') last FROM sync_events`))[0];
    const devices = (await q("SELECT count(*)::int c FROM devices"))[0].c;
    const unknown = (await q(`SELECT count(*)::int c FROM transfers t JOIN users x ON x.id = t.created_by WHERE x.nrp = 'APK-SYNC' AND t.deleted_at IS NULL`))[0].c;
    res.json({ jalurNoTandon, tandonNoTera, teraAnomali, users: u, app: { errors7: s.errors7, last: s.last, devices, unknownNrp: unknown } });
  }));

  // user management (the app used to need a command on the server for these)
  r.get("/users", ...admin, wrap(async (_req, res) => {
    res.json({ rows: (await pool.query(`SELECT u.nrp, u.nama, u.jabatan, u.role, u.mode, u.aktif, u.boleh_terima, u.wajib_ganti_password AS initial_pw, u.failed_logins, (u.locked_until > now()) AS locked,
        (SELECT to_char(max(a.waktu) AT TIME ZONE 'Asia/Makassar','DD/MM HH24:MI') FROM audit_log a WHERE a.user_id = u.id AND a.aksi = 'login') AS last_login
      FROM users u WHERE u.nrp <> 'APK-SYNC' AND position('#HAPUS#' in u.nrp) = 0 ORDER BY u.aktif DESC, u.role, u.nama LIMIT 500`)).rows });
  }));
  const userOf = async (client, nrp) => {
    const u = (await client.query("SELECT id, nrp, nama, jabatan, role, mode, aktif, boleh_terima FROM users WHERE lower(nrp) = lower($1) AND nrp <> 'APK-SYNC' AND position('#HAPUS#' in nrp) = 0 ORDER BY (nrp = $1) DESC LIMIT 1", [String(nrp || "").trim()])).rows[0];
    if (!u) throw new Bad("NRP tidak ditemukan.");
    return u;
  };
  // accounts with admin rights (ADMIN/SCM/GL) can only be reset / (de)activated by role ADMIN; SCM and GL manage FUELMAN and VIEWER accounts
  const mayManage = (actor, target) => actor.role === "ADMIN" || !["ADMIN", "SCM", "GL"].includes(target.role);
  const MANAGE_DENIED = "Hanya akun ADMIN yang bisa mengubah akun ADMIN/SCM/GL.";
  r.post("/users/reset", ...admin, wrap(async (req, res) => {
    try {
      const u = await userOf(pool, (req.body || {}).nrp), pw = crypto.randomBytes(6).toString("base64url");
      if (!mayManage(req.user, u)) return bad(res, MANAGE_DENIED, 403);
      // old sessions end (token_version), and the SS6 password fallback stays off until the user has set a local password
      await pool.query("UPDATE users SET password_hash=$2, wajib_ganti_password=true, failed_logins=0, locked_until=NULL, token_version=token_version+1, ss6_blocked=false WHERE id=$1", [u.id, await bcrypt.hash(pw, 10)]);
      await pool.query("INSERT INTO audit_log (user_id, aksi, tabel, record_id, data) VALUES ($1,'reset_password','users',$2,$3)", [req.user.id, u.nrp, { by: req.user.nrp }]);
      res.json({ nrp: u.nrp, nama: u.nama, password: pw, aktif: u.aktif });          // shown once; the user must change it at the next login
    } catch (e) { if (e instanceof Bad) return bad(res, e.message); throw e; }
  }));
  r.post("/users/unlock", ...admin, wrap(async (req, res) => {
    try {
      const u = await userOf(pool, (req.body || {}).nrp);
      await pool.query("UPDATE users SET failed_logins=0, locked_until=NULL WHERE id=$1", [u.id]);
      await pool.query("INSERT INTO audit_log (user_id, aksi, tabel, record_id, data) VALUES ($1,'unlock','users',$2,$3)", [req.user.id, u.nrp, { by: req.user.nrp }]);
      res.json({ ok: true, aktif: u.aktif });
    } catch (e) { if (e instanceof Bad) return bad(res, e.message); throw e; }
  }));
  r.post("/users/active", ...admin, wrap(async (req, res) => {
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      await client.query("SELECT pg_advisory_xact_lock(hashtext('setting_users'))");
      const u = await userOf(client, (req.body || {}).nrp), aktif = flag((req.body || {}).aktif, true);
      if (!aktif && u.id === req.user.id) throw new Bad("Anda tidak bisa menonaktifkan akun sendiri.");
      if (!mayManage(req.user, u)) { await client.query("ROLLBACK"); return bad(res, MANAGE_DENIED, 403); }
      // deactivating ends every session of that account at once
      await client.query(`UPDATE users SET aktif=$2${aktif ? "" : ", token_version=token_version+1"} WHERE id=$1`, [u.id, aktif]);
      if ((await client.query("SELECT count(*)::int c FROM users WHERE aktif AND role IN ('ADMIN','SCM','GL')")).rows[0].c < 1) throw new Bad("Minimal harus ada satu akun admin (ADMIN/SCM/GL) yang aktif.");
      await client.query("INSERT INTO audit_log (user_id, aksi, tabel, record_id, data) VALUES ($1,$2,'users',$3,$4)", [req.user.id, aktif ? "aktifkan" : "nonaktifkan", u.nrp, { by: req.user.nrp }]);
      await client.query("COMMIT");
      res.json({ ok: true, aktif });
    } catch (e) { await client.query("ROLLBACK"); if (e instanceof Bad) return bad(res, e.message); throw e; } finally { client.release(); }
  }));
  // "Boleh input penerimaan" (users.boleh_terima): which FUELMAN accounts may add new receivings from the field (/terima, Receiving mode).
  // ADMIN/SCM/GL always may (no flag needed); VIEWER accounts stay read-only. Takes effect on the user's next request (auth re-reads it).
  r.post("/users/terima", ...admin, wrap(async (req, res) => {
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      await client.query("SELECT pg_advisory_xact_lock(hashtext('setting_users'))");
      const b = req.body || {}, u = await userOf(client, b.nrp);
      if (b.boleh === undefined || b.boleh === null || b.boleh === "") throw new Bad("Isi boleh (1/0).");
      const boleh = flag(b.boleh, false);
      if (["ADMIN", "SCM", "GL"].includes(u.role)) throw new Bad("Akun ADMIN/SCM/GL selalu boleh input penerimaan, tidak perlu dicentang.");
      if (u.role !== "FUELMAN") throw new Bad(`Akun ${u.role} hanya bisa melihat data; izin penerimaan hanya untuk akun FUELMAN.`);
      if (u.boleh_terima !== boleh) {
        await client.query("UPDATE users SET boleh_terima=$2 WHERE id=$1", [u.id, boleh]);
        await client.query("INSERT INTO audit_log (user_id, aksi, tabel, record_id, data) VALUES ($1,$2,'users',$3,$4)",
          [req.user.id, boleh ? "izin_terima" : "cabut_izin_terima", u.nrp, { by: req.user.nrp, boleh_terima: boleh, sebelumnya: u.boleh_terima }]);
      }
      await client.query("COMMIT");
      res.json({ ok: true, nrp: u.nrp, boleh_terima: boleh });
    } catch (e) { await client.query("ROLLBACK"); if (e instanceof Bad) return bad(res, e.message); throw e; } finally { client.release(); }
  }));

  // Change a user's stored login mode (users.mode). Only when the mode actually changes are that user's old
  // sessions revoked (token_version+1): the user must log in again and the new session carries the new mode.
  // Changing any other user field does not touch token_version. (Before this endpoint existed, mode could only
  // be changed with a direct DB update, which left old JWTs valid for up to 12h.)
  r.post("/users/mode", ...admin, wrap(async (req, res) => {
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      await client.query("SELECT pg_advisory_xact_lock(hashtext('setting_users'))");
      const b = req.body || {}, u = await userOf(client, b.nrp);
      const mode = String(b.mode || "").trim().toUpperCase();
      if (!["GENERAL", "TRANSFER", "RECEIVING"].includes(mode)) throw new Bad("Mode harus GENERAL, TRANSFER, atau RECEIVING.");
      if (u.id === req.user.id) throw new Bad("Mode akun sendiri tidak bisa diubah di sini — minta admin lain, atau logout lalu pilih mode saat login.");
      if (!mayManage(req.user, u)) { await client.query("ROLLBACK"); return bad(res, MANAGE_DENIED, 403); }
      const oldMode = (await client.query("SELECT mode FROM users WHERE id=$1", [u.id])).rows[0].mode;
      if (oldMode === mode) { await client.query("COMMIT"); return res.json({ ok: true, nrp: u.nrp, mode, changed: false }); }
      await client.query("UPDATE users SET mode=$2, token_version=token_version+1 WHERE id=$1", [u.id, mode]);
      await client.query("INSERT INTO audit_log (user_id, aksi, tabel, record_id, data) VALUES ($1,$2,'users',$3,$4)",
        [req.user.id, "ubah_mode", u.nrp, { by: req.user.nrp, mode, sebelumnya: oldMode }]);
      await client.query("COMMIT");
      res.json({ ok: true, nrp: u.nrp, mode, changed: true });
    } catch (e) { await client.query("ROLLBACK"); if (e instanceof Bad) return bad(res, e.message); throw e; } finally { client.release(); }
  }));

  // Create a new user account (PENGGUNA screen, "Tambah Pengguna"). The initial password is random, shown once, and must be changed at first login.
  r.post("/users/create", ...admin, wrap(async (req, res) => {
    const opRoleOk = await ensureOperatorRole(pool); // DDL di luar transaksi (hindari deadlock lock users)
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      await client.query("SELECT pg_advisory_xact_lock(hashtext('setting_users'))");
      const b = req.body || {};
      const nrp = String(b.nrp || "").trim();
      if (!nrp) throw new Bad("NRP tidak boleh kosong.");
      if (nrp.toUpperCase() === "APK-SYNC") throw new Bad("NRP sudah dipakai.");
      const nama = String(b.nama || "").trim();
      if (!nama) throw new Bad("Nama tidak boleh kosong.");
      const role = String(b.role || "").trim().toUpperCase();
      if (!["ADMIN", "SCM", "GL", "FUELMAN", "VIEWER", "OPERATOR"].includes(role)) throw new Bad("Role harus ADMIN, SCM, GL, FUELMAN, VIEWER, atau OPERATOR.");
      const mode = role === "OPERATOR" ? "GENERAL" : String(b.mode || "").trim().toUpperCase();
      if (!["GENERAL", "TRANSFER", "RECEIVING"].includes(mode)) throw new Bad("Mode harus GENERAL, TRANSFER, atau RECEIVING.");
      const boleh = role === "OPERATOR" ? false : flag(b.boleh_terima, false);
      if (boleh && role !== "FUELMAN") {
        if (["ADMIN", "SCM", "GL"].includes(role)) throw new Bad("Akun ADMIN/SCM/GL selalu boleh input penerimaan, tidak perlu dicentang.");
        throw new Bad("Akun VIEWER/OPERATOR tidak bisa izin penerimaan; izin penerimaan hanya untuk akun FUELMAN.");
      }
      if (role === "OPERATOR" && !opRoleOk)
        throw new Bad("Server belum bisa menambah role OPERATOR. Coba lagi setelah deploy ulang.");
      if (!mayManage(req.user, { role })) { await client.query("ROLLBACK"); return bad(res, MANAGE_DENIED, 403); }
      if ((await client.query("SELECT id FROM users WHERE lower(nrp) = lower($1)", [nrp])).rows[0]) throw new Bad("NRP sudah dipakai.");
      const pw = crypto.randomBytes(6).toString("base64url");
      const jabatan = String(b.jabatan || "").trim() || null;
      const row = (await client.query(
        "INSERT INTO users (nrp, nama, jabatan, role, mode, password_hash, wajib_ganti_password, aktif, boleh_terima) VALUES ($1,$2,$3,$4,$5,$6,true,true,$7) RETURNING nrp, nama",
        [nrp, nama, jabatan, role, mode, await bcrypt.hash(pw, 10), boleh])).rows[0];
      await client.query("INSERT INTO audit_log (user_id, aksi, tabel, record_id, data) VALUES ($1,'tambah_pengguna','users',$2,$3)",
        [req.user.id, row.nrp, { by: req.user.nrp, role, mode, boleh_terima: boleh }]);
      await client.query("COMMIT");
      res.json({ nrp: row.nrp, nama: row.nama, password: pw });   // shown once; the user must change it at the next login
    } catch (e) { await client.query("ROLLBACK"); if (e instanceof Bad) return bad(res, e.message); throw e; } finally { client.release(); }
  }));

  // Tambah Massal (PENGGUNA): banyak akun sekaligus dengan satu password awal yang diketik admin.
  // Hanya role lapangan. NRP yang sudah ada dilewati, akun lamanya tidak disentuh. Password awal wajib
  // diganti saat login pertama dan tidak pernah dicatat atau dikirim balik.
  r.post("/users/create-bulk", ...admin, wrap(async (req, res) => {
    const b = req.body || {}, role = String(b.role || "").trim().toUpperCase();
    if (!BULK_ROLES.includes(role)) return bad(res, "Tambah massal hanya untuk role OPERATOR, FUELMAN, atau VIEWER.");
    const mode = role === "FUELMAN" ? String(b.mode || "").trim().toUpperCase() : "GENERAL";
    if (!["GENERAL", "TRANSFER", "RECEIVING"].includes(mode)) return bad(res, "Mode harus GENERAL, TRANSFER, atau RECEIVING.");
    const jabatan = String(b.jabatan || "").trim() || null;
    const pw = typeof b.password === "string" ? b.password.trim() : "";
    if (pw.length < 8) return bad(res, "Password awal minimal 8 karakter.");
    if (!Array.isArray(b.list) || !b.list.length) return bad(res, "Daftar NRP dan nama masih kosong.");
    if (b.list.length > BULK_MAX) return bad(res, `Maksimal ${BULK_MAX} akun sekali simpan.`);
    const list = [], seen = new Set();
    for (const [i, x] of b.list.entries()) {
      const nrp = String((x && x.nrp) || "").trim(), nama = String((x && x.nama) || "").replace(/\s+/g, " ").trim();
      if (!/^\d{5,12}$/.test(nrp)) return bad(res, `Baris ${i + 1}: NRP harus 5 sampai 12 angka.`);
      if (!nama) return bad(res, `Baris ${i + 1}: nama kosong (NRP ${nrp}).`);
      if (nrp === pw) return bad(res, "Password awal tidak boleh sama dengan salah satu NRP.");
      if (seen.has(nrp)) return bad(res, `NRP ${nrp} dobel di daftar.`);
      seen.add(nrp); list.push({ nrp, nama });
    }
    if (role === "OPERATOR" && !(await ensureOperatorRole(pool))) return bad(res, "Server belum bisa menambah role OPERATOR. Coba lagi setelah deploy ulang.");
    const ada = new Set((await pool.query("SELECT nrp FROM users WHERE nrp = ANY($1::text[])", [list.map((x) => x.nrp)])).rows.map((x) => x.nrp));
    for (const x of list) if (!ada.has(x.nrp)) x.hash = await bcrypt.hash(pw, 10);   // di luar transaksi: hash lambat, jangan menahan kunci
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      await client.query("SELECT pg_advisory_xact_lock(hashtext('setting_users'))");
      const dibuat = [], dilewati = [];
      for (const x of list) {
        const row = x.hash && (await client.query(
          "INSERT INTO users (nrp, nama, jabatan, role, mode, password_hash, wajib_ganti_password, aktif, boleh_terima) VALUES ($1,$2,$3,$4,$5,$6,true,true,false) ON CONFLICT (nrp) DO NOTHING RETURNING nrp",
          [x.nrp, x.nama, jabatan, role, mode, x.hash])).rows[0];
        if (!row) { dilewati.push({ nrp: x.nrp, nama: x.nama }); continue; }
        await client.query("INSERT INTO audit_log (user_id, aksi, tabel, record_id, data) VALUES ($1,'tambah_pengguna','users',$2,$3)",
          [req.user.id, x.nrp, { by: req.user.nrp, role, mode, boleh_terima: false, massal: true }]);
        dibuat.push({ nrp: x.nrp, nama: x.nama });
      }
      await client.query("COMMIT");
      res.json({ dibuat, dilewati });
    } catch (e) { await client.query("ROLLBACK"); throw e; } finally { client.release(); }
  }));

  // Edit an existing account (PENGGUNA screen, "Edit"): nama, jabatan, role, mode, boleh penerimaan, aktif.
  // NRP never changes (records reference it). Role/mode/deactivation end old sessions (token_version+1).
  r.post("/users/update", ...admin, wrap(async (req, res) => {
    const opRoleOk = await ensureOperatorRole(pool);
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      await client.query("SELECT pg_advisory_xact_lock(hashtext('setting_users'))");
      const b = req.body || {}, u = await userOf(client, b.nrp);
      const nama = String(b.nama || "").trim();
      if (!nama) throw new Bad("Nama tidak boleh kosong.");
      const jabatan = String(b.jabatan || "").trim() || null;
      const role = String(b.role || "").trim().toUpperCase();
      if (!["ADMIN", "SCM", "GL", "FUELMAN", "VIEWER", "OPERATOR"].includes(role)) throw new Bad("Role harus ADMIN, SCM, GL, FUELMAN, VIEWER, atau OPERATOR.");
      const mode = role === "OPERATOR" ? "GENERAL" : String(b.mode || "").trim().toUpperCase();
      if (!["GENERAL", "TRANSFER", "RECEIVING"].includes(mode)) throw new Bad("Mode harus GENERAL, TRANSFER, atau RECEIVING.");
      if (role === "OPERATOR" && !opRoleOk)
        throw new Bad("Server belum bisa menambah role OPERATOR. Coba lagi setelah deploy ulang.");
      const aktif = flag(b.aktif, u.aktif);
      const boleh = role === "FUELMAN" ? flag(b.boleh_terima, false) : false;
      // Admin may set a new password for any account he may manage (incl. FUELMAN).
      // Empty = keep the stored password. The old password is never shown (only its hash exists).
      const newPw = typeof b.password === "string" ? b.password.trim() : "";
      if (newPw && newPw.length < 8) throw new Bad("Password baru minimal 8 karakter.");
      const wajibGanti = flag(b.wajib_ganti, false);
      if (!mayManage(req.user, u) || !mayManage(req.user, { role })) { await client.query("ROLLBACK"); return bad(res, MANAGE_DENIED, 403); }
      if (u.id === req.user.id && (!aktif || role !== u.role || mode !== u.mode)) throw new Bad("Role, mode, dan status aktif akun sendiri tidak bisa diubah di sini — minta admin lain.");
      const kick = role !== u.role || mode !== u.mode || (u.aktif && !aktif) || !!newPw;
      if (newPw) {
        // New password applies at once; wajib_ganti only when the admin ticks it.
        // Old sessions end and any lock is cleared, same as reset password.
        await client.query(`UPDATE users SET nama=$2, jabatan=$3, role=$4, mode=$5, boleh_terima=$6, aktif=$7,
          password_hash=$8, wajib_ganti_password=$9, ss6_blocked=false, failed_logins=0, locked_until=NULL,
          token_version=token_version+1 WHERE id=$1`,
          [u.id, nama, jabatan, role, mode, boleh, aktif, await bcrypt.hash(newPw, 10), wajibGanti]);
      } else {
        await client.query(`UPDATE users SET nama=$2, jabatan=$3, role=$4, mode=$5, boleh_terima=$6, aktif=$7${kick ? ", token_version=token_version+1" : ""} WHERE id=$1`,
          [u.id, nama, jabatan, role, mode, boleh, aktif]);
      }
      if ((await client.query("SELECT count(*)::int c FROM users WHERE aktif AND role IN ('ADMIN','SCM','GL')")).rows[0].c < 1) throw new Bad("Minimal harus ada satu akun admin (ADMIN/SCM/GL) yang aktif.");
      await client.query("INSERT INTO audit_log (user_id, aksi, tabel, record_id, data) VALUES ($1,'ubah_pengguna','users',$2,$3)",
        [req.user.id, u.nrp, { by: req.user.nrp, nama, jabatan, role, mode, boleh_terima: boleh, aktif, password_diubah: !!newPw, wajib_ganti: newPw ? wajibGanti : undefined, sebelumnya: { nama: u.nama, jabatan: u.jabatan, role: u.role, mode: u.mode, boleh_terima: u.boleh_terima, aktif: u.aktif } }]);
      await client.query("COMMIT");
      res.json({ ok: true, nrp: u.nrp, nama, jabatan, role, mode, boleh_terima: boleh, aktif, password_diubah: !!newPw, wajib_ganti: newPw ? wajibGanti : false });
    } catch (e) { await client.query("ROLLBACK"); if (e instanceof Bad) return bad(res, e.message); throw e; } finally { client.release(); }
  }));

  // Delete an unimportant account (PENGGUNA screen, "Hapus"). Soft delete: old transactions keep
  // pointing at this row (created_by etc.), so the row stays but is renamed out of the way
  // (nrp + '#HAPUS#' + epoch), deactivated, password scrambled and sessions revoked. The account
  // disappears from the list, can no longer log in, and its NRP can be reused for a new account.
  r.post("/users/delete", ...admin, wrap(async (req, res) => {
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      await client.query("SELECT pg_advisory_xact_lock(hashtext('setting_users'))");
      const u = await userOf(client, (req.body || {}).nrp);
      if (u.id === req.user.id) throw new Bad("Anda tidak bisa menghapus akun sendiri.");
      if (!mayManage(req.user, u)) { await client.query("ROLLBACK"); return bad(res, MANAGE_DENIED, 403); }
      await client.query(`UPDATE users SET nrp = nrp || '#HAPUS#' || extract(epoch from now())::bigint,
        aktif=false, boleh_terima=false, password_hash=$2, token_version=token_version+1 WHERE id=$1`,
        [u.id, await bcrypt.hash(crypto.randomBytes(24).toString("base64url"), 10)]);
      if ((await client.query("SELECT count(*)::int c FROM users WHERE aktif AND role IN ('ADMIN','SCM','GL')")).rows[0].c < 1) throw new Bad("Minimal harus ada satu akun admin (ADMIN/SCM/GL) yang aktif.");
      await client.query("INSERT INTO audit_log (user_id, aksi, tabel, record_id, data) VALUES ($1,'hapus_pengguna','users',$2,$3)",
        [req.user.id, u.nrp, { by: req.user.nrp, nama: u.nama, jabatan: u.jabatan, role: u.role, mode: u.mode, aktif: u.aktif }]);
      await client.query("COMMIT");
      res.json({ ok: true, nrp: u.nrp, nama: u.nama });
    } catch (e) { await client.query("ROLLBACK"); if (e instanceof Bad) return bad(res, e.message); throw e; } finally { client.release(); }
  }));

  r.post("/tandon", ...admin, wrap(async (req, res) => {
    const b = req.body || {}, client = await pool.connect();
    try {
      await client.query("BEGIN");
      await client.query("SELECT pg_advisory_xact_lock(hashtext('setting_tandon'))");
      const kode = String(b.kode || "").replace(/\s+/g, "").toUpperCase();
      if (!/^[A-Z0-9][A-Z0-9-]{1,11}$/.test(kode)) throw new Bad("Kode tandon 2–12 karakter (huruf besar, angka, minus), contoh: FS16.");
      const old = (await client.query("SELECT * FROM storages WHERE upper(kode) = $1", [kode])).rows[0];
      if (old && old.jenis !== "MAINTANK") throw new Bad(`${old.kode} sudah dipakai sebagai ${old.jenis}, bukan tandon.`);
      const aktif = flag(b.aktif, old ? old.aktif : true);
      if (old && old.aktif && !aktif) {
        const used = (await client.query("SELECT kode FROM jalur WHERE tandon_default = $1 AND aktif ORDER BY urut", [old.kode])).rows.map((x) => x.kode);
        if (used.length) throw new Bad(`Tandon ${old.kode} masih jadi tandon default ${used.join(", ")}. Ganti tandon default jalur itu dulu.`);
      }
      let cap = null;
      if (b.kapasitas !== undefined && b.kapasitas !== "" && b.kapasitas !== null) { cap = toNumId(b.kapasitas); if (!(cap >= 0)) throw new Bad("Kapasitas tidak boleh negatif."); }
      const ket = String(b.keterangan === undefined ? (old ? old.keterangan : "Maintank") : b.keterangan).trim() || "Maintank";
      const tera = String(b.kode_tera || "").trim().toUpperCase() || null;   // tera tables are keyed in upper case
      const u = b.urut === undefined || b.urut === "" || b.urut === null ? null : Math.round(toNum(b.urut));
      const row = old
        ? (await client.query("UPDATE storages SET keterangan=$2, aktif=$3, kode_tera=$4, urut=COALESCE($5, urut) WHERE kode=$1 RETURNING *", [old.kode, ket, aktif, tera, u])).rows[0]
        : (await client.query("INSERT INTO storages (kode, jenis, keterangan, aktif, kode_tera, urut) VALUES ($1,'MAINTANK',$2,$3,$4, COALESCE($5, (SELECT coalesce(max(urut),0)+1 FROM storages WHERE jenis='MAINTANK'))) RETURNING *", [kode, ket, aktif, tera, u])).rows[0];
      if (cap !== null) { const c = await dashCfg(client); c.cap[row.kode] = cap;
        c.meta = c.meta || { pakaiResmi: false, capResmi: {} }; c.meta.capResmi = c.meta.capResmi || {};
        c.meta.capResmi[row.kode] = cap > 0;
        await putSetting(client, "DASH_CFG", dashCfgForSave(c)); }
      await client.query("INSERT INTO audit_log (user_id, aksi, tabel, record_id, data) VALUES ($1,$2,'storages',$3,$4)", [req.user.id, old ? "UBAH" : "TAMBAH", row.kode, { keterangan: ket, aktif, kode_tera: tera, kapasitas: cap }]);
      await client.query("COMMIT");
      res.json({ saved: (await loadSetting(pool)).tandon.find((t) => t.kode === row.kode) });
    } catch (e) { await client.query("ROLLBACK"); if (e instanceof Bad) return bad(res, e.message); throw e; } finally { client.release(); }
  }));
  return r;
}
