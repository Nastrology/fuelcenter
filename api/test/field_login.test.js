// Field-app login fallback: SS6 refuses -> app tries the FuelCenter password an admin set in PENGGUNA.
// Source-level checks (the endpoint needs the live DB; the app bundle is patched by tools/patch_fuelweb.py).
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const read = (p) => fs.readFileSync(path.join(ROOT, p), "utf8");

test("field-login checks the PENGGUNA password hash for active FUELMAN/GL only", () => {
  const s = read("api/src/server.js");
  const i = s.indexOf('app.post("/api/auth/field-login"');
  assert.ok(i > 0, "endpoint exists");
  const body = s.slice(i, s.indexOf("// Exchange an SS6 token", i));
  assert.match(body, /RESERVE_LOGIN/);                       // same lockout as web login
  assert.match(body, /bcrypt\.compare\(password, u\.password_hash\)/);
  assert.match(body, /\["FUELMAN", "GL"\]\.includes\(u\.role\)/);
  assert.doesNotMatch(body, /ss6Login/);                     // never asks SS6: admin password is local
  assert.match(body, /profile: \{ nrp: u\.nrp, nama: u\.nama, ft \}/);
});

test("PENGGUNA Edit writes the same field field-login reads", () => {
  const s = read("api/src/setting.js");
  assert.match(s, /password_hash=\$8, wajib_ganti_password=/);
});

test("fuel-web patch #26 falls back to fcFieldLogin on SS6 refusal", () => {
  const terima = read("tools/fuelweb_terima.js");
  assert.match(terima, /async function fcFieldLogin\(nrp, password, ft\)/);
  assert.match(terima, /\/fc-api\/auth\/field-login/);
  const patch = read("tools/patch_fuelweb.py");
  assert.match(patch, /V20261224/);
  assert.match(patch, /fcFieldLogin\(s\.trim\(\),c,f\)/);
  assert.match(patch, /token:""/);                           // no SS6 token in the fallback session
});
