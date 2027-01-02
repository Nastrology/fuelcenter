// Rekap Daily: Input Flowmeter + Closing Stock (Ocep 2026-12-30).
// Flow/sounding disimpan ke ft_reports (sama dengan Rekap Fuel Transaksi),
// tambahan/STB/report/riwayat di settings REKAP_DAILY_V1. Tanpa migrasi.
// Hanya ADMIN/SCM/GL Mode General. Web Receiving tidak disentuh.
import { Router } from "express";
import { randomUUID } from "node:crypto";
import { toLedgerInput } from "./fuel.js";
import { ledger } from "./ledger.js";
import { KEY, FT_TAMPIL, FS_TAMPIL, kanon, isDate, bad, cleanFlow,
  selHitung, closingHitung, slotSebelumnya, aktualClosingStb } from "./rekap_daily_core.js";

const GL_RE = /(^|[^A-Z])GL([^A-Z]|$)|GL\s*FUEL|FUEL\s*GL|GROUP\s*LEADER|LEADER\s*GROUP/i;
const isGl = (u) => !!u && (String(u.role || "").toUpperCase() === "GL" || GL_RE.test(String(u.jabatan || "")));
const namaNorm = (v) => String(v || "").toUpperCase().replace(/[^A-Z0-9]+/g, " ").trim();
const num = (v) => (v === null || v === undefined || v === "" ? null : Number(v));

