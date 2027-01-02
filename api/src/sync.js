// Field app (Fuel SS6) sync endpoint: speaks the protocol the app used with its Apps Script.
//   POST /sync  (text/plain JSON)   { key, action:"config", ft }                       -> { ok, jalur, tera, teraWide, toleransi, ... }
//                                   { key, action:"status", ids }                       -> { ok, statuses }
//                                   { key, events:[{eid,type,record,photoB64?}], ask, device } -> { ok, done:[eid], statuses }
// Protocol read from the app's own bundle (fuel-web app.js v9.5). The secret key is set in the app's "Spreadsheet" dialog.
//
// Acknowledgement rule: an event is acknowledged (in `done`) when it is applied OR when its data can never be applied (a Bad, or a
// Postgres data/constraint error, SQLSTATE class 22/23): it is then kept in sync_events with the reason (and its photo, if any).
// Only server-side faults (connection, disk) leave it un-acknowledged, so the phone sends it again. A non-acked photo event blocks
// the later photo events on that phone, so nothing that retrying cannot fix may end up there.
import express, { Router } from "express";
import path from "node:path";
import crypto from "node:crypto";
import { Bad, clientIp } from "./util.js";
import jwt from "jsonwebtoken";
import { resolveJalur, fmAwalFor } from "./jalur.js";
import { fieldReceiver, refuseReceiving, saveReceiving } from "./receiving.js";
import { tableCode, teraQty } from "./tera.js";
import { appCfg, shiftOf, parseWaktu, nowWaktu } from "./appcfg.js";
import { queueBbm, forwardToSheet, adminUpdatesFor } from "./review.js";
import { sudahDihapusAdmin } from "./tombstone.js";
import { findTransferNaturalKeyMatch } from "./fuel.js";
import { canonFt, isFtAlias } from "./ftalias.js";

import { photoStore, localStore } from "./filestore.js";
const PHOTOS = photoStore();   // local disk (PHOTO_DIR) or Supabase Storage (filestore.js)
export const PHOTO_MAX = 6 * 1024 * 1024;          // decoded bytes
const BODY_LIMIT = "12mb";                          // > a max photo in base64 (6 MB -> 8 MB) + the record, so a too-big photo is a Bad, not a 413

/* ---------- settings + time rules live in appcfg.js ---------- */
export { APP_DEFAULT, appCfg, validHm, parseWaktu, shiftOf } from "./appcfg.js";
export const syncKeys = () => String(process.env.SYNC_KEYS || "").split(",").map((k) => k.trim()).filter(Boolean);
const LEGACY_KEY = process.env.SYNC_LEGACY_KEY || "";
const h256 = (s) => crypto.createHash("sha256").update(String(s)).digest();
const keyIn = (key, ks) => { const given = h256(key === undefined || key === null ? "" : key); return ks.reduce((ok, k) => crypto.timingSafeEqual(given, h256(k)) || ok, false); };  // constant time
const keyOk = (key) => { const ks = syncKeys(); if (process.env.SYNC_ACCEPT_LEGACY === "1") ks.push(LEGACY_KEY); return keyIn(key, ks); };
/** A key that phones used to carry (the old public key, or a rotated-out app key listed in SYNC_OLD_KEYS): the phone needs an update. */
const keyRetired = (key) => {
  const old = String(process.env.SYNC_OLD_KEYS || "").split(",").map((k) => k.trim()).filter(Boolean);
  if (process.env.SYNC_ACCEPT_LEGACY !== "1") old.push(LEGACY_KEY);
  return keyIn(key, old.filter((k) => !syncKeys().includes(k)));
};

