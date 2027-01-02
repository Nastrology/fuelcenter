import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
const html = fs.readFileSync(new URL("../public/index.html", import.meta.url), "utf8");
const app = fs.readFileSync(new URL("../public/js/main.js", import.meta.url), "utf8");
const recv = fs.readFileSync(new URL("../src/receiving.js", import.meta.url), "utf8");
const rpc = fs.readFileSync(new URL("../src/rpc.js", import.meta.url), "utf8");

test("notifikasi approval cache 20261230l", () => {
  assert.match(html, /main\.js\?v=20270102ap4/);
});

test("GL dapat notif RKB pilihan admin dan deviasi bongkaran, klik Approval Dokumen", () => {
  assert.match(app, /function fcNotifStart\(\)/);
  assert.match(app, /rkbPending\(r\)&&\(admin\|\|rkbMine\(r\)\)/);
  assert.match(app, /Deviasi bongkaran menunggu approval GL/);
  assert.match(app, /apiRecvApprovalList/);
  assert.match(app, /else goPage\('fu-rkb-approval'\)/);
  assert.match(app, /setInterval\(fcNotifPoll,20000\)/);
});

test("GL approve, notif muncul di web penerimaan tanpa ubah tampilan lain", () => {
  assert.match(app, /S\.mode==='RECEIVING'/);
  assert.match(app, /apiRecvApprovalDone/);
  assert.match(app, /Deviasi penerimaan '.*di-approve/);
  assert.match(app, /goPage\('fu-recv'\)/);
  assert.match(recv, /APPROVAL-PENERIMAAN\/SELESAI/);
  assert.match(recv, /fieldReceiver\(req\.user\)/);
  assert.match(recv, /approval_status IN \('APPROVED','DITOLAK'\)/);
  assert.match(rpc, /apiRecvApprovalDone/);
});

test("satu lonceng: approval + FT belum inspeksi, badge gabungan", () => {
  const kel = fs.readFileSync(new URL("../public/fc-kelengkapan.js", import.meta.url), "utf8");
  assert.match(app, /kelNotifCount\(\)/);
  assert.match(app, /var total=n\+kelN/);
  assert.match(app, /id="fcNotifKel"/);
  assert.doesNotMatch(kel, /kelNotifBtn|kelNotifBadge|kelNotifPanel/);
  assert.match(kel, /function kelNotifRenderInto/);
  assert.match(html, /fc-kelengkapan\.js\?v=20270102kl3/);
});
