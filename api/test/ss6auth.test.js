// ss6Login + ss6ValidateToken against a fake SS6 server (same paths/format as api.ppa-bib.net/refueling-api).
import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { ss6Login, ss6Allowed, ss6ValidateToken, ss6SiteUrl, SS6_SITES } from "../src/ss6auth.js";
let seen = [];
const srv = http.createServer((req, res) => {
  let b = ""; req.on("data", (c) => (b += c)); req.on("end", () => {
    const send = (code, o) => { res.writeHead(code, { "content-type": "application/json" }); res.end(JSON.stringify(o)); };
    if (req.url.endsWith("/api/home/validate")) {
      let j = {}; try { j = JSON.parse(b || "{}"); } catch { /* not JSON */ }
      seen.push({ path: req.url, ct: req.headers["content-type"], token: j.token });
      if (j.token === "valid-token") return send(200, { data: { nrp: "00000000", nama: "Test Nama" } });
      if (j.token === "bare-nrp") return send(200, { nrp: "00000000", nama: "Test Nama" });
      if (j.token === "no-nrp") return send(200, { data: {} });
      if (j.token === "slow-token") return setTimeout(() => send(200, { data: { nrp: "00000000", nama: "x" } }), 500);
      if (j.token === "boom-token") return send(500, { message: "boom" });
      return send(401, { message: "Token tidak diterima" });
    }
    const p = new URLSearchParams(b); seen.push({ path: req.url, ct: req.headers["content-type"], nrp: p.get("nrp"), ft: p.get("ft") });
    if (p.get("nrp") === "11111111" && p.get("password") === "benar") return send(200, { token: "abc", data: {} });
    if (p.get("nrp") === "22222222") return send(500, { message: "boom" });
    if (p.get("nrp") === "33333333") return setTimeout(() => send(200, { token: "late" }), 500);
    if (p.get("nrp") === "44444444") return send(200, { status: 400, message: "no token" });
    return send(400, { status: 400, message: "User not found" });
  });
});
const url = await new Promise((ok) => srv.listen(0, "127.0.0.1", () => ok(`http://127.0.0.1:${srv.address().port}/refueling-api`)));
test.after(() => srv.close());
test("accepted -> true, form-encoded to /api/home/login with the FT", async () => {
  seen = [];
  assert.equal(await ss6Login("11111111", "benar", { url, ft: "FT2505" }), true);
  assert.equal(seen[0].path, "/refueling-api/api/home/login");
  assert.match(seen[0].ct, /x-www-form-urlencoded/);
  assert.equal(seen[0].ft, "FT2505");
});
test("wrong password / unknown user -> false", async () => { assert.equal(await ss6Login("11111111", "salah", { url }), false); });
test("2xx without token -> false", async () => { assert.equal(await ss6Login("44444444", "x", { url }), false); });
test("server error -> null (unavailable, not a refusal)", async () => { assert.equal(await ss6Login("22222222", "x", { url }), null); });
test("timeout -> null", async () => { assert.equal(await ss6Login("33333333", "x", { url, timeoutMs: 100 }), null); });
test("unreachable -> null", async () => { assert.equal(await ss6Login("1", "x", { url: "http://127.0.0.1:1", timeoutMs: 500 }), null); });

test("SS6 fallback only for FUELMAN/GL accounts that are not blocked after an admin reset", () => {
  const fm = { role: "FUELMAN", nrp: "12345678", ss6_blocked: false };
  assert.equal(ss6Allowed(fm, "pw"), true);
  assert.equal(ss6Allowed({ ...fm, role: "GL" }, "pw"), true);
  for (const role of ["ADMIN", "SCM", "VIEWER"]) assert.equal(ss6Allowed({ ...fm, role }, "pw"), false, role);
  assert.equal(ss6Allowed({ ...fm, ss6_blocked: true }, "pw"), true); // reset lama tidak mengunci SS6
  assert.equal(ss6Allowed({ role: "GL", nrp: "12345678", ss6_blocked: true }, "pw"), true);
  assert.equal(ss6Allowed({ ...fm, nrp: "TEST002" }, "pw"), false);   // non-numeric NRP
  assert.equal(ss6Allowed(fm, ""), false);
  const old = process.env.SS6_AUTH; process.env.SS6_AUTH = "0";
  try { assert.equal(ss6Allowed(fm, "pw"), false); } finally { if (old === undefined) delete process.env.SS6_AUTH; else process.env.SS6_AUTH = old; }
});

// ---- ss6ValidateToken (fase 1, 1.1) ----
test("validate: valid token -> { nrp, nama }, JSON to /api/home/validate", async () => {
  seen = [];
  assert.deepEqual(await ss6ValidateToken("valid-token", { url }), { nrp: "00000000", nama: "Test Nama" });
  assert.equal(seen[0].path, "/refueling-api/api/home/validate");
  assert.match(seen[0].ct, /application\/json/);
  assert.equal(seen[0].token, "valid-token");
});
test("validate: bare { nrp } body (no data wrapper) also accepted", async () => {
  assert.deepEqual(await ss6ValidateToken("bare-nrp", { url }), { nrp: "00000000", nama: "Test Nama" });
});
test("validate: refused token -> false", async () => { assert.equal(await ss6ValidateToken("bad-token", { url }), false); });
test("validate: empty token -> false without calling SS6", async () => {
  seen = [];
  assert.equal(await ss6ValidateToken("", { url }), false);
  assert.equal(seen.length, 0);
});
test("validate: 2xx without NRP -> null (unusable answer, not a refusal)", async () => {
  assert.equal(await ss6ValidateToken("no-nrp", { url }), null);
});
test("validate: server error -> null", async () => { assert.equal(await ss6ValidateToken("boom-token", { url }), null); });
test("validate: timeout -> null", async () => { assert.equal(await ss6ValidateToken("slow-token", { url, timeoutMs: 100 }), null); });
test("validate: unreachable -> null", async () => { assert.equal(await ss6ValidateToken("valid-token", { url: "http://127.0.0.1:1", timeoutMs: 500 }), null); });

test("site map: 12 sites from the bundle, BIB is the https one, unknown -> null", () => {
  assert.equal(Object.keys(SS6_SITES).length, 12);
  assert.equal(ss6SiteUrl("BIB"), "https://api.ppa-bib.net/refueling-api");
  assert.equal(ss6SiteUrl("bib"), "https://api.ppa-bib.net/refueling-api");
  assert.equal(ss6SiteUrl("SKS"), "http://ss6api.ppa-sks.net/refueling-api");
  assert.equal(ss6SiteUrl("XXX"), null);
  assert.equal(ss6SiteUrl(""), null);
  assert.equal(ss6SiteUrl(null), null);
});