/* ---------- small helpers ---------- */
// Plausible ranges (also keep values inside the numeric(p,s) columns, so they never become a Postgres overflow).
export const R = {
  FLOW: { min: 0, max: 9999999999.99 },     // flow meters (numeric(14,2))
  LAT: { min: -90, max: 90 }, LON: { min: -180, max: 180 },
  AKURASI: { min: 0, max: 100000 },          // GPS accuracy, metres (numeric(7,1))
  SND: { min: 0, max: 99999.99 },            // sounding cm (numeric(8,2))
  LITER: { min: 0, max: 999999999.99 },      // tera liters (numeric(12,2))
  ANY: { min: -1e15, max: 1e15 },
};
export const numOrNull = (v, what, range = R.ANY) => {
  if (v === null || v === undefined) return null;
  const s = String(v).trim(); if (s === "") return null;
  const n = Number(s.replace(",", "."));
  if (!Number.isFinite(n)) throw new Bad(`${what} bukan angka: "${String(v).slice(0, 40)}"`);
  if (n < range.min || n > range.max) throw new Bad(`${what} di luar batas wajar: ${n} (boleh ${range.min} s/d ${range.max})`);
  return n;
};
const str = (v) => (v === null || v === undefined ? "" : String(v).trim());
const safeId = (id) => String(id).replace(/[^A-Za-z0-9_-]/g, "_").slice(0, 80);
/** Strip what Postgres text/jsonb cannot store (NUL, lone surrogates) from every string of a JSON value. */
const BAD_CHARS = /\u0000|[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g;
export const pgSafe = (v) => JSON.parse(JSON.stringify(v === undefined ? null : v, (_k, x) => (typeof x === "string" ? x.replace(BAD_CHARS, "") : x)));
const gps = (rec) => [numOrNull(rec.lat, "lat", R.LAT), numOrNull(rec.lon, "lon", R.LON), numOrNull(rec.akurasi, "akurasi", R.AKURASI)];

/**
 * Phone clock plausibility (M5): more than maksMajuJam (default 24 h) ahead of the server's receive time = wrong phone clock -> Bad;
 * older than maksMundurHari (default 30 days) is accepted with a note. Both can be changed in settings APP_CFG (not in APP_DEFAULT).
 */
export function clockNotes(waktu, now, cfg = {}) {
  const t = parseWaktu(waktu);
  const ahead = Number.isFinite(+cfg.maksMajuJam) && +cfg.maksMajuJam > 0 ? +cfg.maksMajuJam : 24;
  const back = Number.isFinite(+cfg.maksMundurHari) && +cfg.maksMundurHari > 0 ? +cfg.maksMundurHari : 30;
  if (t.ms - now > ahead * 3600e3) throw new Bad(`Jam HP salah: waktu ${t.iso} lebih dari ${ahead} jam di depan jam server (${nowWaktu()}). Perbaiki tanggal/jam HP lalu input ulang.`);
  if (now - t.ms > back * 86400e3) return [`waktu HP ${t.iso} lebih dari ${back} hari yang lalu (data lama / jam HP salah?)`];
  return [];
}

/** Decode + check a photo. null when none; Bad when it can never be stored. */
export function checkPhoto(b64) {
  if (b64 === undefined || b64 === null || b64 === "") return null;
  if (typeof b64 !== "string") throw new Bad("Foto rusak (bukan teks base64)");
  const buf = Buffer.from(b64.replace(/^data:image\/\w+;base64,/, ""), "base64");
  if (buf.length < 100) throw new Bad("Foto rusak (terlalu kecil)");
  if (buf.length > PHOTO_MAX) throw new Bad(`Foto terlalu besar (maks ${PHOTO_MAX / 1048576} MB)`);
  const ext = buf[0] === 0xff && buf[1] === 0xd8 ? "jpg" : buf.subarray(0, 4).toString("latin1") === "\x89PNG" ? "png" : null;
  if (!ext) throw new Bad("Foto bukan JPEG/PNG");
  return { buf, ext };
}

/**
 * Write a photo without ever overwriting one: exclusive create ('wx') under <base>.<ext>; if that name is taken by other bytes,
 * <base>-<hash of eid>.<ext>, then a random suffix. A file with the same bytes is reused (a retried event does not duplicate it).
 * Returns the path relative to PHOTO_DIR. An I/O failure is NOT a Bad: the phone keeps the photo and retries.
 * `store` is a filestore.js store (or a folder path, for the local disk).
 */
export async function writePhotoOnce(relDir, base, eid, photo, store = PHOTOS) {
  if (typeof store === "string") store = localStore(store);
  const tag = crypto.createHash("sha256").update(String(eid)).digest("hex").slice(0, 8);
  const names = [`${base}.${photo.ext}`, `${base}-${tag}.${photo.ext}`];
  for (let i = 0; i < names.length + 3; i++) {
    const name = names[i] || `${base}-${tag}-${crypto.randomBytes(4).toString("hex")}.${photo.ext}`;
    const rel = path.posix.join(relDir.split(path.sep).join("/"), name);
    try { await store.put(rel, photo.buf, { exclusive: true, contentType: photo.ext === "png" ? "image/png" : "image/jpeg" }); return rel; }
    catch (e) {
      if (e.code !== "EEXIST") throw e;
      const old = await store.get(rel).catch(() => null);
      if (old && old.equals(photo.buf)) return rel;
    }
  }
  throw new Error("tidak menemukan nama file foto yang bebas");
}
const photoDir = (tanggal) => path.join(tanggal.slice(0, 4), tanggal.slice(5, 7));

/** Photo of an event that could not be applied (M4): kept under rejected/yyyy/mm/ (server date) so the admin still sees the evidence. */
async function saveRejectedPhoto(eid, b64, now, base = null) {
  let photo; try { photo = checkPhoto(b64); } catch { return null; }          // garbage / too big: nothing worth keeping
  if (!photo) return null;
  const d = new Date(now + 8 * 3600e3).toISOString().slice(0, 10);
  return writePhotoOnce(path.join("rejected", photoDir(d)), base || safeId(eid), eid, photo);
}

/** Error -> reason to store with an acknowledged event, or null when the phone must retry (server fault). */
export function badReason(e) {
  if (e instanceof Bad) return e.message;
  const c = e && typeof e.code === "string" ? e.code : "";
  if (/^2[23][0-9A-Z]{3}$/.test(c)) return `Data ditolak database (${c}${e.constraint ? " " + e.constraint : ""}): ${String(e.message || "").slice(0, 200)}`;
  return null;
}

/**
 * Fix 14 (owner decision): a field-app reading (transfer, fm, fmawal) is only accepted from a registered, ACTIVE FuelCenter user.
 * Anything else is a Bad: kept in sync_events with the reason and acknowledged (the admin registers the NRP; the event is not lost).
 * Mirror events (refuel/pending/terinput/hapus/master) carry no person of ours and need no user.
 */
/** NRP as the SS6 profile sends it vs as admin typed it: spaces/dashes and leading zeros must not orphan a transfer. */
export const normalizeNrp = (v) => {
  const s = str(v).replace(/[\s-]/g, "");
  return /^\d+$/.test(s) ? s.replace(/^0+(?=\d)/, "") : s.toUpperCase();
};
async function userFor(client, nrp) {
  const n = str(nrp);
  let u = n ? (await client.query("SELECT id FROM users WHERE nrp=$1 AND aktif", [n])).rows[0] : null;
  if (!u && n) {   // format beda (nol di depan / spasi / strip): cocokkan ternormalisasi, hanya bila hasilnya tunggal
    const want = normalizeNrp(n);
    const rows = (await client.query("SELECT id, nrp FROM users WHERE aktif AND position('#HAPUS#' in nrp) = 0")).rows
      .filter((x) => normalizeNrp(x.nrp) === want);
    if (rows.length === 1) u = rows[0];
  }
  if (!u) throw new Bad(`NRP ${n || "(kosong)"} tidak terdaftar / nonaktif di FuelCenter`);
  return { id: u.id, known: true };
}
/** Existing row is the very same transfer the app sent (same FT + flow akhir at stored 2-decimal precision). */
const bareFt = (v) => str(v).toUpperCase().replace(/\s+/g, "").replace(/^FT(?=\d)/, "");
/**
 * Alias kode unit APK -> kode master/closing (keputusan Joseph 2026-12-25, ke depan saja):
 * teman tetap pilih FT52xxAMM di APK, server mencatatnya sebagai kode master yang sama
 * dengan closing (A5xx / 5601 / 5602). Data lama tidak disentuh/digabung.
 */
export const FT_ALIAS = {
  "52505AMM": "5601", "2538": "5602",
  "52502AMM": "A502", "52520AMM": "A520", "52528AMM": "A528", "52531AMM": "A531",
  "52533AMM": "A533", "52534AMM": "A534", "52541AMM": "A541",
};
/** Kode master dari kode apa pun yang dikirim APK: FT52528AMM / 52528AMM / A528 -> A528. */
export const masterFtCode = (v) => { const b = bareFt(v); return FT_ALIAS[b] || b; };
/** Semua ejaan kode satu unit (untuk cek duplikat baris manual lama): A528, FTA528, 52528AMM, FT52528AMM. */
const ftVariants = (ke) => {
  const m = masterFtCode(ke), out = new Set([m, "FT" + m]);
  for (const [alias, master] of Object.entries(FT_ALIAS)) if (master === m) { out.add(alias); out.add("FT" + alias); }
  return [...out];
};
export const sameTransferReading = (row, ke, fk) => !!row && masterFtCode(row.ke) === masterFtCode(ke) &&
  Math.round(Number(row.flow_akhir) * 100) === Math.round(Number(fk) * 100);
async function deviceFor(client, kode) {
  const k = str(kode).slice(0, 60); if (!k) return null;
  return (await client.query(
    `INSERT INTO devices (kode_hp, terakhir_aktif) VALUES ($1, now()) ON CONFLICT (kode_hp) DO UPDATE SET terakhir_aktif = now() RETURNING id`, [k])).rows[0].id;
}
async function storageExists(client, kode) { return !!(await client.query("SELECT 1 FROM storages WHERE kode=$1", [kode])).rowCount; }
/**
 * FT dari aplikasi: master memakai kode tanpa awalan FT (2545), aplikasi mengirim FT2545 / FT52505AMM.
 * Cocokkan ke kode master yang ada; yang benar-benar belum ada didaftarkan otomatis sebagai FT aktif
 * (kode tanpa awalan FT) supaya transfer/FM masuk, bukan gagal "belum terdaftar di master storage".
 * Mengembalikan { kode, note } — kode master yang dipakai di data.
 */
export async function ensureFtStorage(client, raw) {
  const sent = str(raw).toUpperCase().replace(/\s+/g, "");
  if (!sent) throw new Bad("FT kosong");
  const bare = sent.replace(/^FT(?=\d)/, "");
  const master = FT_ALIAS[bare] || null;   // FT52528AMM -> A528: input baru langsung kode master, duplikat lama tidak dipakai lagi
  const candidates = master ? [master] : [...new Set([sent, bare])];
  const rows = (await client.query("SELECT kode, jenis, aktif FROM storages WHERE kode = ANY($1)", [candidates])).rows;
  const hit = rows.find((r) => r.kode === (master || bare)) || rows[0];
  if (hit) {
    if (hit.jenis === "FT" && !hit.aktif) {
      await client.query("UPDATE storages SET aktif=true WHERE kode=$1", [hit.kode]);
      return { kode: hit.kode, note: `FT ${hit.kode} diaktifkan lagi di master storage` };
    }
    return { kode: hit.kode, note: hit.kode !== sent ? `FT ${sent} dicatat sebagai ${hit.kode} (kode master)` : null };
  }
  const daftar = master || bare;   // A541 belum ada di master: terdaftar otomatis di sini, tanpa migrasi
  if (!/^[A-Z0-9][A-Z0-9-]{1,19}$/.test(daftar)) throw new Bad(`Kode FT tidak wajar: ${sent.slice(0, 40)}`);
  const ins = (await client.query(
    `INSERT INTO storages (kode, jenis, keterangan, aktif, urut)
     VALUES ($1,'FT','Fuel Truck (otomatis dari aplikasi)',true,(SELECT coalesce(max(urut),0)+1 FROM storages WHERE jenis='FT'))
     ON CONFLICT (kode) DO UPDATE SET aktif=true WHERE storages.jenis='FT' RETURNING kode`, [daftar])).rows[0];
  if (!ins) throw new Bad(`FT ${sent} bentrok dengan master storage bukan FT`);
  return { kode: ins.kode, note: master ? `FT ${sent} dicatat sebagai ${ins.kode} (kode master, didaftarkan otomatis)` : `FT ${ins.kode} didaftarkan otomatis di master storage` };
}

/**
 * Sounding transfer dari aplikasi. APK mengirim tangkiTera = FT login dengan awalan
 * (FT2545 / FT52528AMM), master memakai kode tanpa awalan (2545 / 52528AMM):
 * bandingkan ternormalisasi, kalau tidak sounding FT tujuan terbuang ke keterangan
 * dan kolom Sounding awal/akhir Daftar transfer kosong. Sounding tangki lain
 * (mis. tandon FS13 pilihan lama) tetap hanya dicatat, tidak masuk kolom FT.
 */
export function transferSounding(rec, ke) {
  const tera = str(rec.tangkiTera).toUpperCase();
  const sa = numOrNull(rec.teraAwal, "Sounding awal", R.SND), sb = numOrNull(rec.teraAkhir, "Sounding akhir", R.SND);
  if (sa === null && sb === null) return { a: null, qa: null, b: null, qb: null, note: null };
  if (tera && masterFtCode(tera) !== masterFtCode(ke))   // FT52528AMM = A528: sounding FT tujuan, bukan tangki lain
    return { a: null, qa: null, b: null, qb: null, note: `sounding tangki ${tera}: ${sa ?? "-"} -> ${sb ?? "-"} cm` };
  return { a: sa, qa: numOrNull(rec.teraAwalL, "Liter awal", R.LITER), b: sb, qb: numOrNull(rec.teraAkhirL, "Liter akhir", R.LITER), note: null };
}
/** Liter sounding dari tabel tera server bila APK tidak mengirimnya (tabel FT berawalan FT tidak ketemu di config HP). */
async function fillSoundingLiters(client, ke, snd) {
  if (snd.a !== null && snd.qa === null) snd.qa = await teraQty(client, ke, snd.a, null).catch(() => null);
  if (snd.b !== null && snd.qb === null) snd.qb = await teraQty(client, ke, snd.b, null).catch(() => null);
  return snd;
}
/** Lengkapi sounding baris yang sudah ada (kirim ulang / duplikat manual) tanpa menimpa yang sudah terisi. */
async function completeSounding(client, rowId, snd) {
  if (snd.a === null && snd.b === null) return;
  await client.query(
    `UPDATE transfers SET snd_awal=COALESCE(snd_awal,$2), qty_awal=COALESCE(qty_awal,$3),
       snd_akhir=COALESCE(snd_akhir,$4), qty_akhir=COALESCE(qty_akhir,$5), updated_at=now() WHERE id=$1`,
    [rowId, snd.a, snd.qa, snd.b, snd.qb]);
}

/* ---------- event handlers (each runs inside the event's own transaction, after SAVEPOINT ev) ---------- */
async function applyTransfer(client, rec, ctx) {
  const id = str(rec.id); if (!id) throw new Bad("Transfer tanpa id");
  // same lock as the web saves (fuel.js): fill numbering and the duplicate key cannot race with a web entry
  await client.query("SELECT pg_advisory_xact_lock(hashtext('transfers'))");
  const existingTrf = (await client.query("SELECT * FROM transfers WHERE client_id=$1 AND deleted_at IS NULL", [id])).rows[0];
  if (existingTrf) {
    const sndE = await fillSoundingLiters(client, existingTrf.ke, transferSounding(rec, existingTrf.ke));
    await completeSounding(client, existingTrf.id, sndE);   // baris lama yang sounding-nya terbuang ikut dilengkapi
    const faE = numOrNull(rec.fmAwal, "FM awal", R.FLOW), fkE = numOrNull(rec.fmAkhir, "FM akhir", R.FLOW);
    if (faE === null || fkE === null || fkE < faE) return `record ${id} sudah tersimpan sebelumnya (dikirim ulang), tidak diubah`;
    if (Number(existingTrf.flow_awal) === faE && Number(existingTrf.flow_akhir) === fkE)
      return `record ${id} sudah tersimpan sebelumnya (dikirim ulang), tidak diubah`;
    await client.query("UPDATE transfers SET flow_awal=$2, flow_akhir=$3, updated_at=now() WHERE id=$1", [existingTrf.id, faE, fkE]);
    return `flow transfer diperbarui ${faE}–${fkE} (edit baris yang sama)`;
  }
  const dari = str(rec.tandon).toUpperCase();
  if (!dari) throw new Bad("Transfer tanpa tandon (jalur belum punya tandon default?)");
  if (!str(rec.ft)) throw new Bad("Transfer tanpa FT");
  if (!(await storageExists(client, dari))) throw new Bad(`Tandon ${dari} belum terdaftar di master storage`);
  const ftReg = await ensureFtStorage(client, rec.ft);   // FT baru dari aplikasi: daftar otomatis, transfer tetap masuk
  const ke = ftReg.kode;
  if (dari === ke) throw new Bad("Tandon dan FT sama");
  let fa = numOrNull(rec.fmAwal, "FM awal", R.FLOW);
  const fk = numOrNull(rec.fmAkhir, "FM akhir", R.FLOW);
  if (fk === null) throw new Bad("FM akhir kosong");
  const when = shiftOf(rec.waktu, ctx.cfg);
  const jalur = await resolveJalur(client, rec.jalur, "transfer", null);
  const notes = [...ctx.notes, ...(ftReg.note ? [ftReg.note] : [])];
  if (fa === null) {          // M1: without a flow awal the transfer counts 0 L and escapes the duplicate key; the server knows the jalur's last reading
    if (!jalur) throw new Bad("FM awal kosong dan jalur tidak diisi: flow awal tidak bisa ditentukan");
    const aw = await fmAwalFor(client, jalur, { tanggal: when.tanggal, shift: when.shift });
    if (aw.sumber === "belum ada") throw new Bad(`FM awal kosong dan ${jalur} belum punya flow akhir / setting admin: flow awal tidak bisa ditentukan`);
    fa = aw.awal; notes.push(`FM awal kosong di HP, diisi server ${fa} (${aw.sumber})`);
  }
  if (fk < fa) throw new Bad(`FM akhir (${fk}) lebih kecil dari FM awal (${fa})`);
  if (jalur) {                // L2: keep what the phone sent, but tell the admin when the jalur's tandon has changed since
    const td = (await client.query("SELECT tandon_default FROM jalur WHERE kode=$1", [jalur])).rows[0];
    if (td && td.tandon_default && str(td.tandon_default).toUpperCase() !== dari) notes.push(`tandon ${dari} beda dengan tandon default ${jalur} saat ini (${td.tandon_default})`);
  }
  // fill number of this FT in the shift: 1st transfer into the FT = 1, 2nd = 2
  const n = (await client.query("SELECT count(*)::int c FROM transfers WHERE ke=$1 AND tanggal=$2 AND shift=$3 AND deleted_at IS NULL", [ke, when.tanggal, when.shift])).rows[0].c;
  const pengisian = Math.min(2, n + 1);
  if (n + 1 > 2) notes.push(`pengisian ke-${n + 1} dalam shift (dicatat sebagai 2, periksa)`);
  // sounding FT tujuan (tangkiTera berawalan FT dari APK dinormalisasi di transferSounding)
  const snd = await fillSoundingLiters(client, ke, transferSounding(rec, ke));
  if (snd.note) notes.push(snd.note);
  const [lat, lon, akurasi] = gps(rec);
  const photo = checkPhoto(ctx.photoB64);                 // foto flowmeter akhir (aplikasi baru); rusak = Bad sebelum apa pun ditulis
  const ket = ["[APK" + (rec.appVersion ? " v" + str(rec.appVersion) : "") + "]"].concat(notes.length ? [notes.join("; ")] : []).join(" ");
  // db/020 retired the DB unique index so spreadsheet upload can replace by its new key;
  // field sync keeps the old duplicate rule here, under the same transfers advisory lock.
  const manual = (await client.query(
    `SELECT * FROM transfers WHERE tanggal=$1 AND dari=$2 AND round(flow_awal,2)=$3::numeric AND round(flow_akhir,2)=$4::numeric
       AND upper(regexp_replace(ke,'\\s+','','g')) = ANY($5) AND deleted_at IS NULL ORDER BY created_at ASC, id ASC LIMIT 1`,
    [when.tanggal, dari, Math.round(fa * 100) / 100, Math.round(fk * 100) / 100, ftVariants(ke)])).rows[0];
  if (manual) {
    await completeSounding(client, manual.id, snd);
    const photo2 = checkPhoto(ctx.photoB64);
    if (photo2 && !manual.foto_akhir) {
      const foto = await writePhotoOnce(path.join("transfer", photoDir(when.tanggal)), safeId(id), ctx.eid, photo2);
      await client.query("UPDATE transfers SET foto_akhir=$2 WHERE id=$1 AND foto_akhir IS NULL", [manual.id, foto]);
    }
    return `transfer yang sama sudah ada di Daftar transfer (${dari} ke ${ke}, flow ${fa}–${fk}), tidak diduplikat`;
  }
  const dup = await findTransferNaturalKeyMatch(client, { tanggal: when.tanggal, dari, jalur, flow_awal: fa });
  if (dup) {
    // Sudah diinput manual/upload dengan FT + flow akhir yang sama = transfer yang sama, datanya sudah masuk:
    // jangan ditolak sebagai gagal, lengkapi fotonya bila baris yang ada belum punya.
    if (sameTransferReading(dup, ke, fk)) {
      await completeSounding(client, dup.id, snd);
      const photo2 = checkPhoto(ctx.photoB64);
      if (photo2 && !dup.foto_akhir) {
        const foto = await writePhotoOnce(path.join("transfer", photoDir(when.tanggal)), safeId(id), ctx.eid, photo2);
        await client.query("UPDATE transfers SET foto_akhir=$2 WHERE id=$1 AND foto_akhir IS NULL", [dup.id, foto]);
      }
      return `transfer yang sama sudah ada di Daftar transfer (${dari} ke ${ke}, flow ${fa}–${fk}), tidak diduplikat`;
    }
    throw new Bad(`Duplikat: sudah ada transfer ${dari}${jalur ? " " + jalur : ""} pada ${when.tanggal} dengan flow awal ${fa} ke ${dup.ke} flow akhir ${dup.flow_akhir} (beda dengan kiriman aplikasi ke ${ke} flow akhir ${fk})`);
  }
  let row;
  try {
    row = (await client.query(
      `INSERT INTO transfers (tanggal, shift, pengisian, dari, ke, jalur, flow_awal, flow_akhir, snd_awal, qty_awal, snd_akhir, qty_akhir, keterangan,
                              source, client_id, device_id, lat, lon, akurasi_gps, created_by, waktu_input)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,'APK',$14,$15,$16,$17,$18,$19,($20 || '+08')::timestamptz) ON CONFLICT (client_id) DO NOTHING RETURNING id`,
      [when.tanggal, when.shift, pengisian, dari, ke, jalur, fa, fk, snd.a, snd.qa, snd.b, snd.qb, ket, id, ctx.deviceId, lat, lon, akurasi, ctx.user.id, when.ts])).rows[0];
  } catch (e) {
    // legacy DBs may still have the old unique index until db/020 is applied
    if (e.code === "23505" && /transfers_kunci/.test(e.constraint || e.message)) throw new Bad(`Duplikat: sudah ada transfer ${dari}${jalur ? " " + jalur : ""} pada ${when.tanggal} dengan flow awal ${fa} (mungkin sudah diinput manual)`);
    if (e.code === "23514") throw new Bad("Data transfer melanggar aturan (cek angka flowmeter)");
    throw e;
  }
  if (!row) return `record ${id} sudah tersimpan sebelumnya (dikirim ulang), tidak diubah`;
  // the photo is written only now that the row is ours (same rule as applyFm); older app versions send none
  const foto = photo ? await writePhotoOnce(path.join("transfer", photoDir(when.tanggal)), safeId(id), ctx.eid, photo) : null;
  if (foto) await client.query("UPDATE transfers SET foto_akhir=$2 WHERE id=$1", [row.id, foto]);
  await client.query("INSERT INTO audit_log (user_id, aksi, tabel, record_id, data) VALUES ($1,'TAMBAH','transfers',$2,$3)", [ctx.user.id, row.id, { via: "APK", eid: ctx.eid, ...(foto ? { foto } : {}) }]);
  return notes.join("; ") || null;
}

/** SQL: keterangan with an app marker appended once (a slot typed on the web and completed by the app stays recognisable). */
const APK_TAG = (tag) => `CASE WHEN coalesce(keterangan,'') LIKE '%${tag}%' THEN keterangan ELSE concat_ws(' ', nullif(keterangan,''), '${tag}') END`;
const slotsOf = async (client, when, ft) => (await client.query(
  "SELECT id, pengisian, flow_awal, flow_akhir, foto_awal, foto_akhir FROM ft_reports WHERE tanggal=$1 AND shift=$2 AND ft=$3 AND deleted_at IS NULL ORDER BY pengisian DESC",
  [when.tanggal, when.shift, ft])).rows;

/**
 * Which FT report slot an FM AKHIR closes (pure; slots ordered by pengisian DESC). The meter only goes up within a shift, so the slot
 * opened by the paired FM awal is the open one (flow awal set, flow akhir empty) with the highest flow awal not above the reading.
 * Returns { slot, mode }: mode 'fill' (write flow akhir), 'below' (open slot exists but the reading is below its flow awal: do not fill),
 * 'closed' (no open slot; slot = latest, never overwritten), 'new' (no slot at all).
 */
export function pickAkhirSlot(slots, fm) {
  const open = slots.filter((s) => s.flow_akhir === null && s.flow_awal !== null);
  const fit = open.filter((s) => Number(s.flow_awal) <= fm).sort((a, b) => Number(b.flow_awal) - Number(a.flow_awal) || b.pengisian - a.pengisian)[0];
  if (fit) return { slot: fit, mode: "fill" };
  const empty = slots.find((s) => s.flow_akhir === null && s.flow_awal === null);
  if (empty) return { slot: empty, mode: "fill" };
  if (open.length) return { slot: open[0], mode: "below" };
  return slots.length ? { slot: slots[0], mode: "closed" } : { slot: null, mode: "new" };
}
/**
 * Which slot an FM AWAL belongs to (pure). A slot still waiting for its flow awal: first one whose flow akhir (sent earlier by the
 * paired FM akhir) is at or above the reading - the closest one -, else the latest with no readings at all. Mode 'fill' / 'above'
 * (a waiting slot exists but its flow akhir is below the reading) / 'closed' (slot = latest) / 'new'.
 */
export function pickAwalSlot(slots, fm) {
  const waiting = slots.filter((s) => s.flow_awal === null);
  const fit = waiting.filter((s) => s.flow_akhir !== null && Number(s.flow_akhir) >= fm).sort((a, b) => Number(a.flow_akhir) - Number(b.flow_akhir) || b.pengisian - a.pengisian)[0];
  if (fit) return { slot: fit, mode: "fill" };
  const empty = waiting.find((s) => s.flow_akhir === null);
  if (empty) return { slot: empty, mode: "fill" };
  if (waiting.length) return { slot: waiting[0], mode: "above" };
  return slots.length ? { slot: slots[0], mode: "closed" } : { slot: null, mode: "new" };
}

async function applyFm(client, rec, ctx) {
  const id = str(rec.id); if (!id) throw new Bad("FM akhir tanpa id");
  if (!str(rec.ft)) throw new Bad("FT (kosong) belum terdaftar di master storage");
  const ftReg = await ensureFtStorage(client, rec.ft);
  const ft = ftReg.kode;
  const fm = numOrNull(rec.fmAkhir, "FM akhir", R.FLOW); if (fm === null) throw new Bad("FM akhir kosong");
  const when = shiftOf(rec.waktu, ctx.cfg), notes = [...ctx.notes, ...(ftReg.note ? [ftReg.note] : [])];
  const photo = checkPhoto(ctx.photoB64);                 // a broken photo is a Bad before anything is written
  const [lat, lon, akurasi] = gps(rec);
  await client.query("SELECT pg_advisory_xact_lock(hashtext('ft_reports'))");    // same lock as the web FT saves
  const ins = (await client.query(
    `INSERT INTO flowmeter_readings (client_id, waktu, ft, fm_akhir, keterangan, foto_path, device_id, lat, lon, akurasi_gps, created_by)
     VALUES ($1, ($2 || '+08')::timestamptz, $3,$4,$5,NULL,$6,$7,$8,$9,$10) ON CONFLICT (client_id) DO NOTHING RETURNING id`,
    [id, when.ts, ft, fm, str(rec.keterangan) || null, ctx.deviceId, lat, lon, akurasi, ctx.user.id])).rows[0];
  if (!ins) return `record ${id} sudah tersimpan sebelumnya (dikirim ulang), tidak diubah`;    // the stored reading and its photo stay
  // the photo is written only now that the row is ours, under a name nothing else uses
  const foto = photo ? await writePhotoOnce(photoDir(when.tanggal), safeId(id), ctx.eid, photo) : null;
  if (foto) await client.query("UPDATE flowmeter_readings SET foto_path=$2 WHERE id=$1", [ins.id, foto]);
  // The reading closes the FT's running slot in this shift; manual entries are never overwritten.
  const { slot, mode } = pickAkhirSlot(await slotsOf(client, when, ft), fm);
  let linked = null, own = false;     // own = this reading's FM akhir is the one stored on the slot (so its photo may be linked too)
  if (mode === "new") {
    linked = (await client.query("INSERT INTO ft_reports (tanggal, shift, pengisian, ft, flow_akhir, keterangan, created_by) VALUES ($1,$2,1,$3,$4,'[APK] FM akhir',$5) RETURNING id", [when.tanggal, when.shift, ft, fm, ctx.user.id])).rows[0].id; own = true;
    notes.push("slot laporan FT dibuat dari FM akhir (isi flow awal di web)");
  } else if (mode === "fill") {
    await client.query(`UPDATE ft_reports SET flow_akhir=$2, updated_by=$3, updated_at=now(), keterangan=${APK_TAG("[APK] FM akhir")} WHERE id=$1`, [slot.id, fm, ctx.user.id]); linked = slot.id; own = true;
  } else if (mode === "below") {      // H2: a flow akhir below the slot's flow awal would give a negative qty and inflate stock
    notes.push(`FM akhir ${fm} lebih kecil dari flow awal laporan FT pengisian ${slot.pengisian} (${slot.flow_awal}): tidak diisi ke laporan, periksa`);
  } else if (Number(slot.flow_akhir) !== fm) {
    linked = slot.id; notes.push(`laporan FT sudah berisi FM akhir ${slot.flow_akhir}, tidak ditimpa (kiriman aplikasi: ${fm})`);
  } else { linked = slot.id; own = true; }
  if (linked) await client.query("UPDATE flowmeter_readings SET ft_report_id=$2 WHERE id=$1", [ins.id, linked]);
  if (mode === "below") await client.query("UPDATE flowmeter_readings SET keterangan=concat_ws(' ', keterangan, $2::text) WHERE id=$1", [ins.id, `[tidak masuk laporan FT: di bawah flow awal ${slot.flow_awal}]`]);
  if (linked && own && foto) await client.query("UPDATE ft_reports SET foto_akhir=COALESCE(foto_akhir,$2) WHERE id=$1", [linked, foto]);
  const sndClose = numOrNull(rec.soundingClosing ?? rec.soundingAkhir, "Sounding closing", R.SND);
  if (linked && sndClose !== null) {
    let qtyClose = numOrNull(rec.soundingClosingL ?? rec.soundingAkhirL, "Liter closing", R.LITER);
    if (qtyClose === null) qtyClose = await teraQty(client, ft, sndClose, null).catch(() => null);
    await client.query("UPDATE ft_reports SET sounding=$2, sounding_qty=COALESCE($3,sounding_qty) WHERE id=$1", [linked, sndClose, qtyClose]);
    if (qtyClose !== null) notes.push(`sounding closing ${sndClose} cm = ${Math.round(qtyClose)} L`);
  }
  if (rec.buatForm) {
    try {
      await client.query(`ALTER TABLE rekapan_forms ADD COLUMN IF NOT EXISTS operator text DEFAULT ''`);
      await client.query(`ALTER TABLE rekapan_forms ADD COLUMN IF NOT EXISTS fuelman_pendamping text DEFAULT ''`);
      await client.query(`ALTER TABLE rekapan_forms ADD COLUMN IF NOT EXISTS sounding_closing numeric`);
      await client.query(`ALTER TABLE rekapan_forms ADD COLUMN IF NOT EXISTS sounding_qty numeric`);
      const fid = `${ft}|${when.tanggal}|${when.shift}`;
      const ex = (await client.query("SELECT * FROM rekapan_forms WHERE id=$1", [fid])).rows[0];
      const qtyClose2 = sndClose === null ? null : (numOrNull(rec.soundingClosingL, "Liter closing", R.LITER) ?? await teraQty(client, ft, sndClose, null).catch(() => null));
      if (!ex) {
        const fts = (await client.query("SELECT kode FROM storages WHERE jenis='FT' AND aktif ORDER BY urut NULLS LAST, kode")).rows.map((r) => canonFt(r.kode)).filter((k,i,a)=>a.indexOf(k)===i);
        const idx = Math.max(0, fts.indexOf(ft)), total = Math.max(fts.length, idx + 1);
        const days = Math.round((Date.parse(when.tanggal) - Date.parse("2026-12-01")) / 864e5);
        const no = Math.max(1, ((days * 2) + (when.shift - 1)) * total + idx + 1);
        const creator = str(rec.nama) || (await client.query("SELECT nama FROM users WHERE id=$1", [ctx.user.id])).rows[0]?.nama || "";
        await client.query(`INSERT INTO rekapan_forms (id,no,ft,tanggal,shift,gl,created_by,operator,fuelman_pendamping,sounding_closing,sounding_qty,hist)
          VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12::jsonb) ON CONFLICT (id) DO NOTHING`,
          [fid, no, ft, when.tanggal, when.shift, "", creator, str(rec.operator), str(rec.fuelmanPendamping), sndClose, qtyClose2,
           JSON.stringify([{ t: new Date().toISOString(), aksi: "Form dibuat dari APK (Buat Form)", oleh: creator }])]);
        notes.push("form refueling dibuat, menunggu cek admin");
      } else if (ex.status === "MENUNGGU CHECK") {
        await client.query("UPDATE rekapan_forms SET operator=$2, fuelman_pendamping=$3, sounding_closing=COALESCE($4,sounding_closing), sounding_qty=COALESCE($5,sounding_qty) WHERE id=$1",
          [fid, str(rec.operator), str(rec.fuelmanPendamping), sndClose, qtyClose2]);
        notes.push("form refueling diperbarui dari APK");
      }
    } catch (e) { notes.push("form belum bisa dibuat: " + e.message); }
  }
  await client.query("INSERT INTO audit_log (user_id, aksi, tabel, record_id, data) VALUES ($1,'TAMBAH','flowmeter_readings',$2,$3)", [ctx.user.id, ins.id, { via: "APK", eid: ctx.eid }]);
  return notes.join("; ") || null;
}

/** FM awal (new in the patched web app): sets flow_awal of the FT's running slot and keeps the photo as foto_awal. Never overwrites a typed value. */
async function applyFmAwal(client, rec, ctx) {
  const id = str(rec.id); if (!id) throw new Bad("FM awal tanpa id");
  if (!str(rec.ft)) throw new Bad("FT (kosong) belum terdaftar di master storage");
  const ftReg = await ensureFtStorage(client, rec.ft);
  const ft = ftReg.kode;
  const fm = numOrNull(rec.fmAwal, "FM awal", R.FLOW); if (fm === null) throw new Bad("FM awal kosong");
  const when = shiftOf(rec.waktu, ctx.cfg), notes = [...ctx.notes, ...(ftReg.note ? [ftReg.note] : [])];
  const photo = checkPhoto(ctx.photoB64);
  await client.query("SELECT pg_advisory_xact_lock(hashtext('ft_reports'))");
  const { slot, mode } = pickAwalSlot(await slotsOf(client, when, ft), fm);
  if (mode === "above") throw new Bad(`FM awal (${fm}) lebih besar dari FM akhir yang sudah ada (${slot.flow_akhir})`);
  // all checks passed: keep the photo (never overwriting a file) and link it where it belongs
  const foto = photo ? await writePhotoOnce(photoDir(when.tanggal), safeId(id), ctx.eid, photo) : null;
  let target = slot ? slot.id : null, linkedFoto = null;
  if (mode === "new") {
    target = (await client.query("INSERT INTO ft_reports (tanggal, shift, pengisian, ft, flow_awal, foto_awal, keterangan, created_by) VALUES ($1,$2,1,$3,$4,$5,'[APK] FM awal',$6) RETURNING id", [when.tanggal, when.shift, ft, fm, foto, ctx.user.id])).rows[0].id;
    linkedFoto = foto; notes.push("slot laporan FT dibuat dari FM awal");
  } else if (mode === "fill") {
    linkedFoto = (await client.query(`UPDATE ft_reports SET flow_awal=$2, foto_awal=COALESCE(foto_awal,$3), updated_by=$4, updated_at=now(), keterangan=${APK_TAG("[APK] FM awal")} WHERE id=$1 RETURNING foto_awal`, [slot.id, fm, foto, ctx.user.id])).rows[0].foto_awal;
  } else if (Number(slot.flow_awal) === fm) {
    linkedFoto = (await client.query("UPDATE ft_reports SET foto_awal=COALESCE(foto_awal,$2) WHERE id=$1 RETURNING foto_awal", [slot.id, foto])).rows[0].foto_awal;
  } else notes.push(`laporan FT sudah berisi FM awal ${slot.flow_awal}, tidak ditimpa (kiriman aplikasi: ${fm})`);
  if (foto && linkedFoto !== foto) ctx.fotoEvent = foto;          // not on the slot: keep its path on the event so the admin still sees it
  await client.query("INSERT INTO audit_log (user_id, aksi, tabel, record_id, data) VALUES ($1,'UBAH','ft_reports',$2,$3)", [ctx.user.id, target, { via: "APK", eid: ctx.eid, fm_awal: fm }]);
  return notes.join("; ") || null;
}

/* Refuel mirror (L3): the status never goes backwards. The records carry no "status changed at" time (the deletion has none), so the
   app's own life cycle decides: BELUM TERKIRIM / TERTAHAN / DITOLAK SERVER (still in the queue, latest wins) < TERINPUT < DIHAPUS DI HP. */
const STATUS_RANK_SQL = (col) => `(CASE upper(coalesce(${col},'')) WHEN 'DIHAPUS DI HP' THEN 3 WHEN 'DIHAPUS ADMIN' THEN 3 WHEN 'TERINPUT' THEN 2 WHEN '' THEN 0 ELSE 1 END)`;
const lenient = (f) => { try { return f(); } catch { return null; } };   // a mirror row is not worth rejecting for a GPS glitch

async function upsertSs6FromApk(client, type, rec, status) {
  const id = str(rec.id), cn = str(rec.cn), ft = str(rec.ft);
  if (!id || !cn || !ft) return;
  let when; try { when = shiftOf(rec.waktuIsi, {}); } catch { return; }
  const vol = type === "hapus" || status === "DIHAPUS DI HP" ? 0 : numOrNull(rec.volume, "Volume");
  if (vol === null) return;
  let fuelman = str(rec.nama) || null;
  if (!fuelman && str(rec.nrp)) {
    const u = (await client.query("SELECT nama FROM users WHERE nrp=$1", [str(rec.nrp)])).rows[0];
    fuelman = u ? u.nama : null;
  }
  await client.query(
    `INSERT INTO ss6_transactions (transaction_id, unit_raw, tanggal, shift, jam, volume, hm, gas_station, lokasi, fuelman, input_by, dibuat_pada)
     VALUES ($1,$2,$3,$4,$5::time,$6,$7,$8,$9,$10,$11,now())
     ON CONFLICT (transaction_id) DO UPDATE SET unit_raw=EXCLUDED.unit_raw, tanggal=EXCLUDED.tanggal, shift=EXCLUDED.shift,
       jam=EXCLUDED.jam,
       volume=CASE WHEN ss6_transactions.batch_id IS NOT NULL THEN 0 ELSE EXCLUDED.volume END,
       hm=EXCLUDED.hm, gas_station=EXCLUDED.gas_station,
       lokasi=EXCLUDED.lokasi, fuelman=COALESCE(EXCLUDED.fuelman, ss6_transactions.fuelman), input_by=EXCLUDED.input_by`,
    ["APK-" + id, cn, when.tanggal, when.shift, String(when.ts).slice(11, 19), vol,
     numOrNull(rec.hm, "HM"), ft, str(rec.lokasi) || null, fuelman, str(rec.nrp) || null]);
  await client.query(
    `UPDATE ss6_transactions t SET unit_id=a.unit_id FROM unit_aliases a
      WHERE t.transaction_id=$1 AND upper(regexp_replace(a.alias,'[^A-Z0-9]','','g'))=upper(regexp_replace(t.unit_raw,'[^A-Z0-9]','','g'))`,
    ["APK-" + id]).catch(() => {});
}
async function applyRefuel(client, type, rec, ctx) {   // mirror only: the official refuel record lives in the company SS6 system
  const id = str(rec.id); if (!id) throw new Bad("Refuel tanpa id");
  // Kontrol admin Belum Terkirim: hapus/edit admin tidak boleh ditimpa kiriman ulang HP.
  const lama = (await client.query("SELECT status FROM refuel_mirror WHERE client_id=$1", [id])).rows[0];
  if (lama && String(lama.status || "").toUpperCase() === "DIHAPUS ADMIN") return "sudah dihapus admin, tidak dimasukkan lagi";
  if (lama && String(lama.status || "").toUpperCase() === "EDIT ADMIN" && type !== "hapus") return "sudah diedit admin, nilai admin dipertahankan";
  let waktu = null; try { waktu = parseWaktu(rec.waktuIsi).iso + "+08"; } catch { /* keep null */ }
  // Unit+FT+volume+tanggal yang sama dengan baris yang sudah dihapus admin: id baru tidak boleh menghidupkannya lagi.
  if (type !== "hapus" && waktu) {
    const bekas = await sudahDihapusAdmin(client, { cn: str(rec.cn), ft: str(rec.ft), volume: rec.volume, tanggal: parseWaktu(rec.waktuIsi).date });
    if (bekas) return "sama dengan data yang sudah dihapus admin, tidak dimasukkan lagi";
  }
  const status = type === "hapus" ? "DIHAPUS DI HP" : str(rec.status) || null;
  const keep = `${STATUS_RANK_SQL("EXCLUDED.status")} >= ${STATUS_RANK_SQL("refuel_mirror.status")}`;
  await client.query(
    `INSERT INTO refuel_mirror (client_id, waktu_isi, nrp, ft, cn, lokasi, hm, volume, status, cara_kirim, lat, lon)
     VALUES ($1,$2::timestamptz,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)
     ON CONFLICT (client_id) DO UPDATE SET status = CASE WHEN ${keep} THEN EXCLUDED.status ELSE refuel_mirror.status END,
       cara_kirim=COALESCE(NULLIF(EXCLUDED.cara_kirim,''), refuel_mirror.cara_kirim), volume=EXCLUDED.volume, hm=EXCLUDED.hm`,
    [id, waktu, str(rec.nrp) || null, str(rec.ft) || null, str(rec.cn) || null, str(rec.lokasi) || null, numOrNull(rec.hm, "HM"), numOrNull(rec.volume, "Volume"),
     status, str(rec.cara) || null, lenient(() => numOrNull(rec.lat, "lat", R.LAT)), lenient(() => numOrNull(rec.lon, "lon", R.LON))]);
  await upsertSs6FromApk(client, type, rec, status);   // satu input APK: SS6 perusahaan + Pengeluaran SS6 FuelCenter
  return "masuk Pengeluaran SS6 FuelCenter";
}


/**
 * Verifikasi JWT FuelCenter di dalam event receiving (§3.4): token diverifikasi seperti auth()
 * (server.js) — mode diambil dari JWT hasil decode, bukan dari isi event. Hanya fieldReceiver yang lolos.
 * Duplikasi ~10 baris verifikasi dengan sengaja: auth() tinggal di server.js yang mengimpor sync.js,
 * jadi mengekstraknya menjadi fungsi bersama akan membuat impor melingkar.
 */
async function verifyReceivingJwt(client, fcJwt) {
  if (!fcJwt || typeof fcJwt !== "string") throw new Bad("Sesi FuelCenter tidak ada di event. Login ulang di fuel-web lalu kirim ulang.");
  let p;
  try { p = jwt.verify(fcJwt, process.env.JWT_SECRET); } catch { throw new Bad("Sesi FuelCenter kedaluwarsa atau tidak valid. Login ulang di fuel-web lalu kirim ulang."); }
  const u = (await client.query("SELECT id, nrp, nama, role, mode, aktif, boleh_terima, token_version FROM users WHERE id=$1", [p.sub])).rows[0];
  if (!u || !u.aktif) throw new Bad("Sesi FuelCenter tidak valid. Login ulang di fuel-web lalu kirim ulang.");
  if ((p.tv || 0) !== u.token_version) throw new Bad("Sesi FuelCenter sudah dicabut. Login ulang di fuel-web lalu kirim ulang.");
  // mode sesi dari token, tidak pernah lebih longgar dari mode akun (rumus yang sama seperti effectiveMode di server.js)
  u.mode = u.role === "FUELMAN" ? (p.mode === "RECEIVING" && u.boleh_terima === true ? "RECEIVING" : "TRANSFER")
    : u.mode && u.mode !== "GENERAL" ? u.mode : ["GENERAL", "TRANSFER", "RECEIVING"].includes(p.mode) ? p.mode : "GENERAL";
  if (!fieldReceiver(u)) throw new Bad(refuseReceiving(u));
  return u;
}

/**
 * Event /sync tipe "receiving" (§3.4): satu jalur simpan fuel-web (B2). Berjalan di dalam transaksi
 * event (setelah SAVEPOINT ev): foto dicek dulu, lalu saveReceiving yang dipakai bersama POST,
 * lalu kedua foto ditulis + 2 baris receiving_photos — semuanya atomik (gagal satu = rollback semua).
 */
async function applyReceiving(client, rec, ctx) {
  const user = await verifyReceivingJwt(client, ctx.fcJwt);
  const photos = ctx.photos;
  if (!Array.isArray(photos) || photos.length !== 2) throw new Bad("Foto penerimaan wajib — 2 foto: flowmeter akhir dan sample.");
  const checked = photos.map((b64) => {
    const ph = checkPhoto(b64);
    if (!ph) throw new Bad("Foto penerimaan wajib — 2 foto: flowmeter akhir dan sample.");
    return ph;
  });
  await client.query("SELECT pg_advisory_xact_lock(hashtext('receivings'))");   // kunci yang sama seperti simpan web
  const [lat, lon, akurasi] = gps(rec);
  const saved = await saveReceiving(client, rec, user, { field: true, source: "WEB", clientId: ctx.eid, deviceId: ctx.deviceId, lat, lon, akurasi });
  if (saved.already) return `record ${ctx.eid} sudah tersimpan sebelumnya (dikirim ulang), tidak diubah`;
  const tanggal = String(saved.tanggal || "").slice(0, 10);
  const paths = [];
  for (let i = 0; i < 2; i++) paths.push(await writePhotoOnce(photoDir(tanggal), `${safeId(ctx.eid)}-s${i + 1}`, ctx.eid, checked[i]));
  await client.query("INSERT INTO receiving_photos (receiving_id, slot, foto_path) VALUES ($1,1,$2),($1,2,$3) ON CONFLICT (receiving_id, slot) DO NOTHING", [saved.id, paths[0], paths[1]]);
  ctx.fotoEvent = paths[0];   // sync_events.foto_path = foto slot 1 (flowmeter akhir)
  return null;
}

const TIMED = new Set(["transfer", "fm", "fmawal"]);   // events whose `waktu` is a phone-clock reading that decides date/shift

/**
 * One event, in its own transaction; the handler runs after SAVEPOINT ev. Returns { ack } — ack=false only for server-side faults.
 * Bad data and Postgres class 22/23 errors roll back to the savepoint and are stored (reason + photo) and acknowledged.
 */
export async function processEvent(pool, ev, ctx0) {
  if (!ev || typeof ev !== "object" || typeof ev.eid !== "string" || !ev.eid || ev.eid.length > 200 || ev.eid !== ev.eid.replace(BAD_CHARS, "") || typeof ev.type !== "string") return { ack: false, ignored: true };
  const eid = ev.eid, type = ev.type.replace(BAD_CHARS, "").slice(0, 40);
  const rec = ev.record && typeof ev.record === "object" && !Array.isArray(ev.record) ? pgSafe(ev.record) : {};
  const now = ctx0.now || Date.now();
  // T1c: eid yang pernah diproses SUKSES di-ack sebagai repeat; untuk tipe receiving, baris yang
  // error-nya NOT NULL diproses ULANG saat dikirim ulang dengan eid yang sama (bukan di-ack repeat).
  const done = (await pool.query("SELECT diproses, error FROM sync_events WHERE eid=$1", [eid])).rows[0];
  if (done && done.diproses && (type !== "receiving" || !done.error)) return { ack: true, repeat: true };
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const deviceId = await deviceFor(client, ctx0.device);
    await client.query("INSERT INTO sync_events (eid, tipe, device_id, payload) VALUES ($1,$2,$3,$4) ON CONFLICT (eid) DO NOTHING", [eid, type, deviceId, { type, record: rec }]);
    await client.query("SAVEPOINT ev");
    let note = null, error = null, foto = null, queuedEid = null;
    try {
      const ctx = { ...ctx0, deviceId, eid, now, notes: [], photoB64: ev.photoB64, photos: ev.photos, fcJwt: ev.fcJwt, fotoEvent: null, user: null };
      if (TIMED.has(type)) { ctx.user = await userFor(client, rec.nrp); ctx.notes = clockNotes(rec.waktu, now, ctx0.cfg || {}); }
      if (type === "transfer") note = await applyTransfer(client, rec, ctx);
      else if (type === "fm") note = await applyFm(client, rec, ctx);
      else if (type === "fmawal") note = await applyFmAwal(client, rec, ctx);
      else if (["refuel", "pending", "terinput", "hapus"].includes(type)) {
        // BBM hold: new refuel inputs go to the review queue (sheet INPUT TAHAN) instead of
        // the mirror; the phone is still told the event was received (it stops retrying).
        if (ctx0.cfg && ctx0.cfg.tahanBBM) {
          const q = await queueBbm(client, type, rec, ctx);
          // The forward needs the QUEUE key (rec.id), not the sync event id: the app sends
          // event eids like `r:<id>:TERINPUT` while bbm_review.client_id is rec.id. Passing
          // the event eid made forwardToSheet look up a row that never exists (silent skip).
          if (q.queued) { note = q.note; if (q.forward) queuedEid = str(rec.id) || eid; }
          else note = await applyRefuel(client, type, rec, ctx);
        } else note = await applyRefuel(client, type, rec, ctx);
      }
      else if (type === "receiving") note = await applyReceiving(client, rec, ctx);
      else if (type === "master") note = null;
      else note = `tipe event tidak dikenal: ${type}`;
      foto = ctx.fotoEvent;
    } catch (e) {
      error = badReason(e);
      if (error === null) throw e;                       // server fault: whole transaction rolled back, the phone retries
      await client.query("ROLLBACK TO SAVEPOINT ev");    // nothing of the event is applied; the event row itself stays
      if (type === "receiving" && Array.isArray(ev.photos)) {
        for (let i = 0; i < ev.photos.length; i++) {   // simpan tiap foto yang masih valid sebagai bukti
          const rp = await saveRejectedPhoto(eid, ev.photos[i], now, `${safeId(eid)}-s${i + 1}`);
          if (rp && !foto) foto = rp;                 // foto_path event = foto pertama yang tersimpan
        }
      } else foto = await saveRejectedPhoto(eid, ev.photoB64, now);
    }
    if (foto) await client.query("UPDATE sync_events SET diproses=now(), error=$2, catatan=$3, foto_path=$4, payload=$5 WHERE eid=$1", [eid, error, error ? null : note, foto, { type, record: rec }]);
    else await client.query("UPDATE sync_events SET diproses=now(), error=$2, catatan=$3, payload=$4 WHERE eid=$1", [eid, error, error ? null : note, { type, record: rec }]);
    await client.query("COMMIT");
    return error ? { ack: true, error } : (queuedEid ? { ack: true, queued: queuedEid } : { ack: true });
  } catch (e) {
    await client.query("ROLLBACK").catch(() => {});
    throw e;
  } finally { client.release(); }
}

