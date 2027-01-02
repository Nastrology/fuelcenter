// Receiving (penerimaan / sheet UNLOADING), truck master (DATA UNIT) and GL list.
// Ports fuUnl* / apiUnit* / apiGlList from Fuel.gs.txt. Formulas that lived in the sheet are computed here.
import { Router } from "express";
import { Bad, isDate, toNum, toTime, code, text, uuidRe, makassarToday, blockReceivingMode } from "./util.js";
import { resolveJalur, fmAwalFor } from "./jalur.js";
import { appCfg } from "./appcfg.js";
import { dropDraftAfterSave } from "./recv_draft.js";
import { photoStore } from "./filestore.js";
import { mirrorFotoDrive } from "./drivefoto.js";
const fotoStore = photoStore();

export const STAFF = ["ADMIN", "SCM", "GL"];   // accounts that may write receivings / DATA UNIT (VIEWER incl. APK-SYNC: read-only)

/**
 * Who may save PENERIMAAN in this session (u = req.user: role + boleh_terima re-read from the DB on every request, mode from the token):
 *  - ADMIN/SCM/GL in General or Receiving mode: full rights (new, edit, delete);
 *  - a FUELMAN the admin ticked (users.boleh_terima) in Receiving mode: NEW receivings only (see receivingRouter);
 *  - everyone else (Transfer mode, unticked fuelmen, VIEWER/APK-SYNC): no.
 */
export const fieldReceiver = (u) => !!u && u.role === "FUELMAN" && u.mode === "RECEIVING" && u.boleh_terima === true;
export const canEnterReceiving = (u) => !!u && u.mode !== "TRANSFER" && (STAFF.includes(u.role) || fieldReceiver(u));
/** Pesan penolakan simpan penerimaan (dipakai POST /PENERIMAAN dan event /sync tipe "receiving"). */
export const refuseReceiving = (u) => (u.role === "FUELMAN" ? (u.boleh_terima ? "Login dengan Mode Receiving untuk input PENERIMAAN." : "Akun Anda belum diizinkan input penerimaan. Minta admin mencentang di menu PENGGUNA.")
  : !STAFF.includes(u.role) ? "Akun ini hanya bisa melihat data (tidak bisa input/ubah/hapus)." : `Mode ${u.mode} tidak boleh input PENERIMAAN.`);

/* Analysis thresholds of the web form (FAME in index.html): density @15 °C of pure diesel (B0) and pure FAME (B100), blend warning/red, deviation limit. */
export const FAME = { b0: 835, b100: 880, ok: 60, red: 90, dev: 0.003 };
/** Blend (B-number from density + temperature) and "red" flag = the web form's rule for "approval GL required". */
export function analyzeReceiving(m, c = computeReceiving(m)) {
  const n = (v) => (v === null || v === undefined || v === "" ? null : Number(v));
  const d = n(m.density), t = n(m.temp);
  let d15 = null, blend = null, blend_status = null;
  if (d !== null && t !== null && Number.isFinite(d) && Number.isFinite(t)) {
    d15 = d < 2 ? (d + 0.00072 * (t - 15)) * 1000 : d + 0.72 * (t - 15);   // g/ml typed as 0.845 is accepted too
    blend = Math.round(((d15 - FAME.b0) / (FAME.b100 - FAME.b0)) * 100);
    blend_status = blend < 0 ? "RENDAH" : blend >= FAME.red ? "MERAH" : blend > FAME.ok ? "WARNING" : "OK";
  }
  const alasan = [];
  if (Math.abs(c.lost_pct || 0) > FAME.dev) alasan.push(`Deviasi actual ${(c.lost_pct * 100).toFixed(2)}% (batas ${(FAME.dev * 100).toFixed(1)}%)`);
  if (Math.abs(c.dev_do_pct || 0) > FAME.dev) alasan.push(`Deviasi DO ${(c.dev_do_pct * 100).toFixed(2)}% (batas ${(FAME.dev * 100).toFixed(1)}%)`);
  if (blend_status === "MERAH") alasan.push(`Densitas menunjukkan B${Math.min(blend, 100)} (indikasi FAME murni)`);
  return { d15, blend, blend_status, merah: alasan.length > 0, alasan };
}
const nopolKey = (s) => String(s === null || s === undefined ? "" : s).toUpperCase().replace(/\s+/g, "");

/** Kode vendor dari transportir/supplier PO (pola poSupplierCode di frontend). */
export function supplierCode(v) {
  const x = String(v || "").toUpperCase();
  if (/PERTAMINA|PATRA NIAGA|1000000104|\(PPN\)|(^|\s)PPN(\s|$)/.test(x)) return "PPN";
  if (/SINARALAM|DUTAPERDANA|1000000366|\(SADP\)|(^|\s)SADP(\s|$)/.test(x)) return "SADP";
  if (/PETRO PERKASA|1000000191|\(PPI\)|(^|\s)PPI(\s|$)/.test(x)) return "PPI";
  return "";
}
const ROMAWI = ["I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X", "XI", "XII"];
/** No BA auto: nomor saja (mis. 33587) dilengkapi jadi 33587/PPN/XII/2026 dari vendor + tanggal
 *  penerimaan. Nomor yang sudah berformat lengkap (ada "/") tidak diubah/digandakan. */
export function noBaAuto(no, vendor, tanggal) {
  const n = String(no === null || no === undefined ? "" : no).trim();
  if (!/^\d+$/.test(n)) return n || null;
  const v = supplierCode(vendor) || (["PPN", "SADP", "PPI"].includes(String(vendor || "").trim().toUpperCase()) ? String(vendor).trim().toUpperCase() : "");
  const t = String(tanggal || "").slice(0, 10);
  if (!v || !isDate(t)) return n;
  return `${n}/${v}/${ROMAWI[Number(t.slice(5, 7)) - 1]}/${t.slice(0, 4)}`;
}
/** GL Fuel (role GL atau jabatan GL/Group Leader, pola Approval RKB/Form Refueling). */
export const isGlUser = (u) => !!u && (String(u.role || "").trim().toUpperCase() === "GL"
  || /(^|[^A-Z])GL([^A-Z]|$)|GL\s*FUEL|FUEL\s*GL|GROUP\s*LEADER|LEADER\s*GROUP/i.test(String(u.jabatan || "")));
