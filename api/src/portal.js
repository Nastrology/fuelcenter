// Input Portal langsung ke portal BIB (https://ppa-bib.net), tanpa Apps Script.
// Meniru jalur PORTAL di tools/apps-script-ss6.gs: login NRP+password (PORTAL_NRP / PORTAL_PASS di env),
// daftar unit/FT/lokasi dari form portal, cek sudah ada (unit+FT+volume sama, tanggal+shift sama),
// lalu form "Add Refueling" (tanggal + shift; portal tidak punya NRP/HM). Kata sandi tidak pernah dicatat.
const BASE = "https://ppa-bib.net";
let jar = null, jarAt = 0, lists = null, listsAt = 0;

const stripTags = (x) => String(x).replace(/<[^>]*>/g, "").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/\s+/g, " ").trim();
const jarStr = (j) => Object.entries(j).map(([k, v]) => `${k}=${v}`).join("; ");
function jarAdd(res, j) {
  const sc = typeof res.headers.getSetCookie === "function" ? res.headers.getSetCookie() : [];
  for (const c of sc) { const kv = String(c).split(";")[0], i = kv.indexOf("="); if (i > 0) j[kv.slice(0, i).trim()] = kv.slice(i + 1).trim(); }
  return j;
}
const sig = () => AbortSignal.timeout(30000);

