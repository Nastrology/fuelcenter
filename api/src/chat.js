// Chat FuelCenter: admin/GL <-> FT login + penerimaan, bongkaran -> admin/GL,
// teman APK -> admin. Pesan tersimpan di chat_messages (db/034); online = heartbeat
// polling terakhir < 3 menit (presence di memori proses api, satu instance di VPS).
// 45 detik terlalu pendek: tab background di-throttle browser ~1 menit dan HP
// sinyal goyang telat poll, jadi orang yang sebenarnya aktif hilang dari daftar.
import { Router } from "express";
import { isGlUser } from "./receiving.js";
import { uuidRe } from "./util.js";

export const ONLINE_MS = 180_000;
const presence = new Map(); // userId -> { at, source, ft, mode }

export const isAdminUser = (u) => !!u && !isGlUser(u) && ["ADMIN", "SCM"].includes(String(u.role || "").trim().toUpperCase());
export const isReceiverUser = (u, p) => !!u && (u.boleh_terima === true || (p && p.mode === "RECEIVING") || u.mode === "RECEIVING");

/** Jenis akun untuk aturan chat. source 'apk' = teman APK (pilih admin saja),
 *  kecuali admin/GL tetap bisa semua. Web penerima = bongkaran (admin/GL). */
export function chatKind(u, source) {
  if (isAdminUser(u)) return "admin";
  if (isGlUser(u)) return "gl";
  if (isReceiverUser(u)) return "penerimaan"; // bongkaran (web/APK): pilih admin/GL
  if (source === "apk") return "apk";
  if (u && u.role === "FUELMAN") return "ft";
  return "staff";
}

/** Boleh mulai chat ke target? Balasan ke partner lama selalu boleh (partner=true). */
export function canChat(me, myKind, target, partner = false) {
  if (!me || !target || me.id === target.id || target.aktif === false) return false;
  if (partner) return true;
  if (myKind === "admin" || myKind === "gl") return true;
  if (myKind === "penerimaan" || myKind === "staff") return isAdminUser(target) || isGlUser(target);
  return isAdminUser(target); // apk / ft: pilih admin
}

export function contactLabel(u, p) {
  if (isAdminUser(u)) return "Admin";
  if (isGlUser(u)) return "GL";
  if (p && p.ft) return "FT" + String(p.ft).replace(/^FT/i, "");
  if (isReceiverUser(u, p)) return "Penerimaan";
  if (u.role === "FUELMAN") return "FT";
  return u.jabatan || u.role || "";
}

const cleanSource = (v) => (v === "apk" ? "apk" : "web");
const cleanFt = (v) => {
  const s = String(v || "").trim().toUpperCase().slice(0, 20);
  return /^[A-Z0-9-]*$/.test(s) ? s : "";
};

function touch(user, source, ft) {
  presence.set(user.id, { at: Date.now(), source, ft: cleanFt(ft) || (user.ft || ""), mode: user.mode || "" });
}
const presOf = (id) => {
  const p = presence.get(id);
  return p && Date.now() - p.at < ONLINE_MS ? p : null;
};

const MIGRATION_MSG = "Chat belum aktif: migrasi db/034_chat_fuelcenter.sql belum dijalankan di server.";
const isMissingTable = (e) => e && (e.code === "42P01" || e.code === "42501");