export const namaNorm = (v) => String(v || "").toUpperCase().replace(/[^A-Z0-9]+/g, " ").trim();

/**
 * The UNLOADING sheet formulas, computed server-side.
 * Same results as the sheet except two deliberate fixes of incomplete rows:
 *  - a missing tera/flow reading gives null (the sheet treated a blank as 0 and showed e.g. -T2 or -capacity)
 *  - volume falls back to capacity when sensitivity is 0/missing (that is what the sheet's IFERROR did)
 * A compartment exists when the truck has its T2 (one-compartment trucks have no T2 belakang). When some tera reading was taken
 * but an existing compartment's reading is missing, the volume is incomplete: vol_tera / dev_actual are null (not a partial value).
 * No tera reading at all keeps the sheet's capacity fallback.
 */
export function computeReceiving(m) {
  const n = (v) => (v === null || v === undefined || v === "" ? null : Number(v));
  const kap = n(m.kapasitas), td = n(m.tera_depan), tb = n(m.tera_belakang), t2d = n(m.t2_depan), t2b = n(m.t2_belakang);
  const kd = n(m.kepekaan_depan), kb = n(m.kepekaan_belakang), fa = n(m.flow_awal), fk = n(m.flow_akhir);
  const selD = td === null || t2d === null ? 0 : td - t2d;
  const selB = tb === null || t2b === null ? 0 : tb - t2b;
  const anyReading = td !== null || tb !== null;
  const partial = anyReading && ((t2d !== null && td === null) || (t2b !== null && tb === null));
  let vol = null;
  if (kap !== null && !partial) vol = kd && kb ? kap + (selD / kd) * 10 + (selB / kb) * 10 : kap;
  const qty = fa === null || fk === null ? null : fk - fa;
  /* Aturan tanda (Josep, 29 Des 2026), patokan = tera site:
     tera vs flow = tera - flow (tera lebih besar = plus); tera vs DO = tera - DO (tera lebih besar = plus);
     flow vs DO = flow - DO (DO lebih besar dari flow = minus). Jadi tera-DO = (tera-flow) + (flow-DO). */
  const devAct = vol === null || qty === null ? null : vol - qty;
  const devTeraDo = vol === null || kap === null ? null : vol - kap;
  const devDo = qty === null || kap === null ? null : qty - kap;
  const pct = (x) => (x === null || !qty ? 0 : x / qty);
  return { selisih_depan: selD, selisih_belakang: selB, selisih: selD + selB, vol_tera: vol, qty_flow: qty,
    dev_actual: devAct, dev_do: devDo, dev_tera_do: devTeraDo, lost_pct: pct(devAct), dev_do_pct: pct(devDo) };
}

const SENT = ["tanggal", "shift", "transportir", "driver", "nopol", "no_dokumen", "no_po", "kapasitas", "tera_depan", "tera_belakang",
  "visual", "density", "temp", "jalur", "storage", "jam_start", "jam_stop", "flow_awal", "flow_akhir", "keterangan",
  "approval_gl", "catatan_approval", "flow_prev", "rev_alasan", "rev_gl"];
const ALIAS = { qty_do: "kapasitas", start_flow: "flow_awal", end_flow: "flow_akhir", tandon: "storage", no_polisi: "nopol", tera_depan_site: "tera_depan" };
const NUMS = ["kapasitas", "tera_depan", "tera_belakang", "density", "temp", "flow_awal", "flow_akhir", "flow_prev"];
const TEXTS = ["transportir", "driver", "no_dokumen", "no_po", "visual", "jalur", "keterangan", "approval_gl", "catatan_approval", "rev_alasan", "rev_gl"];

/** Normalise the fields that were actually sent ("not sent = unchanged"). */
export function cleanReceiving(rec0) {
  const rec = {};
  for (const [k, v] of Object.entries(rec0 || {})) rec[ALIAS[String(k).toLowerCase()] || String(k).toLowerCase()] = v;
  const o = {};
  for (const k of SENT) {
    if (!(k in rec) || rec[k] === undefined) continue;
    const v = rec[k];
    if (k === "tanggal") { const s = v === null ? "" : String(v).slice(0, 10); if (s && !isDate(s)) throw new Bad(`Tanggal tidak valid: ${v}`); o[k] = s || null; }
    else if (k === "shift") { const x = toNum(v); o[k] = x === null ? null : Math.round(x); }
    else if (NUMS.includes(k)) o[k] = toNum(v);
    else if (k === "jam_start" || k === "jam_stop") o[k] = toTime(v);
    else if (k === "storage") o[k] = code(v) || null;
    else if (k === "nopol") o[k] = nopolKey(v) || null;
    else if (TEXTS.includes(k)) o[k] = text(v);
  }
  if (rec.sync_kalibrasi) o._sync = true;
  return o;
}

const COLS = ["tanggal", "shift", "transportir", "driver", "truck_id", "no_dokumen", "no_po", "kapasitas", "tera_depan", "tera_belakang",
  "visual", "density", "temp", "jalur", "storage", "jam_start", "jam_stop", "flow_awal", "flow_akhir", "keterangan",
  "approval_gl", "catatan_approval", "flow_prev", "rev_alasan", "rev_gl",
  "t2_depan", "t2_belakang", "kepekaan_depan", "kepekaan_belakang",
  "selisih_depan", "selisih_belakang", "vol_tera", "qty_flow", "dev_actual", "dev_do"];

const SELECT = `SELECT r.*, to_char(r.jam_start,'HH24:MI') AS jam_start_t, to_char(r.jam_stop,'HH24:MI') AS jam_stop_t,
  t.nopol, t.no_lambung, cu.nama AS created_by_name, uu.nama AS updated_by_name,
  (SELECT count(*)::int FROM receiving_photos rp WHERE rp.receiving_id = r.id) AS foto_count FROM receivings r
  LEFT JOIN transport_trucks t ON t.id = r.truck_id LEFT JOIN users cu ON cu.id = r.created_by LEFT JOIN users uu ON uu.id = r.updated_by`;

