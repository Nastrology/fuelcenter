import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
const main = fs.readFileSync(new URL("../public/js/main.js", import.meta.url), "utf8");
const presisi = fs.readFileSync(new URL("../src/presisi.js", import.meta.url), "utf8");
test("rekap: header/footer, tabel unit ada saja maks 50/lembar", () => {
  assert.match(main, /location\.origin.*ba-header\.jpg/);
  assert.match(main, /gi\+=50/);
  assert.doesNotMatch(main, /pairs=Math\.max\(20/);
  assert.match(presisi, /ba-header/);
  assert.match(presisi, /g \+= 50/);
  assert.doesNotMatch(presisi, /Math\.max\(40/);
});
