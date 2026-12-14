import test from "node:test";
import assert from "node:assert/strict";
import { dashCfg, dashCfgForSave } from "../src/presisi.js";

const fakeQ = (setting) => ({
  query: async (sql) => sql.includes("FROM storages")
    ? { rows: [{ kode: "FS11" }, { kode: "FS12" }] }
    : { rows: setting === null ? [] : [{ value: setting }] },
});

test("dashCfg: built-in defaults are not official", async () => {
  const c = await dashCfg(fakeQ(null));
  assert.equal(c.pakai, 680000);
  assert.equal(c.validity.pakaiResmi, false);
  assert.equal(c.validity.kapasitasResmi, false);
  assert.deepEqual(c.validity.capResmi, { FS11: false, FS12: false });
});

test("dashCfg: persisted defaults without provenance stay unofficial", async () => {
  const c = await dashCfg(fakeQ({ pakai: 680000, cap: { FS11: 545000, FS12: 545000 } }));
  assert.equal(c.validity.pakaiResmi, false);
  assert.equal(c.validity.kapasitasResmi, false);
});

test("dashCfg: admin-saved provenance (or non-default stored values) is official", async () => {
  const marked = await dashCfg(fakeQ({ pakai: 680000, cap: { FS11: 545000, FS12: 545000 },
    meta: { pakaiResmi: true, capResmi: { FS11: true, FS12: true } } }));
  assert.equal(marked.validity.pakaiResmi, true);
  assert.equal(marked.validity.kapasitasResmi, true);
  const stored = await dashCfg(fakeQ({ pakai: 600000, cap: { FS11: 500000, FS12: 510000 } }));
  assert.equal(stored.validity.pakaiResmi, true);
  assert.equal(stored.validity.kapasitasResmi, true);
  assert.equal("validity" in dashCfgForSave(marked), false);
  assert.equal(dashCfgForSave(marked).meta.pakaiResmi, true);
});