function decorate(r) {
  const c = computeReceiving(r);
  const { jam_start_t, jam_stop_t, ...rest } = r;
  return { ...rest, jam_start: jam_start_t, jam_stop: jam_stop_t, selisih: c.selisih, vol_tera: c.vol_tera, qty_flow: c.qty_flow, dev_actual: c.dev_actual, dev_do: c.dev_do, dev_tera_do: c.dev_tera_do, lost_pct: c.lost_pct, dev_do_pct: c.dev_do_pct, analisa: analyzeReceiving(r, c) }; // hitung ulang: baris lama tersimpan tanda lama
}

class Forbidden extends Bad {}

/**
 * The rules the web form enforces in the browser, enforced on the server for field receivers (whose phones are not trusted):
 *  - flow awal must continue from the last flow akhir on that jalur, unless a revision reason + the GL who knows it are given;
 *  - a "red" analysis needs the GL who approves it (an active GL from /api/gl).
 * In a dry run (cek) the missing approvals are reported, not refused, so the form can ask for them.
 */
async function fieldChecks(client, full, c, cek) {
  const gls = (await client.query("SELECT nama FROM users WHERE aktif AND (upper(trim(coalesce(role,'')))='GL' OR coalesce(jabatan,'') ~* '(^|[^A-Z])GL([^A-Z]|$)|GL\\s*FUEL|FUEL\\s*GL|GROUP\\s*LEADER|LEADER\\s*GROUP')")).rows.map((x) => String(x.nama||"").trim().toUpperCase().replace(/[^A-Z0-9]+/g," ").trim());
  const isGl = (v) => !!v && gls.includes(String(v).trim().toUpperCase().replace(/[^A-Z0-9]+/g," ").trim());
  const perlu = [];
  if (!(await client.query("SELECT 1 FROM storages WHERE kode=$1 AND jenis='MAINTANK' AND aktif", [full.storage])).rowCount) throw new Bad(`Tandon ${full.storage} bukan tandon (maintank) yang aktif.`);
  if (!full.jalur) throw new Bad("Kolom JALUR bongkar wajib diisi.");
  if (full.jalur && full.flow_awal !== null && full.flow_awal !== undefined) {
    const a = await fmAwalFor(client, full.jalur, { tanggal: full.tanggal, shift: full.shift });
    full.flow_prev = a.sumber === "belum ada" ? null : a.awal;
    if (a.sumber !== "belum ada" && Number(full.flow_awal) !== Number(a.awal)) {
      if (!full.rev_alasan || !isGl(full.rev_gl)) perlu.push({ jenis: "revisi_flow", flow_prev: a.awal, pesan: `Flow awal ${full.flow_awal} beda dengan flow akhir sebelumnya di ${full.jalur} (${a.awal}). Isi alasan revisi dan GL yang mengetahui.` });
    } else { full.rev_alasan = null; full.rev_gl = null; }
  } else { full.flow_prev = null; full.rev_alasan = null; full.rev_gl = null; }
  const an = analyzeReceiving(full, c);
  if (an.merah) { if (!isGl(full.approval_gl)) perlu.push({ jenis: "approval_gl", alasan: an.alasan, pesan: `Analisa merah (${an.alasan.join("; ")}): pilih GL yang approve.` }); }
  else { full.approval_gl = null; full.catatan_approval = null; }
  if (perlu.length && !cek) { const e = new Bad(perlu.map((p) => p.pesan).join(" ")); e.perlu = perlu; throw e; }
  if (perlu.length) full._perlu = perlu;
}


/**
 * Simpan satu penerimaan — SATU fungsi, dua pemanggil (POST /PENERIMAAN dan event /sync "receiving"), §3.4.
 * Rumus tidak diduplikasi. Pemanggil memegang transaksi + advisory lock hashtext('receivings').
 * - field=true: aturan fuelman lapangan (baru saja, no_dokumen wajib + belum ada, tanggal hari ini/kemarin WITA).
 * - clientId: jalur /sync saja (eid event = receivings.client_id, idempotensi replay); POST memakai null.
 * - source/deviceId/lat/lon/akurasi: jalur /sync saja; POST memakai nilai default kolom (source 'WEB').
 * Mengembalikan baris ter-decorate (varian cek bila cek=true; already=true bila client_id sudah tersimpan).
 */
