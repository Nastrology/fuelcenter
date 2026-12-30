// Tambah Massal pengguna: pembaca daftar + endpoint (pool tiruan).
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import bcrypt from "bcryptjs";
import { settingRouter } from "../src/setting.js";
const src = fs.readFileSync(new URL("../public/fc-adminmenu.js", import.meta.url), "utf8");
const parse = new Function(`${src}; return userBulkParse;`)();

test("userBulkParse membaca berbagai bentuk baris", () => {
  const r = parse("NO\tNRP\tNAMA\n1. 10000001 - Satu Contoh\n2\t10000002\tDUA KATA\tDRIVER\n10000003 A. CONTOH\nTES NUR'UDIN 10000004\n\n10000001 BUDI");
  assert.deepEqual(r.list, [{ nrp: "10000001", nama: "SATU CONTOH" }, { nrp: "10000002", nama: "DUA KATA DRIVER" }, { nrp: "10000003", nama: "A. CONTOH" }, { nrp: "10000004", nama: "TES NUR'UDIN" }]);
  assert.deepEqual(r.dobel, ["10000001"]); assert.deepEqual(r.rusak, []);
  assert.deepEqual(parse("TANPA NRP\n12345678").rusak, [1, 2]);
});

function siap(punya = []) {
  const users = new Map(punya.map((n) => [n, { lama: true }])), audit = [];
  const query = async (q, p = []) => {
    if (/pg_constraint/.test(q)) return { rows: [{ conname: "c", def: "role OPERATOR" }] };
    if (/^SELECT nrp FROM users/.test(q)) return { rows: p[0].filter((n) => users.has(n)).map((nrp) => ({ nrp })) };
    if (/^INSERT INTO users/.test(q)) { if (users.has(p[0])) return { rows: [] }; users.set(p[0], { nama: p[1], jabatan: p[2], role: p[3], mode: p[4], hash: p[5], q }); return { rows: [{ nrp: p[0] }] }; }
    if (/^INSERT INTO audit_log/.test(q)) audit.push(p);
    return { rows: [] };
  };
  const r = settingRouter({ pool: { query, connect: async () => ({ query, release() {} }) }, auth: () => (_q, _s, n) => n(), wrap: (f) => f });
  const h = r.stack.find((l) => l.route && l.route.path === "/users/create-bulk").route.stack.at(-1).handle;
  const call = async (body) => { let code = 200, out; const res = { status(c) { code = c; return this; }, json(j) { out = j; } }; await h({ body, user: { id: 1, nrp: "1", role: "ADMIN", mode: "GENERAL" } }, res); return { code, out }; };
  return { users, audit, call };
}
const PW = "awal-contoh-1", L = [{ nrp: "11111111", nama: "SATU" }, { nrp: "22222222", nama: "DUA" }];

test("create-bulk membuat akun baru, melewati yang ada, dan tidak membocorkan password", async () => {
  const s = siap(["22222222"]), r = await s.call({ list: L, role: "operator", mode: "TRANSFER", jabatan: "DRIVER FT", password: PW });
  assert.equal(r.code, 200);
  assert.deepEqual(r.out, { dibuat: [L[0]], dilewati: [L[1]] });
  const u = s.users.get("11111111");
  assert.equal(u.role, "OPERATOR"); assert.equal(u.mode, "GENERAL");
  assert.match(u.q, /VALUES \(\$1,\$2,\$3,\$4,\$5,\$6,true,true,false\)/);   // wajib ganti, aktif, tanpa izin penerimaan
  assert.ok(await bcrypt.compare(PW, u.hash));
  assert.deepEqual(s.users.get("22222222"), { lama: true });
  assert.equal(s.audit.length, 1);
  assert.ok(!JSON.stringify([s.audit, r.out]).includes(PW));
});
test("create-bulk menolak role staf, password pendek/sama NRP, dobel, NRP salah, dan daftar kosong", async () => {
  for (const [x, re] of [[{ role: "ADMIN" }, /hanya untuk role/], [{ role: "GL" }, /hanya untuk role/], [{ password: "pendek" }, /minimal 8/], [{ password: "11111111" }, /sama dengan/],
    [{ list: [L[0], L[0]] }, /dobel/], [{ list: [{ nrp: "12a", nama: "X" }] }, /5 sampai 12/], [{ list: [{ nrp: "11111111", nama: " " }] }, /nama kosong/], [{ list: [] }, /kosong/],
    [{ list: Array.from({ length: 101 }, (_, i) => ({ nrp: String(10000000 + i), nama: "X" })) }, /Maksimal 100/]]) {
    const s = siap(), r = await s.call({ list: L, role: "OPERATOR", password: PW, ...x });
    assert.equal(r.code, 400); assert.match(r.out.error, re); assert.equal(s.users.size, 0);
  }
});
