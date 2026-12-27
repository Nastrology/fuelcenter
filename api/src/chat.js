// Chat FuelCenter: admin/GL <-> FT login + penerimaan, bongkaran -> admin/GL,
// teman APK -> admin. Pesan tersimpan di chat_messages bila tabelnya ada (db/034);
// bila belum ada, fallback ke settings key CHAT_MESSAGES (tabel lama sejak 001)
// supaya chat jalan tanpa migrasi. Retensi (keputusan Joseph 2026-12-25):
// pesan tanggal D tampil sampai jam 05.00 WITA tanggal D+3 (hari ke-4 pagi), setelah itu
// dihapus otomatis saat baca/tulis, termasuk yang belum dibaca. Online = heartbeat
// polling terakhir < 3 menit (presence di memori proses api, satu instance di VPS).
// 45 detik terlalu pendek: tab background di-throttle browser ~1 menit dan HP
// sinyal goyang telat poll, jadi orang yang sebenarnya aktif hilang dari daftar.
import { Router } from "express";
import { randomUUID } from "node:crypto";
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

const isMissingTable = (e) => e && (e.code === "42P01" || e.code === "42501");
export const CHAT_FALLBACK_KEY = "CHAT_MESSAGES";
export const CHAT_FALLBACK_MAX = 2000; // riwayat fallback dibatasi; pesan tertua dibuang

const WITA_MS = 8 * 60 * 60 * 1000; // Asia/Makassar, tanpa DST
/**
 * Batas hapus retensi: pesan tanggal D (WITA) tampil sampai 05.00 WITA
 * tanggal D+3 (hari ke-4 pagi), setelah itu dihapus. Jadi sebelum/sama
 * dengan jam 05.00, yang dihapus tanggal <= hari ini-4; lewat jam 05.00,
 * tanggal <= hari ini-3.
 * Return epoch ms awal tanggal WITA pertama yang masih tampil.
 */
export function chatRetentionCutoff(now = Date.now()) {
  const wita = new Date(now + WITA_MS);
  const afterFive = (wita.getUTCHours() * 3600 + wita.getUTCMinutes() * 60 +
    wita.getUTCSeconds()) * 1000 + wita.getUTCMilliseconds() > 5 * 3600 * 1000;
  return Date.UTC(wita.getUTCFullYear(), wita.getUTCMonth(),
    wita.getUTCDate() - (afterFive ? 2 : 3)) - WITA_MS;
}

/** Buang pesan lewat batas retensi, termasuk yang belum dibaca. Tanggal rusak dipertahankan. */
export function pruneExpiredChatMessages(list, now = Date.now()) {
  const cutoff = chatRetentionCutoff(now);
  return (Array.isArray(list) ? list : []).filter((m) => {
    const t = m ? new Date(m.created_at).getTime() : NaN;
    return !Number.isFinite(t) || t >= cutoff;
  });
}

/** Potong riwayat fallback: buang yang kedaluwarsa, lalu yang sudah dibaca tertua, lalu tertua. */
export function pruneChatMessages(list, max = CHAT_FALLBACK_MAX, now = Date.now()) {
  const arr = pruneExpiredChatMessages(list, now).slice();
  while (arr.length > max) {
    const i = arr.findIndex((m) => m && m.read_at);
    arr.splice(i >= 0 ? i : 0, 1);
  }
  return arr;
}
const normMsg = (m) => ({
  id: String(m.id), sender_id: m.sender_id, recipient_id: m.recipient_id,
  body: String(m.body || ""), created_at: m.created_at, read_at: m.read_at || null,
});

