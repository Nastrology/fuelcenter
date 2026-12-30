import { test } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import jwt from "jsonwebtoken";
import { createSheetsSource, sheetsCfg, sheetsEnabled, parseA1 } from "../src/manpower_sheets.js";

// Kunci dan ID palsu, hanya untuk tes (tidak ada hubungan dengan akun asli)
const { publicKey, privateKey } = crypto.generateKeyPairSync("rsa", {
  modulusLength: 2048,
  publicKeyEncoding: { type: "spki", format: "pem" },
  privateKeyEncoding: { type: "pkcs8", format: "pem" },
});
const EMAIL = "tes-sa@example.iam.gserviceaccount.com";
const KEYFILE = JSON.stringify({ client_email: EMAIL, private_key: privateKey });
const SHEET_ID = "TESTSHEETIDTESTSHEETID123";
const SCOPE = "https://www.googleapis.com/auth/spreadsheets.readonly";
const ENV = { MANPOWER_SHEET_ID: SHEET_ID, MANPOWER_SA_KEY_FILE: "/dev/null-tes" };
const readFile = () => KEYFILE;
const BASE_TITLES = ["SHOW AWAL SHIFT", "SHOW PIKET", "CLEANLINESS", "SETTINGAN HD SHIFT 1",
  "LIST PC2000 SHIFT 1&2", "REFUELING HD SHIFT 2 FX", "REFUELING E2000 SHIFT 2",
  "REFUELING E2000 SHIFT 1", "NO HP KARYAWAN", "AKUN"];
const CONFIG_VALUES = [
  ["NAMA MENU", "NAMA SHEET", "RANGE", "JENIS"],
  ["Awal", "SHOW AWAL SHIFT", "C2:T30", ""],
  ["Ops", "CLEANLINESS", "A13:I26, A30:I40", ""],
];

function gridFor(rangeWithSheet) {
  const range = rangeWithSheet.split("!")[1];
  const { R, C } = parseA1(range);
  const rowData = [];
  for (let i = 0; i < R; i++) rowData.push({ values: Array.from({ length: C }, () => ({})) });
  if (range === "C2:T30") {
    rowData[0].values[0] = { formattedValue: "Budi Santoso", effectiveFormat: {
      backgroundColor: { red: 1 }, horizontalAlignment: "CENTER",
      textFormat: { bold: true, foregroundColor: { red: 1, green: 1, blue: 1 }, fontSize: 11 } } };
    rowData[1].values[1] = { formattedValue: "0812-3456-7890" };
  }
  return { startRow: 1, startColumn: 2, columnMetadata: [{ pixelSize: 150 }], rowData };
}

function makeFetch(calls, { config = false, tokenStatus = 200 } = {}) {
  return async (url, init = {}) => {
    calls.push({ url: String(url), init });
    const u = new URL(String(url));
    const json = (body, ok = true, status = 200) => ({ ok, status, json: async () => body });
    if (u.origin === "https://oauth2.googleapis.com") {
      return tokenStatus === 200 ? json({ access_token: "tok-1", expires_in: 3600 }) : json({}, false, tokenStatus);
    }
    if (u.pathname === `/v4/spreadsheets/${SHEET_ID}`) {
      if (u.searchParams.has("ranges")) {
        const data = u.searchParams.getAll("ranges").map(gridFor);
        return json({ sheets: [{ merges: [{ startRowIndex: 2, endRowIndex: 4, startColumnIndex: 3, endColumnIndex: 5 }], data }] });
      }
      const titles = config ? [...BASE_TITLES, "CONFIG DASHBOARD"] : BASE_TITLES;
      return json({ sheets: titles.map((t) => ({ properties: { title: t } })) });
    }
    if (u.pathname.startsWith(`/v4/spreadsheets/${SHEET_ID}/values/`)) {
      const name = decodeURIComponent(u.pathname.split("/values/")[1]);
      if (name === "'CONFIG DASHBOARD'") return json({ values: CONFIG_VALUES });
      if (name === "'NO HP KARYAWAN'") {
        return json({ values: [["NAMA", "POSISI", "NO HP"], ["Budi Santoso", "Fuelman", "0812-3456-7890"], ["Siti", "Driver", "08129999999"]] });
      }
      return json({ values: [] });
    }
    return json({}, false, 404);
  };
}

