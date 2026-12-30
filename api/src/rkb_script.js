// RKB -> Apps Script (spreadsheet RKB + email RKB): URL dan secret HANYA dari env server
// (RKB_SCRIPT_URL / RKB_SCRIPT_SECRET), tidak tertulis di kode dan tidak pernah ke browser.
// Secret dikirim di isi POST (pola Setting Manpower). Apps Script lama mengabaikan field
// secret, jadi RKB tetap jalan sebelum script baru yang memeriksa secret di-deploy pemiliknya.
// Aktivasi kunci: lihat tools/apps-script-rkb.gs + isi-env-rkb.sh di root FuelCenter.
export const rkbScriptCfg = (env = process.env) => ({
  url: String(env.RKB_SCRIPT_URL || "").trim(),
  secret: String(env.RKB_SCRIPT_SECRET || "").trim(),
});

// Kunci wajib: tanpa URL script.google.com + secret >= 16 karakter, RKB sheet/email tidak dipanggil.
export const rkbScriptEnabled = (cfg) =>
  /^https:\/\/script\.google\.com\//.test(cfg.url) && cfg.secret.length >= 16;

export const rkbScriptBody = (cfg, payload) => JSON.stringify({ secret: cfg.secret, ...payload });
