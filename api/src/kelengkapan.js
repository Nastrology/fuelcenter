// Kelengkapan FT (keputusan Joseph 2026-12-26): operator inspeksi mingguan +
// masuk/keluar workshop. Inspeksi cuma rekap (tanpa approval); masuk+keluar
// workshop approval Admin DONE CHECK pilih GL -> GL APPROVE, print terkunci
// sampai APPROVE. Tabel dibuat otomatis kode (pola rekapan_forms); bila DDL
// ditolak izin, fallback settings KELENGKAPAN_FT_FORMS supaya Nanas cukup
// deploy biasa (pull + restart api), tanpa migrasi manual.
import { Router } from "express";
import { randomUUID } from "node:crypto";
import { isGlUser, namaNorm } from "./receiving.js";
import { photoStore, cleanRel } from "./filestore.js";

export const KEL_ITEMS = [
  { kode: "APAR", nama: "APAR", std: 1 },
  { kode: "WHEEL_CHOKE", nama: "Wheel Choke", std: 4 },
  { kode: "SAFETY_CONE", nama: "Safety Cone", std: 2 },
  { kode: "SLING", nama: "Sling", std: 1 },
  { kode: "SHACKLE", nama: "Shackle", std: 1 },
  { kode: "SPILL_KIT", nama: "Spill Kit (Absorben Pad)", std: 1 },
  { kode: "EMBER_KECIL", nama: "Ember Kecil", std: 1 },
  { kode: "HOSE", nama: "Hose (Selang Penyetokan)", std: 1 },
  { kode: "KOTAK_P3K", nama: "Kotak P3K", std: 1 },
  { kode: "KAMERA_MUNDUR", nama: "Kamera Mundur", std: 1 },
  { kode: "SAFETY_VEST", nama: "Safety Vest", std: 2 },
];
export const KEL_FT = ["2633","2635","5601","2505","2506","2514","2519","2522","2527","5602","2544","2545","2549","2550","2552","2553","2558","2562","A502","A520","A528","A531","A533","A534","A541"];
export const KEL_JENIS = ["INSPEKSI", "MASUK_WORKSHOP", "KELUAR_WORKSHOP"];
const FALLBACK_KEY = "KELENGKAPAN_FT_FORMS";
const ROM = ["I","II","III","IV","V","VI","VII","VIII","IX","X","XI","XII"];

export const kelToday = (now = Date.now()) => new Date(now + 8 * 3600e3).toISOString().slice(0, 10);
/** Senin minggu tanggal itu (WITA). Inspeksi seminggu sekali per FT. */
export function kelWeekStart(tanggal) {
  const d = new Date(String(tanggal).slice(0, 10) + "T00:00:00Z");
  if (isNaN(d)) return kelToday();
  const dow = (d.getUTCDay() + 6) % 7; // Senin=0
  d.setUTCDate(d.getUTCDate() - dow);
  return d.toISOString().slice(0, 10);
}
const isDate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(String(s || ""));
const bad = (res, msg, code = 400) => res.status(code).json({ error: msg });
const isAdmin = (u) => !!u && ["ADMIN", "SCM"].includes(String(u.role || "").toUpperCase());
const isStaff = (u) => isAdmin(u) || isGlUser(u);
/** Notifikasi lonceng FT belum inspeksi: hanya ADMIN/GL mode GENERAL.
 *  Fuelman, Driver/OPERATOR, dan receiver (mode RECEIVING) tidak melihat. */
export const kelNotifVisible = (u) => !!u && String(u.mode || "GENERAL").toUpperCase() === "GENERAL"
  && (String(u.role || "").toUpperCase() === "ADMIN" || isGlUser(u));
export const kelShiftNow = (now = Date.now()) => {
  const h = new Date(now + 8 * 3600e3).getUTCHours(); // jam WITA
  return h >= 6 && h < 18 ? 1 : 2;
};
export function kelBelumInspeksi(fts, forms, minggu) {
  const sudah = new Set((forms || []).filter((f) => f.jenis === "INSPEKSI" && f.minggu === minggu).map((f) => f.ft));
  return (fts || []).filter((ft) => !sudah.has(ft));
}

/** Bersihkan item kiriman operator: 11 item standar, status Ada/Hilang/Rusak,
 *  qty = jumlah yang ada (workshop) / jumlah hilang-rusak (inspeksi). */
