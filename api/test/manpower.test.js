// Setting Manpower tahap 1: guard role/mode, scrub HP, env kosong mati,
// secret di POST body, cek ok:true, cache tanpa HP, audit sebelum reveal.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import { manpowerAllowed, manpowerEnabled, scrubPhones, callManpowerScript, manpowerRouter } from "../src/manpower.js";

test("hanya ADMIN/SCM/GL Mode General; Viewer/Receiving/Transfer/Fuelman/Operator ditolak", () => {
  for (const role of ["ADMIN", "SCM", "GL"])
    assert.equal(manpowerAllowed({ role, mode: "GENERAL" }), true, role);
  for (const u of [
    { role: "VIEWER", mode: "GENERAL" }, { role: "FUELMAN", mode: "RECEIVING" },
    { role: "FUELMAN", mode: "TRANSFER" }, { role: "OPERATOR", mode: "GENERAL" },
    { role: "ADMIN", mode: "RECEIVING" }, { role: "GL", mode: "TRANSFER" }, null,
  ]) assert.equal(manpowerAllowed(u), false, JSON.stringify(u));
});

test("env kosong / URL bukan script.google.com / secret pendek = fitur mati", () => {
  assert.equal(manpowerEnabled({ url: "", secret: "" }), false);
  assert.equal(manpowerEnabled({ url: "https://example.com/exec", secret: "x".repeat(20) }), false);
  assert.equal(manpowerEnabled({ url: "https://script.google.com/macros/s/x/exec", secret: "pendek" }), false);
  assert.equal(manpowerEnabled({ url: "https://script.google.com/macros/s/x/exec", secret: "x".repeat(20) }), true);
});

test("scrubPhones menghapus nomor HP dari payload daftar", () => {
  const out = scrubPhones({ v: [["FT 25XX", "0812-3456-7890"], ["+62 812 3456 7890", "READY"]] });
  assert.doesNotMatch(JSON.stringify(out), /0812|812 3456/);
  assert.match(JSON.stringify(out), /FT 25XX/);
});

test("callManpowerScript: secret di body POST, ok:false walau HTTP 200 = gagal, retry 1x", async () => {
  let calls = 0, body;
  const fetchFn = async (url, opt) => {
    calls++; body = JSON.parse(opt.body);
    if (calls === 1) return { json: async () => ({ ok: false, error: "unauthorized" }) };
    return { json: async () => ({ ok: true, data: [{ key: "awal", title: "Show Awal Shift" }] }) };
  };
  const data = await callManpowerScript(
    { url: "https://script.google.com/macros/s/x/exec", secret: "s".repeat(20) }, "views", {}, fetchFn);
  assert.equal(calls, 2);
  assert.equal(body.secret, "s".repeat(20));
  assert.equal(data[0].key, "awal");
});

// Router dengan auth/pool/fetch palsu: cek 403 endpoint, 503 env kosong,
// cache view, reveal audit tanpa nomor di audit, audit gagal = nomor tidak keluar.
function harness({ user, env, scriptData, auditFail = false }) {
  const audits = [];
  const auth = (...roles) => (req, res, next) =>
    roles.includes(req.user.role) ? next() : res.status(403).json({ error: "forbidden" });
  const wrap = (fn) => (req, res, next) => fn(req, res, next).catch(next);
  const pool = { query: async (sql, params) => {
    if (auditFail) throw new Error("db down");
    audits.push(params); return { rows: [] };
  } };
  const fetchFn = async (url, opt) => ({ json: async () => ({ ok: true, data: scriptData(JSON.parse(opt.body)) }) });
  const router = manpowerRouter({ pool, auth, wrap, env, fetchFn });
  const run = (method, path, body = {}, query = {}) => new Promise((resolve) => {
    const req = { method, url: path, originalUrl: path, body, query, user, params: {} };
    const res = { statusCode: 200, headers: {},
      set(k, v) { this.headers[k] = v; return this; },
      status(c) { this.statusCode = c; return this; },
      json(j) { resolve({ status: this.statusCode, json: j, headers: this.headers }); return this; } };
    router(req, res, () => resolve({ status: 404, json: {} }));
  });
  return { run, audits };
}
const ENV = { MANPOWER_SCRIPT_URL: "https://script.google.com/macros/s/x/exec", MANPOWER_SCRIPT_SECRET: "s".repeat(20) };

test("endpoint 403 untuk Viewer/Receiving/Fuelman, bukan cuma menu disembunyikan", async () => {
  for (const user of [{ id: 1, role: "VIEWER", mode: "GENERAL" },
                      { id: 2, role: "FUELMAN", mode: "RECEIVING" },
                      { id: 3, role: "FUELMAN", mode: "TRANSFER" },
                      { id: 4, role: "ADMIN", mode: "RECEIVING" }]) {
    const h = harness({ user, env: ENV, scriptData: () => [] });
    assert.equal((await h.run("GET", "/views")).status, 403, user.role + "/" + user.mode);
    assert.equal((await h.run("POST", "/contact", { name: "Nama Contoh" })).status, 403);
  }
});

test("env kosong = 503 fitur mati, tidak memanggil Apps Script", async () => {
  const h = harness({ user: { id: 1, role: "ADMIN", mode: "GENERAL" }, env: {},
    scriptData: () => { throw new Error("tidak boleh dipanggil"); } });
  const r = await h.run("GET", "/views");
  assert.equal(r.status, 503);
});

