// Mirror foto penerimaan ke Google Drive lewat Apps Script web app (tools/apps-script-foto-drive.gs).
// URL disimpan admin di settings FOTO_DRIVE_URL; env FOTO_DRIVE_URL menang. Tanpa URL: status "belum diatur".
export async function driveFotoUrl(pool, env = process.env) {
  if (env.FOTO_DRIVE_URL) return env.FOTO_DRIVE_URL;
  try {
    const r = (await pool.query("SELECT value FROM settings WHERE key='FOTO_DRIVE_URL'")).rows[0];
    const v = r && r.value;
    return (v && (v.url || v)) || "";
  } catch (e) { return ""; }
}
export async function mirrorFotoDrive(pool, { nama, image }, fetchImpl = (...a) => fetch(...a)) {
  const url = await driveFotoUrl(pool);
  if (!url) return { drive: false, driveError: "Google Drive belum diatur (FOTO_DRIVE_URL kosong)" };
  try {
    const resp = await fetchImpl(url, { method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "fotoPenerimaan", nama, image }) });
    const j = await resp.json().catch(() => ({}));
    if (!resp.ok || j.ok === false) return { drive: false, driveError: j.error || ("Drive HTTP " + resp.status) };
    return { drive: true, driveId: j.id || "", driveUrl: j.url || "" };
  } catch (e) { return { drive: false, driveError: "Drive tidak terjangkau: " + e.message }; }
}
