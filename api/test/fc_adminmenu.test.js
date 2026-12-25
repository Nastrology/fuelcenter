// Tests of public/fc-adminmenu.js (dashboard admin card + users screen helpers) and of the patches wiring it into the page.
import test from "node:test";
import { pageSource } from "./page_source.js";
import assert from "node:assert/strict";
import fs from "node:fs";
const src = fs.readFileSync(new URL("../public/fc-adminmenu.js", import.meta.url), "utf8");
const page = pageSource();
const esc = (v) => String(v == null ? "" : v).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const kpi = (l, v, s, cls) => `<div class="kpi ${cls || ""}"><b>${esc(v)}</b>${esc(l)}${esc(s)}</div>`;
const m = new Function("esc", "kpi", `${src}; return { dashAdminTiles, dashAdminShortcuts, settingUserRows, userFilter, terimaCell };`)(esc, kpi);

const OV = { jalurNoTandon: ["Jalur 2"], tandonNoTera: [], users: { total: 119, locked: 2, initial_pw: 5, inactive: 1 }, app: { errors7: 0, last: "2026-11-15 08:00", devices: 3, unknownNrp: 0 } };
test("dashAdminTiles flags problems as bad and clean items as ok", () => {
  const h = m.dashAdminTiles(OV);
  assert.match(h, /kpi bad"><b>1<\/b>Jalur tanpa tandon/);
  assert.match(h, /kpi ok"><b>0<\/b>Tandon tanpa tabel tera/);
  assert.match(h, /kpi bad"><b>2<\/b>Akun terkunci/);
  assert.doesNotMatch(h, /belum terdaftar/);
  assert.match(m.dashAdminTiles({ ...OV, app: { ...OV.app, unknownNrp: 4 } }), /Transfer dari NRP belum terdaftar/);
  assert.doesNotThrow(() => m.dashAdminTiles({}));
});
test("dashAdminTiles escapes storage codes / server text even though the page's kpi() does not", () => {
  const rawKpi = (l, v, s, cls) => `<div class="kpi ${cls || ""}"><b>${v}</b>${l}${s}</div>`;   // like the real page
  const mm = new Function("esc", "kpi", `${src}; return { dashAdminTiles };`)(esc, rawKpi);
  const h = mm.dashAdminTiles({ ...OV, tandonNoTera: ['<img src=x onerror=alert(1)>'], app: { ...OV.app, last: '"><script>x</script>' } });
  assert.doesNotMatch(h, /<img|<script/);
  assert.match(h, /&lt;img src=x onerror=alert\(1\)&gt;/);
});
test("dashAdminShortcuts respects the mode filter", () => {
  assert.equal((m.dashAdminShortcuts().match(/data-go=/g) || []).length, 7);
  assert.doesNotMatch(m.dashAdminShortcuts((p) => p !== "upload"), /UPLOAD DATA/);
});
const U = [{ nrp: "81230001", nama: "Budi <b>", jabatan: "Admin", role: "ADMIN", mode: "GENERAL", aktif: true, locked: false, initial_pw: false, last_login: "x" },
  { nrp: "81230002", nama: "Sari", jabatan: "Fuelman", role: "FUELMAN", mode: "TRANSFER", aktif: false, locked: true, initial_pw: true }];
test("settingUserRows escapes, hides self-deactivate, shows unlock only when locked", () => {
  const h = m.settingUserRows(U, "81230001");
  assert.match(h, /Budi &lt;b&gt;/);
  assert.equal((h.match(/data-ac=/g) || []).length, 1);
  assert.equal((h.match(/data-del=/g) || []).length, 1);   // Hapus shown for others, never for own account
  assert.equal((h.match(/data-ul=/g) || []).length, 1);
  assert.match(h, /class="off"/);
});
test("userFilter by text and status", () => {
  assert.equal(m.userFilter(U, "sari", "all").length, 1);
  assert.equal(m.userFilter(U, "", "locked")[0].nrp, "81230002");
  assert.equal(m.userFilter(U, "", "initial").length, 0);      // initial-password filter ignores inactive accounts
  assert.equal(m.userFilter(U, "", "inactive").length, 1);
});
test("penerimaan column: tick box only for FUELMAN, 'selalu' for ADMIN/SCM/GL, filter 'terima'", () => {
  const L = [...U, { nrp: "81230003", nama: "Joko", role: "FUELMAN", aktif: true, boleh_terima: true }, { nrp: "81230004", nama: "Vi", role: "VIEWER", aktif: true }];
  const h = m.settingUserRows(L, "81230001");
  assert.equal((h.match(/data-tr=/g) || []).length, 2);                  // the two fuelmen
  assert.match(h, /data-tr="2" checked>Ya/);
  assert.match(h, /data-tr="1">Tidak/);
  assert.match(m.terimaCell(L[0], 0), /selalu/);
  assert.doesNotMatch(m.terimaCell(L[3], 3), /checkbox/);
  assert.deepEqual(m.userFilter(L, "", "terima").map((u) => u.nrp), ["81230003"]);
});
test("build wires menu into page", () => {
  assert.match(page, /<script src="\/fc-adminmenu\.js(\?v=[^"]*)?"><\/script>/);
  assert.match(page, /data-p="fu-users"/);
  assert.match(page, /'fu-users':pgUsers/);
  // dashboard starts at POSISI STOCK: no MENU ADMIN card and no quick buttons on top
  assert.doesNotMatch(page, /id="dsAdmin"/);
  assert.doesNotMatch(page, /'<div class="qk">'\+\[\['fu-recv'/);
});

test("Tambah Pengguna opens add form with editable NRP, Edit keeps NRP locked", () => {
  assert.doesNotMatch(src, /\$\('#usAdd'\)\.onclick = userForm;/);   // click event must not become the user arg
  assert.match(src, /\$\('#usAdd'\)\.onclick = function \(\) \{ userForm\(\); \};/);
  assert.match(src, /var ed = !!\(u && u\.nrp\);/);                    // only a real user (with NRP) is edit mode
  assert.match(src, /if \(ed\) \{ \$\('#uNrp'\)\.disabled = true; \}/);   // NRP locked on edit only
});
