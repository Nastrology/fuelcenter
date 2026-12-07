// Jalur are managed by the admin: forms may only use registered, active jalur (and only the kind they are meant for).
import { Bad } from "./util.js";

/**
 * Last flow-akhir on a jalur (transfers and receipts share the numbered pipelines, so the number decides): the next entry's flow-awal.
 * opts: { tanggal, shift (default 2), exclude (uuid of the row being edited) }. Returns {end, tanggal, shift, id, ref, at} or null.
 * Within the same tanggal/shift the most recently RECORDED reading wins (not the highest number): after a meter reset inside a shift
 * the old high reading must not come back. "Recorded" = the moment of entry (transfers.waktu_input: phone clock for the field app,
 * so a reading synced late still sorts where it happened), else created_at. The number only breaks exact ties.
 */
export async function lastFlow(q, jalur, opts = {}) {
  const n = (String(jalur || "").match(/(\d+)/) || [])[1];
  if (!n) return null;
  const sh = Number(opts.shift) || 2, d = opts.tanggal || null, ex = opts.exclude || null;
  const { rows } = await q.query(
    `SELECT * FROM (
       SELECT 'T' k, id, tanggal, shift, flow_akhir, 'Transfer ' || dari || ' > ' || ke AS ref, jalur, coalesce(waktu_input, created_at) AS at FROM transfers WHERE deleted_at IS NULL
       UNION ALL
       SELECT 'R', r.id, r.tanggal, r.shift, r.flow_akhir, 'Bongkar ' || coalesce(t.nopol,'') || ' ' || coalesce(r.no_dokumen,''), r.jalur, r.created_at
         FROM receivings r LEFT JOIN transport_trucks t ON t.id = r.truck_id WHERE r.deleted_at IS NULL
       UNION ALL
       SELECT 'N', n.id, n.tanggal, n.shift, n.flow_akhir, 'Non-PO ' || coalesce(n.dari,'') || ' > ' || n.ke, n.jalur, n.created_at
         FROM non_po_movements n WHERE n.deleted_at IS NULL) x
     WHERE flow_akhir IS NOT NULL AND substring(jalur from '(\\d+)')::int = $1::int
       AND ($2::uuid IS NULL OR id <> $2::uuid)
       AND ($3::date IS NULL OR tanggal < $3::date OR (tanggal = $3::date AND coalesce(shift,0) <= $4))
     ORDER BY tanggal DESC, coalesce(shift,0) DESC, at DESC, flow_akhir DESC LIMIT 1`, [n, ex, d, sh]);
  const x = rows[0];
  return x ? { end: Number(x.flow_akhir), tanggal: x.tanggal, shift: x.shift, id: x.id, ref: x.ref, at: x.at } : null;
}

/**
 * The flowmeter reading the next transfer on this jalur starts from.
 * The admin may set it (jalur.fm_awal): it applies when there is no transfer yet, or when it was set AFTER the last recorded flow akhir
 * (meter replaced / reset). Otherwise the next transfer continues from the last flow akhir.
 */
export async function fmAwalFor(q, kode, opts = {}) {
  const j = (await q.query("SELECT kode, fm_awal, fm_awal_at FROM jalur WHERE lower(kode) = lower($1)", [kode])).rows[0];
  return pickAwal(j, await lastFlow(q, kode, opts));
}

/** Pure decision for fmAwalFor: j = jalur row {fm_awal, fm_awal_at} (or undefined), lf = lastFlow() result (or null). */
export function pickAwal(j, lf) {
  const adminAt = j && j.fm_awal !== null && j.fm_awal !== undefined && j.fm_awal_at ? new Date(j.fm_awal_at) : null;
  if (adminAt && (!lf || adminAt > new Date(lf.at))) return { awal: Number(j.fm_awal), sumber: "setting admin", ref: "Setting admin", tanggal: adminAt.toISOString().slice(0, 10), shift: null, id: null };
  if (lf) return { awal: lf.end, sumber: "flow akhir terakhir", ref: lf.ref, tanggal: lf.tanggal, shift: lf.shift, id: lf.id };
  if (j && j.fm_awal !== null && j.fm_awal !== undefined) return { awal: Number(j.fm_awal), sumber: "setting admin", ref: "Setting admin", tanggal: null, shift: null, id: null };
  return { awal: 0, sumber: "belum ada", ref: "", tanggal: null, shift: null, id: null };
}

/**
 * Canonical jalur code for a value typed/sent by a form, or null when empty.
 * kind: "transfer" | "bongkar" (receiving). `current` = the value already saved on the row being edited:
 * keeping it unchanged is always allowed, even if the admin deactivated the jalur since.
 */
export async function resolveJalur(q, value, kind, current) {
  const v = value === null || value === undefined ? "" : String(value).replace(/\s+/g, " ").trim();
  if (!v) return null;
  const j = (await q.query("SELECT kode, aktif, transfer, bongkar FROM jalur WHERE lower(kode) = lower($1)", [v])).rows[0];
  if (!j) throw new Bad(`Jalur "${v}" belum terdaftar. Minta admin menambahkannya di menu Jalur & Tandon.`);
  const unchanged = !!current && String(current).toLowerCase() === j.kode.toLowerCase();
  if (!unchanged) {
    if (!j.aktif) throw new Bad(`${j.kode} sedang dinonaktifkan oleh admin.`);
    if (kind === "transfer" && !j.transfer) throw new Bad(`${j.kode} tidak dipakai untuk transfer.`);
    if (kind === "bongkar" && !j.bongkar) throw new Bad(`${j.kode} tidak dipakai untuk bongkar (penerimaan).`);
  }
  return j.kode;
}
