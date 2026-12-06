// UI test of the REAL built page: dashboard without MENU ADMIN card + PENGGUNA screen (list, reset, unlock, deactivate). Needs the API + DB running and `npm i --no-save jsdom`. Cleans up after itself.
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
sql(`insert into users (nrp,nama,role,mode,password_hash,wajib_ganti_password) values ('TEST001','T ADMIN','ADMIN','GENERAL','${hash}',false),('TEST002','T FM','FUELMAN','GENERAL','${hash}',false),('TEST003','T LOCKED','FUELMAN','GENERAL','${hash}',false)`);
sql(`update users set failed_logins=9, locked_until=now()+interval '10 minutes' where nrp='TEST003'`);
let p;
try {
  console.log("A. fuelman sees no admin card");
  p = await openPage(); await login(p, "TEST002");
  await until(() => p.d.querySelector("#pfFt"), 8000, "FT picker"); p.d.querySelector("#pfFt").value = "2505"; p.d.querySelector("#pfFt").closest("form").dispatchEvent(new p.w.Event("submit", { cancelable: true, bubbles: true }));
  await until(() => p.w.S.user && p.w.S.user.ft, 8000, "app");
  check("fuelman: PENGGUNA menu hidden", p.d.querySelector('[data-p="fu-users"]').classList.contains("hidden"));
  p.w.pgUsers(); check("fuelman opening the screen directly is refused politely", /Hanya admin/.test(text(p.d, "#page")));

  console.log("B. admin: dashboard opens at POSISI STOCK");
  p = await openPage(); await login(p, "TEST001");
  await until(() => p.d.querySelector("#dsHead"), 10000, "dashboard");
  check("no MENU ADMIN card / quick buttons on the dashboard", !p.d.querySelector("#dsAdmin") && !p.d.querySelector("#page .qk"));
  check("PENGGUNA menu visible for admin", !p.d.querySelector('[data-p="fu-users"]').classList.contains("hidden"));

  console.log("C. users screen");
  p.d.querySelector('[data-p="fu-users"]').click();
  await until(() => p.d.querySelector("#usTbl table"), 10000, "users table");
  const rows = () => [...p.d.querySelectorAll("#usTbl tbody tr")];
  check("lists accounts, not APK-SYNC", rows().length >= 100 && !text(p.d, "#usTbl").includes("APK-SYNC"), rows().length);
  const tq = (n) => { p.d.querySelector("#usQ").value = n; p.d.querySelector("#usQ").dispatchEvent(new p.w.Event("input")); };
  tq("TEST003"); check("search narrows to the locked test account and offers Buka kunci", rows().length === 1 && !!rows()[0].querySelector("[data-ul]"), rows().length);
  rows()[0].querySelector("[data-ul]").click();
  await until(() => sql("select failed_logins from users where nrp='TEST003'") === "0", 8000, "unlock");
  check("unlock took effect in the database", true);
  await until(() => !rows()[0] || !rows()[0].querySelector("[data-ul]"), 8000, "row refresh");
  tq("TEST002"); rows()[0].querySelector("[data-ac]").click();
  await until(() => p.d.querySelector("#modalRoot .modal [data-ok], #modalRoot .modal .btn"), 5000, "confirm");
  const okBtn = [...p.d.querySelectorAll("#modalRoot button")].find((b) => /Ya|Nonaktif|OK|Lanjut/i.test(b.textContent)); okBtn.click();
  await until(() => sql("select aktif from users where nrp='TEST002'") === "f", 8000, "deactivate");
  check("deactivate took effect", true);
  tq("TEST001"); check("admin cannot deactivate self (no button)", !rows()[0].querySelector("[data-ac]"));
  tq("TEST002"); await until(() => rows()[0] && rows()[0].classList.contains("off"), 8000, "off row");
  check("deactivated row greyed and offers Aktifkan", /Aktifkan/.test(rows()[0].textContent));
  rows()[0].querySelector("[data-ac]").click();
  await until(() => sql("select aktif from users where nrp='TEST002'") === "t", 8000, "reactivate"); check("reactivate works without confirmation", true);
  tq("TEST002"); await until(() => rows()[0] && !rows()[0].classList.contains("off"), 8000, "on row");
  const h0 = sql("select password_hash from users where nrp='TEST002'");
  rows()[0].querySelector("[data-rs]").click();
  await until(() => [...p.d.querySelectorAll("#modalRoot button")].find((b) => /Reset|Ya/i.test(b.textContent)), 5000, "reset confirm");
  [...p.d.querySelectorAll("#modalRoot button")].find((b) => /Reset|Ya/i.test(b.textContent)).click();
  const pwEl = await until(() => p.d.querySelector("#rsPw"), 8000, "one-time password");
  const pw = pwEl.textContent.trim();
  check("one-time password shown (8 chars) and stored hashed", pw.length === 8 && sql("select password_hash from users where nrp='TEST002'") !== h0 && sql("select wajib_ganti_password from users where nrp='TEST002'") === "t", pw);
  const res = await fetch(BASE + "/api/auth/login", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ nrp: "TEST002", password: pw }) });
  check("the shown password really logs in", res.status === 200, res.status);
  console.log("D. DATABASE screen");
  p.w.goPage("fu-db");
  await until(() => p.d.querySelector("#dbT option") && p.d.querySelector("#dbTbl table"), 10000, "db table");
  check("table picker lists tables with row counts", [...p.d.querySelectorAll("#dbT option")].some((o) => /^users \(/.test(o.textContent)));
  p.d.querySelector("#dbT").value = "users"; p.d.querySelector("#dbT").onchange.call(p.d.querySelector("#dbT"));
  await until(() => [...p.d.querySelectorAll("#dbTbl th")].some((t) => t.textContent.startsWith("nrp")), 8000, "users columns");
  check("users table shown without password column", ![...p.d.querySelectorAll("#dbTbl th")].some((t) => /password_hash/.test(t.textContent)));
  const q = p.d.querySelector("#dbQ"); q.value = "TEST003"; q.oninput.call(q);
  await until(() => /^1–1 dari 1$/.test(text(p.d, "#dbInfo")), 8000, "search result");
  check("search narrows to one row", p.d.querySelectorAll("#dbTbl tbody tr").length === 1, text(p.d, "#dbInfo"));
  check("no script errors on the page", p.errs.length === 0, p.errs.join(" | "));

  console.log("E. forced password change keeps the session (the server revokes the old token and returns a new one)");
  sql(`insert into users (nrp,nama,role,mode,password_hash,wajib_ganti_password) values ('TEST004','T FM BARU','FUELMAN','GENERAL','${hash}',true)`);
  p = await openPage(); await login(p, "TEST004");
  await until(() => p.d.querySelector("#cpNew"), 8000, "change-password overlay");
  const tok0 = p.w.S.token;
  p.d.querySelector("#cpOld").value = PW; p.d.querySelector("#cpNew").value = NEW_PW; p.d.querySelector("#cpNew2").value = NEW_PW;
  p.d.querySelector("#cpNew").closest("form").dispatchEvent(new p.w.Event("submit", { cancelable: true, bubbles: true }));
  const pf = await until(() => p.d.querySelector("#pfFt"), 8000, "FT picker after the password change (needs the new token)");
  check("after the change the page holds the NEW token (memory + sessionStorage)", p.w.S.token && p.w.S.token !== tok0 && p.w.sessionStorage.getItem("tok") === p.w.S.token);
  pf.value = "2505"; pf.closest("form").dispatchEvent(new p.w.Event("submit", { cancelable: true, bubbles: true }));
  await until(() => p.w.S.user && p.w.S.user.ft === "2505" && !p.d.querySelector("#pfFt"), 8000, "app after FT choice");
  check("the user is not logged out: app open in Transfer mode with FT 2505", !p.d.querySelector("#app").classList.contains("hidden") && p.w.S.token, text(p.d, "#userInfo"));
  const old = await (await fetch(BASE + "/api/me", { headers: { authorization: "Bearer " + tok0 } })).status;
  check("the token from before the change no longer works", old === 401, old);
} catch (e) { check("test crashed: " + e.message, false); }
finally {
  try { p && p.dom.window.close(); } catch {}
  execFileSync("bash", [`${ROOT}api/test/cleanup.sh`], { stdio: "ignore" });
}
console.log(fails.length ? `\nFAILED: ${fails.length}\n - ${fails.join("\n - ")}` : "\nALL PASSED");
process.exit(fails.length ? 1 : 0);
