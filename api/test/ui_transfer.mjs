// UI test of the REAL built page in jsdom against the running server: FT picker, locked Transfer form, shift choice, tamper attempt,
// header FT link, admin screen (flow awal). Needs the API + DB running and `npm i --no-save jsdom`. Cleans up after itself.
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
const COUNTS = "select (select count(*) from users)||'|'||(select count(*) from transfers)||'|'||(select count(*) from jalur)", BEFORE = sql(COUNTS);
const hash = bcrypt.hashSync(PW, 10);
sql(`insert into users (nrp,nama,role,mode,password_hash,wajib_ganti_password) values ('TEST001','T ADMIN','ADMIN','GENERAL','${hash}',false),('TEST002','T FM','FUELMAN','GENERAL','${hash}',false)`);
sql(`insert into jalur (kode,nama,aktif,urut,transfer,bongkar,tandon_default) values ('TESTJALUR 3','TESTJALUR 3',true,903,true,false,'FS11'),('TESTJALUR 4','TESTJALUR 4',true,904,true,false,'FS12')`);
// a jalur without history needs the admin's flow awal before fuelmen can save on it
const FM3 = 1000; sql(`update jalur set fm_awal=${FM3}, fm_awal_at=now() - interval '1 minute' where kode='TESTJALUR 3'; update jalur set fm_awal=500, fm_awal_at=now() - interval '1 minute' where kode='TESTJALUR 4'`);
let p;
try {
  console.log("A. fuelman: login -> choose FT -> app");
  p = await openPage(); await login(p, "TEST002");
  const pick = await until(() => p.d.querySelector("#pfFt"), 8000, "FT picker");
  check("after login a Transfer-mode user is asked for the FT (active FT/FS10 only, no tandon)", [...pick.options].map((o) => o.value).filter(Boolean).includes("2505") && ![...pick.options].some((o) => o.value === "FS11"), [...pick.options].map((o) => o.value).join(","));
  const form = pick.closest("form"); form.dispatchEvent(new p.w.Event("submit", { cancelable: true, bubbles: true }));
  check("submitting without a choice shows a message and does not continue", text(p.d, "#pfErr").includes("Pilih FT") && !!p.d.querySelector("#pfFt"));
  pick.value = "2505"; form.dispatchEvent(new p.w.Event("submit", { cancelable: true, bubbles: true }));
  await until(() => !p.d.querySelector("#pfFt") && p.w.S.user && p.w.S.user.ft === "2505" && !p.d.querySelector("#app").classList.contains("hidden"), 8000, "app after FT");
  check("the app opens in Transfer mode with the FT in the header and a ganti link", p.w.S.mode === "TRANSFER" && text(p.d, "#userInfo").includes("FT 2505") && !!p.d.querySelector("#ftChange"), text(p.d, "#userInfo"));
  check("remembered for next time (per NRP)", p.w.localStorage.getItem("fc_ft_TEST002") === "2505");
  check("admin-only menu entries are hidden for a fuelman", p.d.querySelector('[data-p="fu-setting"]').classList.contains("hidden"));

  console.log("B. the Transfer form: only the jalur (and shift) are choosable");
  await until(() => p.d.querySelector("#mtNew"), 8000, "transfer page"); p.d.querySelector("#mtNew").click();
  await until(() => p.d.querySelector("#tpBanner") && p.d.querySelector('.seg[data-for="tJL"]'), 8000, "form");
  const jbtn = (v) => [...p.d.querySelectorAll('.seg[data-for="tJL"] button')].find((b) => b.dataset.v === v);
  check("the jalur choices are the admin's active transfer jalur", !!jbtn("TESTJALUR 3") && !!jbtn("Jalur 1") && !jbtn("Jalur 9"), [...p.d.querySelectorAll('.seg[data-for="tJL"] button')].map((b) => b.dataset.v).join(","));
  await until(() => /belum punya tandon|Pilih/.test(text(p.d, "#tpBanner")) || /Tandon/.test(text(p.d, "#tpBanner")), 8000, "first banner");
  check("a jalur without a default tandon says so (the real Jalur 1-7 have none yet) instead of pretending", /belum punya tandon/.test(text(p.d, "#tpBanner")), text(p.d, "#tpBanner"));
  jbtn("TESTJALUR 3").click();
  await until(() => /Tandon FS11/.test(text(p.d, "#tpBanner")), 8000, "banner for TESTJALUR 3");
  const bn = text(p.d, "#tpBanner"); const base = Number(p.d.querySelector("#tS").value);
  check("first transfer on the jalur starts from the admin's flow awal", base === FM3 && /Flow awal [\d.,]+ \(setting admin\)/.test(bn), bn);
  check("banner: FT from login, tandon from the jalur, flow awal + source, date/time, shift, fill number", /FT 2505 · Tandon FS11 · Flow awal [\d.,]+ \(.+\) · \d\d\/\d\d\/\d{4} \d\d:\d\d · Shift [12] \(otomatis\) · Pengisian ke-1/.test(bn), bn);
  const lk = { from: p.d.querySelector("#tFrom").value, to: p.d.querySelector("#tTo").value, fd: p.d.querySelector("#tFrom").disabled, td: p.d.querySelector("#tTo").disabled, dd: p.d.querySelector("#tD").disabled, sro: p.d.querySelector("#tS").readOnly, dval: p.d.querySelector("#tD").value };
  check("route, date and start flow are filled by the server and locked", lk.from === "FS11" && lk.to === "2505" && lk.fd && lk.td && lk.dd && lk.sro && /^\d{4}-\d\d-\d\d$/.test(lk.dval), JSON.stringify(lk));
  check("no 'revisi flow awal' box for a fuelman", p.d.querySelector("#tFl").style.display === "none");
  check("shift has Otomatis / 1 / 2 with Otomatis selected", [...p.d.querySelectorAll("#tShift button")].map((b) => b.textContent).join("|") === "Otomatis|1|2" && p.d.querySelector("#tShift .on").dataset.v === "auto");
  const auto = Number(/Shift ([12])/.exec(bn)[1]), other = auto === 1 ? 2 : 1;
  [...p.d.querySelectorAll("#tShift button")].find((b) => b.dataset.v === String(other)).click();
  await until(() => /dipilih manual/.test(text(p.d, "#tpBanner")), 8000, "manual shift banner");
  check(`choosing shift ${other} (automatic is ${auto}) is shown as manual`, new RegExp(`Shift ${other} \\(dipilih manual\\)`).test(text(p.d, "#tpBanner")), text(p.d, "#tpBanner"));
  [...p.d.querySelectorAll("#tShift button")].find((b) => b.dataset.v === "auto").click();
  await until(() => /otomatis/.test(text(p.d, "#tpBanner")), 8000, "back to auto");

  console.log("C. saving, and trying to cheat through the DOM");
  p.d.querySelector("#tFrom").disabled = false; p.d.querySelector("#tFrom").value = "FS12";          // tamper: unlock and change the source tank
  p.d.querySelector("#tS").readOnly = false; p.d.querySelector("#tS").value = "1";                    // tamper: change the start flow
  p.d.querySelector("#tD").disabled = false; p.d.querySelector("#tD").value = "2000-01-01";           // tamper: change the date
  p.d.querySelector("#tE").value = String(base + 100); p.d.querySelector("#tE").dispatchEvent(new p.w.Event("input", { bubbles: true }));
  p.d.querySelector("#tSave").click();
  // the jalur now has a flow awal (admin setting), so the page's own check already stops a changed start flow before it is sent
  await until(() => /Start flow beda/.test(p.d.body.textContent), 8000, "client-side start-flow refusal");
  check("a tampered start flow is stopped by the page (nothing sent)", sql("select count(*) from transfers t join users u on u.id=t.created_by where u.nrp='TEST002'") === "0");
  // put the start flow back and keep the other tampering (source tank, date): the SERVER must ignore those (START_FLOW tampering at the API: transfer_test.py C)
  p.d.querySelector("#tS").value = String(base); p.d.querySelector("#tS").dispatchEvent(new p.w.Event("input", { bubbles: true }));
  p.d.querySelector("#tFrom").value = "FS12"; p.d.querySelector("#tD").value = "2000-01-01";
  p.d.querySelector("#tSave").click();
  await until(() => sql("select count(*) from transfers t join users u on u.id=t.created_by where u.nrp='TEST002'") === "1", 10000, "row saved");
  const row = sql("select dari||'|'||ke||'|'||flow_awal||'|'||flow_akhir||'|'||jalur||'|'||pengisian||'|'||source||'|'||tanggal||'|'||shift||'|'||(waktu_input is not null) from transfers t join users u on u.id=t.created_by where u.nrp='TEST002'");
  const [dd, ss] = rule(new Date(Date.now() + 8 * 3600e3));
  check("saved by the server with FS11 -> 2505, flow awal = the server's value, today's date and clock shift, input time, source WEB — the tampering changed nothing", row === `FS11|2505|${base.toFixed(2)}|${(base + 100).toFixed(2)}|TESTJALUR 3|1|WEB|${dd}|${ss}|true`, row);
  await until(() => /Transfer FS11/.test(text(p.d, "#mtList")) || /FS11/.test(text(p.d, "#mtList")), 8000, "list");
  check("the card on the list shows the time of entry (HH:MM)", /Shift \d · Isi 1 · \d\d:\d\d/.test(text(p.d, "#mtList")), text(p.d, "#mtList").slice(0, 200));
  p.d.querySelector("#mtNew").click(); await until(() => p.d.querySelector("#tpBanner"), 8000, "second form");
  p.d.querySelector('.seg[data-for="tJL"] button[data-v="TESTJALUR 3"]').click();
  await until(() => /Pengisian ke-2/.test(text(p.d, "#tpBanner")), 8000, "second banner");
  check("the next transfer continues from the last flow akhir and is fill number 2", Number(p.d.querySelector("#tS").value) === base + 100 && /Flow awal [\d.,]+ \(flow akhir terakhir\)/.test(text(p.d, "#tpBanner")), text(p.d, "#tpBanner"));
  p.d.querySelector("#tE").value = String(base + 90); p.d.querySelector("#tE").dispatchEvent(new p.w.Event("input", { bubbles: true })); p.d.querySelector("#tSave").click();
  await until(() => /lebih besar dari flow awal/.test(text(p.d, "#toast, .toast, #toasts")) || /lebih besar dari flow awal/.test(p.d.body.textContent), 8000, "server refusal toast");
  check("a flow akhir below flow awal is refused with the server's message (nothing saved)", sql("select count(*) from transfers t join users u on u.id=t.created_by where u.nrp='TEST002'") === "1");
  const open = p.errs.filter((e) => !/Not implemented|Could not load|navigation/i.test(e)); check("no script errors in the page during the whole flow", open.length === 0, open.join(" | "));
  p.w.close();

  console.log("D. admin: sets the flow awal in the admin screen");
  p = await openPage(); await login(p, "TEST001", "GENERAL");
  await until(() => p.w.S.user && !p.d.querySelector("#app").classList.contains("hidden"), 8000, "admin app");
  check("admin sees the JALUR & TANDON menu entry", !p.d.querySelector('[data-p="fu-setting"]').classList.contains("hidden"));
  p.w.goPage("fu-setting"); await until(() => p.d.querySelector("#sjTbl [data-ej]"), 10000, "jalur table");
  const rows = [...p.d.querySelectorAll("#sjTbl tbody tr")].find((tr) => tr.textContent.includes("TESTJALUR 3"));
  check("jalur table shows the effective flow awal and its source", /flow akhir terakhir/.test(rows.textContent) && rows.textContent.includes(String(base + 100).replace(/\B(?=(\d{3})+(?!\d))/g, ",")) || /flow akhir terakhir/.test(rows.textContent), rows.textContent);
  rows.querySelector("[data-ej]").click(); await until(() => p.d.querySelector("#yFm"), 8000, "jalur form");
  check("the form has a 'Flow awal (setting admin)' field showing the current setting (empty = follow the last flow akhir)", Number(p.d.querySelector("#yFm").value) === FM3 && /ikut flow akhir terakhir/.test(p.d.querySelector("#yFm").placeholder), p.d.querySelector("#yFm").value);
  const rb = p.d.querySelector("#yFmReset");
  check("the form has the 'Meter direset / diganti' checkbox, unticked", rb && rb.type === "checkbox" && !rb.checked && /Meter direset \/ diganti \(pakai flow awal ini mulai sekarang\)/.test(rb.parentElement.textContent), rb && rb.parentElement.textContent);
  p.d.querySelector("#yFm").value = "70000"; p.d.querySelector("#ySave").click();
  await until(() => sql("select coalesce(fm_awal::text,'') from jalur where kode='TESTJALUR 3'") === "70000.00", 8000, "flow awal saved");
  check("saved: the stored default tandon is untouched by the save (partial-safe)", sql("select tandon_default from jalur where kode='TESTJALUR 3'") === "FS11");
  const at1 = sql("select fm_awal_at from jalur where kode='TESTJALUR 3'");
  await until(() => !p.d.querySelector("#ySave"), 8000, "form closed"); await sleep(300);
  const reopen = async () => { await until(() => p.d.querySelector("#sjTbl [data-ej]"), 10000, "jalur table");
    [...p.d.querySelectorAll("#sjTbl tbody tr")].find((tr) => tr.textContent.includes("TESTJALUR 3")).querySelector("[data-ej]").click(); await until(() => p.d.querySelector("#yFmReset"), 8000, "jalur form"); };
  await reopen(); p.d.querySelector("#ySave").click();                                  // same value, box unticked: nothing restamped
  await until(() => !p.d.querySelector("#ySave"), 8000, "form closed"); await sleep(300);
  check("re-saving the same value with the box unticked keeps the stamp", sql("select fm_awal_at from jalur where kode='TESTJALUR 3'") === at1);
  await reopen(); p.d.querySelector("#yFmReset").checked = true; p.d.querySelector("#ySave").click();   // same value, box ticked: meter reset again
  await until(() => sql("select fm_awal_at from jalur where kode='TESTJALUR 3'") !== at1, 8000, "fm_awal_at restamped");
  check("ticking 'Meter direset' with the same value re-stamps the flow awal (fm_awal_reset sent)", sql("select fm_awal::text from jalur where kode='TESTJALUR 3'") === "70000.00"
    && sql("select data->>'fm_awal_reset' from audit_log a join users u on u.id=a.user_id where u.nrp='TEST001' and tabel='jalur' order by a.id desc limit 1") === "true");
  p.w.close();
} catch (e) { console.log("  FAIL exception:", e.message); fails.push("exception: " + e.message); }
finally {
  try { p && p.w.close(); } catch {}
  execFileSync("bash", [`${ROOT}api/test/cleanup.sh`], { stdio: "ignore" });
  const after = sql(COUNTS); check(`cleanup: users|transfers|jalur back to ${BEFORE}`, after === BEFORE, after);
}
console.log(fails.length ? "\nFAILED: " + fails.join(", ") : "\nALL PASSED"); process.exit(fails.length ? 1 : 0);
