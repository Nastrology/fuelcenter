// Transfer input for logged-in fuelmen (Mode Transfer): they only choose the jalur.
// FT = the FT picked at login, tandon = the jalur's default tandon, flow awal = admin setting / last flow akhir, date+shift+fill number = now.
import { Bad, uuidRe } from "./util.js";
import { resolveJalur, fmAwalFor } from "./jalur.js";
import { appCfg, pickShift, nowWaktu } from "./appcfg.js";

export async function transferPrep(q, user, jalurValue, shiftChoice) {
  if (!user.ft) throw new Bad("Pilih FT dulu (tombol Ganti FT di pojok kanan atas).");
  const kode = await resolveJalur(q, jalurValue, "transfer", null);
  if (!kode) throw new Bad("Pilih jalur.");
  const j = (await q.query("SELECT j.tandon_default AS tandon, s.aktif, s.jenis FROM jalur j LEFT JOIN storages s ON s.kode = j.tandon_default WHERE j.kode=$1", [kode])).rows[0];
  if (!j.tandon || j.jenis !== "MAINTANK" || !j.aktif) throw new Bad(`${kode} belum punya tandon default yang aktif. Hubungi admin.`);
  if (j.tandon === user.ft) throw new Bad("Tandon dan FT tidak boleh sama.");
  const t0 = Date.now(), now = nowWaktu(t0), cfg = await appCfg(q), when = pickShift(now, shiftChoice, cfg), aw = await fmAwalFor(q, kode);
  const n = (await q.query("SELECT count(*)::int c FROM transfers WHERE ke=$1 AND tanggal=$2 AND shift=$3 AND deleted_at IS NULL", [user.ft, when.tanggal, when.shift])).rows[0].c;
  return { jalur: kode, ft: user.ft, tandon: j.tandon, flowAwal: aw.awal, sumber: aw.sumber, ref: aw.ref, tanggal: when.tanggal, shift: when.shift, pengisian: Math.min(2, n + 1), jam: now.slice(11, 16), waktu: now, waktuTs: new Date(t0).toISOString(), manual: when.manual, shiftOtomatis: pickShift(now, "auto", cfg).shift };
}

/** Server-decided extras of a Transfer-mode entry (input moment, manual shift). A Symbol key: it can never come from a JSON body. */
export const TRANSFER_META = Symbol("transferMeta");

// what a Transfer-mode login may send besides the jalur/shift (the form's readings and note); everything else is decided here or kept
const TRANSFER_FIELDS = ["flow_akhir", "snd_awal", "qty_awal", "snd_akhir", "qty_akhir", "keterangan"];
const blank = (v) => v === undefined || v === null || String(v).trim() === "";

/** Rewrites a record coming from a Transfer-mode login so the client cannot choose anything but the jalur and the readings. */
export async function transferEnforce(q, user, rec) {
  const old = rec.id && uuidRe.test(String(rec.id)) ? (await q.query("SELECT * FROM transfers WHERE id=$1 AND deleted_at IS NULL", [rec.id])).rows[0] : null;
  const fixed = {};
  for (const k of TRANSFER_FIELDS) if (k in rec) fixed[k] = rec[k];   // whitelist: approval_gl, alasan_gl, flow_prev, rev_* ... are never taken
  if (old) {       // editing: route, FT, tandon, start flow and time slot stay as saved; only the closing reading, sounding and notes can change
    Object.assign(fixed, { id: old.id, tanggal: old.tanggal, shift: old.shift, pengisian: old.pengisian, dari: old.dari, ke: old.ke, jalur: old.jalur, flow_awal: old.flow_awal });
  } else {
    if (rec.id !== undefined && rec.id !== null && rec.id !== "") throw new Bad("Data transfer yang diubah tidak ditemukan (mungkin sudah dihapus).");
    const p = await transferPrep(q, user, rec.jalur, rec.shift);
    if (p.sumber === "belum ada") throw new Bad(`Flow awal jalur ${p.jalur} belum diatur admin (menu JALUR & TANDON).`);
    // the form asks for a GL approval on a large deviation; a fuelman cannot record an approval, so the request is kept as a note
    if (!blank(rec.approval_gl) || !blank(rec.alasan_gl))
      fixed.keterangan = [blank(fixed.keterangan) ? "" : String(fixed.keterangan).trim(), `[deviasi: ${blank(rec.alasan_gl) ? "-" : String(rec.alasan_gl).trim()}; GL dipilih: ${blank(rec.approval_gl) ? "-" : String(rec.approval_gl).trim()}; belum diapprove]`].filter(Boolean).join(" ");
    Object.assign(fixed, { tanggal: p.tanggal, shift: p.shift, pengisian: p.pengisian, dari: p.tandon, ke: p.ft, jalur: p.jalur, flow_awal: p.flowAwal });
    // stored with milliseconds: `now` is cut to whole seconds, and an entry made in the same second as the admin's flow-awal setting
    // (jalur.fm_awal_at, microseconds) would otherwise sort BEFORE it and the chain would restart from the admin value (lastFlow/pickAwal)
    fixed[TRANSFER_META] = { waktu: p.waktuTs, manualShift: p.manual };
  }
  const fk = blank(rec.flow_akhir) ? null : Number(String(rec.flow_akhir).replace(",", "."));
  if (fk === null || !Number.isFinite(fk)) throw new Bad("Isi flow akhir.");
  if (fk <= Number(fixed.flow_awal)) throw new Bad(`Flow akhir harus lebih besar dari flow awal (${fixed.flow_awal}).`);
  return fixed;
}
