// Satu unit fisik FT = satu kode kanonis di web/laporan (26 unit termasuk FS10).
// SS6/APK memakai kode alias; alias hanya diterima di pintu masuk lalu dipetakan.
export const FT_ALIAS = {
  "2538": "5602",
  "52520AMM": "A520",
  "52528AMM": "A528",
  "52531AMM": "A531",
  "52533AMM": "A533",
  "52534AMM": "A534",
  "52541AMM": "A541",
};
export const FT_26 = ["FS10", "2505", "2506", "2514", "2519", "2522", "2527", "2544", "2545", "2549",
  "2550", "2552", "2553", "2558", "2562", "2633", "2635", "5601", "5602", "A502", "A520", "A528",
  "A531", "A533", "A534", "A541"];
const bare = (v) => String(v ?? "").trim().toUpperCase().replace(/\s+/g, "").replace(/^FT(?=\d)/, "");
export const canonFt = (v) => {
  if (v === null || v === undefined || String(v).trim() === "") return v;
  const b = bare(v);
  if (FT_ALIAS[b]) return FT_ALIAS[b];
  // Selain alias/awalan FT, pertahankan kode apa adanya (mis. "FS 16" tetap tidak valid).
  return String(v).trim().toUpperCase().replace(/^FT(?=\d)/, "");
};
export const isFtAlias = (v) => Object.hasOwn(FT_ALIAS, bare(v));
export const canonRow = (row, fields) => {
  if (!row || typeof row !== "object") return row;
  const o = { ...row };
  for (const f of fields) if (f in o && o[f] !== null && o[f] !== undefined && o[f] !== "") o[f] = canonFt(o[f]);
  return o;
};
