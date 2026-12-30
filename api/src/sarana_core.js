// Pengisian Sarana: rumus sama dengan sheet INPUT di MONITORING SARANA (fungsi murni, tanpa database).
//   jatah SAP      = jarak dari KM terakhir di SAP / pembagi (BUS 4,2 · ELF 5 · LV 6 · lainnya 3,5), unit boros dikurangi 3 L kecuali BUS
//   jatah database = jarak dari KM terakhir di input harian / standar KM per liter, unit boros dikurangi 2 L
//   rekomendasi    = yang kecil dari keduanya, supaya tidak dobel kalau SAP belum update
export const STANDAR = { BUS: 3.5, MH: 3.5, ELF: 5, LV: 6, HC: 6 };
export const PEMBAGI = { BUS: 4.2, ELF: 5, LV: 6 };
const LAIN = 3.5;

export const kunciUnit = (v) => String(v ?? "").trim().toUpperCase().replace(/\s+/g, " ");
export const refSarana = (shift, km) => `S.${shift}.KM-${km}`;

/** "S.1.KM-33114" -> { shift: 1, km: 33114 }; selain itu null. */
export function bacaRef(v) {
  const m = String(v ?? "").toUpperCase().match(/S\s*\.?\s*([12])\s*\.?\s*KM\s*[-.:]?\s*(\d{1,7})(?!\d)/);
  return m ? { shift: Number(m[1]), km: Number(m[2]) } : null;
}
/** Angka dari CSV sheet berlokal Indonesia: "1.234,5" -> 1234.5, "-23" -> -23. */
export function angkaSheet(v) {
  const s = String(v ?? "").trim(); if (!s) return null;
  const n = Number(s.includes(",") ? s.replace(/\./g, "").replace(",", ".") : /^-?\d{1,3}(\.\d{3})+$/.test(s) ? s.replace(/\./g, "") : s);
  return Number.isFinite(n) ? n : null;
}
/** "30/12/2026" -> "2026-12-30"; tanggal yang tidak ada di kalender -> null. */
export function tglSheet(v) {
  const m = String(v ?? "").trim().match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/); if (!m) return null;
  const s = `${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`, d = new Date(s + "T00:00:00Z");
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s ? s : null;
}
/** CSV (tanda kutip, koma dan baris baru di dalam sel) -> array baris. */
export function bacaCsv(t) {
  const out = []; let row = [], sel = "", q = false;
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (q) { if (c === '"') { if (t[i + 1] === '"') { sel += '"'; i++; } else q = false; } else sel += c; }
    else if (c === '"') q = true;
    else if (c === ",") { row.push(sel); sel = ""; }
    else if (c === "\n") { row.push(sel); out.push(row); row = []; sel = ""; }
    else if (c !== "\r") sel += c;
  }
  if (sel || row.length) { row.push(sel); out.push(row); }
  return out;
}

/** Isi sheet jadi baris siap simpan. csv = { list, standar, peta, db, sap }. Baris yang tidak terbaca dihitung, tidak diam-diam dibuang. */
export function olahSheet(csv) {
  const isi = (t) => bacaCsv(t || "").slice(1);
  const standar = { ...STANDAR }, unit = new Map(), peta = {}, lewat = { db: 0, sap: 0 };
  for (const [k, v] of isi(csv.standar)) { const n = angkaSheet(v); if (k && n > 0) standar[kunciUnit(k)] = n; }
  for (const [u, k] of isi(csv.list)) { const a = kunciUnit(u); if (a && k) unit.set(a, kunciUnit(k)); }
  for (const [ss6, sap] of isi(csv.peta)) { const a = kunciUnit(sap), b = kunciUnit(ss6); if (a && b && unit.has(a) && !peta[a]) peta[a] = b; }
  const db = [], sap = [];
  for (const [tgl, shift, u, km, qty] of isi(csv.db)) {
    const d = tglSheet(tgl), n = angkaSheet(km), a = kunciUnit(u);
    if (!d || !/^[A-Z]/.test(a) || n === null) { lewat.db++; continue; }   // termasuk #N/A dan #REF!
    db.push({ tanggal: d, shift: Number(shift) === 2 ? 2 : 1, unit: a, km: Math.round(n), qty: angkaSheet(qty) || 0, ref: null });
  }
  for (const [, tgl, qty, u, ref] of isi(csv.sap)) {
    const a = kunciUnit(u);
    if (!unit.has(a)) continue;                              // MB51 juga berisi unit lain (HD, WT, dst.)
    const d = tglSheet(tgl), r = bacaRef(ref), q = angkaSheet(qty);
    if (!d || q === null) { lewat.sap++; continue; }
    sap.push({ tanggal: d, shift: r ? r.shift : null, unit: a, km: r ? r.km : null, qty: -q, ref: r ? refSarana(r.shift, r.km) : null });   // tanpa KM: liternya tetap dihitung
  }
  return { standar, unit: [...unit].map(([kode, kat]) => ({ kode, kat })), peta, db, sap, lewat };
}