async function login() {
  const nrp = String(process.env.PORTAL_NRP || "").trim(), pass = String(process.env.PORTAL_PASS || "").trim();
  if (!nrp || !pass) throw new Error("Akun portal belum diatur di server (PORTAL_NRP / PORTAL_PASS).");
  const j = {};
  jarAdd(await fetch(BASE + "/auth", { redirect: "manual", signal: sig() }), j);
  const r = await fetch(BASE + "/auth", { method: "POST", redirect: "manual", signal: sig(),
    headers: { Cookie: jarStr(j), "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ p_nrp: nrp, p_password: pass }) });
  jarAdd(r, j);
  const loc = r.headers.get("location") || "";
  if (!(r.status >= 300 && r.status < 400 && !/\/auth/.test(loc))) throw new Error("Login portal gagal: NRP / password salah");
  jar = j; jarAt = Date.now();
  return j;
}
async function req(path, form, retried) {
  if (!jar || Date.now() - jarAt > 20 * 60e3) await login();
  const r = await fetch(BASE + path, { method: "POST", redirect: "manual", signal: sig(),
    headers: { Cookie: jarStr(jar), "X-Requested-With": "XMLHttpRequest", Referer: BASE + "/operation/refueling_transaction", "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(form) });
  if (r.status >= 300 && r.status < 400 && /\/auth/.test(r.headers.get("location") || "") && !retried) { jar = null; return req(path, form, true); }
  return r;
}
async function reqGet(path, retried) {
  if (!jar || Date.now() - jarAt > 20 * 60e3) await login();
  const r = await fetch(BASE + path, { redirect: "manual", signal: AbortSignal.timeout(60000), headers: { Cookie: jarStr(jar) } });
  if (r.status >= 300 && r.status < 400 && /\/auth/.test(r.headers.get("location") || "") && !retried) { jar = null; return reqGet(path, true); }
  return r;
}
export async function portalShow(tgl, shift) {
  const r = await req("/operation/refueling_transaction", { p_tgl: tgl, p_shift: String(shift) });
  if (r.status !== 200) throw new Error("Portal menjawab " + r.status);
  return r.text();
}
export function portalRowsFrom(html) {
  const i = html.indexOf('id="tbl_refueling"'), out = [];
  if (i < 0) return out;
  let body = html.slice(i); const end = body.indexOf("</table>"); if (end > 0) body = body.slice(0, end);
  for (const tr of body.split(/<tr[\s>]/i).slice(1)) {
    const tds = []; const re = /<td[^>]*>([\s\S]*?)<\/td>/gi; let m;
    while ((m = re.exec(tr))) tds.push(stripTags(m[1]));
    if (tds.length < 10) continue;
    const dv = /data-volume="([^"]*)"/.exec(tr);
    out.push({ id: tds[0], unit: tds[1], shift: tds[3], time: tds[4],
      vol: dv ? Number(dv[1]) : Number(String(tds[5]).replace(/\./g, "").replace(",", ".")), ft: tds[6], lokasi: tds[7] });
  }
  return out;
}
export function portalOptions(html, name) {
  const m = new RegExp('<select name="' + name + '"[\\s\\S]*?</select>').exec(html), out = [];
  if (!m) return out;
  const re = /<option value=['"]([^'"]*)['"]/g; let x;
  while ((x = re.exec(m[0]))) if (x[1] !== "") out.push(x[1]);
  return out;
}
async function portalLists(today) {
  if (lists && Date.now() - listsAt < 6 * 3600e3) return lists;
  const html = await portalShow(today, 1);
  const l = { unit: portalOptions(html, "p_a_unit"), ft: portalOptions(html, "p_a_ft"), lok: portalOptions(html, "p_a_lokasi") };
  if (l.unit.length) { lists = l; listsAt = Date.now(); }
  return l;
}
export function pickOpt(list, val) {
  const k = String(val || "").trim().toUpperCase();
  return list.find((x) => String(x).trim().toUpperCase() === k) || null;
}
export const sameRow = (row, unit, ft, vol) =>
  String(row.unit).trim().toUpperCase() === String(unit).trim().toUpperCase() &&
  String(row.ft).trim().toUpperCase() === String(ft).trim().toUpperCase() && Math.abs(Number(row.vol) - vol) < 0.01;
const todayWita = () => new Date(Date.now() + 8 * 3600e3).toISOString().slice(0, 10);

/** Daftar unit portal (opsi p_a_unit form Add Refueling), cache 6 jam lewat portalLists. */
export async function portalUnitList() {
  const l = await portalLists(todayWita());
  return (l.unit || []).map((x) => String(x).trim()).filter(Boolean);
}

/**
 * Kirim satu transaksi ke portal. d = { unit, ft, lokasi, tanggal 'yyyy-mm-dd', shift 1|2, volume }.
 * Hasil { status: 'TERKIRIM' | 'SUDAH ADA' | 'PERIKSA' | 'GAGAL', pesan }. Tidak pernah melempar.
 */
export async function portalKirim(d) {
  try {
    const today = todayWita(), shift = String(d.shift).trim(), tgl = String(d.tanggal || "").slice(0, 10), vol = Number(d.volume);
    const l = await portalLists(today);
    const unit = pickOpt(l.unit, d.unit), ft = pickOpt(l.ft, d.ft), lok = pickOpt(l.lok, d.lokasi);
    let pesan = "";
    if (!/^\d{4}-\d{2}-\d{2}$/.test(tgl)) pesan = "Tanggal tidak valid (format yyyy-mm-dd)";
    else if (tgl > today) pesan = "Tanggal tidak boleh di masa depan";
    else if (shift !== "1" && shift !== "2") pesan = "Shift harus 1 atau 2";
    else if (!(vol > 0)) pesan = "Volume tidak valid";
    else if (!unit) pesan = `Unit "${d.unit}" tidak ada di daftar portal`;
    else if (!ft) pesan = `FT "${d.ft}" tidak ada di daftar portal`;
    else if (!lok) pesan = `Lokasi "${d.lokasi}" tidak ada di daftar portal`;
    if (pesan) return { status: "PERIKSA", pesan };
    const rows = portalRowsFrom(await portalShow(tgl, shift));
    const dup = rows.find((r) => sameRow(r, unit, ft, vol));
    if (dup) return { status: "SUDAH ADA", pesan: `Sudah ada di portal: ${dup.id} jam ${dup.time} (tidak dikirim lagi)` };
    // Portal web mentok 2 pengisian per unit per shift: add_refueling selalu menulis index_ref=2
    // untuk pengisian kedua dst, jadi pengisian ketiga ditolak Database Error duplicate entry
    // 'tanggal-shift-unit-2' (terbukti 2026-12-30, DM06/DZ8528B/D85179). Isi ketiga hanya bisa
    // lewat aplikasi/MOB pada hari yang sama. Jangan coba-coba ganti unit/qty demi lolos.
    const sudah = rows.filter((r) => String(r.unit).trim().toUpperCase() === String(unit).trim().toUpperCase());
    if (sudah.length >= 2) return { status: "PERIKSA", pesan: `Unit ${unit} sudah ${sudah.length} kali isi di portal tanggal ${tgl} shift ${shift} (${sudah.map((r) => `${r.ft} ${r.vol} L jam ${r.time}`).join(", ")}). Form portal mentok 2 kali per unit per shift (index_ref), isi ketiga hanya bisa lewat aplikasi/MOB di hari yang sama — data tidak diubah, tidak dikirim asal.` };
    const r = await req("/operation/add_refueling", { p_a_unit: unit, p_a_ft: ft, p_a_tanggal: tgl, p_a_shift: shift, p_a_lokasi: lok, p_a_volume: String(vol) });
    const body = String(await r.text()).trim();
    if (r.status === 200 && body === "1") {
      const now = portalRowsFrom(await portalShow(tgl, shift)).find((q) => sameRow(q, unit, ft, vol));
      return { status: "TERKIRIM", pesan: (now ? `Masuk portal: ${now.id} · jam ${now.time}` : "Portal menjawab sukses (baris belum terlihat di tabel, cek manual)") + " · NRP/HM tidak ikut (form portal tidak punya)" };
    }
    const dupKey = /Duplicate entry '([^']+)'/.exec(body);
    if (dupKey) return { status: "PERIKSA", pesan: `Portal menolak: duplicate entry '${dupKey[1]}' (index_ref portal mentok 2 per unit per shift). Data tidak masuk, jangan ganti unit/qty demi lolos.` };
    return { status: "GAGAL", pesan: `Portal menolak (HTTP ${r.status}, jawaban "${body.slice(0, 60)}") — mungkin ditolak aturan portal; cek di web` };
  } catch (e) {
    return { status: "GAGAL", pesan: String((e && e.message) || e).slice(0, 200) };
  }
}

/** Laporan portal (rpt_refueling): semua baris tanggal start..end (yyyy-mm-dd), semua shift. Melempar bila portal gagal. */
export async function portalLaporan(start, end) {
  const r = await req("/operation/get_fuel", { pstart: start, pend: end, pshift: "All" });
  if (r.status !== 200) throw new Error("Portal menjawab " + r.status);
  let j; try { j = await r.json(); } catch { throw new Error("Jawaban laporan portal tidak terbaca"); }
  if (!j || !Array.isArray(j.data)) throw new Error("Laporan portal kosong atau formatnya berubah");
  return j.data;
}

/**
 * Breakdown unit portal (base_control/new_report_breakdown, tab Reporting by Date):
 * baris breakdown_date start..end. Token gateway dibaca dari halaman portal saat
 * runtime (sama seperti halaman itu sendiri), tidak pernah disimpan/dicatat.
 */
export async function portalBreakdown(start, end) {
  const page = await reqGet("/base_control/new_report_breakdown");
  if (page.status !== 200) throw new Error("Portal breakdown menjawab " + page.status);
  const tok = (/Bearer\s+([A-Za-z0-9._-]+)/.exec(await page.text()) || [])[1];
  if (!tok) throw new Error("Token breakdown portal tidak ditemukan (format halaman berubah)");
  const r = await fetch(`https://gateway.ppa-bib.net/bd-api/v1/bd/all-breakdown-bystartdate?startDate=${start}&endDate=${end}`,
    { headers: { Authorization: "Bearer " + tok }, signal: AbortSignal.timeout(120000) });
  let j; try { j = await r.json(); } catch { throw new Error("Jawaban breakdown portal tidak terbaca"); }
  if (r.status !== 200 || !j || !Array.isArray(j.data)) throw new Error("Breakdown portal gagal (HTTP " + r.status + ")");
  return j.data;
}
