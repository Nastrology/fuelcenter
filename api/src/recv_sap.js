// Rekap penerimaan format SAP (goods receipt / GR, movement 101) untuk ditempel di SAP oleh admin.
// Satu baris per penerimaan (per DO). Kolom yang diisi di GR ada di depan, info pendamping di belakang.
// Material dan Plant tidak disimpan di penerimaan: diambil dari data SAP yang sudah di-upload (sap_movements) untuk
// SLoc yang sama (nilai paling sering), atau nilai paling sering di semua maintank bila SLoc itu belum pernah muncul.

export const GR_HEAD = ["Posting Date", "Document Date", "Delivery Note", "Bill of Lading", "Header Text", "PO Number",
  "Material", "Quantity", "UoM", "Plant", "SLoc", "Mvt Type"];
export const INFO_HEAD = ["Tanggal", "Shift", "Transportir", "Jalur", "Jam", "Qty DO (L)", "Driver", "Approval GL", "Flow Awal", "Flow Akhir", "Qty Flow"];

/** 'YYYY-MM-DD' -> 'DD.MM.YYYY' (format tanggal SAP). */
export const sapDate = (k) => (/^\d{4}-\d{2}-\d{2}/.test(String(k || "")) ? `${k.slice(8, 10)}.${k.slice(5, 7)}.${k.slice(0, 4)}` : "");
const s = (v) => (v === null || v === undefined ? "" : String(v).trim());
const r2 = (v) => (v === null || v === undefined || v === "" || !Number.isFinite(Number(v)) ? "" : Math.round(Number(v) * 100) / 100);

/**
 * Material/plant per SLoc dari baris {sloc, material, plant, n}. Hasil: { bySloc: {SLOC: {material, plant}}, umum: {material, plant} }.
 * Per SLoc dan umum = kombinasi dengan n terbesar (seri: urutan masuk).
 */
export function materialMap(rows) {
  const bySloc = {}, best = {}, tot = new Map();
  for (const r of rows || []) {
    const sl = s(r.sloc).toUpperCase(), n = Number(r.n) || 0, m = s(r.material), p = s(r.plant);
    if (!m && !p) continue;
    if (sl && (!best[sl] || n > best[sl])) { best[sl] = n; bySloc[sl] = { material: m, plant: p }; }
    const k = `${m}|${p}`; tot.set(k, (tot.get(k) || 0) + n);
  }
  let umum = { material: "", plant: "" }, max = -1;
  for (const [k, n] of tot) if (n > max) { max = n; const [material, plant] = k.split("|"); umum = { material, plant }; }
  return { bySloc, umum };
}

/** Baris receivings (kolom DB + nopol) -> sheet [header, ...baris], urut tanggal, shift, jam. Qty = qty flow (aktual diterima). */
export function sapGrSheet(rows, mm = { bySloc: {}, umum: { material: "", plant: "" } }) {
  const list = (rows || []).filter((r) => !r.deleted_at).slice().sort((a, b) =>
    s(a.tanggal).localeCompare(s(b.tanggal)) || (Number(a.shift) || 0) - (Number(b.shift) || 0) || s(a.jam_start).localeCompare(s(b.jam_start)) || s(a.no_dokumen).localeCompare(s(b.no_dokumen)));
  const out = [[...GR_HEAD, "", ...INFO_HEAD]];
  for (const r of list) {
    const sl = s(r.storage).toUpperCase(), mp = mm.bySloc[sl] || mm.umum || { material: "", plant: "" };
    const qty = r.qty_flow !== null && r.qty_flow !== undefined && r.qty_flow !== "" ? r.qty_flow
      : (r.flow_awal !== null && r.flow_awal !== undefined && r.flow_akhir !== null && r.flow_akhir !== undefined ? Number(r.flow_akhir) - Number(r.flow_awal) : "");
    const jam = [s(r.jam_start).slice(0, 5), s(r.jam_stop).slice(0, 5)].filter(Boolean).join("-");
    out.push([sapDate(r.tanggal), sapDate(r.tanggal), s(r.no_dokumen), s(r.nopol), s(r.transportir).toUpperCase(), s(r.no_po),
      mp.material, r2(qty), "L", mp.plant, sl, "101",
      "", s(r.tanggal).slice(0, 10), r.shift === null || r.shift === undefined ? "" : Number(r.shift), s(r.transportir).toUpperCase(), s(r.jalur), jam,
      r2(r.kapasitas), s(r.driver), s(r.approval_gl), r2(r.flow_awal), r2(r.flow_akhir), r2(qty)]);
  }
  return out;
}
