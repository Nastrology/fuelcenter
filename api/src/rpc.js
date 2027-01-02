// Adapter for the old front-end: POST /rpc/:fn  { args: [...] }  ->  { ok:true, result } | { ok:false, error }
// The page used google.script.run.apiXxx(token, ...); this maps each call onto the REST API (self-call, so auth,
// validation and audit stay in one place) and translates between sheet-style UPPERCASE fields and DB columns.
import { Router } from "express";
import { AsyncLocalStorage } from "node:async_hooks";
import http from "node:http";
import { clientIp, INTERNAL_KEY } from "./util.js";

const ctx = new AsyncLocalStorage();   // carries the real client address of the browser request into the self-calls below

const PORT = process.env.PORT || 3100;
const SUPPLIERS = ["PPN", "SADP", "PPI", "BIB"];
const makassarToday = () => new Date(Date.now() + 8 * 3600e3).toISOString().slice(0, 10);

class RpcError extends Error {}

// Where the self-calls go. VPS: the server's own port. Vercel: nothing listens on a port there, so the first /rpc call
// starts a private listener on 127.0.0.1 (random port) inside the function instance; later calls reuse it.
let selfListener = null;
export function selfBase() {
  if (!process.env.VERCEL) return Promise.resolve(`http://127.0.0.1:${PORT}`);
  if (!selfListener) {
    selfListener = import("./server.js").then(({ app }) => new Promise((resolve, reject) => {
      const srv = http.createServer(app);
      srv.once("error", reject);
      srv.listen(0, "127.0.0.1", () => { srv.unref(); resolve(`http://127.0.0.1:${srv.address().port}`); });
    }));
    selfListener.catch(() => { selfListener = null; });   // try again on the next call
  }
  return selfListener;
}