/**
 * Admin reprocess of an acknowledged-but-rejected event (transfer/fm/fmawal): the phone already dropped it from
 * its queue, but payload + rejected photo are kept in sync_events. After the cause is fixed (NRP activated,
 * master completed, duplicate row removed) this runs the same event again so the data reaches Daftar transfer
 * without re-entry on the phone. Returns processEvent's { ack, error? }.
 */
export async function reprocessSyncEvent(pool, eid) {
  const row = (await pool.query("SELECT eid, tipe, payload, foto_path, error FROM sync_events WHERE eid=$1", [eid])).rows[0];
  if (!row) throw new Bad("Event tidak ditemukan");
  if (!row.error) throw new Bad("Event ini tidak gagal, tidak perlu diproses ulang");
  if (!TIMED.has(row.tipe)) throw new Bad(`Event tipe ${row.tipe} tidak bisa diproses ulang dari sini`);
  const rec = (row.payload && row.payload.record) || {};
  let photoB64 = null;
  if (row.foto_path) { const buf = await PHOTOS.get(row.foto_path).catch(() => null); if (buf) photoB64 = buf.toString("base64"); }
  await pool.query("UPDATE sync_events SET diproses=NULL, error=NULL, catatan=NULL WHERE eid=$1", [eid]);
  return processEvent(pool, { eid, type: row.tipe, record: rec, photoB64 },
    { device: str(rec.device), cfg: await appCfg(pool), now: Date.now() });
}