test("reveal HP: audit tercatat tanpa nomor, no-store; audit gagal = nomor tidak keluar", async () => {
  const scriptData = () => [{ n: "Nama Contoh", p: "Driver", hp: "081200000000" }];
  const ok = harness({ user: { id: 9, role: "GL", mode: "GENERAL" }, env: ENV, scriptData });
  const r = await ok.run("POST", "/contact", { name: "Nama Contoh" });
  assert.equal(r.status, 200);
  assert.equal(r.json.contacts[0].hp, "081200000000");
  assert.equal(r.headers["Cache-Control"], "no-store");
  assert.doesNotMatch(JSON.stringify(ok.audits), /081200000000/);
  const bad = harness({ user: { id: 9, role: "GL", mode: "GENERAL" }, env: ENV, scriptData, auditFail: true });
  const r2 = await bad.run("POST", "/contact", { name: "Nama Contoh" });
  assert.equal(r2.status, 500);
  assert.doesNotMatch(JSON.stringify(r2.json), /081200000000/);
});

test("sidebar satu menu Setting Manpower gen-only admU, routing terdaftar, penerima tidak berubah", () => {
  const html = fs.readFileSync(new URL("../public/index.html", import.meta.url), "utf8");
  const app = fs.readFileSync(new URL("../public/js/main.js", import.meta.url), "utf8");
  assert.match(html, /class="sb-it admU gen-only" data-p="fu-manpower" data-m="fuel" data-l="Setting Manpower"/);
  assert.match(app, /p==='fu-manpower'.*pgManpower/);
  assert.match(html, /fc-manpower\.js\?v=20261229mp/);
  const gs = fs.readFileSync(new URL("../../tools/apps-script-manpower-api.gs", import.meta.url), "utf8");
  assert.match(gs, /MANPOWER_SECRET/);
  assert.doesNotMatch(gs, /AKUN.*return|readAkun_|apiLogin/);
});

// Halaman web dijalankan dengan DOM palsu.
function page(fetchFn) {
  const els = {}, modals = [];
  for (const k of ["#page", "#mpTabs", "#mpMeta", "#mpBody", "#mpRefresh"]) els[k] = { innerHTML: "", querySelectorAll: () => [] };
  const ctx = vm.createContext({ S: { token: "t", page: "fu-manpower" }, $: (s) => els[s], esc: (v) => String(v), pageH: () => "",
    modal: (t, b) => modals.push(t + "|" + b), fetch: fetchFn });
  vm.runInContext(fs.readFileSync(new URL("../public/fc-manpower.js", import.meta.url), "utf8"), ctx);
  return { ctx, els, modals };
}
const balas = (j, ms) => new Promise((r) => setTimeout(() => r({ ok: true, json: async () => j }), ms));
const tunggu = (ms) => new Promise((r) => setTimeout(r, ms));

test("pindah tab cepat: balasan telat tab lama tidak menimpa tab yang dibuka", async () => {
  const { ctx, els } = page((p) => { const k = p.split("/").pop(); return balas({ view: { blocks: [{ v: [["DATA_" + k]] }] } }, k === "a" ? 40 : 5); });
  ctx.MANPOWER.cur = "a"; ctx.manpowerLoad(false);
  ctx.MANPOWER.cur = "b"; ctx.manpowerLoad(false);
  await tunggu(80);
  assert.match(els["#mpBody"].innerHTML, /DATA_b/);
  assert.doesNotMatch(els["#mpBody"].innerHTML, /DATA_a/);
  assert.equal(ctx.MANPOWER.data.a.view.blocks[0].v[0][0], "DATA_a");
  assert.equal(ctx.MANPOWER.data.b.view.blocks[0].v[0][0], "DATA_b");
});

test("kontak: nomor tidak ditulis di layar, tombol WA/telepon benar, klik terakhir yang tampil", async () => {
  const { ctx, modals } = page((p, o) => { const n = JSON.parse(o.body).name;
    return balas({ contacts: [{ n, p: "Driver", hp: n === "LAMA" ? "0811-1111-1111" : "81222223333" }] }, n === "LAMA" ? 40 : 5); });
  ctx.manpowerContact("LAMA"); ctx.manpowerContact("BARU");
  await tunggu(80);
  const last = modals.at(-1);
  assert.match(last, /^Kontak BARU/);
  assert.match(last, /wa\.me\/6281222223333/); assert.match(last, /tel:\+6281222223333/);
  assert.doesNotMatch(last.replace(/<[^>]*>/g, ""), /\d{6}/);
  assert.equal(ctx.manpowerWa("0812-3456-7890"), "6281234567890");
  assert.equal(ctx.manpowerWa("+62 812 3456 7890"), "6281234567890");
});

test("nama satu kata bisa diklik, label sheet tidak", () => {
  const { ctx } = page(() => balas({}, 0));
  for (const n of ["SUPARNO", "M RIZKY", "Budi Santoso", "ADMINTO", "ELANG SAPUTRA"]) assert.equal(ctx.manpowerNameLike(n), true, n);
  for (const n of ["READY", "BD", "STB", "SENIN", "DRIVER", "FUELMAN", "SHIFT", "FUEL TRUCK", "ELANG", "2505", ""]) assert.equal(ctx.manpowerNameLike(n), false, n);
});