/**
 * Hitung jatah satu unit. sap = baris SAP unit itu urut lama ke baru ({ km|null, qty }); db = input harian terakhir ({ km, qty }) atau null.
 * Keduanya sudah dimulai dari Reset KM terakhir bila ada; reset = KM awal dari Reset KM (atau null). kmSekarang null = belum diisi.
 * KM/liter dan status sama dengan sheet SUMMERY: liter pengisian pertama tidak ikut, hasilnya dibulatkan 1 angka sebelum dibanding standar.
 */
export const LONCAT = 1500;   // input harian yang KM-nya lebih jauh dari ini di atas SAP dianggap salah ketik bila KM sekarang di bawahnya
export function hitungJatah({ kat, standar = STANDAR, sap = [], db = null, reset = null, kmSekarang = null }) {
  const std = standar[kat] || LAIN, bagi = PEMBAGI[kat] || LAIN;
  const ber = sap.filter((r) => r.km !== null && r.km !== undefined), z = ber[ber.length - 1];
  const awal = reset ?? (ber[0] ? ber[0].km : null), kmSap = z ? z.km : reset;
  const liter = sap.reduce((t, r) => t + Number(r.qty || 0), 0) - (reset === null && sap[0] ? Number(sap[0].qty || 0) : 0);
  const totalKm = awal !== null && z ? z.km - awal : 0, kml = liter > 0 && totalKm > 0 ? Math.round(totalKm / liter * 10) / 10 : null;
  const boros = kml !== null && kml < std;
  let kmDb = db ? db.km : reset;
  const aneh = kmSekarang !== null && kmSap !== null && kmDb !== null && kmDb - kmSap > LONCAT && kmSekarang > kmSap && kmSekarang < kmDb;
  if (aneh) kmDb = null;
  const terakhir = kmSap === null && kmDb === null ? null : Math.max(kmSap ?? 0, kmDb ?? 0);
  const o = { kat, std, kml, status: kml === null ? null : boros ? "BOROS" : "IRIT", kmSap, kmDb, kmTerakhir: terakhir,
    isiTerakhir: db ? Number(db.qty) : sap.length ? Number(sap[sap.length - 1].qty) : null, jarak: null, dariSap: null, dariDb: null, rekomendasi: null, masalah: null };
  if (kmSekarang === null || terakhir === null) return o;   // unit baru tanpa patokan: liter diisi manual
  if (kmSekarang < terakhir) { o.masalah = "kecil"; return o; }
  if (kmSekarang === terakhir) { o.masalah = "sama"; return o; }
  o.jarak = kmSekarang - terakhir;
  if (o.jarak > LONCAT) o.masalah = "jauh";                 // hanya peringatan, tetap bisa disimpan
  const bulat = (x) => Math.ceil(Number(x.toFixed(6)));      // 21/4,2 = 5,000000001 tidak boleh jadi 6
  if (kmSap !== null) o.dariSap = Math.max(0, bulat((kmSekarang - kmSap) / bagi) - (boros && kat !== "BUS" ? 3 : 0));
  if (kmDb !== null) o.dariDb = Math.max(0, bulat((kmSekarang - kmDb) / std) - (boros ? 2 : 0));
  o.rekomendasi = Math.min(o.dariSap ?? Infinity, o.dariDb ?? Infinity);
  return o;
}
