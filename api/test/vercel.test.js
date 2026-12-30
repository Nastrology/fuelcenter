// Vercel readiness: file store (local disk + Supabase Storage REST, mocked), /rpc self-call base, client address,
// release routes and the Vercel entry/config. No database or network needed.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const ROOT = fs.mkdtempSync(path.join(os.tmpdir(), "fc-vercel-"));
process.env.PHOTO_DIR = path.join(ROOT, "photos");
process.env.DATABASE_URL ||= "postgres://nobody@127.0.0.1:1/none";   // never connected in these tests
process.env.JWT_SECRET ||= "test-secret";

const { cleanRel, localStore, supabaseStore, photoStore, releaseStore } = await import("../src/filestore.js");
const { writePhotoOnce } = await import("../src/sync.js");

test("cleanRel keeps paths inside their root", () => {
  assert.equal(cleanRel("ft/2026/12/a-awal.jpg"), "ft/2026/12/a-awal.jpg");
  for (const bad of ["", "../x", "a/../../x", "/etc/passwd", "a\\b", "..", "a/..", "x\0y"]) assert.equal(cleanRel(bad), null, bad);
});

test("local store: put/get, exclusive create, missing file, escape refused", async () => {
  const s = localStore(path.join(ROOT, "loc"));
  await s.put("a/b.jpg", Buffer.from("AAAA"));
  assert.equal((await s.get("a/b.jpg")).toString(), "AAAA");
  await assert.rejects(s.put("a/b.jpg", Buffer.from("BBBB"), { exclusive: true }), (e) => e.code === "EEXIST");
  assert.equal(await s.get("a/none.jpg"), null);
  assert.equal(await s.get("../x"), null);
  await assert.rejects(s.put("../x", Buffer.from("x")));
  assert.equal(await s.signedUrl("apk/x.apk"), null);
});

// a tiny in-memory Supabase Storage stand-in, speaking the REST shapes filestore.js uses
function fakeStorage() {
  const objs = new Map(), calls = [];
  const fetchImpl = async (url, opt = {}) => {
    const u = new URL(url); calls.push({ method: opt.method || "GET", path: u.pathname, headers: opt.headers || {} });
    const m = u.pathname.match(/^\/storage\/v1\/object\/(sign\/)?([^/]+)\/(.+)$/);
    const key = m && decodeURIComponent(m[2]) + "/" + m[3].split("/").map(decodeURIComponent).join("/");
    const res = (status, body, json = false) => new Response(json ? JSON.stringify(body) : body, { status });
    if (!m) return res(400, "bad");
    if (m[1]) return objs.has(key) ? res(200, { signedURL: `/object/sign/${m[2]}/${m[3]}?token=t` }, true) : res(400, '{"error":"not_found","message":"Object not found"}');
    if ((opt.method || "GET") === "GET") return objs.has(key) ? res(200, objs.get(key)) : res(400, '{"statusCode":"404","error":"not_found","message":"Object not found"}');
    if (objs.has(key) && opt.headers["x-upsert"] !== "true") return res(400, '{"statusCode":"409","error":"Duplicate","message":"The resource already exists"}');
    objs.set(key, Buffer.from(opt.body)); return res(200, { Key: key }, true);
  };
  return { objs, calls, fetchImpl };
}

test("supabase store: prefix, headers, upsert vs exclusive, missing object, signed link", async () => {
  const f = fakeStorage();
  const s = supabaseStore({ url: "https://ref.supabase.co/", key: "k", bucket: "fuelcenter", prefix: "photos/" }, f.fetchImpl);
  await s.put("ft/2026/12/x-awal.jpg", Buffer.from("AAAA"), { contentType: "image/jpeg" });
  assert.ok(f.objs.has("fuelcenter/photos/ft/2026/12/x-awal.jpg"));
  assert.equal(f.calls[0].headers.apikey, "k"); assert.equal(f.calls[0].headers.authorization, "Bearer k");
  assert.equal(f.calls[0].headers["x-upsert"], "true");
  await s.put("ft/2026/12/x-awal.jpg", Buffer.from("BBBB"));                  // overwrite allowed (same as writeFile on disk)
  assert.equal((await s.get("ft/2026/12/x-awal.jpg")).toString(), "BBBB");
  await assert.rejects(s.put("ft/2026/12/x-awal.jpg", Buffer.from("C"), { exclusive: true }), (e) => e.code === "EEXIST");
  assert.equal(await s.get("ft/none.jpg"), null);
  assert.equal(await s.get("../x"), null);
  assert.equal(await s.signedUrl("none.apk"), null);
  const r = supabaseStore({ url: "https://ref.supabase.co", key: "k", bucket: "fuelcenter" }, f.fetchImpl);
  await r.put("apk/fuel-v9.5-abcd.apk", Buffer.from("APK"));
  assert.equal(await r.signedUrl("apk/fuel-v9.5-abcd.apk"), "https://ref.supabase.co/storage/v1/object/sign/fuelcenter/apk/fuel-v9.5-abcd.apk?token=t");
});

