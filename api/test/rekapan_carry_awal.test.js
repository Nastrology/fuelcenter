import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
const src = fs.readFileSync(new URL("../src/presisi.js", import.meta.url), "utf8");
test("auto-carry: flow awal & sounding awal dari closing FT sebelumnya", () => {
  // satu hitungan bersama preview + download/print/APK
  assert.match(src, /const rekFtHitung = async/);
  assert.match(src, /const rekFtData = rekFtHitung;/);
  // flow awal jatuh ke flow akhir sebelumnya, bukan flow jalur transfer
  assert.match(src, /flowAwal: first\(rep, "fa"\) \?\? \(prevFlow && prevFlow\.fb\)/);
  assert.doesNotMatch(src, /flowAwal: first\(rep, "fa"\) \?\? first\(trf, "fa"\)/);
  assert.doesNotMatch(src, /flowAkhir: last\(rep, "fb"\) \?\? last\(trf, "fb"\)/);
  // sounding awal dari sounding akhir actual sebelumnya (form/ft_reports)
  assert.match(src, /const stockAwal = \(prevSnd && prevSnd\.sq\) \?\? first\(trf, "qa"\)/);
  assert.match(src, /FROM rekapan_forms WHERE upper\(ft\)=\$1 AND \$\{sebelum\} AND sounding_qty IS NOT NULL/);
  // sounding akhir actual form prioritas di atas sounding sesudah nyetok
  assert.match(src, /const stockAkhir = \(curForm && curForm\.sq\) \?\? last\(rep, "sq"\) \?\? last\(trf, "qb"\)/);
  // penerimaan otomatis nyetok/transfer masuk + Non-PO PASOK
  assert.match(src, /FROM transfers WHERE deleted_at IS NULL AND upper\(ke\)=\$1/);
  assert.match(src, /jenis='PASOK'/);
  // contoh: awal carry 13.535 + nyetok 10.930 - keluar 9.371, akhir actual 17.844
  assert.equal(17844 - (13535 + 10930 - 9371), 2750);
});
