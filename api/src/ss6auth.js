// Login with the SS6 password: the field app logs in to the company SS6 server (refueling-api /home/login),
// so FuelCenter accepts the same NRP + password by asking that server. Used only when the FuelCenter password does not match.
// Env: SS6_AUTH=0 turns it off; SS6_URL (default BIB public API); SS6_LOGIN_FT = an FT code SS6 accepts for the login call.
export const SS6_URL = () => (process.env.SS6_URL || "https://api.ppa-bib.net/refueling-api").replace(/\/+$/, "");
export const ss6Enabled = () => process.env.SS6_AUTH !== "0";

/** true = SS6 accepted the NRP/password, false = SS6 refused it, null = SS6 not reachable / unclear answer. Never logs the password. */
export async function ss6Login(nrp, password, { url = SS6_URL(), ft = process.env.SS6_LOGIN_FT || "FT2505", timeoutMs = 8000 } = {}) {
  const body = new URLSearchParams({ nrp: String(nrp), password: String(password), ft: String(ft) }).toString();
  let r;
  try {
    r = await fetch(url + "/api/home/login", {
      method: "POST", body, signal: AbortSignal.timeout(timeoutMs),
      headers: { "content-type": "application/x-www-form-urlencoded", accept: "application/json, text/plain, */*" },
    });
  } catch { return null; }
  let j = null; try { j = await r.json(); } catch { /* not JSON */ }
  if (r.status >= 200 && r.status < 300) return !!(j && j.token);
  if (r.status === 400 || r.status === 401 || r.status === 403 || r.status === 422) return false;
  return null;   // 404/5xx/odd: treat as unavailable
}

/** May this account fall back to SS6? FUELMAN and GL accounts (both log in to the SS6 field app;
 *  ADMIN/SCM/VIEWER never), and not while ss6_blocked is set (after an admin password reset,
 *  until the user has set a local password). GL was excluded before 2026-12-23, which made every
 *  GL login with the SS6 password fail as "NRP atau password salah" while FUELMAN logins worked. */
export const ss6Allowed = (u, password) => !!u && (u.role === "FUELMAN" || u.role === "GL") && !u.ss6_blocked && ss6Enabled() && /^\d{5,12}$/.test(String(u.nrp)) && typeof password === "string" && password.length > 0;

/** Site -> SS6 API base URL, taken from the field-app bundle (app.js, list `fe`; verified fase 0).
 *  Only BIB is https; the other 11 use plain http. Fase 1 supports BIB only (Q7 decision) — other
 *  sites return 400 from the exchange endpoint until they are enabled explicitly. */
export const SS6_SITES = {
  SKS: "http://ss6api.ppa-sks.net/refueling-api",
  BIB: "https://api.ppa-bib.net/refueling-api",
  ABP: "http://ss6api.amm-abp.net/refueling-api",
  MHU: "http://ss6api.ppa-mhu.net/refueling-api",
  KJB: "http://ss6api.ppa-kjb.net/refueling-api",
  MLP: "http://ss6api.ppa-mlp.net/refueling-api",
  BA: "http://ss6api.ppa-ba.net/refueling-api",
  MIP: "http://ss6api.ppa-mip.net/refueling-api",
  HSM: "http://ss6api.ppa-hsm.net/refueling-api",
  ADW: "http://ss6api.ppa-adw.net/refueling-api",
  BCP: "http://ss6api.ppa-bcp.net/refueling-api",
  AMI: "http://ss6api.ppa-amc.net/refueling-api",
};
export const ss6SiteUrl = (siteId) => (typeof siteId === "string" ? SS6_SITES[siteId.trim().toUpperCase()] || null : null);

/** Validate an SS6 token server-to-server: POST {url}/api/home/validate {token}.
 *  Returns { nrp, nama } on success, false when SS6 refuses the token, null when SS6 is
 *  unreachable / unclear. Never logs the token. Response shape (verified fase 0, real token):
 *  HTTP 200 with data { nrp, nama } — FT is NOT returned by validate. */
export async function ss6ValidateToken(token, { url = SS6_URL(), timeoutMs = 8000 } = {}) {
  if (typeof token !== "string" || !token) return false;
  let r;
  try {
    r = await fetch(url + "/api/home/validate", {
      method: "POST", body: JSON.stringify({ token }), signal: AbortSignal.timeout(timeoutMs),
      headers: { "content-type": "application/json", accept: "application/json, text/plain, */*" },
    });
  } catch { return null; }
  let j = null; try { j = await r.json(); } catch { /* not JSON */ }
  if (r.status >= 200 && r.status < 300) {
    const d = (j && typeof j === "object" && j.data && typeof j.data === "object") ? j.data : j;
    const nrp = d && typeof d.nrp === "string" ? d.nrp.trim() : "";
    if (!nrp) return null;   // 2xx without an NRP is not a usable answer
    return { nrp, nama: typeof d.nama === "string" ? d.nama : null };
  }
  if (r.status === 400 || r.status === 401 || r.status === 403 || r.status === 422) return false;
  return null;   // 404/5xx/odd: treat as unavailable
}