test("supabase store: a server error is thrown, not taken as a missing file", async () => {
  const s = supabaseStore({ url: "https://r.supabase.co", key: "k", bucket: "b" }, async () => new Response("boom", { status: 500 }));
  await assert.rejects(s.get("a.jpg"), /storage read 500/);
  await assert.rejects(s.put("a.jpg", Buffer.from("x")), /storage write 500/);
});

test("store choice follows the environment", () => {
  assert.equal(photoStore({ PHOTO_DIR: "/x/photos" }).kind, "local");
  assert.equal(photoStore({ SUPABASE_URL: "https://r.supabase.co", SUPABASE_SERVICE_ROLE_KEY: "k" }).kind, "supabase");
  assert.equal(releaseStore({}).kind, "local");
});

test("writePhotoOnce through the Supabase store: never overwrites, reuses same bytes", async () => {
  const f = fakeStorage();
  const s = supabaseStore({ url: "https://r.supabase.co", key: "k", bucket: "b", prefix: "photos/" }, f.fetchImpl);
  const a = { buf: Buffer.from("AAAA"), ext: "jpg" }, b = { buf: Buffer.from("BBBB"), ext: "jpg" };
  const p1 = await writePhotoOnce("2030/01", "ID1", "f:ID1", a, s);
  assert.equal(p1, "2030/01/ID1.jpg");
  assert.equal(await writePhotoOnce("2030/01", "ID1", "f:ID1", a, s), p1);
  const p2 = await writePhotoOnce("2030/01", "ID1", "f:OTHER", b, s);
  assert.notEqual(p2, p1);
  assert.equal(f.objs.get("b/photos/2030/01/ID1.jpg").toString(), "AAAA");
  assert.equal(f.objs.get(`b/photos/${p2}`).toString(), "BBBB");
});

test("clientIp on Vercel: x-real-ip, a client's CF-Connecting-IP is ignored", async () => {
  const { clientIp, INTERNAL_KEY } = await import("../src/util.js");
  const req = (h, sock = "10.0.0.1") => ({ get: (k) => h[k.toLowerCase()], socket: { remoteAddress: sock } });
  process.env.VERCEL = "1";
  try {
    assert.equal(clientIp(req({ "x-real-ip": "1.2.3.4", "cf-connecting-ip": "9.9.9.9" })), "1.2.3.4");
    assert.equal(clientIp(req({ "x-forwarded-for": "5.6.7.8", "x-fc-internal": INTERNAL_KEY }, "127.0.0.1")), "5.6.7.8");
    assert.equal(clientIp(req({ "x-forwarded-for": "5.6.7.8", "x-fc-internal": "wrong", "x-real-ip": "1.2.3.4" }, "127.0.0.1")), "1.2.3.4");
  } finally { delete process.env.VERCEL; }
  assert.equal(clientIp(req({ "cf-connecting-ip": "9.9.9.9" })), "9.9.9.9");   // VPS behind the Cloudflare tunnel: unchanged
});

test("Vercel entry exports the app; /rpc self-calls reach it on a private port; release routes", async () => {
  const entry = (await import("../api/index.js")).default;
  assert.equal(typeof entry, "function");
  const { selfBase } = await import("../src/rpc.js");
  process.env.VERCEL = "1";
  try {
    const base = await selfBase();
    assert.match(base, /^http:\/\/127\.0\.0\.1:\d+$/);
    assert.equal(await selfBase(), base);                                          // one listener per instance
    let r = await fetch(`${base}/app/version.json`);                               // no stored release: APK 9.11 announced only if its file answers
    assert.ok([200,404].includes(r.status)); assert.equal(r.headers.get("cache-control"), "no-store");
    if (r.status === 200) assert.equal((await r.json()).version, "9.11");
    fs.writeFileSync(path.join(ROOT, "app-version.json"), JSON.stringify({ version: "9.12", url: "u", notes: "n" }));
    r = await fetch(`${base}/app/version.json`);
    assert.equal(r.status, 200); assert.equal((await r.json()).version, "9.12");   // stored newer than 9.11 wins
    r = await fetch(`${base}/app/download/..%2Fx.apk`, { redirect: "manual" }); assert.equal(r.status, 404);
    r = await fetch(`${base}/app/download/fuel-v9.5-abcd.apk`, { redirect: "manual" }); assert.equal(r.status, 404);   // local: web server serves APKs
  } finally { delete process.env.VERCEL; }
});

test("vercel.json: Singapore region, one function with the page files, everything routed to it, same page CSP", () => {
  const v = JSON.parse(fs.readFileSync(new URL("../vercel.json", import.meta.url)));
  assert.deepEqual(v.regions, ["sin1"]);
  assert.equal(v.functions["api/index.js"].includeFiles, "public/**");
  assert.deepEqual(v.rewrites, [{ source: "/(.*)", destination: "/api/index" }]);
  const src = fs.readFileSync(new URL("../src/server.js", import.meta.url), "utf8");
  const csp = src.match(/const PAGE_CSP = "([^"]+)"/)[1];
  for (const h of v.headers) assert.equal(h.headers.find((x) => x.key === "Content-Security-Policy").value, csp, h.source);
  const lock = fs.readFileSync(new URL("../package-lock.json", import.meta.url), "utf8");
  assert.ok(!/mirrors\.tencentyun\.com/.test(lock), "lockfile must resolve from the public npm registry");
});