export function chatRouter({ pool, auth, wrap }) {
  const r = Router();

  // Tabel chat_messages ada? Dicek berkala supaya migrasi db/034 yang dijalankan
  // belakangan langsung kepakai tanpa restart. Pesan fallback lama tetap dibaca
  // (digabung), jadi riwayat tidak hilang saat pindah ke tabel.
  let tableOk = null, tableCheckedAt = 0;
  let usersCache = null, usersCachedAt = 0;
  async function hasTable() {
    if (tableOk && Date.now() - tableCheckedAt < 300_000) return true;
    if (tableOk === false && Date.now() - tableCheckedAt < 60_000) return false;
    try {
      const row = (await pool.query("SELECT to_regclass('public.chat_messages') AS t")).rows[0];
      tableOk = !!(row && row.t);
    } catch { tableOk = false; }
    tableCheckedAt = Date.now();
    return tableOk;
  }
  let fallbackCache = null, fallbackCachedAt = 0;
  async function fallbackList(q = pool) {
    if (q === pool && fallbackCache && Date.now() - fallbackCachedAt < 60_000) return fallbackCache;
    const row = (await q.query("SELECT value FROM settings WHERE key=$1", [CHAT_FALLBACK_KEY])).rows[0];
    const list = row && Array.isArray(row.value) ? row.value.map(normMsg) : [];
    if (q === pool) { fallbackCache = list; fallbackCachedAt = Date.now(); }
    return list;
  }
  // Hapus fisik pesan lewat retensi (D+3 jam 05.00 WITA) dari tabel + fallback, maksimal 1x/menit per
  // proses (poll chat tiap 4 detik). Tampilan tetap benar di antaranya karena
  // myMessages menyaring yang kedaluwarsa. Gagal purge tidak menggagalkan baca.
  let lastPurgeAt = 0;
  async function purgeExpired() {
    const now = Date.now();
    if (now - lastPurgeAt < 60_000) return;
    lastPurgeAt = now;
    const cutoff = new Date(chatRetentionCutoff(now)).toISOString();
    if (await hasTable()) {
      try {
        await pool.query("DELETE FROM chat_messages WHERE created_at < $1", [cutoff]);
      } catch (e) {
        if (isMissingTable(e)) { tableOk = false; tableCheckedAt = Date.now(); }
        else console.error("chat purge tabel gagal:", e.message);
      }
    }
    try {
      const list = await fallbackList();
      if (pruneExpiredChatMessages(list, now).length !== list.length)
        await fallbackUpdate((cur) => cur); // prune di dalam transaksi + lock
    } catch (e) { console.error("chat purge fallback gagal:", e.message); }
  }
  /** Semua pesan yang melibatkan user ini, dari tabel (bila ada) + fallback. */
  async function myMessages(meId) {
    await purgeExpired();
    const out = new Map();
    if (await hasTable()) {
      try {
        const rows = (await pool.query(
          `SELECT id, sender_id, recipient_id, body, created_at, read_at FROM chat_messages
           WHERE (sender_id=$1 OR recipient_id=$1) AND created_at >= $2
           ORDER BY created_at DESC LIMIT 2000`,
          [meId, new Date(chatRetentionCutoff()).toISOString()])).rows;
        for (const m of rows) out.set(String(m.id), normMsg(m));
      } catch (e) { if (!isMissingTable(e)) throw e; tableOk = false; tableCheckedAt = Date.now(); }
    }
    for (const m of pruneExpiredChatMessages(await fallbackList()))
      if ((m.sender_id === meId || m.recipient_id === meId) && !out.has(m.id)) out.set(m.id, m);
    return [...out.values()].sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)));
  }
  /** Ubah daftar fallback dalam transaksi + advisory lock (anti tabrakan antar kiriman). */
  async function fallbackUpdate(fn) {
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      await client.query("SELECT pg_advisory_xact_lock(hashtext('chat_messages_fallback'))");
      const list = pruneChatMessages(fn(await fallbackList(client)));
      await client.query(
        "INSERT INTO settings (key, value) VALUES ($1,$2::jsonb) ON CONFLICT (key) DO UPDATE SET value=EXCLUDED.value",
        [CHAT_FALLBACK_KEY, JSON.stringify(list)]);
      await client.query("COMMIT");
      fallbackCache = list; fallbackCachedAt = Date.now();
      return list;
    } catch (e) { await client.query("ROLLBACK").catch(() => {}); throw e; }
    finally { client.release(); }
  }
  async function markRead(withId, meId) {
    await purgeExpired();
    if (await hasTable()) {
      try {
        await pool.query(
          "UPDATE chat_messages SET read_at=now() WHERE sender_id=$1 AND recipient_id=$2 AND read_at IS NULL",
          [withId, meId]);
      } catch (e) { if (!isMissingTable(e)) throw e; tableOk = false; tableCheckedAt = Date.now(); }
    }
    await fallbackUpdate((list) => list.map((m) =>
      m.sender_id === withId && m.recipient_id === meId && !m.read_at
        ? { ...m, read_at: new Date().toISOString() } : m));
  }

  async function state(req, res) {
    const source = cleanSource(req.query.source || (req.body || {}).source);
    const ft = cleanFt(req.query.ft || (req.body || {}).ft);
    touch(req.user, source, ft);
    const me = req.user, kind = chatKind(me, source);
    const withId = uuidRe.test(String(req.query.with || "")) ? String(req.query.with) : null;

    if (!usersCache || Date.now() - usersCachedAt >= 60_000) {
      usersCache = (await pool.query(
        "SELECT id, nama, jabatan, role, mode, boleh_terima, aktif FROM users WHERE aktif ORDER BY nama")).rows;
      usersCachedAt = Date.now();
    }
    const users = usersCache.filter((u) => u.id !== me.id);
    const mine = await myMessages(me.id);
    const unread = new Map(), partners = new Set(), lastMsg = new Map();
    for (const m of mine) {
      const pid = m.sender_id === me.id ? m.recipient_id : m.sender_id;
      partners.add(pid);
      lastMsg.set(pid, m); // mine urut naik, yang terakhir menang
      if (m.recipient_id === me.id && !m.read_at) unread.set(m.sender_id, (unread.get(m.sender_id) || 0) + 1);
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
      messages = mine
        .filter((m) => (m.sender_id === me.id && m.recipient_id === withId) ||
                       (m.sender_id === withId && m.recipient_id === me.id))
        .slice(-100)
        .map((m) => ({ id: m.id, mine: m.sender_id === me.id, body: m.body, at: m.created_at, read: !!m.read_at }));
      await markRead(withId, me.id);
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
    const partner = (await myMessages(req.user.id)).some((m) =>
      (m.sender_id === req.user.id && m.recipient_id === to) ||
      (m.sender_id === to && m.recipient_id === req.user.id));
    if (!canChat(req.user, chatKind(req.user, source), target, partner))
      return res.status(403).json({ error: "Tidak bisa chat ke pengguna ini." });
    let row = null;
    if (await hasTable()) {
      try {
        row = (await pool.query(
          `INSERT INTO chat_messages (sender_id, recipient_id, body, sender_ft, source)
           VALUES ($1,$2,$3,$4,$5) RETURNING id, created_at`,
          [req.user.id, to, body, ft || null, source])).rows[0];
      } catch (e) { if (!isMissingTable(e)) throw e; tableOk = false; tableCheckedAt = Date.now(); }
    }
    if (!row) {
      row = { id: randomUUID(), created_at: new Date().toISOString() };
      const msg = { ...row, sender_id: req.user.id, recipient_id: to, body, read_at: null };
      await fallbackUpdate((list) => [...list, msg]);
    }
    res.json({ ok: true, message: { id: row.id, mine: true, body, at: row.created_at, read: false } });
  }));

  r.post("/read", auth(), wrap(async (req, res) => {
    const withId = String((req.body || {}).with || "");
    if (!uuidRe.test(withId)) return res.status(400).json({ error: "with wajib diisi." });
    await markRead(withId, req.user.id);
    res.json({ ok: true });
  }));

  return r;
}
