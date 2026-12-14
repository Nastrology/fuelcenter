// Rantai flowmeter per jalur — definisi bersama Dashboard Penerimaan dan Jalur Report.
//
// Logika ini meniru persis jalRows() yang selama ini hanya ada di frontend
// (api/public/index.html): semua event flow di satu jalur (penerimaan +
// transfer + Non-PO) digabung, diurutkan per jalur -> tanggal -> shift ->
// flow awal, lalu loncat flow = flow_awal event ini - flow_akhir event
// sebelumnya di jalur yang sama. Untuk event pertama dalam rentang, pembanding
// awalnya adalah FLOW_PREV tersimpan (sama seperti jalRows), bukan event di
// luar rentang. Event dengan rev_alasan ditandai rev (revisi diketahui GL),
// sehingga "loncat tanpa revisi" bisa dibedakan dari revisi resmi.
//
// Event dinormalisasi pemanggil menjadi:
//   { kind:'R'|'T'|'N', jalur, tanggal:'YYYY-MM-DD', shift, start, end,
//     flowPrev, revAlasan, revGl, ref }
// start/end/flowPrev boleh null/'' bila tidak ada bacaan.

export const jalurN = (v) => {
  const m = String(v == null ? "" : v).match(/(\d+)/);
  return m ? `Jalur ${+m[1]}` : String(v || "").trim();
};

const numOrNull = (v) => (v === "" || v === null || v === undefined ? null : Number(v));

export function chainFlowEvents(events) {
  const tx = (events || []).map((e) => ({
    ...e,
    j: jalurN(e.jalur),
    d: String(e.tanggal || ""),
    sh: Number(e.shift) || 0,
    start: numOrNull(e.start),
    end: numOrNull(e.end),
    flowPrev: numOrNull(e.flowPrev),
  }));
  tx.sort((a, b) =>
    a.j.localeCompare(b.j) ||
    a.d.localeCompare(b.d) ||
    a.sh - b.sh ||
    ((a.start || 0) - (b.start || 0)));
  const prevEnd = {};
  for (const t of tx) {
    const p0 = prevEnd[t.j] != null ? prevEnd[t.j] : t.flowPrev;
    t.jump = t.start === null || p0 === null || p0 === undefined ? null : t.start - p0;
    t.rev = t.revAlasan ? { a: t.revAlasan, g: t.revGl || "" } : null;
    if (t.end !== null) prevEnd[t.j] = t.end;
  }
  return tx;
}

/** Ringkasan loncat flow per jalur dari hasil chainFlowEvents. */
export function summarizeJumps(chained) {
  const perJalur = {};
  let total = 0, tanpaRevisi = 0;
  for (const t of chained || []) {
    if (!perJalur[t.j]) perJalur[t.j] = { jalur: t.j, loncat: 0, loncatTanpaRevisi: 0 };
    if (t.jump) {
      perJalur[t.j].loncat++;
      total++;
      if (!t.rev) { perJalur[t.j].loncatTanpaRevisi++; tanpaRevisi++; }
    }
  }
  return { perJalur, total, tanpaRevisi };
}
