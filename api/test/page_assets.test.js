// Split page: shell index.html + css/ js/ img/ (rebase of PR #3 onto current code).
// Checks the shell stays a shell, every referenced asset exists, the reassembled
// page (page_source.js) still carries the required features, and the asset route
// only serves plain one-level names with the page's CSP/cache headers.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { pageSource, shellSource } from "./page_source.js";
import { pageAssetFile, pageAssetHandler } from "../src/page_assets.js";

const PUBLIC = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "public");
const shell = shellSource();

test("shell is small, externalises css/js/img, inlines nothing big", () => {
  assert.ok(Buffer.byteLength(shell) < 20000, `shell ${Buffer.byteLength(shell)} bytes`);
  assert.equal(shell.includes("<style"), false);
  assert.equal(shell.includes("data:image"), false);
  for (const ref of ["/css/main.css", "/css/theme.css", "/js/theme.js", "/js/main.js",
                     "/img/login.jpg", "/img/logo.png"])
    assert.ok(shell.includes(ref), ref);
  // load order kept: main css, then theme css, then theme js (head); main js last
  const at = (r) => shell.indexOf(r);
  assert.ok(at("/css/main.css") < at("/css/theme.css") && at("/css/theme.css") < at("/js/theme.js"));
  assert.ok(at("/js/theme.js") < at("</head>") && at("/js/main.js") > at("</head>"));
});

test("every /css /js /img reference in shell + main.js exists on disk", () => {
  const refs = new Set([...(shell + fs.readFileSync(path.join(PUBLIC, "js/main.js"), "utf8"))
    .matchAll(/\/(css|js|img)\/([A-Za-z0-9._-]+)/g)].map((m) => `${m[1]}/${m[2]}`));
  assert.ok(refs.size >= 8, [...refs].join(","));
  for (const r of refs) assert.ok(fs.existsSync(path.join(PUBLIC, r)), r);
  assert.equal(fs.existsSync(path.join(PUBLIC, "fc-theme.css")), false);
  assert.equal(fs.existsSync(path.join(PUBLIC, "fc-theme.js")), false);
});

test("reassembled page keeps the required features", () => {
  const page = pageSource();
  const need = {
    "Dashboard Tangki": "DASHBOARD TANGKI",
    "Dashboard Penerimaan": "DASHBOARD PENERIMAAN",
    "ALL CAPS sidebar": "text-transform:uppercase",
    "Ctrl+K search": "(e.ctrlKey||e.metaKey)&&String(e.key).toLowerCase()==='k'",
    "RECEIVING tangki-only": "function tgModePages()",
    "Non-PO": "NON-PO",
    "transfer upload replace": "Kunci sama = di-update, data lain tetap",
  };
  for (const [label, marker] of Object.entries(need))
    assert.ok(page.includes(marker), `${label}: ${marker}`);
});

test("asset route: plain one-level names only, traversal/encoded/wrong ext 404", () => {
  for (const [dir, file] of [["css", "main.css"], ["css", "theme.css"],
                             ["js", "main.js"], ["js", "theme.js"], ["img", "logo.png"]])
    assert.equal(pageAssetFile(PUBLIC, dir, file), path.join(PUBLIC, dir, file));
  for (const [dir, file] of [["css", ".."], ["css", "../index.html"], ["css", "..\\index.html"],
                             ["css", "a/main.css"], ["img", "../css/main.css"],
                             ["css", "main.js"], ["js", "main.css"], ["img", "main.js"],
                             ["css", ".hidden.css"], ["css", "main..css"], ["css", "main.css "],
                             ["vendor", "x.js"], ["css", ""], ["css", undefined]])
    assert.equal(pageAssetFile(PUBLIC, dir, file), null, `${dir}/${file}`);
});

test("asset handler sends file with page CSP + no-cache, 404 otherwise", () => {
  const headers = { "Content-Security-Policy": "default-src 'self'", "Cache-Control": "no-cache" };
  const run = (dir, file) => {
    const out = {};
    const res = { headersSent: false,
      set: (h) => { out.headers = h; },
      status: (c) => { out.status = c; return res; },
      end: () => { out.ended = true; },
      sendFile: (f, cb) => { out.file = f; out.cb = cb; } };
    pageAssetHandler(PUBLIC, headers)(dir)({ params: { file } }, res);
    return out;
  };
  const ok = run("css", "theme.css");
  assert.equal(ok.file, path.join(PUBLIC, "css", "theme.css"));
  assert.deepEqual(ok.headers, headers);
  for (const bad of ["../index.html", "..%2findex.html", "%2e%2e", "x.js"]) {
    const r = run("css", bad);
    assert.equal(r.status, 404, bad); assert.equal(r.file, undefined, bad);
  }
});

test("transfer Input oleh stays the first inputter after an edit", () => {
  const main = fs.readFileSync(path.join(PUBLIC, "js/main.js"), "utf8");
  const detail = main.slice(main.indexOf("function trfDetail"), main.indexOf("/* ================== NON-PO"));
  assert.ok(detail.includes("['Input oleh',esc(r.CREATED_BY||r.UPDATED_BY||'-')]"), "detail shows creator first");
  assert.ok(detail.includes("kv.push(['Diedit oleh',esc(r.UPDATED_BY)])"), "editor shown separately");
  assert.equal(detail.includes("r.UPDATED_BY||r.CREATED_BY"), false, "editor never wins Input oleh");
  assert.ok(main.includes("esc(r.CREATED_BY||r.UPDATED_BY||'')+'</td>'+tvCell"), "list shows creator first");
});
