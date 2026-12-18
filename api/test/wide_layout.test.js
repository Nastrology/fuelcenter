// Wide screens: the page fills the monitor up to a deliberate 1680px cap on very wide screens
// (last max-width rule on main and the page tabs), so ultrawide does not stretch forms/tabs.
// and narrow cards must not break short labels. Text checks on the stylesheets, in load order.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const css = ["main.css", "theme.css"]
  .map(f => fs.readFileSync(path.join(here, "../public/css", f), "utf8"))
  .join("\n")
  .replace(/\/\*[\s\S]*?\*\//g, "");

/** every max-width value set on a selector list that names `sel`, in cascade order */
function maxWidths(sel) {
  const out = [];
  const re = /([^{}]+)\{([^{}]*)\}/g;
  let m;
  while ((m = re.exec(css))) {
    if (!m[1].split(",").map(s => s.trim()).includes(sel)) continue;
    const d = /(?:^|;)\s*max-width\s*:\s*([^;!}]+)/.exec(m[2]);
    if (d) out.push(d[1].trim());
  }
  return out;
}

test("main width cap after the last rule is the deliberate 1680px", () => {
  const v = maxWidths("main");
  assert.ok(v.length > 0);
  assert.equal(v[v.length - 1], "1680px", "last max-width on main: " + v.join(" → "));
});

test("page tabs width cap after the last rule is the deliberate 1680px", () => {
  const v = maxWidths(".ptabs");
  assert.ok(v.length > 0);
  assert.equal(v[v.length - 1], "1680px", "last max-width on .ptabs: " + v.join(" → "));
});

test("card headers wrap their tools instead of squeezing the title", () => {
  assert.match(css, /@media screen\{[^]*?\.card h3\{flex-wrap:wrap/);
});

test("narrow gauge cards stack value under label", () => {
  assert.match(css, /\.gauge\{container-type:inline-size\}/);
  assert.match(css, /@container \(max-width:260px\)\{\s*\.gauge dl\{grid-template-columns:auto/);
});

test("fields shrink to their grid column and inputs fill it", () => {
  assert.match(css, /\.field\{min-width:0\}/);
  assert.match(css, /\.field>:is\(input,select,textarea\)\{width:100%;min-width:0\}/);
});

test("dialogs fit the window and grow with tables and form grids on desktop", () => {
  const block = css; // dialog rules live in an earlier 901px block; later layout blocks reuse the query
  assert.match(block, /\.modal\{max-height:calc\(100vh - 48px\)/);
  assert.match(block, /\.modal \.mb\{flex:1 1 auto;min-height:0;overflow:auto\}/);
  assert.match(block, /\.modal:not\(\.m-sm,\.m-lg\):is\(:has\(\.grid4\),:has\(\.grid5\),:has\(\.tf-g4\)\)\{width:min\(880px/);
  assert.match(block, /\.modal:not\(\.m-sm\):is\(:has\(table\)/);
});