test("aktif hanya jika ID dan file kunci ada", () => {
  assert.equal(sheetsEnabled(sheetsCfg({})), false);
  assert.equal(sheetsEnabled(sheetsCfg({ MANPOWER_SHEET_ID: SHEET_ID })), false);
  assert.equal(sheetsEnabled(sheetsCfg(ENV)), true);
});

test("token memakai JWT RS256 dengan scope baca saja, dan semua panggilan data adalah GET", async () => {
  const calls = [];
  const src = createSheetsSource({ env: ENV, fetchFn: makeFetch(calls), readFile });
  await src.views();
  const tokenCall = calls.find((c) => c.url.startsWith("https://oauth2.googleapis.com/token"));
  const assertion = new URLSearchParams(tokenCall.init.body).get("assertion");
  const payload = jwt.verify(assertion, publicKey, { algorithms: ["RS256"], audience: "https://oauth2.googleapis.com/token" });
  assert.equal(payload.iss, EMAIL);
  assert.equal(payload.scope, SCOPE);
  for (const c of calls.filter((x) => !x.url.startsWith("https://oauth2.googleapis.com"))) {
    assert.equal(c.init.headers.Authorization, "Bearer tok-1");
    assert.equal(c.init.method ?? "GET", "GET");
  }
});

test("daftar menu: 9 menu default, hanya sheet yang diizinkan", async () => {
  const src = createSheetsSource({ env: ENV, fetchFn: makeFetch([]), readFile });
  const list = await src.views();
  assert.equal(list.length, 9);
  assert.ok(list.some((v) => v.key === "awal" && v.title === "Show Awal Shift"));
});

test("menu dengan sheet yang hilang diberi pesan, bukan error", async () => {
  const src = createSheetsSource({ env: ENV, fetchFn: makeFetch([]), readFile });
  const v = await src.view("abnormal");
  assert.match(v.blocks[0].error, /tidak ditemukan/);
});

test("isi menu: nilai, warna, tebal, rata tengah, merge, dan nomor HP disamarkan", async () => {
  const src = createSheetsSource({ env: ENV, fetchFn: makeFetch([]), readFile });
  const v = await src.view("awal");
  const b = v.blocks[0];
  assert.equal(b.v[0][0], "Budi Santoso");
  assert.equal(b.bg[0][0], "#ff0000", "warna latar");
  assert.equal(b.fc[0][0], "#ffffff");
  assert.equal(b.fw[0][0], "bold");
  assert.equal(b.al[0][0], "center");
  assert.equal(b.fs[0][0], 11);
  assert.equal(b.widths[0], 150);
  assert.deepEqual(b.merges, [[1, 1, 2, 2]]);
  assert.equal(b.v[1][1], "•••", "nomor HP harus disamarkan");
});

test("pencarian kontak: nama cocok, nama pendek ditolak", async () => {
  const src = createSheetsSource({ env: ENV, fetchFn: makeFetch([]), readFile });
  assert.deepEqual(await src.contact("budi santoso"), [{ n: "Budi Santoso", p: "Fuelman", hp: "0812-3456-7890" }]);
  assert.deepEqual(await src.contact("ab"), []);
});

test("CONFIG DASHBOARD dibaca dan range bisa dipisah koma", async () => {
  const src = createSheetsSource({ env: ENV, fetchFn: makeFetch([], { config: true }), readFile });
  const list = await src.views();
  assert.deepEqual(list.map((v) => v.key), ["awal", "ops"]);
  const ops = await src.view("ops");
  assert.equal(ops.blocks.length, 2);
});

test("gagal login Google tidak membocorkan kunci", async () => {
  const src = createSheetsSource({ env: ENV, fetchFn: makeFetch([], { tokenStatus: 401 }), readFile });
  await assert.rejects(() => src.views(), (e) => {
    assert.equal(e.message, "Auth Google gagal.");
    assert.ok(!e.message.includes("PRIVATE KEY"));
    return true;
  });
});

test("parseA1 membaca range dengan benar", () => {
  assert.deepEqual(parseA1("C2:T30"), { r0: 1, c0: 2, R: 29, C: 18 });
});