export async function saveReceiving(client, rec, user, { field = false, cek = false, source = null, clientId = null, deviceId = null, lat = null, lon = null, akurasi = null } = {}) {
  const o = cleanReceiving(rec || {});
  const sync = o._sync; delete o._sync;
  let old = null;
  if (field) {
    if (!o.no_dokumen) throw new Bad("Kolom NO DOKUMEN wajib diisi.");
    if (!(rec && rec.id) && (!o.tanggal || ![makassarToday(), makassarToday(Date.now() - 86400000)].includes(o.tanggal))) throw new Bad("Tanggal penerimaan harus hari ini atau kemarin (WITA).");
  }
  if (rec && rec.id && uuidRe.test(String(rec.id))) old = (await client.query("SELECT * FROM receivings WHERE id=$1 AND deleted_at IS NULL", [rec.id])).rows[0] || null;
  // No BA auto: nomor saja dilengkapi vendor (transportir, atau supplier PO) + bulan romawi/tahun tanggal
  if (o.no_dokumen && /^\d+$/.test(String(o.no_dokumen).trim())) {
    let vendor = supplierCode(o.transportir !== undefined ? o.transportir : old && old.transportir);
    const po = o.no_po !== undefined ? o.no_po : old && old.no_po;
    if (!vendor && po) {
      const pr = (await client.query("SELECT supplier, keterangan FROM purchase_orders WHERE no_po=$1", [po])).rows[0];
      if (pr) vendor = supplierCode(pr.supplier) || supplierCode(pr.keterangan);
    }
    o.no_dokumen = noBaAuto(o.no_dokumen, vendor, o.tanggal || (old && String(old.tanggal).slice(0, 10)));
  }
  const docKey = o.no_dokumen ? o.no_dokumen.toLowerCase() : null;
  const docRows = docKey ? (await client.query("SELECT * FROM receivings WHERE lower(no_dokumen)=$1 AND deleted_at IS NULL ORDER BY created_at", [docKey])).rows : [];
  const byDoc = docRows[0] || null;
  /* Pecah storage: satu dokumen boleh jadi beberapa baris (storage beda, flow nyambung), ditandai pecah=1 dari form.
     Baris pecahan harus tanggal & shift yang sama dengan baris dokumen yang sudah ada. Tanpa tanda pecah,
     dokumen yang sama tetap berarti baris yang sama (update), seperti upload. */
  const pecah = !!(rec && (rec.pecah === 1 || rec.pecah === true || rec.pecah === "1"));
  const sibling = byDoc && String(byDoc.tanggal).slice(0, 10) === String(o.tanggal || (old && String(old.tanggal).slice(0, 10)) || "").slice(0, 10)
    && Number(byDoc.shift) === Number(o.shift ?? (old && old.shift));
  if (field && byDoc && !(rec && rec.id && docRows.some((x) => x.id === rec.id)) && !(pecah && sibling))
    throw new Forbidden(`No dokumen ${o.no_dokumen} sudah ada (diinput ${byDoc.tanggal}). Edit baris itu dari daftar penerimaan.`);
  if (old && byDoc && !docRows.some((x) => x.id === old.id)) throw new Bad(`No dokumen ${o.no_dokumen} sudah dipakai penerimaan lain.`);
  if (old && byDoc && docRows.length > 1 && !sibling) throw new Bad(`No dokumen ${o.no_dokumen} sudah dipakai penerimaan lain.`);
  if (!old && byDoc && !(pecah && sibling)) old = byDoc;
  // Tahan penerimaan (admin, APP_CFG.tahanPenerimaan): input BARU ditolak dari web dan aplikasi (/sync);
  // edit data lama tetap bisa (review admin). Cek (?cek=1) ikut ditolak — form memang tidak bisa lanjut.
  if (!old && (await appCfg(client)).tahanPenerimaan) throw new Forbidden("Penerimaan sedang ditahan oleh admin. Input penerimaan baru tidak bisa disimpan sekarang.");
  let truckId = old ? old.truck_id : null, calib = old ? { t2_depan: old.t2_depan, t2_belakang: old.t2_belakang, kepekaan_depan: old.kepekaan_depan, kepekaan_belakang: old.kepekaan_belakang } : {};
  if ("nopol" in o && o.nopol) {
    const t = (await client.query("SELECT * FROM transport_trucks WHERE nopol=$1", [o.nopol])).rows[0];
    if (!t) throw new Bad(`No polisi ${o.nopol} belum terdaftar di DATA UNIT. Tambahkan unitnya dulu.`);
    if (!old || old.truck_id !== t.id || sync) {
      truckId = t.id;
      calib = { t2_depan: t.t2_depan, t2_belakang: t.t2_belakang, kepekaan_depan: t.kepekaan_depan, kepekaan_belakang: t.kepekaan_belakang };
    }
  }
  delete o.nopol;
  const full = { ...(old || {}), ...o, truck_id: truckId, ...calib };
  for (const k of ["tanggal", "shift", "storage"]) if (full[k] === null || full[k] === undefined) throw new Bad(`Kolom ${k.toUpperCase()} wajib diisi.`);
  if (!truckId) throw new Bad("Kolom NOPOL wajib diisi.");
  if (full.shift !== 1 && full.shift !== 2) throw new Bad("Shift harus 1 atau 2.");
  if (full.flow_awal !== null && full.flow_akhir !== null && Number(full.flow_akhir) < Number(full.flow_awal)) throw new Bad("Flowmeter akhir lebih kecil dari awal.");
  if (!(await client.query("SELECT 1 FROM storages WHERE kode=$1", [full.storage])).rowCount) throw new Bad(`Storage ${full.storage} belum terdaftar.`);
  if (!full.no_dokumen) throw new Bad("Kolom NO DOKUMEN wajib diisi.");
  full.jalur = await resolveJalur(client, full.jalur, "bongkar", old ? old.jalur : null);
  if (full.no_po) await client.query("INSERT INTO purchase_orders (no_po) VALUES ($1) ON CONFLICT DO NOTHING", [full.no_po]);
  const c = computeReceiving(full);
  if (field) await fieldChecks(client, full, c, cek);
  Object.assign(full, { selisih_depan: c.selisih_depan, selisih_belakang: c.selisih_belakang, vol_tera: c.vol_tera, qty_flow: c.qty_flow, dev_actual: c.dev_actual, dev_do: c.dev_do });
  const vals = COLS.map((k) => (full[k] === undefined ? null : full[k]));
  let row, already = false;
  if (old) {
    row = (await client.query(`UPDATE receivings SET ${COLS.map((k, i) => `${k}=$${i + 1}`).join(",")}, updated_by=$${COLS.length + 1}, updated_at=now() WHERE id=$${COLS.length + 2} RETURNING id`,
      [...vals, user.id, old.id])).rows[0];
  } else {
    const n = COLS.length;
    row = (await client.query(`INSERT INTO receivings (${COLS.join(",")}, created_by, source, client_id, device_id, lat, lon, akurasi_gps) VALUES (${COLS.map((_, i) => "$" + (i + 1)).join(",")}, $${n + 1}, $${n + 2}, $${n + 3}, $${n + 4}, $${n + 5}, $${n + 6}, $${n + 7}) ON CONFLICT (client_id) DO NOTHING RETURNING id`,
      [...vals, user.id, source || "WEB", clientId, deviceId, lat, lon, akurasi])).rows[0];
    if (!row && clientId) {
      const ex = (await client.query("SELECT id FROM receivings WHERE client_id=$1 AND deleted_at IS NULL", [clientId])).rows[0];
      if (ex) { row = ex; already = true; }
    }
    if (!row) throw new Error("INSERT receivings tidak mengembalikan baris");
  }
  // Status approval deviasi (db/030): merah + GL terpilih = MENUNGGU approval GL itu;
  // edit yang mengubah angka deviasi/GL mengembalikan ke MENUNGGU, edit lain mempertahankan status.
  // Sebelum migrasi db/030 jalan kolomnya belum ada: lewati (pilih GL tetap tersimpan di approval_gl).
  if (!cek && !already) {
    const merah = analyzeReceiving(full, c).merah && !!full.approval_gl;
    const sama = old && ["kapasitas", "tera_depan", "tera_belakang", "density", "temp", "flow_awal", "flow_akhir"]
      .every((k) => String(old[k] ?? "") === String(full[k] ?? "")) && namaNorm(old.approval_gl) === namaNorm(full.approval_gl);
    try {
      if (merah && !sama) await client.query("UPDATE receivings SET approval_status='MENUNGGU', approval_by=NULL, approval_at=NULL WHERE id=$1", [row.id]);
      else if (!merah) await client.query("UPDATE receivings SET approval_status=NULL, approval_by=NULL, approval_at=NULL WHERE id=$1", [row.id]);
    } catch (e) { if (e.code !== "42703" && e.code !== "42P01") throw e; }
  }
  const out = (await client.query(`${SELECT} WHERE r.id=$1`, [row.id])).rows[0];
  if (!already) await client.query("INSERT INTO audit_log (user_id, aksi, tabel, record_id, data) VALUES ($1,$2,'receivings',$3,$4)", [user.id, old ? "UBAH" : "TAMBAH", row.id, o]);
  const dv = decorate(out);
  if (cek) return { ...dv, id: null, perlu: full._perlu || [] };
  return already ? { ...dv, already: true } : dv;
}