/* ---------- config for the app ---------- */
// Daftar FT BIB untuk dropdown login APK/fuel-web. Aplikasi mengambilnya langsung dari SS6
// (GET /home/ft); bila SS6 tidak terjangkau dari HP, useList jatuh ke config.master.BIB.ft.
// Dulu master selalu {} sehingga dropdown kosong dan teman tidak bisa pilih FT / masuk.
// Isi dari SS6 publik (tanpa login), di-cache 6 jam; bila SS6 mati, daftar terakhir yang
// diketahui (dicek 2027-01-02, 36 kode) tetap dikirim supaya pilihan FT tidak kosong.
export const FT_BIB_FALLBACK = ["FS 0002", "FS0001", "FS10", "FS11", "FT-012", "FT-014", "FT-13", "FT-BIB-120",
  "FT2505", "FT2506", "FT2514", "FT2519", "FT2522", "FT2527", "FT2538", "FT2544", "FT2545", "FT2549",
  "FT2550", "FT2552", "FT2553", "FT2558", "FT2562", "FT2603", "FT2609", "FT2627", "FT2633", "FT2635",
  "FT52502AMM", "FT52505AMM", "FT52520AMM", "FT52528AMM", "FT52531AMM", "FT52533AMM", "FT52534AMM", "FT52541AMM"];