export function rekapDailyRouter({ pool, auth, wrap }) {
  const r = Router();
  const gate = [auth("ADMIN", "SCM", "GL"), (req, res, next) => {
    if (req.user.mode !== "GENERAL") return bad(res, "Rekap Daily hanya untuk Mode General.", 403);
    next();
  }];
  async function store(q = pool) {
    const row = (await q.query("SELECT value FROM settings WHERE key=$1", [KEY])).rows[0];
    const v = row && row.value && typeof row.value === "object" ? row.value : {};
    return { extras: v.extras || {}, reports: v.reports || [], history: v.history || [] };
  }
  async function saveStore(client, v) {
    await client.query(
      "INSERT INTO settings (key,value) VALUES ($1,$2::jsonb) ON CONFLICT (key) DO UPDATE SET value=EXCLUDED.value",
      [KEY, JSON.stringify({ extras: v.extras, reports: v.reports.slice(-200), history: v.history.slice(-1000) })]);
  }
  async function mutate(fn) {
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      await client.query("SELECT pg_advisory_xact_lock(hashtext('rekap_daily'))");
      const out = await fn(client, await store(client));
      if (out && out.store) await saveStore(client, out.store);
      await client.query("COMMIT");
      return out;
    } catch (e) { await client.query("ROLLBACK").catch(() => {}); throw e; }
    finally { client.release(); }
  }
  const audit = (client, req, aksi, id, data) => client.query(
    "INSERT INTO audit_log (user_id, aksi, tabel, record_id, data) VALUES ($1,$2,'rekap_daily',$3,$4)",
    [req.user.id, aksi, String(id), data]);
  const catat = (st, req, aksi, detail) => st.history.push({
    id: randomUUID(), aksi, detail, by: req.user.nama || req.user.nrp || "",
    at: new Date().toISOString() });

  async function ss6PerFt(tanggal, shift) {
    // Basis SS6 saja: hanya baris batch SS6 (portal/upload SS6). Mirror APK/FC
    // (transaction_id APK-*, batch_id kosong) tidak ikut Total SS6 Rekap Daily.
    // Total SS6 shift itu per FT, dipecah pengisian 1/2 dari jam
    // transfer pengisian kedua FT itu (tanpa transfer kedua: semua pengisian 1).
    const rows = (await pool.query(
      `SELECT trim(gas_station) g, to_char(jam,'HH24:MI:SS') jam, volume::float v
       FROM ss6_transactions WHERE coalesce(volume,0) <> 0 AND batch_id IS NOT NULL AND transaction_id NOT LIKE 'APK-%' AND tanggal=$1 AND shift=$2`,
      [tanggal, shift])).rows;
    const batas = {};
    const trf = await pool.query(
      `SELECT ke, to_char(coalesce(waktu_input,created_at) AT TIME ZONE 'Asia/Makassar','HH24:MI:SS') jam
       FROM transfers WHERE deleted_at IS NULL AND tanggal=$1 AND shift=$2 AND pengisian=2`,
      [tanggal, shift]).then((x) => x.rows).catch(() => []);
    trf.forEach((x) => { const k = kanon(x.ke); if (x.jam && (!batas[k] || x.jam < batas[k])) batas[k] = x.jam; });
    const out = {};
    rows.forEach((x) => {
      const k = kanon(x.g); if (!k) return;
      const o = out[k] || (out[k] = { 1: 0, 2: 0 });
      o[batas[k] && x.jam && x.jam >= batas[k] ? 2 : 1] += Number(x.v) || 0;
    });
    return out;
  }

  async function dataHari(tanggal, shift) {
    const prev = slotSebelumnya(tanggal, shift);
    const [st, ss6, ftRows, prevRows] = await Promise.all([
      store(), ss6PerFt(tanggal, shift),
      pool.query(`SELECT id,pengisian,ft,flow_awal::float fa,flow_akhir::float fk,
          sounding_qty::float sq,created_by,updated_by FROM ft_reports
          WHERE deleted_at IS NULL AND tanggal=$1 AND shift=$2`, [tanggal, shift]).then((x) => x.rows),
      pool.query(`SELECT ft,flow_akhir::float fk FROM ft_reports
          WHERE deleted_at IS NULL AND tanggal=$1 AND shift=$2 AND flow_akhir IS NOT NULL
          ORDER BY pengisian`, [prev.tanggal, prev.shift]).then((x) => x.rows),
    ]);
    const carry = {};
    prevRows.forEach((x) => { carry[kanon(x.ft)] = Number(x.fk); });
    const byKey = {};
    ftRows.forEach((x) => { byKey[kanon(x.ft) + "|" + x.pengisian] = x; });
    const flow = FT_TAMPIL.map((ft) => {
      const k = kanon(ft), sel = {};
      [1, 2].forEach((p) => {
        const row = byKey[k + "|" + p] || {};
        const ex = st.extras[`${tanggal}|${shift}|${p}|${ft}`] || {};
        const flowAwal = num(row.fa) ?? (p === 1 ? (carry[k] ?? null)
          : num((byKey[k + "|1"] || {}).fk) ?? carry[k] ?? null);
        const flowAkhir = num(row.fk);
        const s6 = Math.round((ss6[k] || {})[p] || 0);
        sel[p] = { flowAwal, flowAkhir, ss6: s6, expr: ex.expr || "", stb: !!ex.stb,
          by: ex.by || "", at: ex.at || "",
          ...selHitung({ flowAwal, flowAkhir, ss6: s6, stb: !!ex.stb }) };
      });
      return { ft, 1: sel[1], 2: sel[2],
        totalFlow: sel[1].qtyFlow + sel[2].qtyFlow,
        totalSs6: sel[1].ss6 + sel[2].ss6,
        selisih: (sel[1].ss6 + sel[2].ss6) - (sel[1].qtyFlow + sel[2].qtyFlow) };
    });

    // Closing dari ledger yang sama dengan Rekap Fuel Transaksi.
    const D = await toLedgerInput(pool);
    const dariLedger = new Date(Date.parse(prev.tanggal + "T00:00:00Z") - 180 * 86400000)
      .toISOString().slice(0, 10);
    const L = ledger(D, dariLedger, tanggal);
    const slotOf = (kode, t, s) => {
      const e = L[kode]; if (!e) return [];
      return (e.prev ? [e.prev] : []).concat(e.slots).filter((o) => o.d === t && o.s === s);
    };
    const stbShift = (t, s, tampilFt) => [1, 2].some((p) =>
      !!(st.extras[`${t}|${s}|${p}|${tampilFt}`] || {}).stb);
    // Total Aktual shift sebelumnya per FT: aktual manual terakhir yang masih
    // berlaku. Gerak tanpa aktual manual memutus; shift STB/tanpa gerak meneruskan.
    const aktualSebelumnya = (kode, tampilFt) => {
      const e = L[kode]; if (!e) return null;
      let lastAktual = null, gerakShift = false;
      for (const o of e.slots) {
        if (o.d > prev.tanggal || (o.d === prev.tanggal && o.s > prev.shift)) break;
        if ((o.terima || 0) || (o.qtyFlow || 0) || (o.transferOut || 0)) gerakShift = true;
        if (o.p === 2) {
          if (o.qty !== "" && o.qty !== null && o.qty !== undefined) lastAktual = Number(o.qty);
          else if (gerakShift && !stbShift(o.d, o.s, tampilFt)) lastAktual = null;
          gerakShift = false;
        }
      }
      return lastAktual;
    };
    const closingRow = (tampil, kode, isFs) => {
      const cur = slotOf(kode, tanggal, shift), prv = slotOf(kode, prev.tanggal, prev.shift);
      const admAwal = cur.length ? cur[0].awal : (prv.length ? prv[prv.length - 1].akhir : 0);
      const masuk = cur.reduce((a, o) => a + (o.terima || 0), 0);
      const keluar = cur.reduce((a, o) => a + (isFs ? (o.keluar || 0) : (o.qtyFlow || 0)), 0);
      const last = cur[cur.length - 1];
      const aktualManual = last && last.qty !== "" && last.qty !== null && last.qty !== undefined
        ? Number(last.qty) : null;
      const prvLast = prv[prv.length - 1];
      const tampilFt = tampil.replace(/^FT /, "");
      const flowFt = flow.find((x) => x.ft === tampilFt);
      // FT STB = ditandai STB dan benar-benar tanpa gerak/SS6 shift ini.
      const stb = !isFs && !!flowFt && (flowFt[1].stb || flowFt[2].stb)
        && !flowFt.totalFlow && !flowFt.totalSs6 && !masuk && !keluar
        && !cur.some((o) => o.transferOut);
      const prevAktual = isFs ? null : aktualSebelumnya(kode, tampilFt);
      const { aktual, aktualOtomatisStb } = aktualClosingStb(
        { aktualManual, stb, aktualSebelumnya: prevAktual });
      const devPrev = prvLast && prevAktual !== null && prevAktual !== undefined
        ? prevAktual - prvLast.akhir
        : (prvLast && prvLast.dev !== "" && prvLast.dev !== null && prvLast.dev !== undefined
          ? Number(prvLast.dev) : null);
      return { unit: tampil, admAwal, masuk, keluar, aktual, aktualOtomatisStb,
        aktualSebelumnya: prevAktual, stb,
        // Layak Quick Fill STB Closing: FT tanpa gerak/SS6/transfer, Aktual
        // masih kosong, Total Aktual shift sebelumnya ada.
        quickStbClosing: !isFs && aktual === null
          && prevAktual !== null && prevAktual !== undefined
          && !masuk && !keluar && !cur.some((o) => o.transferOut)
          && !!flowFt && !flowFt.totalFlow && !flowFt.totalSs6,
        ...closingHitung({ admAwal, masuk, keluar, aktual, devPrev }) };
    };
    const closing = [
      ...FS_TAMPIL.map((u) => closingRow(u, u, true)),
      ...FT_TAMPIL.filter((u) => u !== "FS10").map((u) => closingRow("FT " + u, kanon(u), false)),
    ];
    const sum = (rows, f) => rows.reduce((a, x) => a + (Number(x[f]) || 0), 0);
    const report = st.reports.filter((x) => x.tanggal === tanggal && x.shift === shift).pop() || null;
    return { tanggal, shift, flow, closing, report,
      ringkas: {
        stockAktualTandon: sum(closing.slice(0, 6), "aktual"),
        stockAktualFt: sum(closing.slice(6), "aktual"),
        totalPengeluaranFt: sum(closing.slice(6), "keluar"),
        totalPenerimaanFm: sum(closing.slice(0, 6), "masuk"),
        totalDeviasiShift: closing.reduce((a, x) => a + (x.deviasiPerShift || 0), 0),
      },
      history: st.history.filter((h) => String(h.detail || "").includes(tanggal)).slice(-50).reverse() };
  }

  r.get("/", ...gate, wrap(async (req, res) => {
    const tanggal = isDate(req.query.tanggal) ? req.query.tanggal
      : new Date(Date.now() + 8 * 3600e3).toISOString().slice(0, 10);
    const shift = [1, 2].includes(+req.query.shift) ? +req.query.shift : 1;
    res.json(await dataHari(tanggal, shift));
  }));


  r.get("/ss6", ...gate, wrap(async (req, res) => {
    const tanggal = String(req.query.tanggal || "").slice(0, 10);
    const shift = Number(req.query.shift), pengisian = Number(req.query.pengisian || 0);
    const ft = String(req.query.ft || "").trim().toUpperCase().replace(/^FT\s*/, "");
    if (!isDate(tanggal) || ![1, 2].includes(shift) || ![0, 1, 2].includes(pengisian))
      return bad(res, "Tanggal/shift/pengisian tidak valid.");
    if (!FT_TAMPIL.includes(ft)) return bad(res, "FT tidak valid.");
    const kode = kanon(ft);
    const rows = (await pool.query(
      `SELECT transaction_id, unit_raw, material, to_char(tanggal,'YYYY-MM-DD') tanggal,
         shift, to_char(jam,'HH24:MI:SS') jam, volume::float volume, hm::float hm,
         gas_station, lokasi, fuelman, input_by,
         to_char(dibuat_pada AT TIME ZONE 'Asia/Makassar','YYYY-MM-DD HH24:MI:SS') dibuat_pada
       FROM ss6_transactions
       WHERE coalesce(volume,0) <> 0 AND batch_id IS NOT NULL AND transaction_id NOT LIKE 'APK-%' AND tanggal=$1 AND shift=$2
       ORDER BY jam NULLS LAST, transaction_id`, [tanggal, shift])).rows
      .filter((x) => kanon(x.gas_station) === kode);
    let batas = null;
    if (pengisian) {
      const trf = await pool.query(
        `SELECT ke, to_char(coalesce(waktu_input,created_at) AT TIME ZONE 'Asia/Makassar','HH24:MI:SS') jam
         FROM transfers WHERE deleted_at IS NULL AND tanggal=$1 AND shift=$2 AND pengisian=2`,
        [tanggal, shift]).then((x) => x.rows).catch(() => []);
      trf.forEach((x) => { if (kanon(x.ke) === kode && x.jam && (!batas || x.jam < batas)) batas = x.jam; });
    }
    const out = pengisian
      ? rows.filter((x) => (batas && x.jam && x.jam >= batas ? 2 : 1) === pengisian)
      : rows;
    res.json({ tanggal, shift, ft, pengisian, batasPengisianKedua: batas,
      total: Math.round(out.reduce((a, x) => a + (Number(x.volume) || 0), 0)),
      jumlah: out.length, rows: out });
  }));

  r.post("/flow", ...gate, wrap(async (req, res) => {
    const c = cleanFlow(req.body);
    if (c.error) return bad(res, c.error);
    const ss6 = await ss6PerFt(c.tanggal, c.shift);
    const s6 = Math.round((ss6[kanon(c.ft)] || {})[c.pengisian] || 0);
    if (c.stb && s6 > 0)
      return bad(res, `FT ${c.ft} ada input SS6 ${s6} L, tidak bisa STB.`);
    const out = await mutate(async (client, st) => {
      const kode = kanon(c.ft);
      const old = (await client.query(
        `SELECT id FROM ft_reports WHERE deleted_at IS NULL AND tanggal=$1 AND shift=$2
         AND pengisian=$3 AND upper(ft)=$4`, [c.tanggal, c.shift, c.pengisian, kode])).rows[0];
      let id;
      if (old) {
        id = (await client.query(
          `UPDATE ft_reports SET flow_awal=$1, flow_akhir=$2, updated_by=$3, updated_at=now()
           WHERE id=$4 RETURNING id`, [c.flowAwal, c.flowAkhir, req.user.id, old.id])).rows[0].id;
      } else {
        id = (await client.query(
          `INSERT INTO ft_reports (tanggal,shift,pengisian,ft,flow_awal,flow_akhir,created_by)
           VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id`,
          [c.tanggal, c.shift, c.pengisian, kode, c.flowAwal, c.flowAkhir, req.user.id])).rows[0].id;
      }
      const key = `${c.tanggal}|${c.shift}|${c.pengisian}|${c.ft}`;
      const sebelum = st.extras[key] || null;
      st.extras[key] = { expr: c.expr, stb: c.stb, by: req.user.nama || req.user.nrp || "",
        at: new Date().toISOString() };
      catat(st, req, sebelum ? "edit-flow" : "input-flow",
        `${c.tanggal} shift ${c.shift} FT ${c.ft} pengisian ${c.pengisian} ${c.stb ? "STB" : c.expr} = ${c.flowAkhir}`);
      await audit(client, req, sebelum ? "rekap_daily_edit_flow" : "rekap_daily_input_flow", id,
        { ...c, sebelum });
      return { store: st, id };
    });
    const selisihSs6 = c.stb ? 0 : c.tambahan - s6;
    res.json({ ok: true, id: out.id, ss6: s6, selisihSs6,
      peringatan: selisihSs6 > 0
        ? `Selisih ${selisihSs6} L belum masuk SS6.`
        : selisihSs6 < 0 ? `Total SS6 lebih ${-selisihSs6} L dari tambahan.` : "" });
  }));

  r.delete("/flow", ...gate, wrap(async (req, res) => {
    const c = cleanFlow({ ...req.body, flowAwal: 0, expr: "0" });
    if (c.error) return bad(res, c.error);
    await mutate(async (client, st) => {
      const kode = kanon(c.ft);
      const old = (await client.query(
        `SELECT id,flow_awal,flow_akhir FROM ft_reports WHERE deleted_at IS NULL AND tanggal=$1
         AND shift=$2 AND pengisian=$3 AND upper(ft)=$4`,
        [c.tanggal, c.shift, c.pengisian, kode])).rows[0];
      if (old) await client.query(
        `UPDATE ft_reports SET flow_awal=NULL, flow_akhir=NULL, updated_by=$1, updated_at=now() WHERE id=$2`,
        [req.user.id, old.id]);
      const key = `${c.tanggal}|${c.shift}|${c.pengisian}|${c.ft}`;
      const sebelum = st.extras[key] || null;
      delete st.extras[key];
      catat(st, req, "hapus-flow",
        `${c.tanggal} shift ${c.shift} FT ${c.ft} pengisian ${c.pengisian} dihapus`);
      await audit(client, req, "rekap_daily_hapus_flow", old ? old.id : key, { ...c, sebelum, old });
      return { store: st };
    });
    res.json({ ok: true });
  }));

  r.post("/sounding", ...gate, wrap(async (req, res) => {
    const b = req.body || {};
    const tanggal = String(b.tanggal || "").slice(0, 10), shift = Number(b.shift);
    const ft = String(b.ft || "").trim().toUpperCase().replace(/^FT\s*/, "");
    const qty = Number(b.qty);
    if (!isDate(tanggal) || ![1, 2].includes(shift)) return bad(res, "Tanggal/shift tidak valid.");
    if (!FT_TAMPIL.includes(ft) || ft === "FS10") return bad(res, "Sounding hanya untuk FT.");
    if (!Number.isFinite(qty) || qty < 0) return bad(res, "Qty sounding tidak valid.");
    await mutate(async (client, st) => {
      const kode = kanon(ft);
      const old = (await client.query(
        `SELECT id FROM ft_reports WHERE deleted_at IS NULL AND tanggal=$1 AND shift=$2
         AND pengisian=2 AND upper(ft)=$3`, [tanggal, shift, kode])).rows[0];
      let id;
      if (old) id = (await client.query(
        `UPDATE ft_reports SET sounding_qty=$1, updated_by=$2, updated_at=now() WHERE id=$3 RETURNING id`,
        [qty, req.user.id, old.id])).rows[0].id;
      else id = (await client.query(
        `INSERT INTO ft_reports (tanggal,shift,pengisian,ft,sounding_qty,created_by)
         VALUES ($1,$2,2,$3,$4,$5) RETURNING id`,
        [tanggal, shift, kode, qty, req.user.id])).rows[0].id;
      catat(st, req, "input-sounding", `${tanggal} shift ${shift} FT ${ft} sounding ${qty} L`);
      await audit(client, req, "rekap_daily_sounding", id, { tanggal, shift, ft, qty });
      return { store: st };
    });
    res.json({ ok: true });
  }));

  r.post("/report", ...gate, wrap(async (req, res) => {
    const b = req.body || {};
    const tanggal = String(b.tanggal || "").slice(0, 10), shift = Number(b.shift);
    const gl = String(b.gl || "").trim();
    if (!isDate(tanggal) || ![1, 2].includes(shift)) return bad(res, "Tanggal/shift tidak valid.");
    if (!gl) return bad(res, "Pilih GL pemeriksa report.");
    const snapshot = await dataHari(tanggal, shift);
    const out = await mutate(async (client, st) => {
      const rep = { id: randomUUID(), tanggal, shift, gl, status: "MENUNGGU APPROVAL GL",
        by: req.user.nama || req.user.nrp || "", at: new Date().toISOString(),
        approvedBy: "", approvedAt: "",
        snapshot: { flow: snapshot.flow, closing: snapshot.closing, ringkas: snapshot.ringkas } };
      st.reports.push(rep);
      catat(st, req, "save-report", `${tanggal} shift ${shift} Save Report, GL ${gl}`);
      await audit(client, req, "rekap_daily_save_report", rep.id, { tanggal, shift, gl });
      return { store: st, report: rep };
    });
    res.json({ ok: true, report: { ...out.report, snapshot: undefined } });
  }));

  r.post("/report/:id/approve", ...gate, wrap(async (req, res) => {
    if (!isGl(req.user)) return bad(res, "Approval report hanya GL.", 403);
    const out = await mutate(async (client, st) => {
      const rep = st.reports.find((x) => x.id === req.params.id);
      if (!rep) return { error: "Report tidak ditemukan.", code: 404 };
      if (namaNorm(rep.gl) !== namaNorm(req.user.nama))
        return { error: `Report ini untuk GL ${rep.gl}.`, code: 403 };
      rep.status = "APPROVE";
      rep.approvedBy = req.user.nama || req.user.nrp || "";
      rep.approvedAt = new Date().toISOString();
      catat(st, req, "approve-report", `${rep.tanggal} shift ${rep.shift} report di-approve GL`);
      await audit(client, req, "rekap_daily_approve_report", rep.id, { tanggal: rep.tanggal, shift: rep.shift });
      return { store: st, report: rep };
    });
    if (out.error) return bad(res, out.error, out.code || 400);
    res.json({ ok: true, report: { ...out.report, snapshot: undefined } });
  }));

  return r;
}