export function receivingRouter({ pool, auth, wrap }) {
  const r = Router();
  // receiving is allowed for GENERAL and RECEIVING logins of ADMIN/SCM/GL, and (new rows only) for fuelmen the admin ticked, in RECEIVING mode;
  // TRANSFER logins, other fuelmen and VIEWER (read-only) are refused. Deleting stays ADMIN/SCM/GL only.
  const canSave = canEnterReceiving;
  const canDelete = (u) => u.mode !== "TRANSFER" && (STAFF.includes(u.role) || fieldReceiver(u));
  const refuse = refuseReceiving;

  r.get("/PENERIMAAN", auth(), wrap(async (req, res) => {
    const { from, to } = req.query;
    if ((from && !isDate(from)) || (to && !isDate(to))) return res.status(400).json({ error: "from/to harus YYYY-MM-DD" });
    const w = ["r.deleted_at IS NULL"], p = [];
    if (from) { p.push(from); w.push(`r.tanggal >= $${p.length}`); }
    if (to) { p.push(to); w.push(`r.tanggal <= $${p.length}`); }
    // Penerima lapangan (boleh_terima) melihat daftar penerimaan lengkap seperti halaman Penerimaan staff.
    // Fuelman lain hanya melihat miliknya; ?mine=1 untuk siapa pun yang memintanya.
    if (req.query.mine === "1" || (req.user.role === "FUELMAN" && !fieldReceiver(req.user))) { p.push(req.user.id); w.push(`r.created_by = $${p.length}`); }
    const { rows } = await pool.query(`${SELECT} WHERE ${w.join(" AND ")} ORDER BY r.tanggal DESC, r.shift DESC, r.created_at DESC LIMIT 5000`, p);
    res.json({ table: "PENERIMAAN", rows: rows.map(decorate) });
  }));

  r.post("/PENERIMAAN", auth(), wrap(async (req, res) => {
    if (!canSave(req.user)) return res.status(403).json({ error: refuse(req.user) });
    const field = fieldReceiver(req.user);            // ticked fuelman: new rows only, stricter checks below
    const cek = req.query.cek === "1";                // dry run: validate + compute, nothing is stored (the mobile form's "Cek hasil")
    const recs = Array.isArray(req.body) ? req.body : [req.body];
    const pecahGroup = recs.length > 1 && recs.every((x) => x && (x.pecah === 1 || x.pecah === true || x.pecah === "1")
      && String(x.no_dokumen || "").trim().toLowerCase() === String(recs[0].no_dokumen || "").trim().toLowerCase());
    if (!recs.length || recs.length > (field && !pecahGroup ? 1 : 200)) return res.status(400).json({ error: field ? "Kirim satu penerimaan per simpan." : "1-200 record per kiriman" });
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      await client.query("SELECT pg_advisory_xact_lock(hashtext('receivings'))");
      const saved = [];
      for (const rec of recs) saved.push(await saveReceiving(client, rec, req.user, { field, cek }));
      if (cek) { await client.query("ROLLBACK"); return res.json({ cek: true, saved }); }   // nothing stored
      // draft yang baru diselesaikan: hapus dalam transaksi yang sama (draft tidak pernah ikut total)
      if (recs[0] && recs[0].draft_id) await dropDraftAfterSave(client, recs[0].draft_id, req.user, saved[0] && (saved[0].ID || saved[0].id));
      await client.query("COMMIT");
      res.json({ saved });
    } catch (e) {
      await client.query("ROLLBACK");
      if (e instanceof Forbidden) return res.status(403).json({ error: e.message });
      if (e instanceof Bad) return res.status(400).json({ error: e.message, ...(e.perlu ? { perlu: e.perlu } : {}) });
      if (e.code === "23505") return res.status(409).json({ error: "No dokumen sudah dipakai penerimaan lain." });
      throw e;
    } finally { client.release(); }
  }));

  // Approval deviasi: penerimaan merah yang ditujukan ke GL yang login dan masih MENUNGGU.
  // Status di kolom approval_status (db/030); sebelum migrasi, baris ber-approval_gl dianggap MENUNGGU.
  r.get("/APPROVAL-PENERIMAAN", auth(), wrap(async (req, res) => {
    // GL: dokumen ditujukan ke dia. Admin/SCM: semua dokumen + boleh approve/tolak deviasi.
    const admin = ["ADMIN", "SCM"].includes(String(req.user.role || "").toUpperCase());
    if (!isGlUser(req.user) && !admin) return res.status(403).json({ error: "Hanya GL Fuel / Admin yang bisa membuka Approval Penerimaan." });
    const { rows } = await pool.query(`${SELECT} WHERE r.deleted_at IS NULL
      AND (r.approval_status = 'MENUNGGU' OR r.approval_status IS NULL)
      ORDER BY r.tanggal DESC, r.shift DESC, r.created_at DESC LIMIT 5000`);
    const me = namaNorm(req.user.nama);
    const mine = rows.map(decorate).filter((x) => (admin && !isGlUser(req.user) || namaNorm(x.approval_gl) === me)
      && (x.approval_status === "MENUNGGU" || (!x.approval_status && x.analisa && x.analisa.merah)));
    res.json({ rows: mine });
  }));

  // Notifikasi web penerimaan: kabar deviasi yang sudah di-approve/ditolak GL (7 hari terakhir).
  // Hanya penerima lapangan/staff; tanpa migrasi baru, kolom db/030 belum ada = daftar kosong.
  r.get("/APPROVAL-PENERIMAAN/SELESAI", auth(), wrap(async (req, res) => {
    if (!fieldReceiver(req.user) && !STAFF.includes(String(req.user.role || "").toUpperCase()))
      return res.status(403).json({ error: "Hanya akun penerimaan yang bisa membuka notifikasi approval." });
    try {
      const { rows } = await pool.query(`SELECT r.id, r.no_dokumen, r.tanggal, r.shift, r.jalur, r.storage,
          r.approval_status, r.approval_by, r.approval_at, cu.nama AS created_by_name
        FROM receivings r LEFT JOIN users cu ON cu.id = r.created_by
        WHERE r.deleted_at IS NULL AND r.approval_status IN ('APPROVED','DITOLAK')
          AND (r.approval_at >= now() - interval '7 days'
            OR (r.approval_at IS NULL AND r.tanggal >= current_date - 7))
        ORDER BY r.approval_at DESC NULLS LAST, r.tanggal DESC, r.shift DESC LIMIT 50`);
      res.json({ rows });
    } catch (e) {
      if (e.code === "42703" || e.code === "42P01") return res.json({ rows: [] });
      throw e;
    }
  }));

  // Approve Semua deviasi: aturan sama persis approve satu-satu (ADMIN/SCM semua
  // termasuk GL kosong, GL hanya yang ditujukan ke dia), satu transaksi.
  // Idempotent: yang sudah APPROVED/DITOLAK atau tidak eligible dilewati dengan
  // alasan, tidak dobel update/audit bila klik ulang atau retry.
  r.post("/PENERIMAAN/approval-semua", auth(), wrap(async (req, res) => {
    const adminAp = ["ADMIN", "SCM"].includes(String(req.user.role || "").toUpperCase());
    if (!isGlUser(req.user) && !adminAp) return res.status(403).json({ error: "Hanya GL Fuel / Admin / SCM yang bisa approve penerimaan ini." });
    const ids = [...new Set((Array.isArray((req.body || {}).ids) ? req.body.ids : []).map(String))];
    if (!ids.length) return res.status(400).json({ error: "Tidak ada dokumen yang dipilih." });
    if (ids.length > 1000) return res.status(400).json({ error: "Terlalu banyak dokumen sekaligus (maks 1000)." });
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      await client.query("SELECT pg_advisory_xact_lock(hashtext('receivings'))");
      const ok = [], dilewati = [];
      for (const id of ids) {
        if (!uuidRe.test(id)) { dilewati.push({ id, no: "-", alasan: "ID dokumen tidak valid." }); continue; }
        const hit = (await client.query("SELECT * FROM receivings WHERE id=$1 AND deleted_at IS NULL FOR UPDATE", [id])).rows[0];
        if (!hit) { dilewati.push({ id, no: "-", alasan: "Data tidak ditemukan." }); continue; }
        const no = hit.no_dokumen || "-";
        if (!adminAp && namaNorm(hit.approval_gl) !== namaNorm(req.user.nama)) {
          dilewati.push({ id, no, alasan: `Penerimaan ini ditujukan ke GL ${hit.approval_gl || "-"}.` }); continue;
        }
        if (hit.approval_status && hit.approval_status !== "MENUNGGU") {
          dilewati.push({ id, no, alasan: `Penerimaan ini sudah ${hit.approval_status}.` }); continue;
        }
        await client.query("UPDATE receivings SET approval_status='APPROVED', approval_by=$2, approval_at=now() WHERE id=$1",
          [hit.id, req.user.nama]);
        await client.query("INSERT INTO audit_log (user_id, aksi, tabel, record_id, data) VALUES ($1,'APPROVE_DEVIASI','receivings',$2,$3)",
          [req.user.id, hit.id, { status: "APPROVED", gl: req.user.nama, bulk: true }]);
        ok.push(id);
      }
      await client.query("COMMIT");
      res.json({ ok, dilewati });
    } catch (e) {
      await client.query("ROLLBACK");
      if (e.code === "42703" || e.code === "42P01")
        return res.status(503).json({ error: "Kolom approval deviasi belum ada. Minta Nanas jalankan migrasi db/030_approval_deviasi.sql lalu coba lagi." });
      throw e;
    } finally { client.release(); }
  }));

  r.post("/PENERIMAAN/:id/approval", auth(), wrap(async (req, res) => {
    const adminAp = ["ADMIN", "SCM"].includes(String(req.user.role || "").toUpperCase());
    if (!isGlUser(req.user) && !adminAp) return res.status(403).json({ error: "Hanya GL Fuel / Admin / SCM yang bisa approve penerimaan ini." });
    if (!uuidRe.test(req.params.id)) return res.status(404).json({ error: "Data tidak ditemukan" });
    const aksi = String((req.body || {}).aksi || "").toUpperCase();
    if (!["APPROVE", "REJECT"].includes(aksi)) return res.status(400).json({ error: "Aksi harus APPROVE atau REJECT." });
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      await client.query("SELECT pg_advisory_xact_lock(hashtext('receivings'))");
      const hit = (await client.query("SELECT * FROM receivings WHERE id=$1 AND deleted_at IS NULL", [req.params.id])).rows[0];
      if (!hit) { await client.query("ROLLBACK"); return res.status(404).json({ error: "Data tidak ditemukan" }); }
      if (!adminAp && namaNorm(hit.approval_gl) !== namaNorm(req.user.nama)) {
        await client.query("ROLLBACK");
        return res.status(403).json({ error: `Penerimaan ini ditujukan ke GL ${hit.approval_gl || "-"}.` });
      }
      if (hit.approval_status && hit.approval_status !== "MENUNGGU") {
        await client.query("ROLLBACK");
        return res.status(400).json({ error: `Penerimaan ini sudah ${hit.approval_status}.` });
      }
      const status = aksi === "APPROVE" ? "APPROVED" : "DITOLAK";
      await client.query("UPDATE receivings SET approval_status=$2, approval_by=$3, approval_at=now() WHERE id=$1",
        [hit.id, status, req.user.nama]);
      await client.query("INSERT INTO audit_log (user_id, aksi, tabel, record_id, data) VALUES ($1,$2,'receivings',$3,$4)",
        [req.user.id, aksi === "APPROVE" ? "APPROVE_DEVIASI" : "REJECT_DEVIASI", hit.id, { status, gl: req.user.nama }]);
      const out = (await client.query(`${SELECT} WHERE r.id=$1`, [hit.id])).rows[0];
      await client.query("COMMIT");
      res.json({ saved: decorate(out) });
    } catch (e) {
      await client.query("ROLLBACK");
      if (e.code === "42703" || e.code === "42P01")
        return res.status(503).json({ error: "Kolom approval deviasi belum ada. Minta Nanas jalankan migrasi db/030_approval_deviasi.sql lalu coba lagi." });
      throw e;
    } finally { client.release(); }
  }));

  // Foto penerimaan dari web: slot 1 = foto flow, slot 2 = foto sample solar, slot 3 = foto actual BA (JPEG base64).
  const fotoSlot = (v) => ([1, 2, 3].includes(Number(v)) ? Number(v) : 0);
  const fotoMig = (res) => res.status(503).json({ error: "Slot Foto Actual BA belum aktif. Minta Nanas jalankan migrasi db/031_foto_actual_ba.sql lalu coba lagi." });
  r.post("/PENERIMAAN/:id/foto/:slot", auth(), wrap(async (req, res) => {
    if (!canSave(req.user)) return res.status(403).json({ error: refuse(req.user) });
    const slot = fotoSlot(req.params.slot);
    if (!uuidRe.test(req.params.id) || !slot) return res.status(404).json({ error: "Data tidak ditemukan" });
    const img = String((req.body || {}).image || "").replace(/^data:image\/\w+;base64,/, "");
    if (!img || img.length > 9000000) return res.status(400).json({ error: "Foto tidak valid / terlalu besar" });
    const hit = (await pool.query("SELECT id, tanggal, no_dokumen, storage FROM receivings WHERE id=$1 AND deleted_at IS NULL", [req.params.id])).rows[0];
    if (!hit) return res.status(404).json({ error: "Data tidak ditemukan" });
    // File baru memakai path unik: foto lama tidak ditimpa sebelum baris DB berhasil menunjuk file baru.
    const rel = `recv/${req.params.id}-${slot}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.jpg`;
    await fotoStore.put(rel, Buffer.from(img, "base64"), { contentType: "image/jpeg" });
    try {
      await pool.query("INSERT INTO receiving_photos (receiving_id, slot, foto_path) VALUES ($1,$2,$3) ON CONFLICT (receiving_id, slot) DO UPDATE SET foto_path=EXCLUDED.foto_path", [req.params.id, slot, rel]);
    } catch (e) { if (e.code === "23514" || e.code === "42P01") return fotoMig(res); throw e; }
    const namaSlot = { 1: "FotoFlow", 2: "FotoSample", 3: "FotoActualBA" }[slot];
    const tgl = hit.tanggal ? new Date(hit.tanggal).toISOString().slice(0, 10) : "";
    const drive = await mirrorFotoDrive(pool, { nama: `${tgl}_${hit.storage || ""}_${String(hit.no_dokumen || "").replace(/[^\w-]+/g, "-")}_${namaSlot}.jpg`, image: img });
    res.json({ ok: true, slot, ...drive });
  }));
  r.get("/PENERIMAAN/:id/foto/:slot", auth(), wrap(async (req, res, next) => {
    if (!canSave(req.user)) return res.status(403).json({ error: refuse(req.user) });
    const slot = fotoSlot(req.params.slot);
    if (!uuidRe.test(req.params.id) || !slot) return res.status(404).json({ error: "Data tidak ditemukan" });
    let row;
    try { row = (await pool.query("SELECT foto_path AS f FROM receiving_photos WHERE receiving_id=$1 AND slot=$2", [req.params.id, slot])).rows[0]; }
    catch (e) { if (e.code === "42P01") return fotoMig(res); throw e; }
    if (!row || !row.f) return res.status(404).json({ error: "Belum ada foto." });
    // baris lama menyimpan path absolut di bawah PHOTO_DIR; store memakai path relatif
    const root = (process.env.PHOTO_DIR || "/data/photos").replace(/\/+$/, "");
    const rel = row.f.startsWith(root + "/") ? row.f.slice(root.length + 1) : row.f;
    res.set("Cache-Control", "private, no-store").type("image/jpeg");
    fotoStore.send(res, rel, () => res.status(404).json({ error: "File foto tidak ada." }), next);
  }));
  r.delete("/PENERIMAAN/:id/foto/:slot", auth(), wrap(async (req, res) => {
    if (!canSave(req.user)) return res.status(403).json({ error: refuse(req.user) });
    const slot = fotoSlot(req.params.slot);
    if (!uuidRe.test(req.params.id) || !slot) return res.status(404).json({ error: "Data tidak ditemukan" });
    try { await pool.query("DELETE FROM receiving_photos WHERE receiving_id=$1 AND slot=$2", [req.params.id, slot]); }
    catch (e) { if (e.code === "42P01") return fotoMig(res); throw e; }
    res.json({ ok: true, slot });
  }));

  r.delete("/PENERIMAAN/:id", auth(), wrap(async (req, res) => {
    if (!canDelete(req.user)) return res.status(403).json({ error: "Hapus data hanya bisa lewat Mode General." });
    if (!uuidRe.test(req.params.id)) return res.status(404).json({ error: "Data tidak ditemukan" });
    const hit = (await pool.query("UPDATE receivings SET deleted_at=now() WHERE id=$1 AND deleted_at IS NULL RETURNING id, no_dokumen, tanggal, storage", [req.params.id])).rows[0];
    if (!hit) return res.status(404).json({ error: "Data tidak ditemukan (mungkin sudah dihapus)." });
    await pool.query("INSERT INTO audit_log (user_id, aksi, tabel, record_id, data) VALUES ($1,'HAPUS','receivings',$2,$3)", [req.user.id, hit.id, hit]);
    res.json({ ok: true });
  }));
  return r;
}

