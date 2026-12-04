// Read-only database browser for admins (General mode): every table of the public schema, paged, searchable, CSV export.
// Identifiers are only ever taken from information_schema (never from the request); secret columns are never sent.
import { Router } from "express";
const HIDDEN = new Set(["password_hash"]);          // never leaves the server
/** One CSV cell. Text starting with = + - @ TAB or CR is prefixed with ' so spreadsheets never run it as a formula (numbers stay numbers). */
export function csvCell(v) {
  if (v === null || v === undefined) return "";
  let s = v instanceof Date ? v.toISOString() : typeof v === "object" ? JSON.stringify(v) : String(v);
  if (typeof v !== "number" && /^[=+\-@\t\r]/.test(s)) s = "'" + s;
  return /[",\n\r;]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}
const qi = (s) => '"' + String(s).replace(/"/g, '""') + '"';

export function dbviewRouter({ pool, auth, wrap }) {
  const r = Router();
  const adminOnly = [auth("ADMIN", "SCM", "GL"), (req, res, next) => (req.user.mode === "GENERAL" ? next() : res.status(403).json({ error: "Hanya Mode General." }))];
  async function meta() {
    const cols = (await pool.query(`SELECT table_name t, column_name c, data_type ty FROM information_schema.columns
                                    WHERE table_schema='public' ORDER BY table_name, ordinal_position`)).rows;
    const M = {}; cols.forEach((x) => { if (!HIDDEN.has(x.c)) (M[x.t] || (M[x.t] = [])).push({ name: x.c, type: x.ty }); });
    return M;
  }
  r.get("/tables", ...adminOnly, wrap(async (_req, res) => {
    const M = await meta();
    const est = Object.fromEntries((await pool.query("SELECT relname, n_live_tup::bigint n FROM pg_stat_user_tables")).rows.map((x) => [x.relname, Number(x.n)]));
    res.json(Object.keys(M).sort().map((t) => ({ name: t, columns: M[t], rows: est[t] ?? null })));
  }));
  r.get("/table/:name", ...adminOnly, wrap(async (req, res) => {
    const M = await meta(), cols = M[req.params.name];
    if (!cols) return res.status(404).json({ error: "Tabel tidak ada." });
    const t = qi(req.params.name), list = cols.map((c) => qi(c.name)).join(",");
    const sortCol = cols.find((c) => c.name === req.query.sort) || cols[0];
    const dir = req.query.dir === "asc" ? "ASC" : "DESC";
    const csv = req.query.format === "csv";
    const limit = csv ? 50000 : Math.min(Math.max(parseInt(req.query.limit, 10) || 100, 1), 500);
    const offset = csv ? 0 : Math.max(parseInt(req.query.offset, 10) || 0, 0);
    const q = String(req.query.q || "").trim().slice(0, 100);
    const like = (v) => "%" + String(v).slice(0, 100).replace(/[\\%_]/g, (m) => "\\" + m) + "%";
    const conds = [], params = [];
    if (q) { params.push(like(q)); conds.push(`concat_ws(' ', ${cols.map((c) => qi(c.name) + "::text").join(",")}) ILIKE $${params.length}`); }
    // per-column filters: f.<column>=text (contains, case-insensitive); unknown columns are ignored
    for (const [k, v] of Object.entries(req.query)) {
      if (!k.startsWith("f.") || v === "" || typeof v !== "string") continue;
      const c = cols.find((x) => x.name === k.slice(2)); if (!c) continue;
      params.push(like(v)); conds.push(`${qi(c.name)}::text ILIKE $${params.length}`);
    }
    const where = conds.length ? "WHERE " + conds.join(" AND ") : "";
    const client = await pool.connect();
    try {
      await client.query("BEGIN READ ONLY"); await client.query("SET LOCAL statement_timeout = '20s'");
      const rows = (await client.query(`SELECT ${list} FROM ${t} ${where} ORDER BY ${qi(sortCol.name)} ${dir} NULLS LAST LIMIT ${limit} OFFSET ${offset}`, params)).rows;
      const total = csv ? rows.length : Number((await client.query(`SELECT count(*) n FROM ${t} ${where}`, params)).rows[0].n);
      await client.query("COMMIT");
      if (csv) {
        await pool.query("INSERT INTO audit_log (user_id, aksi, tabel, data) VALUES ($1,'export_csv',$2,$3)",
          [req.user.id, req.params.name, { q: q || null, filter: Object.fromEntries(Object.entries(req.query).filter(([k, v]) => k.startsWith("f.") && v !== "")), sort: sortCol.name, dir, baris: rows.length }]);
        res.set("content-type", "text/csv; charset=utf-8").set("content-disposition", `attachment; filename="${req.params.name}.csv"`);
        return res.send("\ufeff" + [cols.map((c) => csvCell(c.name)).join(",")].concat(rows.map((x) => cols.map((c) => csvCell(x[c.name])).join(","))).join("\r\n"));
      }
      res.json({ table: req.params.name, columns: cols, total, offset, limit, sort: sortCol.name, dir: dir.toLowerCase(), rows });
    } catch (e) { await client.query("ROLLBACK").catch(() => {}); throw e; } finally { client.release(); }
  }));
  return r;
}