let ftBibCache = { at: 0, list: null };
export async function ftBibList(fetchFn = fetch) {
  if (ftBibCache.list && Date.now() - ftBibCache.at < 6 * 3600e3) return ftBibCache.list;
  try {
    const r = await fetchFn("https://api.ppa-bib.net/refueling-api/api/home/ft",
      { headers: { accept: "application/json" }, signal: AbortSignal.timeout(3000) });
    const j = r && r.ok ? await r.json() : null;
    const list = Array.isArray(j) ? j.map((x) => String((x && x.code_number) || "").trim()).filter(Boolean) : [];
    if (list.length >= 10) { ftBibCache = { at: Date.now(), list }; return list; }
  } catch { /* SS6 tidak terjangkau: pakai cache lama / fallback di bawah */ }
  return ftBibCache.list || FT_BIB_FALLBACK;
}
const teraWideCache = new WeakMap(); // pool -> Map(kode -> {at, table}); tera jarang berubah, hemat egress
export async function buildConfig(pool, ft) {
  const cfg = await appCfg(pool);
  // only jalur the app can really use: active, meant for transfer, with an active tandon as source
  const jl = (await pool.query(`SELECT j.kode, j.tandon_default AS tandon FROM jalur j JOIN storages s ON s.kode = j.tandon_default AND s.jenis='MAINTANK' AND s.aktif
                                WHERE j.aktif AND j.transfer ORDER BY j.urut NULLS LAST, j.kode`)).rows;
  const jalur = [];
  for (const j of jl) jalur.push({ jalur: j.kode, aktif: true, tandon: j.tandon, tangkiTera: j.tandon, fmAwal: (await fmAwalFor(pool, j.kode)).awal });   // admin setting or last flow akhir
  // tera tables for the tanks the app can calibrate: its own FT and the tandon of the listed jalur
  const codes = new Set(jalur.map((j) => j.tandon)); const f = str(ft).toUpperCase().replace(/\s+/g, ""); if (f) { codes.add(f); codes.add(f.replace(/^FT(?=\d)/, "")); codes.add(masterFtCode(f)); }
  const teraWide = {};
  let teraCache = teraWideCache.get(pool);
  if (!teraCache) { teraCache = new Map(); teraWideCache.set(pool, teraCache); }
  for (const kode of codes) {
    const cacheKey = kode.toUpperCase();
    const hit = teraCache.get(cacheKey);
    if (hit && Date.now() - hit.at < 6 * 3600e3) {
      if (hit.table) teraWide[cacheKey] = hit.table;
    } else {
      if (!(await storageExists(pool, kode))) { teraCache.set(cacheKey, { at: Date.now(), table: null }); continue; }
      const tc = await tableCode(pool, kode);
      const pts = (await pool.query("SELECT dip_cm::float d, liter::float l FROM tera_points WHERE kode_tera=$1 ORDER BY dip_cm", [tc])).rows;
      if (!pts.length) { teraCache.set(cacheKey, { at: Date.now(), table: null }); continue; }
      const koef = (await pool.query("SELECT koefisien::float k FROM tera_coefficients WHERE kode_tera=$1", [tc])).rows[0];
      const v = []; for (const p of pts) v[Math.round(p.d * 10)] = Math.round(p.l);
      for (let i = 0; i < v.length; i++) if (v[i] === undefined) v[i] = null;
      teraWide[cacheKey] = { s: -(koef ? koef.k : 0), d: 0.1, v };       // liters at cm = s + i*d
      teraCache.set(cacheKey, { at: Date.now(), table: teraWide[cacheKey] });
    }
    // APK mencari tabel dengan kode FT login berawalan FT (FT2545), master tanpa awalan (2545): beri aliasnya
    if (!/^FS\d/i.test(kode) && !/^FT(?=\d)/i.test(kode)) teraWide["FT" + kode.toUpperCase()] = teraWide[kode.toUpperCase()];
    // APK login FT52528AMM mencari tabel dengan kode itu, master A528: beri kunci aliasnya juga
    for (const [alias, master] of Object.entries(FT_ALIAS)) if (master === kode.toUpperCase()) { teraWide[alias] = teraWide[kode.toUpperCase()]; teraWide["FT" + alias] = teraWide[kode.toUpperCase()]; }
  }
  return { ok: true, jalur, tera: {}, teraWide, toleransi: cfg.toleransi, satuanTera: "cm", jedaKembar: cfg.jedaKembar, blokirKembar: !!cfg.blokirKembar, tahanPenerimaan: !!cfg.tahanPenerimaan, tahanBBM: !!cfg.tahanBBM, master: { BIB: { ft: await ftBibList() } }, lastHm: {}, title: "Fuel SS6", version: 1 };
}

