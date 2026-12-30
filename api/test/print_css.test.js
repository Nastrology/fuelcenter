// Print must show every column and row that the screen folds away (phase 3 review M1).
// The report tables hide secondary columns (.opt, until "Kolom lengkap"), idle rows (tr.zr inside .mv-c, until
// "Tampilkan …") and squeeze idle grouped columns (.optc). A media query adds no specificity, so a print rule only
// wins when its selector is at least as specific as the screen rule (and comes later when equal).
// This test parses the stylesheets and checks, for every rule that hides .opt / .optc / .zr and can apply in print:
//  - a display:none rule has an @media print rule on the same selector (optionally prefixed by html/body/:root) with
//    higher specificity, or equal specificity and later in the cascade, that sets display to something visible;
//  - any other kind of hiding (zero width, zero font size, …) is scoped to @media screen, because a print override
//    could not give the cells back their normal padding and borders.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const CSS_FILES = ["main.css", "theme.css"];          // the order index.html loads them in
const TARGETS = ["opt", "optc", "zr"];

/** Parse a stylesheet into flat rules: { sel, decls, media: [conditions], order }. */
function parse(src, fileIdx) {
  src = src.replace(/\/\*[\s\S]*?\*\//g, "");
  const rules = [], stack = [];
  let buf = "", order = 0;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (ch === "{") {
      const head = buf.trim(); buf = "";
      if (head.startsWith("@media")) stack.push({ kind: "media", cond: head.slice(6).trim() });
      else if (head.startsWith("@")) stack.push({ kind: "at", cond: head });
      else stack.push({ kind: "rule", sel: head });
    } else if (ch === "}") {
      const top = stack.pop();
      if (top && top.kind === "rule" && !stack.some((s) => s.kind === "at")) {
        const media = stack.filter((s) => s.kind === "media").map((s) => s.cond);
        top.sel.split(/,(?![^(]*\))/).map((s) => s.trim().replace(/\s+/g, " ")).filter(Boolean)
          .forEach((sel) => rules.push({ sel, decls: buf, media, order: [fileIdx, order] }));
        order++;
      }
      buf = "";
    } else buf += ch;
  }
  return rules;
}

/** Can a media condition list (all nested conditions must hold) ever apply when printing? */
function appliesInPrint(media) {
  return media.every((c) => c.toLowerCase().split(",").some((part) => {
    part = part.trim();
    if (/^not\b/.test(part)) return !/\bprint\b/.test(part);
    if (/\bscreen\b|\bspeech\b/.test(part)) return false;
    return true;                                   // print, all, or feature queries only
  }));
}
const isPrintOnly = (media) => media.some((c) => c.toLowerCase().split(",").every((p) => /^(only )?print\b/.test(p.trim())));

/** Specificity [a,b,c] of one complex selector. */
function spec(sel) {
  const r = [0, 0, 0];
  const add = (x) => { r[0] += x[0]; r[1] += x[1]; r[2] += x[2]; };
  let s = sel.replace(/::?(before|after|first-line|first-letter|marker|placeholder|selection|backdrop|-webkit-[\w-]+)\b/g, (m) => { r[2]++; return ""; });
  s = s.replace(/:(not|is|has)\(((?:[^()]|\([^()]*\))*)\)/g, (m, fn, arg) => {
    const best = arg.split(/,(?![^(]*\))/).map((a) => spec(a.trim())).sort(cmp).pop(); add(best); return "";
  });
  s = s.replace(/:where\(((?:[^()]|\([^()]*\))*)\)/g, "");
  s = s.replace(/\[[^\]]*\]/g, () => { r[1]++; return ""; });
  s = s.replace(/#[\w-]+/g, () => { r[0]++; return ""; });
  s = s.replace(/\.[\w-]+/g, () => { r[1]++; return ""; });
  s = s.replace(/:[\w-]+(\([^)]*\))?/g, () => { r[1]++; return ""; });
  (s.match(/(^|[\s>+~])([a-zA-Z][\w-]*)/g) || []).forEach(() => r[2]++);
  return r;
}
function cmp(a, b) { return a[0] - b[0] || a[1] - b[1] || a[2] - b[2]; }

const lastCompound = (sel) => sel.split(/\s*[\s>+~]\s*(?![^(]*\))/).pop();
const hitsTarget = (sel) => TARGETS.find((t) => new RegExp("\\." + t + "(?![\\w-])").test(lastCompound(sel)));
const decl = (decls, prop) => { const m = decls.match(new RegExp("(?:^|;)\\s*" + prop + "\\s*:\\s*([^;]+)", "i")); return m ? m[1].trim() : null; };
const hidesByDisplay = (d) => /^none\b/i.test(decl(d, "display") || "");
const hidesOtherwise = (d) => ["width", "max-width", "font-size", "line-height"].some((p) => /^0(px)?\b/.test(decl(d, p) || "")) ||
  /^(hidden|collapse)\b/.test(decl(d, "visibility") || "");