async function api(method, path, token, body) {
  const r = await fetch(`${await selfBase()}${path}`, {
    method, headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}), ...(ctx.getStore() ? { "x-forwarded-for": ctx.getStore().ip, "x-fc-internal": INTERNAL_KEY } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  let j = null; try { j = await r.json(); } catch { /* empty body */ }
  if (!r.ok) {
    const e = new RpcError((j && j.error) || `HTTP ${r.status}`); e.status = r.status; throw e;
  }
  return j;
}
const qs = (o) => "?" + Object.entries(o).filter(([, v]) => v !== undefined && v !== null && v !== "").map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join("&");

/* ---------- field translation: DB columns <-> sheet keys ---------- */
const RENAME_OUT = {
  TRANSFER: { flow_awal: "START_FLOW", flow_akhir: "END_FLOW" },
  PENERIMAAN: { flow_awal: "START_FLOW", flow_akhir: "END_FLOW", dev_actual: "DEV_ACT", selisih_depan: "SEL_DEPAN", selisih_belakang: "SEL_BELAKANG",
    kepekaan_depan: "KEP_DEPAN", kepekaan_belakang: "KEP_BELAKANG" },
};
const RENAME_IN = { TRANSFER: { start_flow: "flow_awal", end_flow: "flow_akhir" } };   // PENERIMAAN aliases are handled server-side
const DROP = new Set(["created_by", "updated_by", "deleted_at", "truck_id", "device_id", "client_id", "source", "lat", "lon", "akurasi_gps", "jam_start_t", "jam_stop_t", "foto_path"]);  // foto_path: defense-in-depth (V2) — path internal server tidak pernah keluar lewat API
const fmtTs = (v) => (v ? new Date(new Date(v).getTime() + 8 * 3600e3).toISOString().slice(0, 19).replace("T", " ") : "");

export function toSheet(table, row) {
  const ren = RENAME_OUT[table] || {}, o = {};
  for (const [k, v] of Object.entries(row)) {
    if (DROP.has(k)) continue;
    let key = k === "created_by_name" ? "CREATED_BY" : k === "updated_by_name" ? "UPDATED_BY" : (ren[k] || k.toUpperCase());
    let val = v === null || v === undefined ? "" : v;
    if (k === "created_at" || k === "updated_at") val = fmtTs(v);
    if (table === "STORAGE" && k === "aktif") val = v ? "YA" : "TIDAK";
    o[key] = val;
  }
  if (row.id !== undefined) o.ID = row.id;
  if (table === "TRANSFER") { o.JAM = row.waktu_input ? fmtTs(row.waktu_input).slice(11, 16) : ""; o.WAKTU_INPUT = row.waktu_input ? fmtTs(row.waktu_input) : "";
    delete o.FOTO_AKHIR; o.FOTO_ADA = !!row.foto_akhir; }   // the server path of the photo never leaves the API, only whether there is one
  if (table === "PENERIMAAN") { o.QTY_DO = o.KAPASITAS; o.NO_LAMBUNG = row.no_lambung || ""; o.NOPOL = row.nopol || ""; o.DEV_DO = row.dev_do === null ? "" : row.dev_do; }
  if (table === "STORAGE") { o.ID = row.kode; o.KETERANGAN = row.keterangan || ""; }
  return o;
}
export function fromSheet(table, rec) {
  const ren = RENAME_IN[table] || {}, o = {};
  for (const [k, v] of Object.entries(rec || {})) {
    if (k === "_row") continue;
    const low = k.toLowerCase();
    o[ren[low] || low] = v;
  }
  return o;
}

const unitOut = (t) => ({ _row: t.id, NO_LAMBUNG: t.no_lambung || "", UNIT: t.unit || "", NOPOL: t.nopol, T2_DEPAN: t.t2_depan ?? "", T2_BELAKANG: t.t2_belakang ?? "",
  KEP_DEPAN: t.kepekaan_depan ?? "", KEP_BELAKANG: t.kepekaan_belakang ?? "", TGL_KALIBRASI: t.tgl_kalibrasi || "", MASA_VALID: t.masa_valid || "",
  SISA: t.sisa ?? "", STATUS: t.status || "" });
const unitIn = (r) => ({ id: r._row, nopol: r.NOPOL, no_lambung: r.NO_LAMBUNG, unit: r.UNIT, t2_depan: r.T2_DEPAN, t2_belakang: r.T2_BELAKANG,
  kepekaan_depan: r.KEP_DEPAN, kepekaan_belakang: r.KEP_BELAKANG, tgl_kalibrasi: r.TGL_KALIBRASI, masa_valid: r.MASA_VALID });

// The old page shows admin tools only for role ADMIN. Accounts that may upload/administer map to it.
const pageRole = (role) => (["ADMIN", "SCM", "GL"].includes(role) ? "ADMIN" : role);
const userOut = (u, token, extra = {}) => ({ token, name: u.nama, jabatan: u.jabatan || "", role: pageRole(u.role), roleAsli: u.role, mode: u.mode, nrp: u.nrp, ft: u.ft || "", boleh_terima: u.boleh_terima === true, ...extra });

// the REST layer answers in English for generic cases; the page is Indonesian
const ID_MSG = { "too many failed attempts": "Terlalu banyak percobaan login yang gagal dari alamat ini. Coba lagi dalam beberapa menit.", "invalid credentials": "NRP atau password salah. Akun baru memakai password awal dari admin (bukan NRP).", "account temporarily locked": "Password benar, tapi akun terkunci sementara karena terlalu banyak percobaan. Minta admin membuka kunci di menu PENGGUNA, atau coba lagi 15 menit lagi.", "account inactive": "Password benar, tapi akun nonaktif. Minta admin mengaktifkan akun di menu PENGGUNA.",
  forbidden: "Anda tidak punya izin untuk aksi ini.", "password change required": "Ganti password awal terlebih dahulu.", "internal error": "Terjadi kesalahan di server.",
  "new password must be at least 8 characters": "Password baru minimal 8 karakter.", "choose a different password": "Pilih password yang berbeda dari NRP dan password lama." };

const NOT_YET = (fn) => async () => { throw new RpcError(`Fitur ini (${fn}) belum tersedia di server baru.`); };

/* ---------- handlers: (args) -> result; args[0] is the session token except for apiLogin ---------- */
const H = {
  async apiLogin([user, password, mode]) {
    const r = await api("POST", "/api/auth/login", null, { nrp: user, password, mode });
    return userOut({ ...r.user }, r.token, { wajib_ganti_password: r.wajib_ganti_password, terima: !!r.user.terima });
  },
  async apiCheck([t]) { const u = await api("GET", "/api/me", t); return userOut(u, t, { wajib_ganti_password: u.wajib_ganti_password, terima: !!u.terima }); },
  async apiLogout() { return true; },
  async apiSetFt([t, ft]) { return api("POST", "/api/auth/ft", t, { ft }); },
  async apiTransferPrep([t, jalur, shift]) { return api("GET", `/api/fuel/transfer-prep${qs({ jalur, shift })}`, t); },
  async apiChangePassword([t, oldPw, newPw]) { return api("POST", "/api/auth/change-password", t, { password_lama: oldPw, password_baru: newPw }); },

  async apiFuelInit([t]) {
    const [me, i] = await Promise.all([api("GET", "/api/me", t), api("GET", "/api/fuel/init", t)]);
    return { user: { name: me.nama, role: pageRole(me.role), roleAsli: me.role },
      storages: i.storages.map((s) => ({ kode: s.kode, jenis: s.jenis, ket: s.ket || "", aktif: s.aktif, id: s.kode, urut: s.urut })),
      maintank: i.maintank, jalur: i.jalur, suppliers: SUPPLIERS, po: i.po.map((p) => [p.no_po, p.supplier || "", p.keterangan || ""]), lokasi: i.lokasi, today: makassarToday() };
  },
  async apiFuelList([t, table, from, to]) {
    const r = await api("GET", `/api/fuel/${encodeURIComponent(table)}${qs({ from, to })}`, t);
    return r.rows.map((x) => toSheet(table, x));
  },
  async apiFuelSave([t, table, recs, opts]) {
    const list = (Array.isArray(recs) ? recs : [recs]).map((x) => fromSheet(table, x));
    const upload = !!(opts && opts.upload);
    const r = await api("POST", `/api/fuel/${encodeURIComponent(table)}${upload ? "?upload=1" : ""}`, t, list);
    const rows = r.saved.map((x) => toSheet(table, x));
    // Upload callers need insert/replace counts; every other caller keeps the old array shape.
    return upload ? { rows, summary: r.summary } : rows;
  },
  async apiTrfUbahDari([t, ids, dari]) { return api("POST", "/api/fuel/transfer-ubah-dari", t, { ids, dari }); },
  async apiFuelDelete([t, table, id]) { await api("DELETE", `/api/fuel/${encodeURIComponent(table)}/${encodeURIComponent(id)}`, t); return true; },
  async apiFuelTera([t, code]) { return api("GET", `/api/fuel/tera/${encodeURIComponent(code)}`, t); },
  async apiFuelRefresh() { return true; },
  async apiGrSapSave([t, recs]) { return api("POST", "/api/fuel/gr-sap", t, recs); },
  async apiGrSapList([t, from, to]) { return api("GET", `/api/fuel/gr-sap${qs({ from, to })}`, t); },
  async apiTrfSapSave([t, recs]) { return api("POST", "/api/fuel/trf-sap", t, recs); },
  async apiTrfSapList([t, from, to]) { return api("GET", `/api/fuel/trf-sap${qs({ from, to })}`, t); },
  async apiMonitoringPo([t]) { return api("GET", "/api/fuel/monitoring-po", t); },
  async apiMonitoringPoDetail([t, noPo]) { return api("GET", `/api/fuel/monitoring-po/${encodeURIComponent(noPo)}`, t); },
  async apiJalurLast([t, jalur, tanggal, shift, exclude]) { return api("GET", `/api/fuel/jalur-last${qs({ jalur, tanggal, shift, exclude })}`, t); },
  async apiGlList([t]) { return (await api("GET", "/api/gl", t)).rows; },
  async apiRecvApprovalList([t]) { const r = await api("GET", "/api/fuel/APPROVAL-PENERIMAAN", t); return r.rows.map((x) => toSheet("PENERIMAAN", x)); },
  async apiRecvApprovalSave([t, id, aksi]) { const r = await api("POST", `/api/fuel/PENERIMAAN/${encodeURIComponent(id)}/approval`, t, { aksi }); return toSheet("PENERIMAAN", r.saved); },
  async apiRecvApprovalSemua([t, ids]) { return api("POST", "/api/fuel/PENERIMAAN/approval-semua", t, { ids }); },
  async apiRecvApprovalDone([t]) { return (await api("GET", "/api/fuel/APPROVAL-PENERIMAAN/SELESAI", t)).rows || []; },
  async apiUnitList([t]) { return (await api("GET", "/api/units", t)).rows.map(unitOut); },
  async apiUnitSave([t, rec]) { await api("POST", "/api/units", t, unitIn(rec || {})); return (await api("GET", "/api/units", t)).rows.map(unitOut); },

  async apiFuelDaily([t, day]) { return api("GET", `/api/reports/daily${qs({ day })}`, t); },
  async apiFuelClosing([t, day]) { return api("GET", `/api/reports/closing${qs({ day })}`, t); },
  async apiFuelStock([t, code, month]) { return api("GET", `/api/reports/stock${qs({ code, month })}`, t); },
  async apiFuelMonthly([t, month]) { return api("GET", `/api/reports/monthly${qs({ month })}`, t); },
  async apiFuelFtRange([t, code, from, to]) { return api("GET", `/api/reports/ft${qs({ code, from, to })}`, t); },
  async apiFtPengeluaran([t, code, from, to]) { return api("GET", `/api/reports/ft-pengeluaran${qs({ code, from, to })}`, t); },
  async apiFuelFlowRange([t, from, to]) { return api("GET", `/api/reports/flow${qs({ from, to })}`, t); },
  async apiBelumTerdaftar([t, from, to]) { return api("GET", `/api/reports/belum-terdaftar${qs({ from, to })}`, t); },

  // dashboard daily v2 (SLA per unit)
  async apiSlaMeta([t]) { return api("GET", "/api/reports/sla/meta", t); },
  async apiSlaRange([t, from, to, gran, f]) {
    return api("GET", `/api/reports/sla/range${qs({ from, to, gran, ...(f || {}) })}`, t);
  },
  async apiSlaUnit([t, unit, from, to]) { return api("GET", `/api/reports/sla/unit/${encodeURIComponent(unit)}${qs({ from, to })}`, t); },
  async apiSlaUnitTx([t, unit, from, to, page]) { return api("GET", `/api/reports/sla/unit/${encodeURIComponent(unit)}/transactions${qs({ from, to, page })}`, t); },
  async apiDailyMirror([t, day]) { return api("GET", `/api/reports/daily-mirror${qs({ day })}`, t); },
  async apiRefuelingTransactions([t, from, to, shift]) { return api("GET", `/api/reports/refueling-transactions${qs({ from, to, shift })}`, t); },
  async apiRecvDash([t, f]) { return api("GET", `/api/reports/penerimaan${qs(f || {})}`, t); },
  async apiTangkiDash([t, f]) { return api("GET", `/api/reports/tangki${qs(f || {})}`, t); },
  async apiRecvRingkas([t, f]) { return api("GET", `/api/reports/penerimaan-ringkas${qs(f || {})}`, t); },
  async apiRecvDraftList([t, form]) { return (await api("GET", "/api/recv-draft" + (form === "NONPO" ? "?form=NONPO" : ""), t)).rows; },
  async apiRecvDraftSave([t, id, data, fotoBaru]) { return (await api("POST", "/api/recv-draft", t, { id: id || "", data: data || {}, foto_baru: !!fotoBaru })).saved; },
  async apiRecvDraftDelete([t, id]) { await api("DELETE", `/api/recv-draft/${encodeURIComponent(id)}`, t); return true; },
  async apiRecvSap([t, from, to]) { return api("GET", `/api/reports/penerimaan-sap${qs({ from, to })}`, t); },
  async apiClosingInfo([t]) { return api("GET", "/api/closing", t); },
  async apiClosingSave([t, rec]) { return api("POST", "/api/closing", t, rec || {}); },

  // presisi + dashboard
  async apiMonthData([t, month]) {
    const [me, d] = await Promise.all([api("GET", "/api/me", t), api("GET", `/api/presisi/month${qs({ month })}`, t)]);
    return { ...d, user: { name: me.nama, role: pageRole(me.role), roleAsli: me.role, jabatan: me.jabatan || "" } };
  },
  async apiTtdQr([t, d]) { return api("POST", "/api/presisi/ttd-qr", t, d || {}); },
  async apiRekapanFt([t, ft, tanggal, shift]) { return api("GET", `/api/presisi/rekapan-ft${qs({ ft, tanggal, shift })}`, t); },
  async apiRekapanFormCreate([t, d]) { return api("POST", "/api/presisi/rekapan-form", t, d || {}); },
  async apiRekapanForms([t]) { return api("GET", "/api/presisi/rekapan-forms", t); },
  async apiRekapanTransfer([t, tanggal, shift]) { return api("GET", `/api/presisi/rekapan-transfer${qs({ tanggal, shift })}`, t); },
  async apiRekapanCheck([t, id, gl]) { return api("POST", `/api/presisi/rekapan-form/${encodeURIComponent(id)}/check`, t, { gl: gl || "" }); },
  async apiRekapanApprove([t, id]) { return api("POST", `/api/presisi/rekapan-form/${encodeURIComponent(id)}/approve`, t, {}); },
  async apiRekapanPrint([t, id]) { return api("POST", `/api/presisi/rekapan-form/${encodeURIComponent(id)}/print`, t, {}); },
  async apiTransactions([t, std, day]) { return api("GET", `/api/presisi/transactions${qs({ std, day })}`, t); },
  async apiTransactionsExport([t, std, from, to]) { return api("GET", `/api/presisi/transactions/export${qs({ std, from, to })}`, t); },
  async apiTransactionsExportUnits([t, from, to, units]) { return api("POST", "/api/presisi/transactions/export-units", t, { from, to, units }); },
  async apiMaster([t]) { return (await api("GET", "/api/presisi/master", t)).rows; },
  async apiRecommend([t, code]) { return (await api("GET", `/api/presisi/recommend${qs({ code })}`, t)).rows; },
  async apiSaveUnit([t, d]) { return api("POST", "/api/presisi/unit", t, d || {}); },
  async apiRebuild([t]) { return api("POST", "/api/presisi/rebuild", t, {}); },
  async apiSetPeriode([t, month]) { return api("POST", "/api/presisi/periode", t, { month: month || "" }); },
  async apiUploadConfig([t]) { return api("GET", "/api/presisi/upload-config", t); },
  async apiUploadStart([t, type, nRows]) { return api("POST", "/api/presisi/upload/start", t, { type, nRows }); },
  async apiUploadChunk([t, type, startIndex, rows]) { return api("POST", "/api/presisi/upload/chunk", t, { type, startIndex, rows }); },
  async apiUploadFinish([t, type]) { return api("POST", "/api/presisi/upload/finish", t, { type }); },
  async apiHmUpload([t, rows]) { return api("POST", "/api/presisi/hm/upload", t, { rows }); },
  async apiMasterUpload([t, rows, dry, namaFile]) { return api("POST", "/api/presisi/master/upload", t, { rows, dry: !!dry, namaFile: namaFile || "" }); },
  async apiDashboard([t, from, to]) { return api("GET", `/api/presisi/dashboard${qs({ from, to })}`, t); },
  async apiDashCfgSave([t, cfg]) { return api("POST", "/api/presisi/dashboard/config", t, cfg || {}); },
  async apiLaporanFuel([t, q]) { return api("GET", `/api/presisi/laporan-fuel${qs(q || {})}`, t); },
  async apiLaporanFuelSave([t, v]) { return api("POST", "/api/presisi/laporan-fuel", t, v || {}); },
  async apiSimulasi([t]) { return api("GET", "/api/presisi/simulasi", t); },
  async apiSimulasiSave([t, v]) { return api("POST", "/api/presisi/simulasi", t, v || {}); },
  async apiRkb([t]) { return api("GET", "/api/presisi/rkb", t); },
  async apiRkbSave([t, v]) { return api("POST", "/api/presisi/rkb", t, v || {}); },
  async apiRkbEmail([t]) { return api("GET", "/api/presisi/rkb-email", t); },
  async apiRkbEmailSave([t, v]) { return api("POST", "/api/presisi/rkb-email", t, v || {}); },
  async apiRkbEmailSend([t, v]) { return api("POST", "/api/presisi/rkb-email/send", t, v || {}); },
  async apiBast([t]) { return api("GET", "/api/presisi/bast", t); },
  async apiBastSimpan([t, item]) { return api("POST", "/api/presisi/bast/simpan", t, { item }); },
  async apiBastHapus([t, id]) { return api("POST", "/api/presisi/bast/hapus", t, { id }); },
  async apiBastFeedback([t, id]) { return api("GET", "/api/presisi/bast/feedback/" + encodeURIComponent(id), t); },

  // admin: jalur & tandon
  async apiSettingGet([t]) { return api("GET", "/api/setting", t); },
  async apiSettingJalurSave([t, rec]) { return (await api("POST", "/api/setting/jalur", t, rec || {})).saved; },
  async apiSettingJalurTandon([t, rec]) { return api("POST", "/api/setting/jalur-tandon", t, rec || {}); },
  async apiSettingOverview([t]) { return api("GET", "/api/setting/overview", t); },
  async apiUsersList([t]) { return (await api("GET", "/api/setting/users", t)).rows; },
  async apiUserReset([t, nrp]) { return api("POST", "/api/setting/users/reset", t, { nrp }); },
  async apiUserUnlock([t, nrp]) { return api("POST", "/api/setting/users/unlock", t, { nrp }); },
  async apiUserActive([t, nrp, aktif]) { return api("POST", "/api/setting/users/active", t, { nrp, aktif }); },
  async apiUserTerima([t, nrp, boleh]) { return api("POST", "/api/setting/users/terima", t, { nrp, boleh }); },
  async apiUserMode([t, nrp, mode]) { return api("POST", "/api/setting/users/mode", t, { nrp, mode }); },
  async apiUserCreate([t, rec]) { return api("POST", "/api/setting/users/create", t, rec || {}); },
  async apiUserUpdate([t, rec]) { return api("POST", "/api/setting/users/update", t, rec || {}); },
  async apiUserDelete([t, nrp]) { return api("POST", "/api/setting/users/delete", t, { nrp }); },
  async apiSettingSyncGet([t]) { return api("GET", "/api/setting/sync", t); },
  async apiSettingAppSave([t, rec]) { return api("POST", "/api/setting/app", t, rec || {}); },
  async apiSettingSyncReprocess([t, eid]) { return api("POST", "/api/setting/sync/reprocess", t, { eid }); },
  async apiReviewBbmResend([t]) { return api("POST", "/api/review/bbm/resend", t, {}); },
  async apiCuaca([t]) { return api("GET", "/api/cuaca", t); },
  async apiSaranaInit([t]) { return api("GET", "/api/sarana/init", t); },
  async apiSaranaUnit([t, unit, km]) { return api("GET", `/api/sarana/unit${qs({ unit, km })}`, t); },
  async apiSaranaSimpan([t, d]) { return api("POST", "/api/sarana/simpan", t, d || {}); },
  async apiSaranaReset([t, d]) { return api("POST", "/api/sarana/reset", t, d || {}); },
  async apiSaranaBelum([t]) { return api("GET", "/api/sarana/belum", t); },
  async apiSaranaTarik([t, link]) { return api("POST", "/api/sarana/tarik", t, { link: link || "" }); },
  async apiSaranaTarikStatus([t]) { return api("GET", "/api/sarana/tarik", t); },
  async apiFlowmeterFtList([t, f]) { return api("GET", `/api/flowmeter-ft/list${qs(f || {})}`, t); },
  async apiStockBibInit([t, f]) { return api("GET", `/api/stock-bib/init${qs(f || {})}`, t); },
  async apiVoucherBibInit([t, f]) { return api("GET", `/api/voucher-bib/init${qs(f || {})}`, t); },
  async apiStockBibSimpan([t, d]) { return api("POST", "/api/stock-bib/simpan", t, d || {}); },
  async apiStockBibHapus([t, d]) { return api("POST", "/api/stock-bib/hapus", t, d || {}); },
  async apiStockBibUpload([t, d]) { return api("POST", "/api/stock-bib/upload", t, d || {}); },
  async apiBelumTerkirimList([t]) { return api("GET", "/api/review/bbm/belum", t); },
  async apiBelumTerkirimEdit([t, d]) { return api("POST", "/api/review/bbm/belum/edit", t, d || {}); },
  async apiBelumTerkirimHapus([t, id]) { return api("POST", "/api/review/bbm/belum/hapus", t, { client_id: id, confirm: true }); },
  async apiBelumTerkirimHapusBanyak([t, ids]) { return api("POST", "/api/review/bbm/belum/hapus-banyak", t, { client_ids: ids || [], confirm: true }); },
  async apiBelumTerkirimSinkron([t, ids]) { return api("POST", "/api/review/bbm/belum/sinkron", t, { client_ids: ids || [], confirm: true }); },
  async apiPortalTarik([t, hari]) { return api("POST", "/api/review/portal/tarik", t, { hari: hari || 3 }); },
  async apiPortalStatus([t]) { return api("GET", "/api/review/portal/status", t); },
  async apiBelumInputAdminOptions([t]) { return api("GET", "/api/review/bbm/belum/input-admin/options", t); },
  async apiBelumInputAdminHm([t, unit]) { return api("GET", "/api/review/bbm/belum/input-admin/hm?unit=" + encodeURIComponent(unit || ""), t); },
  async apiBelumInputAdmin([t, d]) { return api("POST", "/api/review/bbm/belum/input-admin", t, d || {}); },
  async apiBelumTerkirimPortal([t, ids]) { return api("POST", "/api/review/bbm/belum/portal", t, { client_ids: ids || [], confirm: true }); },
  async apiSettingTandonSave([t, rec]) { return (await api("POST", "/api/setting/tandon", t, rec || {})).saved; },

  // berita acara
  async apiBaBackcharge([t, f]) { return api("GET", `/api/ba/backcharge${qs(f || {})}`, t); },
  async apiBaStockRencana([t, f]) { return api("GET", `/api/ba/stock-rencana${qs(f || {})}`, t); },
  async apiBaShe22b([t, f]) { return api("GET", `/api/ba/she22b${qs(f || {})}`, t); },
  async apiBaStockOpname([t, f]) { return api("GET", `/api/ba/stock-opname${qs(f || {})}`, t); },
  async apiBaWording([t]) { return api("GET", "/api/ba/wording", t); },
  async apiBaWordingSave([t, type, value, reset]) { return api("POST", "/api/ba/wording", t, { type, value, reset: !!reset }); },
  async apiBaNomor([t, jenis, from, to]) { return api("POST", "/api/ba/nomor", t, { jenis, from, to }); },
  async apiBaUnits([t, key]) { return (await api("GET", `/api/ba/units${qs({ key })}`, t)).rows; },
  async apiBaUnitsCheck([t, rows]) { return api("POST", "/api/ba/units/check", t, { rows }); },
  async apiBaUnitsSave([t, key, list]) { return (await api("POST", "/api/ba/units", t, { key, list })).rows; },
  async apiBaData([t, stds, from, to, mode]) { return api("POST", "/api/ba/data", t, { stds, from, to, mode }); },
  async apiBaDocs([t, key]) { return (await api("GET", `/api/ba/docs${qs({ key })}`, t)).rows; },
  async apiBaDocSave([t, doc, ed]) { return api("POST", "/api/ba/docs", t, { doc, ed }); },
};
// Every function the page calls is ported now; NOT_YET stays for any future gap.
[].forEach((fn) => { if (!H[fn]) H[fn] = NOT_YET(fn); });

export function rpcRouter() {
  const r = Router();
  r.post("/:fn", async (req, res) => {
    const fn = req.params.fn, h = Object.prototype.hasOwnProperty.call(H, fn) ? H[fn] : null;
    if (!h) return res.json({ ok: false, error: `Fungsi ${fn} tidak dikenal.` });
    const ip = clientIp(req);
    try { res.json({ ok: true, result: await ctx.run({ ip }, () => h(Array.isArray(req.body && req.body.args) ? req.body.args : [])) }); }
    catch (e) {
      if (e instanceof RpcError) {
        const expired = e.status === 401 && fn !== "apiLogin";
        return res.json({ ok: false, error: expired ? "SESSION_EXPIRED" : (ID_MSG[e.message] || e.message), status: e.status });
      }
      console.error(e); res.json({ ok: false, error: "Terjadi kesalahan di server." });
    }
  });
  return r;
}