/* ---------- limits (in memory, per client address) ---------- */
const KEY_LIMIT = 30, KEY_WINDOW = 10 * 60e3;
const EV_LIMIT = () => Number(process.env.SYNC_MAX_EVENTS_10M) || 3000, EV_WINDOW = 10 * 60e3;
const PHOTO_LIMIT = () => Number(process.env.SYNC_MAX_PHOTOS_DAY) || 6000, PHOTO_WINDOW = 24 * 3600e3;
const badKeyHits = new Map(), evHits = new Map(), photoHits = new Map();
const ipOf = clientIp;   // cf-connecting-ip; X-Forwarded-For only from the internal /rpc hop
const recent = (ip, now = Date.now()) => { const a = (badKeyHits.get(ip) || []).filter((t) => now - t < KEY_WINDOW); if (a.length) badKeyHits.set(ip, a); else badKeyHits.delete(ip); return a; };
/** Fixed-window counter: true when n more fit under the limit; counted unless dry. */
export function takeQuota(map, key, n, limit, windowMs, now = Date.now(), dry = false) {
  if (map.size > 10000) for (const [k, b] of map) if (now - b.start >= windowMs) map.delete(k);
  let b = map.get(key); if (!b || now - b.start >= windowMs) b = { start: now, n: 0 };
  if (b.n + n > limit) return false;
  if (!dry) { b.n += n; map.set(key, b); }
  return true;
}