export function kelCleanItems(raw, jenis) {
  const by = new Map((Array.isArray(raw) ? raw : []).map((x) => [String(x && x.kode || "").toUpperCase(), x || {}]));
  return KEL_ITEMS.map((it) => {
    const x = by.get(it.kode) || {};
    let status = String(x.status || "ADA").toUpperCase();
    if (!["ADA", "HILANG", "RUSAK"].includes(status)) status = "ADA";
    let qty = Math.round(Number(x.qty));
    if (!Number.isFinite(qty) || qty < 0) qty = jenis === "INSPEKSI" ? (status === "ADA" ? it.std : 1) : it.std;
    if (jenis === "INSPEKSI" && status !== "ADA" && qty < 1) qty = 1;
    if (jenis !== "INSPEKSI") status = qty >= it.std ? "ADA" : qty <= 0 ? "HILANG" : "KURANG";
    return { kode: it.kode, nama: it.nama, std: it.std, status, qty,
      ket: String(x.ket || "").trim().slice(0, 300),
      foto: cleanRel(String(x.foto || "")) && String(x.foto).startsWith("kelengkapan/") ? String(x.foto) : "" };
  });
}
/** Selisih keluar vs masuk: beda qty per item (negatif = kurang dari masuk). */
export function kelSelisih(masukItems, keluarItems) {
  const m = new Map((masukItems || []).map((x) => [x.kode, Number(x.qty) || 0]));
  return (keluarItems || []).map((x) => ({ kode: x.kode, nama: x.nama, std: x.std,
    masuk: m.has(x.kode) ? m.get(x.kode) : x.std, keluar: Number(x.qty) || 0,
    beda: (Number(x.qty) || 0) - (m.has(x.kode) ? m.get(x.kode) : x.std) }))
    .filter((x) => x.beda !== 0);
}
export const kelNomor = (f) => `${String(f.no || 1).padStart(4, "0")}/KELENGKAPAN-FT/${ROM[+String(f.tanggal).slice(5, 7) - 1] || "I"}/${String(f.tanggal).slice(0, 4)}`;

/** Role OPERATOR: longgarkan CHECK users.role otomatis dari kode (tanpa
 *  migrasi manual). Gagal izin -> false, pembuatan akun OPERATOR ditolak jelas. */
let roleReady = null;
export function ensureOperatorRole(pool) {
  if (!roleReady) roleReady = (async () => {
    const rows = (await pool.query(
      `SELECT conname, pg_get_constraintdef(oid) def FROM pg_constraint
        WHERE conrelid='users'::regclass AND contype='c'`)).rows;
    const c = rows.find((r) => /role/i.test(r.def));
    if (c && /OPERATOR/.test(c.def)) return true;
    if (c) await pool.query(`ALTER TABLE users DROP CONSTRAINT "${String(c.conname).replace(/"/g, "")}"`);
    await pool.query(`ALTER TABLE users ADD CONSTRAINT users_role_check
      CHECK (role IN ('ADMIN','GL','FUELMAN','SCM','VIEWER','OPERATOR'))`);
    return true;
  })().catch((e) => { roleReady = null; console.error("ensureOperatorRole", e.message); return false; });
  return roleReady;
}