/* ---------- DATA UNIT (transport trucks) ---------- */
/** Days left of a truck calibration, counted from today's date in WITA (the UTC date is still "yesterday" before 08:00 WITA). */
export function truckSisa(masa, now = Date.now()) {
  if (!masa) return null;
  const m = String(masa).slice(0, 10);
  return Math.round((Date.UTC(+m.slice(0, 4), +m.slice(5, 7) - 1, +m.slice(8, 10)) - Date.parse(makassarToday(now))) / 86400000);
}
export function unitsRouter({ pool, auth, wrap }) {
  const r = Router();
  const sisa = (masa) => truckSisa(masa);
  const view = (t) => { const s = sisa(t.masa_valid); return { ...t, sisa: s, status: s === null ? null : s < 0 ? "EXPIRED" : "TERKALIBRASI" }; };

  r.get("/", auth(), wrap(async (_req, res) => {
    res.json({ rows: (await pool.query("SELECT * FROM transport_trucks ORDER BY no_lambung NULLS LAST, nopol")).rows.map(view) });
  }));

  r.post("/", auth(), wrap(async (req, res) => {
    // DATA UNIT: ADMIN/SCM/GL lewat Mode General, plus penerima lapangan (FUELMAN RECEIVING boleh_terima)
    // supaya unit baru bisa ditambah/diedit langsung dari form penerimaan. Mode lain tetap ditolak.
    const staffGeneral = STAFF.includes(req.user.role) && req.user.mode === "GENERAL";
    if (!staffGeneral && !fieldReceiver(req.user)) {
      if (req.user.mode === "RECEIVING") return res.status(403).json({ error: "Akun ini belum diizinkan mengubah DATA UNIT. Minta admin mencentang izin penerimaan di menu PENGGUNA." });
      if (req.user.mode === "TRANSFER" || req.user.role === "FUELMAN") return res.status(403).json({ error: "Mode TRANSFER tidak bisa mengubah DATA UNIT." });
      return res.status(403).json({ error: "Akun ini hanya bisa melihat data (tidak bisa input/ubah/hapus)." });
    }
    try {
      const b = req.body || {}, o = {};
      o.nopol = nopolKey(b.nopol); o.no_lambung = code(b.no_lambung); o.unit = text(b.unit);
      for (const k of ["t2_depan", "t2_belakang", "kepekaan_depan", "kepekaan_belakang"]) {
        o[k] = toNum(b[k]); if (o[k] === null) throw new Bad(`${k.replace("_", " ").toUpperCase()} wajib diisi (dari surat tera).`);
      }
      for (const k of ["tgl_kalibrasi", "masa_valid"]) { const s = b[k] ? String(b[k]).slice(0, 10) : ""; if (s && !isDate(s)) throw new Bad(`Tanggal tidak valid: ${b[k]}`); o[k] = s || null; }
      if (!o.nopol) throw new Bad("No polisi wajib diisi.");
      if (!o.no_lambung) throw new Bad("No lambung wajib diisi.");
      let old = b.id && uuidRe.test(String(b.id)) ? (await pool.query("SELECT * FROM transport_trucks WHERE id=$1", [b.id])).rows[0] : null;
      const dup = (await pool.query("SELECT * FROM transport_trucks WHERE nopol=$1", [o.nopol])).rows[0];
      if (dup && (!old || dup.id !== old.id)) { if (old) throw new Bad(`No polisi ${b.nopol} sudah terdaftar.`); old = dup; }
      const cols = Object.keys(o);
      const row = old
        ? (await pool.query(`UPDATE transport_trucks SET ${cols.map((c, i) => `${c}=$${i + 1}`).join(",")} WHERE id=$${cols.length + 1} RETURNING *`, [...cols.map((c) => o[c]), old.id])).rows[0]
        : (await pool.query(`INSERT INTO transport_trucks (${cols.join(",")}) VALUES (${cols.map((_, i) => "$" + (i + 1)).join(",")}) RETURNING *`, cols.map((c) => o[c]))).rows[0];
      await pool.query("INSERT INTO audit_log (user_id, aksi, tabel, record_id, data) VALUES ($1,$2,'transport_trucks',$3,$4)", [req.user.id, old ? "UBAH" : "TAMBAH", row.id, o]);
      res.json({ saved: view(row) });
    } catch (e) { if (e instanceof Bad) return res.status(400).json({ error: e.message }); throw e; }
  }));
  return r;
}