const FLOW_BREAK = /beda dengan flow akhir sebelumnya/;   // pesan fieldChecks saat rantai flow putus
/** Urutkan event receiving dalam satu batch berdasarkan createdAt menaik (stabil, M4); event lain tidak diurutkan ulang. */
function orderReceivingByCreatedAt(events) {
  const recv = events.map((e, i) => ({ e, i })).filter(({ e }) => e && e.type === "receiving");
  recv.sort((a, b) => {
    const ta = Date.parse(a.e.createdAt), tb = Date.parse(b.e.createdAt);
    const ka = Number.isFinite(ta) ? ta : Infinity, kb = Number.isFinite(tb) ? tb : Infinity;
    return ka - kb || a.i - b.i;
  });
  const sorted = recv.map(({ e }) => e);
  let k = 0;
  return events.map((e) => (e && e.type === "receiving" ? sorted[k++] : e));
}
/**
 * Tandai event receiving yang dilewati karena jalur yang sama sudah gagal flow-chain di batch ini (T2).
 * Dicatat di sync_events dengan error-nya (bukan repeat), supaya kirim ulang memprosesnya lagi (T1c).
 */
async function recordSkippedEvent(pool, ev, ctx0, error) {
  const done = (await pool.query("SELECT diproses, error FROM sync_events WHERE eid=$1", [ev.eid])).rows[0];
  if (done && done.diproses && !done.error) return { repeat: true };   // sudah sukses sebelumnya: jangan timpa
  const client = await pool.connect();
  try {
    const deviceId = await deviceFor(client, ctx0.device);
    const rec = ev.record && typeof ev.record === "object" && !Array.isArray(ev.record) ? pgSafe(ev.record) : {};
    await client.query("INSERT INTO sync_events (eid, tipe, device_id, payload) VALUES ($1,$2,$3,$4) ON CONFLICT (eid) DO NOTHING",
      [ev.eid, String(ev.type || "").slice(0, 40), deviceId, { type: ev.type, record: rec }]);
    await client.query("UPDATE sync_events SET diproses=now(), error=$2 WHERE eid=$1", [ev.eid, error]);
  } finally { client.release(); }
  return { repeat: false };
}