export function chatRouter({ pool, auth, wrap }) {
  const r = Router();

  async function state(req, res) {
    const source = cleanSource(req.query.source || (req.body || {}).source);
    const ft = cleanFt(req.query.ft || (req.body || {}).ft);
    touch(req.user, source, ft);
    const me = req.user, kind = chatKind(me, source);
    const withId = uuidRe.test(String(req.query.with || "")) ? String(req.query.with) : null;

    let users, unread, partners, lastMsg;
    try {
      users = (await pool.query(
        "SELECT id, nama, jabatan, role, mode, boleh_terima, aktif FROM users WHERE aktif AND id <> $1 ORDER BY nama", [me.id])).rows;
      unread = new Map((await pool.query(
        "SELECT sender_id, count(*)::int n FROM chat_messages WHERE recipient_id=$1 AND read_at IS NULL GROUP BY sender_id", [me.id]))
        .rows.map((x) => [x.sender_id, x.n]));
      partners = new Set((await pool.query(
        "SELECT DISTINCT CASE WHEN sender_id=$1 THEN recipient_id ELSE sender_id END pid FROM chat_messages WHERE sender_id=$1 OR recipient_id=$1", [me.id]))
        .rows.map((x) => x.pid));
      lastMsg = new Map((await pool.query(
        `SELECT DISTINCT ON (pid) pid, body, created_at, sender_id FROM (
           SELECT CASE WHEN sender_id=$1 THEN recipient_id ELSE sender_id END pid, body, created_at, sender_id
           FROM chat_messages WHERE sender_id=$1 OR recipient_id=$1) t ORDER BY pid, created_at DESC`, [me.id]))
        .rows.map((x) => [x.pid, x]));
    } catch (e) {
      if (isMissingTable(e)) return res.status(503).json({ error: MIGRATION_MSG });
      throw e;
    }

    const contacts = [];
    for (const u of users) {
      const p = presOf(u.id);
      const partner = partners.has(u.id);
      if (!canChat(me, kind, u, partner)) continue;
      if (!p && !partner) continue; // yang muncul: online, atau partner lama (biar unread tetap bisa dibuka)
      const lm = lastMsg.get(u.id);
      contacts.push({
        id: u.id, nama: u.nama, label: contactLabel(u, p), ft: p ? p.ft : "",
        online: !!p, source: p ? p.source : "", unread: unread.get(u.id) || 0,
        last: lm ? String(lm.body).slice(0, 80) : "", last_at: lm ? lm.created_at : null,
      });
    }
    contacts.sort((a, b) => (b.unread - a.unread) || (b.online - a.online) ||
      String(b.last_at || "").localeCompare(String(a.last_at || "")) || a.nama.localeCompare(b.nama));

    let messages = [];
    if (withId) {
      const target = users.find((u) => u.id === withId);
      if (!target || !canChat(me, kind, target, partners.has(withId)))
        return res.status(403).json({ error: "Tidak bisa chat ke pengguna ini." });
      messages = (await pool.query(
        `SELECT id, sender_id, body, created_at, read_at FROM chat_messages
         WHERE (sender_id=$1 AND recipient_id=$2) OR (sender_id=$2 AND recipient_id=$1)
         ORDER BY created_at DESC LIMIT 100`, [me.id, withId])).rows.reverse()
        .map((m) => ({ id: m.id, mine: m.sender_id === me.id, body: m.body, at: m.created_at, read: !!m.read_at }));
      await pool.query(
        "UPDATE chat_messages SET read_at=now() WHERE sender_id=$1 AND recipient_id=$2 AND read_at IS NULL", [withId, me.id]);
      const c = contacts.find((x) => x.id === withId);
      if (c) c.unread = 0;
    }
    res.json({
      me: { id: me.id, nama: me.nama, kind },
      contacts,
      unread_total: contacts.reduce((a, c) => a + c.unread, 0),
      messages,
    });
  }

  r.get("/state", auth(), wrap(state));

  r.post("/messages", auth(), wrap(async (req, res) => {
    const b = req.body || {};
    const source = cleanSource(b.source), ft = cleanFt(b.ft);
    touch(req.user, source, ft);
    const to = String(b.to || ""), body = String(b.body || "").trim().slice(0, 1000);
    if (!uuidRe.test(to) || !body) return res.status(400).json({ error: "Penerima dan isi chat wajib diisi." });
    const target = (await pool.query(
      "SELECT id, nama, jabatan, role, mode, boleh_terima, aktif FROM users WHERE id=$1", [to])).rows[0];
    if (!target || !target.aktif) return res.status(404).json({ error: "Pengguna tidak ditemukan / tidak aktif." });
    let partner = false;
    try {
      partner = (await pool.query(
        "SELECT 1 FROM chat_messages WHERE (sender_id=$1 AND recipient_id=$2) OR (sender_id=$2 AND recipient_id=$1) LIMIT 1",
        [req.user.id, to])).rows.length > 0;
    } catch (e) {
      if (isMissingTable(e)) return res.status(503).json({ error: MIGRATION_MSG });
      throw e;
    }
    if (!canChat(req.user, chatKind(req.user, source), target, partner))
      return res.status(403).json({ error: "Tidak bisa chat ke pengguna ini." });
    const row = (await pool.query(
      `INSERT INTO chat_messages (sender_id, recipient_id, body, sender_ft, source)
       VALUES ($1,$2,$3,$4,$5) RETURNING id, created_at`,
      [req.user.id, to, body, ft || null, source])).rows[0];
    res.json({ ok: true, message: { id: row.id, mine: true, body, at: row.created_at, read: false } });
  }));

  r.post("/read", auth(), wrap(async (req, res) => {
    const withId = String((req.body || {}).with || "");
    if (!uuidRe.test(withId)) return res.status(400).json({ error: "with wajib diisi." });
    try {
      await pool.query(
        "UPDATE chat_messages SET read_at=now() WHERE sender_id=$1 AND recipient_id=$2 AND read_at IS NULL",
        [withId, req.user.id]);
    } catch (e) {
      if (isMissingTable(e)) return res.status(503).json({ error: MIGRATION_MSG });
      throw e;
    }
    res.json({ ok: true });
  }));

  return r;
}