const all = CSS_FILES.flatMap((f, i) => parse(fs.readFileSync(path.join(here, "..", "public", "css", f), "utf8"), i));
const hiding = all.filter((r) => !isPrintOnly(r.media) && hitsTarget(r.sel) && (hidesByDisplay(r.decls) || hidesOtherwise(r.decls)));
const printRules = all.filter((r) => isPrintOnly(r.media));

test("the parser finds the screen rules that fold report columns and rows", () => {
  const sels = hiding.map((r) => r.sel);
  for (const want of [".tc:not(.tc-full) .opt", ".mv-c:not(.show-zero) tr.zr", ".tc:not(.tc-full) .tbl-wrap table .optc"])
    assert.ok(sels.includes(want), "expected a hiding rule for " + want + " (found: " + sels.join(" | ") + ")");
  assert.deepEqual(spec(".tc:not(.tc-full) .opt"), [0, 3, 0]);
  assert.deepEqual(spec(".mv-c:not(.show-zero) tr.zr"), [0, 3, 1]);
  assert.deepEqual(spec("body .tc:not(.tc-full) .tbl-wrap table .optc"), [0, 4, 2]);
});

test("every rule that hides .opt / .optc / .zr is undone for print", () => {
  const problems = [];
  for (const h of hiding) {
    if (!appliesInPrint(h.media)) continue;           // screen-only: never applies to paper
    if (!hidesByDisplay(h.decls) || hidesOtherwise(h.decls)) {
      problems.push(h.sel + " hides by size/visibility and is not scoped to @media screen"); continue;
    }
    const imp = /!important/.test(decl(h.decls, "display"));
    const win = printRules.find((p) => {
      const m = p.sel.match(/^(?:(?:html|body|:root)\s+)?(.*)$/);
      if (m[1] !== h.sel) return false;
      const d = decl(p.decls, "display"); if (!d || /^none\b/i.test(d)) return false;
      if (imp && !/!important/.test(d)) return false;
      const c = cmp(spec(p.sel), spec(h.sel));
      return c > 0 || (c === 0 && cmp(p.order, h.order) > 0);
    });
    if (!win) problems.push(h.sel + " (" + spec(h.sel).join(",") + ") has no @media print rule that wins over it");
  }
  assert.deepEqual(problems, []);
});

// The CSS checks above only protect the folds that go through .opt inside .tc and tr.zr inside .mv-c. Round 3 added
// "Kolom lengkap" (tcOpt) on the input, presisi, tp-4, master and fu-unit tables, and hidden empty days on the presisi
// daily page. This checks in main.js that every fold still goes through those classes, so the print rules cover it.
const MAIN = fs.readFileSync(path.join(here, "..", "public", "js", "main.js"), "utf8");
const fnAt = (i) => { const a = MAIN.lastIndexOf("\nfunction ", i), b = MAIN.indexOf("\nfunction ", i); return MAIN.slice(a, b < 0 ? MAIN.length : b); };

test("tcOpt marks folded cells with the class .opt only", () => {
  const body = fnAt(MAIN.indexOf("function tcOpt("));
  assert.match(body, /classList\.add\('opt'\)/);
  assert.doesNotMatch(body, /style\.|\.hidden|setAttribute\('hidden'|'zr'|optc/, "tcOpt must not hide cells any other way");
});

test("every tcOpt table sits in a .tc card, so print shows its folded columns", () => {
  const calls = [...MAIN.matchAll(/tcOpt\(([^,]+),\[/g)].map((m) => m[1].trim());
  assert.ok(calls.length >= 11, "expected the round 3 tcOpt calls, found " + calls.length);
  for (const t of calls) {
    if (/querySelector\('\.tc table'\)/.test(t)) continue;
    // the transfer list folds every table inside #tfTbl through a forEach loop variable
    if (t === "t") assert.match(MAIN, /\$\('#tfTbl'\)\.querySelectorAll\('table'\)\.forEach\(function\(t\)\{ tcOpt\(t,\[/,
      "tcOpt(t, …) must be the #tfTbl table loop");
    const id = t === "t" ? "tfTbl" : (t.match(/^\$\('#([\w-]+) table'\)$/) || [])[1];
    assert.ok(id, "unexpected tcOpt target " + t);
    const line = MAIN.split("\n").find((l) => l.includes('id="' + id + '"'));
    assert.ok(line && /class="card tc'\+tcCls\(/.test(line.slice(0, line.indexOf('id="' + id + '"'))), "#" + id + " is not inside a .tc card");
  }
});

test("every row marked .zr is rendered inside an .mv-c card", () => {
  const hits = [...MAIN.matchAll(/\?' zr'|class="zr"/g)];
  assert.ok(hits.length >= 5, "expected the .zr row emitters, found " + hits.length);
  // repRows only builds rows and hands nZr back; repTable adds .mv-c to the card when x.nZr is set
  for (const h of hits) {
    const body = fnAt(h.index);
    assert.ok(/mv-c/.test(body) || (/nZr/.test(body) && /\.nZr\?' mv-c'/.test(MAIN)), "a .zr row near offset " + h.index + " has no .mv-c card");
  }
});
