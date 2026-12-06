// UI test of the REAL built page: FT form photo controls (flow awal / akhir): render, pick (compression stubbed: jsdom has no canvas), save -> upload. Needs the API + DB running and `npm i --no-save jsdom`. Cleans up after itself.
import { JSDOM, ResourceLoader, VirtualConsole } from "jsdom";
import { execFileSync } from "node:child_process";
import bcrypt from "bcryptjs";
import { readFileSync, existsSync } from "node:fs";
const BASE = "http://localhost:3100", ROOT = new URL("../..", import.meta.url).pathname;
const _testEnv = {};
try { const _p = new URL("../../.env", import.meta.url); if (existsSync(_p)) for (const _l of readFileSync(_p, "utf8").split("\n")) { const _m = _l.match(/^([A-Z_]+)=(.*)$/); if (_m) _testEnv[_m[1]] = _m[2].replace(/^["']|["']$/g, ""); } } catch {}
const _pw = (n) => process.env[n] || _testEnv[n] || (() => { throw new Error(n + " belum di-set (env atau ../../.env)"); })();
const PW = _pw("TEST_USER_PASSWORD"), NEW_PW = _pw("TEST_NEW_PASSWORD");
const sql = (q) => execFileSync("docker", ["exec", "fuelcenter-db", "psql", "-U", "fuelcenter", "-d", "fuelcenter", "-Atc", q]).toString().trim();
const fails = []; const check = (name, cond, detail = "") => { console.log((cond ? "  ok   " : "  FAIL ") + name + (!cond && detail !== "" ? `   [${String(detail).slice(0, 300)}]` : "")); if (!cond) fails.push(name); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn, ms = 8000, label = "") { const t0 = Date.now(); for (;;) { let v; try { v = fn(); } catch { v = null; } if (v) return v; if (Date.now() - t0 > ms) throw new Error("timeout waiting for " + label); await sleep(40); } }

class LocalOnly extends ResourceLoader { fetch(url, o) { return url.startsWith(BASE) ? super.fetch(url, o) : Promise.resolve(Buffer.from("")); } }
async function openPage() {
  const html = await (await fetch(BASE + "/")).text(), errs = [];
  const vc = new VirtualConsole(); vc.on("jsdomError", (e) => errs.push(e.message)); vc.on("error", (e) => errs.push(String(e)));
  const dom = new JSDOM(html, { url: BASE + "/", runScripts: "dangerously", resources: new LocalOnly(), pretendToBeVisual: true, virtualConsole: vc,
    beforeParse(w) { w.fetch = (u, o) => fetch(new URL(u, BASE), o); w.scrollTo = () => {}; w.HTMLElement.prototype.scrollIntoView = () => {};
      w.matchMedia = w.matchMedia || (() => ({ matches: false, addListener() {}, removeListener() {}, addEventListener() {} })); } });
  await until(() => dom.window.document.querySelector("#loginForm") && dom.window.FCRPC && dom.window.run, 8000, "page scripts");
  return { dom, w: dom.window, d: dom.window.document, errs };
}
async function login(p, nrp, mode) {
  const { w, d } = p; d.querySelector("#lu").value = nrp; d.querySelector("#lp").value = PW;
  if (mode) d.querySelectorAll("#lgMode button").forEach((b) => b.classList.toggle("on", b.dataset.v === mode));
  d.querySelector("#loginForm").dispatchEvent(new w.Event("submit", { cancelable: true, bubbles: true }));
}
const text = (d, sel) => (d.querySelector(sel) ? d.querySelector(sel).textContent.replace(/\s+/g, " ").trim() : "");
const rule = (dt, choice) => { const m = dt.getUTCHours() * 60 + dt.getUTCMinutes(), d = new Date(dt.getTime()), y = new Date(dt.getTime() - 864e5); const f = (x) => x.toISOString().slice(0, 10);
  const auto = m >= 300 && m < 1020 ? [f(d), 1] : m >= 1020 ? [f(d), 2] : [f(y), 2]; return auto; };

execFileSync("bash", [`${ROOT}api/test/cleanup.sh`], { stdio: "ignore" });
const hash = bcrypt.hashSync(PW, 10);
sql(`insert into users (nrp,nama,role,mode,password_hash,wajib_ganti_password) values ('TEST001','T ADMIN','ADMIN','GENERAL','${hash}',false)`);
let p;
try {
  p = await openPage(); await login(p, "TEST001");
  await until(() => p.w.S.user && p.w.F && p.d.querySelector("#dsHead"), 10000, "dashboard");
  p.w.goPage("fu-ft");
  await until(() => p.d.querySelector("#gTbl tr[data-d]"), 15000, "ft grid");
  p.d.querySelector("#gTbl tr[data-d]").click();
  await until(() => p.d.querySelector("#modalRoot input[data-ph]"), 8000, "photo inputs");
  const M = p.d.querySelector("#modalRoot");
  check("each pengisian card has awal+akhir photo pickers", M.querySelectorAll("input[data-ph]").length === 4, M.querySelectorAll("input[data-ph]").length);
  check("camera capture hint on mobile", M.querySelector("input[data-ph]").getAttribute("capture") === "environment");
  // stub compression, then 'pick' a file for pengisian 1 awal and akhir
  const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(400, 7), Buffer.from([0xff, 0xd9])]).toString("base64");
  p.w.FCphotoCompress = () => Promise.resolve(JPEG);
  for (const sl of ["awal", "akhir"]) { const inp = M.querySelector(`input[data-ph="0"][data-sl="${sl}"]`); Object.defineProperty(inp, "files", { value: [{}], configurable: true }); inp.onchange(); }
  await until(() => /Siap diunggah/.test(M.querySelector('[data-pst="0"][data-sl="akhir"]').textContent), 5000, "ready label");
  check("pending state shown + Lihat button appears", !M.querySelector('[data-pv="0"][data-sl="awal"]').classList.contains("hidden"));
  M.querySelector('[data-p="0"][data-f="FLOW_AWAL"]').value = "1000"; M.querySelector('[data-p="0"][data-f="FLOW_AKHIR"]').value = "1500";
  M.querySelector('[data-p="0"][data-f="KETERANGAN"]').value = "TESTFOTO";
  p.d.querySelector("#ffSave").click();
  await until(() => sql("select count(*) from ft_reports where keterangan='TESTFOTO' and foto_awal is not null and foto_akhir is not null") === "1", 10000, "photos stored");
  check("saving the form stored the row and both photos", true);
  check("no script errors", p.errs.length === 0, p.errs.join(" | "));
} catch (e) { check("test crashed: " + e.message, false); }
finally {
  try { sql("update ft_reports set deleted_at=now() where keterangan='TESTFOTO'"); } catch {}
  const rows = sql("select foto_awal||' '||foto_akhir from ft_reports where keterangan='TESTFOTO'");
  for (const f of rows.split(/\s+/).filter(Boolean)) { try { execFileSync("rm", ["-f", `${ROOT}data/photos/${f}`]); } catch {} }
  sql("delete from ft_reports where keterangan='TESTFOTO'");
  execFileSync("bash", [`${ROOT}api/test/cleanup.sh`], { stdio: "ignore" });
}
console.log(fails.length ? `\nFAILED: ${fails.length}\n - ${fails.join("\n - ")}` : "\nALL PASSED");
process.exit(fails.length ? 1 : 0);