export function syncRouter({ pool }) {
  const r = Router();
  r.use((req, res, next) => {   // the iPhone web build lives on another origin; the key (not cookies) protects the endpoint
    res.set({ "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Methods": "POST, GET, OPTIONS", "Access-Control-Allow-Headers": "Content-Type", "Access-Control-Max-Age": "86400", "Cache-Control": "no-store" });
    if (req.method === "OPTIONS") return res.status(204).end();
    next();
  });
  r.get("/", (_req, res) => res.json({ ok: true, service: "FuelCenter sync" }));
  r.post("/", express.text({ type: "*/*", limit: BODY_LIMIT }), async (req, res) => {
    const reply = (o) => res.json(o);
    try {
      let b = req.body;
      if (typeof b === "string") { try { b = JSON.parse(b); } catch { return reply({ ok: false, error: "Balasan tidak dikenal (JSON rusak)" }); } }
      if (!b || typeof b !== "object") return reply({ ok: false, error: "Permintaan kosong" });
      const ip = ipOf(req);
      // a key old phones still carry: tell them to update, without counting it against the address (shared NAT with updated phones)
      if (!keyOk(b.key) && keyRetired(b.key)) return reply({ ok: false, error: "Kode aplikasi sudah tidak berlaku. Update aplikasi ke versi terbaru (kirim data yang tertunda setelah update)." });
      if (recent(ip).length >= KEY_LIMIT) return reply({ ok: false, error: "Terlalu banyak percobaan kode rahasia yang salah. Coba lagi beberapa menit lagi." });
      if (!keyOk(b.key)) { const a = recent(ip); a.push(Date.now()); badKeyHits.set(ip, a); return reply({ ok: false, error: "Kode rahasia salah" }); }
      if (b.action === "config") return reply(await buildConfig(pool, b.ft));
      if (b.action === "status") return reply({ ok: true, statuses: {} });
      // Edit/hapus admin -> HP: HP baru menanyakan ids antreannya sebelum mengirim ke SS6.
      if (b.action === "adminUpdates") return reply({ ok: true, admin_updates: await adminUpdatesFor(pool, b.ids) });
      if (["relayPull", "loginReq", "loginPoll"].includes(b.action)) return reply({ ok: false, error: "Mode Jembatan tidak didukung server ini (kata sandi tidak boleh diteruskan lewat spreadsheet)." });
      if (b.action) return reply({ ok: false, error: `Aksi tidak dikenal: ${String(b.action).slice(0, 30)}` });
      if (!Array.isArray(b.events)) return reply({ ok: true, done: [], statuses: {} });
      if (b.events.length > 100) return reply({ ok: false, error: "Terlalu banyak event dalam satu kiriman (maks 100)" });
      const now = Date.now(), photos = b.events.reduce((n, e) => n + (e && e.photoB64 ? 1 : Array.isArray(e && e.photos) ? e.photos.length : 0), 0);
      if (photos && !takeQuota(photoHits, ip, photos, PHOTO_LIMIT(), PHOTO_WINDOW, now, true)) return reply({ ok: false, error: `Batas foto per hari dari jaringan ini tercapai (${PHOTO_LIMIT()}). Data tetap aman di HP; coba lagi besok atau hubungi admin.` });
      if (!takeQuota(evHits, ip, b.events.length, EV_LIMIT(), EV_WINDOW, now)) return reply({ ok: false, error: `Terlalu banyak kiriman dari jaringan ini (maks ${EV_LIMIT()} data per 10 menit). Data tetap aman di HP dan akan dikirim ulang.` });
      if (photos) takeQuota(photoHits, ip, photos, PHOTO_LIMIT(), PHOTO_WINDOW, now);
      const ctx = { device: str(b.device).replace(BAD_CHARS, ""), cfg: await appCfg(pool), now };
      const done = [], statuses = {};
      // M4: event receiving diurutkan dulu berdasarkan createdAt (stabil); event lain tidak diurutkan ulang.
      const ordered = orderReceivingByCreatedAt(b.events);
      // T2: bila satu receiving gagal karena rantai flow putus, receiving berikutnya untuk jalur yang
      // sama dalam batch ini tidak diproses (ditandai GAGAL dengan pesan flow).
      const blockedJalur = new Map();   // jalur (huruf besar) -> pesan flow pemblokir
      for (const ev of ordered) {
        if (!ev || typeof ev !== "object" || !ev.eid) continue;
        const jalurKey = ev.type === "receiving" && ev.record && typeof ev.record === "object" ? String(ev.record.jalur || "").trim().toUpperCase() : "";
        if (ev.type === "receiving" && jalurKey && blockedJalur.has(jalurKey)) {
          const msg = `Flow awal tidak bisa diperiksa: penerimaan sebelumnya di ${ev.record.jalur} gagal (flow putus) — perbaiki penerimaan itu dulu, lalu kirim ulang.`;
          const r = await recordSkippedEvent(pool, ev, ctx, msg);
          done.push(ev.eid); statuses[ev.eid] = r.repeat ? { ok: true, repeat: true } : { ok: false, error: msg };
          continue;
        }
        try {
          const o = await processEvent(pool, ev, ctx);
          if (o.queued) forwardToSheet(pool, o.queued).catch((e) => console.error("bbm review forward failed:", o.queued, e.message));  // best-effort; admin retry covers failures
          if (o.ack) {
            done.push(ev.eid);
            if (o.repeat) statuses[ev.eid] = { ok: true, repeat: true };
            else if (o.error) {
              statuses[ev.eid] = { ok: false, error: o.error };
              if (ev.type === "receiving" && FLOW_BREAK.test(o.error) && jalurKey) blockedJalur.set(jalurKey, o.error);
            } else statuses[ev.eid] = { ok: true };
          }
        } catch (e) { console.error("sync event failed:", ev && ev.eid, e.message); }     // not acknowledged: the phone sends it again
      }
      if (b.events.length && !done.length && b.events.some((e) => e && e.eid)) return reply({ ok: false, error: "Server sedang bermasalah, data tetap aman di HP dan akan dikirim ulang." });
      const refuelIds = [...new Set([...b.events.filter((e) => e && ["refuel", "pending", "terinput", "hapus"].includes(e.type) && e.record && e.record.id)
        .map((e) => String(e.record.id)),
        ...(Array.isArray(b.ask) ? b.ask.map((x) => String(x)) : [])])];   // ask = ids antrean HP: tombstone hapus admin ikut pulang
      const admin_updates = refuelIds.length ? await adminUpdatesFor(pool, refuelIds).catch(() => ({})) : {};
      return reply({ ok: true, done, statuses, admin_updates });
    } catch (e) { console.error("sync error:", e); return reply({ ok: false, error: "Terjadi kesalahan di server." }); }
  });
  // body parser failures answer in the app's own JSON shape (an HTML 413 page would read as "server error")
  r.use((err, _req, res, next) => {
    if (err && err.type === "entity.too.large") return res.status(413).json({ ok: false, error: `Kiriman terlalu besar (maks ${BODY_LIMIT}). Foto maks ${PHOTO_MAX / 1048576} MB.` });
    if (err && (err.type === "entity.parse.failed" || err.type === "encoding.unsupported" || err.type === "charset.unsupported")) return res.status(400).json({ ok: false, error: "Balasan tidak dikenal (JSON rusak)" });
    next(err);
  });
  return r;
}
