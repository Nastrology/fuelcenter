// Keamanan 2026-12-30 (item 4+5 Bibi, disetujui nanas):
// 4) GL tidak lagi bisa login dengan password = NRP; akun terkunci/nonaktif ditolak jalur normal.
//    OPERATOR FT yang password-nya direset admin ke NRP adalah keputusan terpisah: tetap bisa
//    login lewat hash lokal, jadi tidak ada penolakan blanket password==NRP di kode.
// 5) URL Apps Script RKB tidak tertulis di kode; URL + secret dari env server, secret di isi POST.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { rkbScriptCfg, rkbScriptEnabled, rkbScriptBody } from "../src/rkb_script.js";

const server = fs.readFileSync(new URL("../src/server.js", import.meta.url), "utf8");
const presisi = fs.readFileSync(new URL("../src/presisi.js", import.meta.url), "utf8");

test("GL login pakai NRP sebagai password sudah dicabut", () => {
  assert.doesNotMatch(server, /GL-NRP/);
  assert.doesNotMatch(server, /GL fixed password/);
  const login = server.slice(server.indexOf('app.post("/api/auth/login"'),
    server.indexOf('app.post("/api/auth/field-login"'));
  // tidak ada cabang khusus password==NRP sebelum jalur normal
  assert.doesNotMatch(login, /password\.toLowerCase\(\) === nrp\.toLowerCase\(\)/);
  // jalur normal tetap: reservasi lockout + hash lokal + fallback SS6
  assert.match(login, /RESERVE_LOGIN/);
  assert.match(login, /bcrypt\.compare\(password, u\.password_hash\)/);
  assert.match(login, /ss6Allowed\(u, password\)/);
});

test("akun terkunci/nonaktif ditolak di login, field-login, dan exchange", () => {
  // RESERVE_LOGIN hanya untuk akun aktif dan tidak terkunci (dipakai login + field-login)
  assert.match(server, /AND aktif AND \(locked_until IS NULL OR locked_until <= now\(\)\)/);
  const login = server.slice(server.indexOf('app.post("/api/auth/login"'),
    server.indexOf('app.post("/api/auth/field-login"'));
  assert.match(login, /account inactive", 403/);
  assert.match(login, /account temporarily locked", 423/);
  const exchange = server.slice(server.indexOf('app.post("/api/auth/exchange"'),
    server.indexOf('app.post("/api/auth/change-password"'));
  assert.match(exchange, /WHERE nrp=\$1 AND aktif AND \(locked_until IS NULL OR locked_until <= now\(\)\)/);
});

test("OPERATOR reset NRP tidak dirusak: tidak ada tolak blanket password==NRP", () => {
  assert.doesNotMatch(server, /password === nrp|password\.toLowerCase\(\) === nrp/);
});

test("RKB: URL Apps Script tidak tertulis di kode, env + secret wajib", () => {
  assert.doesNotMatch(presisi, /script\.google\.com\/macros\/s\//);
  assert.match(presisi, /rkbScriptCfg\(\)/);
  assert.match(presisi, /rkbScriptEnabled\(cfgRkb\)/);
  assert.match(presisi, /rkbScriptBody\(cfgRkb, \{ action: "email"/);
  assert.match(presisi, /rkbScriptBody\(cfgRkb, \{ rows \}\)/);
});

test("rkbScriptCfg/Enabled/Body: secret hanya dari env, ikut isi POST", () => {
  const cfg = rkbScriptCfg({ RKB_SCRIPT_URL: " https://script.google.com/macros/s/XXX/exec ",
    RKB_SCRIPT_SECRET: " 0123456789abcdef0123 " });
  assert.equal(cfg.url, "https://script.google.com/macros/s/XXX/exec");
  assert.equal(rkbScriptEnabled(cfg), true);
  assert.equal(rkbScriptEnabled(rkbScriptCfg({})), false);
  assert.equal(rkbScriptEnabled(rkbScriptCfg({ RKB_SCRIPT_URL: cfg.url, RKB_SCRIPT_SECRET: "pendek" })), false);
  assert.equal(rkbScriptEnabled(rkbScriptCfg({ RKB_SCRIPT_URL: "https://contoh.com/x",
    RKB_SCRIPT_SECRET: "0123456789abcdef0123" })), false);
  const body = JSON.parse(rkbScriptBody(cfg, { rows: [] }));
  assert.equal(body.secret, "0123456789abcdef0123");
  assert.deepEqual(body.rows, []);
});