/** GL list (RKB/Form Refueling/receiving): SEMUA pengguna aktif role GL atau jabatan GL/Group Leader, bukan nama hardcode. */
export function glRoute({ pool, auth, wrap }) {
  return [auth(), wrap(async (_req, res) => {
    const { rows } = await pool.query("SELECT DISTINCT ON (upper(trim(nama))) trim(nama) AS nama, jabatan FROM users WHERE aktif AND (upper(trim(coalesce(role,'')))='GL' OR coalesce(jabatan,'') ~* '(^|[^A-Z])GL([^A-Z]|$)|GL\\s*FUEL|FUEL\\s*GL|GROUP\\s*LEADER|LEADER\\s*GROUP') ORDER BY upper(trim(nama)), nama");
    res.json({ rows });
  })];
}

/** receipts in a date range, decorated with computed fields (used by the dashboard) */
/** mineId (U1): bila diisi, hanya baris created_by = mineId (dipakai dashboard untuk non-STAFF/non-VIEWER). */
export async function listReceivings(pool, from, to, mineId = null) {
  const w = ["r.deleted_at IS NULL"], p = [];
  if (from) { p.push(from); w.push(`r.tanggal >= $${p.length}`); }
  if (to) { p.push(to); w.push(`r.tanggal <= $${p.length}`); }
  if (mineId) { p.push(mineId); w.push(`r.created_by = $${p.length}`); }
  const { rows } = await pool.query(`${SELECT} WHERE ${w.join(" AND ")} ORDER BY r.tanggal DESC, r.shift DESC, r.created_at DESC LIMIT 5000`, p);
  return rows.map(decorate);
}