export function kelengkapanRouter({ pool, auth, wrap }) {
  const r = Router();
  const fotoStore = photoStore();
  let tableOk = null;
  async function ensure() {
    if (tableOk !== null) return tableOk;
    try {
      await pool.query(`CREATE TABLE IF NOT EXISTS kelengkapan_ft_forms (
        id text PRIMARY KEY, no int NOT NULL DEFAULT 1, jenis text NOT NULL, ft text NOT NULL,
        tanggal date NOT NULL, minggu date, status text NOT NULL DEFAULT 'MENUNGGU CHECK',
        gl text NOT NULL DEFAULT '', alasan text NOT NULL DEFAULT '',
        items jsonb NOT NULL DEFAULT '[]'::jsonb, masuk_id text, selisih jsonb NOT NULL DEFAULT '[]'::jsonb,
        created_by text, created_nrp text, created_at timestamptz DEFAULT now(),
        checked_by text, checked_at timestamptz, approved_by text, approved_at timestamptz,
        hist jsonb NOT NULL DEFAULT '[]'::jsonb)`);
      await pool.query("CREATE INDEX IF NOT EXISTS kelengkapan_ft_idx ON kelengkapan_ft_forms (ft, tanggal DESC)");
      tableOk = true;
    } catch (e) {
      console.error("kelengkapan ensure (fallback settings):", e.message);
      tableOk = false;
    }
    return tableOk;
  }
  const norm = (f) => ({ ...f, tanggal: String(f.tanggal).slice(0, 10),
    minggu: f.minggu ? String(f.minggu).slice(0, 10) : kelWeekStart(f.tanggal),
    items: Array.isArray(f.items) ? f.items : [], selisih: Array.isArray(f.selisih) ? f.selisih : [],
    hist: Array.isArray(f.hist) ? f.hist : [], nomor: kelNomor(f) });
  async function listAll(q = pool) {
    if (await ensure()) {
      try {
        return (await q.query("SELECT * FROM kelengkapan_ft_forms ORDER BY tanggal DESC, created_at DESC")).rows.map(norm);
      } catch (e) { console.error("kelengkapan list tabel gagal, fallback:", e.message); tableOk = false; }
    }
    const row = (await q.query("SELECT value FROM settings WHERE key=$1", [FALLBACK_KEY])).rows[0];
    return (row && Array.isArray(row.value) ? row.value : []).map(norm);
  }
  /** Mutasi terkunci: fn(forms) -> {forms, out} atau lempar {kelError, code}. */
  async function mutate(fn) {
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      await client.query("SELECT pg_advisory_xact_lock(hashtext('kelengkapan_ft_forms'))");
      const forms = await listAll(client);
      const { out, save } = await fn(forms);
      if (save) {
        if (tableOk) {
          await client.query(
            `INSERT INTO kelengkapan_ft_forms (id,no,jenis,ft,tanggal,minggu,status,gl,alasan,items,masuk_id,selisih,
               created_by,created_nrp,created_at,checked_by,checked_at,approved_by,approved_at,hist)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10::jsonb,$11,$12::jsonb,$13,$14,$15,$16,$17,$18,$19,$20::jsonb)
             ON CONFLICT (id) DO UPDATE SET no=EXCLUDED.no,jenis=EXCLUDED.jenis,ft=EXCLUDED.ft,tanggal=EXCLUDED.tanggal,
               minggu=EXCLUDED.minggu,status=EXCLUDED.status,gl=EXCLUDED.gl,alasan=EXCLUDED.alasan,items=EXCLUDED.items,
               masuk_id=EXCLUDED.masuk_id,selisih=EXCLUDED.selisih,checked_by=EXCLUDED.checked_by,
               checked_at=EXCLUDED.checked_at,approved_by=EXCLUDED.approved_by,approved_at=EXCLUDED.approved_at,hist=EXCLUDED.hist`,
            [save.id, save.no, save.jenis, save.ft, save.tanggal, save.minggu, save.status, save.gl || "",
             save.alasan || "", JSON.stringify(save.items || []), save.masuk_id || null,
             JSON.stringify(save.selisih || []), save.created_by || null, save.created_nrp || null,
             save.created_at || new Date().toISOString(), save.checked_by || null, save.checked_at || null,
             save.approved_by || null, save.approved_at || null, JSON.stringify(save.hist || [])]);
        } else {
          const next = forms.filter((x) => x.id !== save.id).concat([norm(save)]);
          await client.query(
            "INSERT INTO settings (key,value) VALUES ($1,$2::jsonb) ON CONFLICT (key) DO UPDATE SET value=EXCLUDED.value",
            [FALLBACK_KEY, JSON.stringify(next)]);
        }
      }
      await client.query("COMMIT");
      return out;
    } catch (e) {
      await client.query("ROLLBACK").catch(() => {});
      throw e;
    } finally { client.release(); }
  }
  const kelErr = (msg, code = 400) => Object.assign(new Error(msg), { kelCode: code });
  const wrapKel = (fn) => wrap(async (req, res) => {
    try { await fn(req, res); }
    catch (e) { if (e && e.kelCode) return bad(res, e.message, e.kelCode); throw e; }
  });
  async function ftList() {
    try {
      const rows = (await pool.query(
        "SELECT kode FROM storages WHERE jenis='FT' AND aktif ORDER BY urut NULLS LAST, kode")).rows
        .map((x) => String(x.kode).toUpperCase()).filter((k) => !/^FS1[0-5]$/.test(k));
      if (rows.length) return rows;
    } catch (e) { console.error("kelengkapan ftList degrade:", e.message); }
    return KEL_FT.slice();
  }
  async function glList() {
    try {
      return (await pool.query(
        `SELECT nama FROM users WHERE aktif AND (upper(trim(coalesce(role,'')))='GL'
           OR coalesce(jabatan,'') ~* '(^|[^A-Z])GL([^A-Z]|$)|GL\\s*FUEL|FUEL\\s*GL|GROUP\\s*LEADER|LEADER\\s*GROUP')
         ORDER BY nama`)).rows.map((x) => x.nama);
    } catch (e) { console.error("kelengkapan glList degrade:", e.message); return []; }
  }
  const openMasuk = (forms, ft) => {
    const closed = new Set(forms.filter((f) => f.jenis === "KELUAR_WORKSHOP" && f.masuk_id).map((f) => f.masuk_id));
    return forms.filter((f) => f.jenis === "MASUK_WORKSHOP" && f.ft === ft && !closed.has(f.id))
      .sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)))[0] || null;
  };
  const visible = (u, forms) => isStaff(u) ? forms
    : forms.filter((f) => String(f.created_nrp || "") === String(u.nrp || ""));

  r.get("/meta", auth(), wrapKel(async (req, res) => {
    const [fts, gls, forms] = await Promise.all([ftList(), isStaff(req.user) ? glList() : [], listAll()]);
    const today = kelToday();
    res.json({ items: KEL_ITEMS, fts, gls, today, minggu: kelWeekStart(today),
      role: req.user.role, nama: req.user.nama,
      workshopTerbuka: fts.map((ft) => openMasuk(forms, ft)).filter(Boolean)
        .map((f) => ({ ft: f.ft, id: f.id, tanggal: f.tanggal, nomor: f.nomor })) });
  }));

  r.get("/notifikasi-belum-inspeksi", auth(), wrapKel(async (req, res) => {
    if (!kelNotifVisible(req.user)) return bad(res, "Khusus ADMIN/GL mode GENERAL.", 403);
    const [fts, forms] = await Promise.all([ftList(), listAll()]);
    const tanggal = kelToday(), minggu = kelWeekStart(tanggal);
    const belum = kelBelumInspeksi(fts, forms, minggu);
    res.json({ tanggal, shift: kelShiftNow(), minggu, belum, jumlah: belum.length,
      total: fts.length, sudah: fts.length - belum.length });
  }));

  r.get("/forms", auth(), wrapKel(async (req, res) => {
    const forms = visible(req.user, await listAll());
    const minggu = isDate(req.query.minggu) ? kelWeekStart(req.query.minggu) : null;
    res.json({ forms: minggu ? forms.filter((f) => f.jenis !== "INSPEKSI" || f.minggu === minggu) : forms,
      minggu: minggu || kelWeekStart(kelToday()) });
  }));

  r.post("/forms", auth(), wrapKel(async (req, res) => {
    const u = req.user;
    if (!["OPERATOR", "FUELMAN", "ADMIN", "SCM", "GL"].includes(String(u.role || "").toUpperCase()))
      return bad(res, "Akun ini tidak bisa input Kelengkapan FT.", 403);
    const jenis = String((req.body || {}).jenis || "").toUpperCase();
    const ft = String((req.body || {}).ft || "").trim().toUpperCase();
    if (!KEL_JENIS.includes(jenis)) return bad(res, "Jenis form harus Inspeksi mingguan, Masuk workshop, atau Keluar workshop.");
    const fts = await ftList();
    if (!fts.includes(ft)) return bad(res, `FT ${ft || "-"} tidak terdaftar / tidak aktif. FS tidak ikut Kelengkapan FT.`);
    const alasan = String((req.body || {}).alasan || "").trim().slice(0, 500);
    if (jenis === "MASUK_WORKSHOP" && !alasan) return bad(res, "Alasan masuk workshop wajib diisi.");
    const items = kelCleanItems((req.body || {}).items, jenis);
    const today = kelToday(), minggu = kelWeekStart(today);
    const out = await mutate(async (forms) => {
      if (jenis === "INSPEKSI") {
        const old = forms.find((f) => f.jenis === "INSPEKSI" && f.ft === ft && f.minggu === minggu);
        if (old && String(old.created_nrp || "") !== String(u.nrp || "") && !isStaff(u))
          throw kelErr(`FT ${ft} sudah inspeksi minggu ini oleh ${old.created_by || "operator lain"}.`, 409);
        const f = old || { id: randomUUID(), no: forms.length + 1, jenis, ft, tanggal: today, minggu,
          status: "TERCATAT", gl: "", alasan: "", masuk_id: null, selisih: [],
          created_by: u.nama, created_nrp: u.nrp, created_at: new Date().toISOString(), hist: [] };
        f.items = items; f.tanggal = today;
        f.hist = [...(f.hist || []), { t: new Date().toISOString(),
          aksi: old ? "Inspeksi mingguan diperbarui" : "Inspeksi mingguan dikirim", oleh: u.nama }];
        return { out: norm(f), save: f };
      }
      if (jenis === "MASUK_WORKSHOP" && openMasuk(forms, ft))
        throw kelErr(`FT ${ft} masih ada form masuk workshop yang belum ditutup form keluar.`, 409);
      let masuk = null, selisih = [];
      if (jenis === "KELUAR_WORKSHOP") {
        masuk = openMasuk(forms, ft);
        if (!masuk) throw kelErr(`FT ${ft} tidak ada form masuk workshop terbuka. Form keluar tidak bisa dibuat.`, 409);
        selisih = kelSelisih(masuk.items, items);
      }
      const f = { id: randomUUID(), no: forms.length + 1, jenis, ft, tanggal: today, minggu,
        status: "MENUNGGU CHECK", gl: "", alasan, items,
        masuk_id: masuk ? masuk.id : null, selisih,
        created_by: u.nama, created_nrp: u.nrp, created_at: new Date().toISOString(),
        hist: [{ t: new Date().toISOString(),
          aksi: (jenis === "MASUK_WORKSHOP" ? "Form masuk workshop dikirim" : "Form keluar workshop dikirim") +
            (selisih.length ? `, beda ${selisih.length} item` : ""), oleh: u.nama }] };
      return { out: norm(f), save: f };
    });
    res.json(out);
  }));

  r.post("/forms/:id/check", auth("ADMIN", "SCM"), wrapKel(async (req, res) => {
    const gl = String((req.body || {}).gl || "").trim();
    if (!gl) return bad(res, "Pilih GL dulu sebelum DONE CHECK.");
    const gls = await glList();
    if (gls.length && !gls.some((g) => namaNorm(g) === namaNorm(gl)))
      return bad(res, `GL ${gl} tidak terdaftar.`);
    const out = await mutate(async (forms) => {
      const f = forms.find((x) => x.id === req.params.id);
      if (!f) throw kelErr("Form tidak ditemukan.", 404);
      if (f.jenis === "INSPEKSI") throw kelErr("Inspeksi mingguan cuma rekap, tidak perlu DONE CHECK.");
      if (f.status !== "MENUNGGU CHECK") throw kelErr("Form sudah " + f.status + ".");
      f.status = "DONE CHECK"; f.gl = gl; f.checked_by = req.user.nama;
      f.checked_at = new Date().toISOString();
      f.hist = [...(f.hist || []), { t: f.checked_at, aksi: "DONE CHECK Admin, GL " + gl, oleh: req.user.nama }];
      return { out: norm(f), save: f };
    });
    res.json(out);
  }));

  r.post("/forms/:id/approve", auth(), wrapKel(async (req, res) => {
    if (!isGlUser(req.user)) return bad(res, "Hanya GL Fuel yang bisa approve form ini.", 403);
    const out = await mutate(async (forms) => {
      const f = forms.find((x) => x.id === req.params.id);
      if (!f) throw kelErr("Form tidak ditemukan.", 404);
      if (f.jenis === "INSPEKSI") throw kelErr("Inspeksi mingguan cuma rekap, tidak perlu approve.");
      if (namaNorm(f.gl) !== namaNorm(req.user.nama))
        throw kelErr("Form ini ditujukan ke GL " + (f.gl || "-") + ".", 403);
      if (f.status === "MENUNGGU CHECK") throw kelErr("Menunggu DONE CHECK Admin dulu.");
      if (f.status !== "DONE CHECK") throw kelErr("Form sudah " + f.status + ".");
      f.status = "APPROVE"; f.approved_by = req.user.nama;
      f.approved_at = new Date().toISOString();
      f.hist = [...(f.hist || []), { t: f.approved_at, aksi: "APPROVE GL", oleh: req.user.nama }];
      return { out: norm(f), save: f };
    });
    res.json(out);
  }));

  r.post("/forms/:id/print", auth(), wrapKel(async (req, res) => {
    const out = await mutate(async (forms) => {
      const f = forms.find((x) => x.id === req.params.id);
      if (!f) throw kelErr("Form tidak ditemukan.", 404);
      if (!isStaff(req.user) && String(f.created_nrp || "") !== String(req.user.nrp || ""))
        throw kelErr("Form ini bukan milik akun ini.", 403);
      if (f.jenis !== "INSPEKSI" && f.status !== "APPROVE")
        throw kelErr("Print terkunci sampai GL approve.", 403);
      const n = (f.hist || []).filter((h) => String(h.aksi).startsWith("Print")).length + 1;
      f.hist = [...(f.hist || []), { t: new Date().toISOString(), aksi: "Print ke-" + n, oleh: req.user.nama }];
      return { out: { ...norm(f), print_no: n }, save: f };
    });
    res.json(out);
  }));

  /** Kebutuhan RKB: hilang+rusak inspeksi terakhir per FT + kurang keluar
   *  workshop, dikurangi barang sejenis yang sudah ada di RKB belum CLOSE. */
  r.get("/kebutuhan-rkb", auth(), wrapKel(async (req, res) => {
    if (!isStaff(req.user)) return bad(res, "Khusus Admin/GL.", 403);
    const forms = await listAll();
    const need = new Map(KEL_ITEMS.map((it) => [it.kode, { kode: it.kode, nama: it.nama, std: it.std, qty: 0, dari: [] }]));
    const lastInsp = new Map();
    for (const f of forms.filter((x) => x.jenis === "INSPEKSI")
      .sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)))) lastInsp.set(f.ft, f);
    for (const f of lastInsp.values()) for (const it of f.items)
      if (it.status === "HILANG" || it.status === "RUSAK") {
        const n = need.get(it.kode); n.qty += Number(it.qty) || 0;
        n.dari.push(`FT ${f.ft} ${it.status.toLowerCase()} ${it.qty}`);
      }
    for (const f of forms.filter((x) => x.jenis === "KELUAR_WORKSHOP"))
      for (const s of f.selisih || []) if (s.beda < 0) {
        const n = need.get(s.kode); n.qty += -s.beda;
        n.dari.push(`FT ${f.ft} keluar workshop kurang ${-s.beda}`);
      }
    let rkb = [];
    try {
      const row = (await pool.query("SELECT value FROM settings WHERE key='RKB_FUEL'")).rows[0];
      rkb = row && Array.isArray(row.value) ? row.value : [];
    } catch (e) { console.error("kebutuhan-rkb RKB degrade:", e.message); }
    const rows = [...need.values()].map((n) => {
      let sudah = 0;
      for (const x of rkb) {
        if (x.approval === "DITOLAK") continue;
        for (const it of x.items || []) {
          const barang = String(it.barang || "").toUpperCase();
          const key = n.nama.toUpperCase().split(" (")[0];
          if (barang.includes(key) || key.includes(barang) && barang.length > 3)
            sudah += Math.max(0, (Number(it.qty) || 0) - (Number(it.terima) || 0));
        }
      }
      return { ...n, sudah_rkb: sudah, sisa: Math.max(0, n.qty - sudah) };
    }).filter((n) => n.qty > 0);
    res.json({ rows });
  }));

  r.post("/foto", auth(), wrapKel(async (req, res) => {
    if (!["OPERATOR", "FUELMAN", "ADMIN", "SCM", "GL"].includes(String(req.user.role || "").toUpperCase()))
      return bad(res, "Akun ini tidak bisa upload foto Kelengkapan FT.", 403);
    const img = String((req.body || {}).image || "").replace(/^data:image\/[a-z]+;base64,/, "");
    if (!img || img.length > 12 * 1024 * 1024) return bad(res, "Foto tidak valid atau terlalu besar (maks ±8 MB).");
    const d = new Date(Date.now() + 8 * 3600e3);
    const rel = `kelengkapan/${d.getUTCFullYear()}${String(d.getUTCMonth() + 1).padStart(2, "0")}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.jpg`;
    await fotoStore.put(rel, Buffer.from(img, "base64"), { contentType: "image/jpeg" });
    res.json({ foto: rel });
  }));
  r.get("/foto", auth(), wrap(async (req, res, next) => {
    const rel = cleanRel(String(req.query.f || ""));
    if (!rel || !rel.startsWith("kelengkapan/")) return bad(res, "Foto tidak ada.", 404);
    fotoStore.send(res, rel, () => bad(res, "Foto tidak ada.", 404), next);
  }));
  return r;
}
