#!/usr/bin/env python3
"""Patch the vendor Fuel SS6 APK 9.5 (JavaScriptCore bundle = plain JS): admin hold for BBM input ("Tahan input BBM").
Flag: GET https://fuel.nastrology.my.id/app/config.json -> {"tahanBBM": true|false}, set by the admin in the web menu.
Flag OFF: the app behaves as the vendor app (sends to the server first, copies to the spreadsheet).
Flag ON:  a new BBM input is NOT sent to the server. It is saved in the phone queue with status 'cek' and goes to the
          spreadsheet only (sheet REFUELING, Status Server = MENUNGGU CEK). The Apps Script bridge ignores that status.
          The admin checks the row, then sets Status Server to BELUM TERKIRIM: the bridge sends it to the server and the
          app marks it TERINPUT (same path as the existing "Mode Jembatan").
Unlike tools/patch_fuelapk.py (APK 9.4 only) the sync target (vendor Apps Script URL) is NOT changed.
Usage: FUEL_APK_VERSION=9.5.1 patch_fuelapk95.py <in.apk> <out-unsigned.apk>
       patch_fuelapk95.py --bundle <in.bundle> <out.bundle>   (JS only, for testing; version from env as well)
Every replacement must match exactly once, else nothing is written. Sign afterwards (zipalign + apksigner, see build_fuelapk.sh)."""
import sys, os, re, zipfile, importlib.util

_spec = importlib.util.spec_from_file_location("pf", os.path.join(os.path.dirname(os.path.abspath(__file__)), "patch_fuelapk.py"))
pf = importlib.util.module_from_spec(_spec); _spec.loader.exec_module(pf)   # reuse patch_manifest / version_code

CFG_URL = "https://fuel.nastrology.my.id/app/config.json"

def patch_bundle(s, VER):
    def rep(old, new):
        nonlocal s
        assert s.count(old) == 1, f"patch does not match exactly once ({s.count(old)}): {old[:90]}"
        s = s.replace(old, new, 1)
    # 1. flag reader + hold submit, placed in the queue module right before the status poller (c, h, p, x, F, j are in scope)
    rep("var E=null,P=0,q=0;function j(){",
        "var FCON=!1,FCAT=0;"
        "function FCHOLD(){if(Date.now()-FCAT<3e4)return Promise.resolve(FCON);"
        "return Promise.race([fetch('" + CFG_URL + "?t='+Date.now(),{headers:{'cache-control':'no-cache'}}).then(function(r){return r.json()}),"
        "new Promise(function(z){return setTimeout(function(){return z(null)},3e3)})]).then(function(j){if(j&&'boolean'==typeof j.tahanBBM){FCON=j.tahanBBM;FCAT=Date.now()}return FCON}).catch(function(){return FCON})}"
        "function HOLDQ(e,t){return h(function(){var r={id:(0,_r(_d[7]).newId)(),createdAt:(new Date).toISOString(),payload:e,nama:t.nama||'',"
        "site:_r(_d[6]).SITES[t.siteId]?_r(_d[6]).SITES[t.siteId].name:'',siteId:t.siteId,isPublic:'public'===(0,_r(_d[9]).getPref)(),gps:t.gps||null,gpsMsg:t.gpsMsg||'',"
        "offlineLogin:!!t.offlineLogin,device:c.meta.deviceId,status:'cek',attempts:0,lastAttemptAt:null,"
        "lastError:'Ditahan admin: menunggu cek di spreadsheet',relayNow:!0};c.queue.unshift(r);x(r);"
        "return p().then(function(){F();j();return{result:'queued',message:'Ditahan admin. Data masuk spreadsheet, menunggu dicek.'}})})}"
        "var E=null,P=0,q=0;function j(){")
    # 2. submit: ask the flag first; ON -> hold path, OFF -> the original path (unchanged)
    rep("_e.submitRefuel=function(e,t){return c.meta.batchMode?M(e,t):h(function(){",
        "_e.submitRefuel=function(e,t){return c.meta.batchMode?M(e,t):FCHOLD().then(function(on){return on?HOLDQ(e,t):h(function(){")
    rep("return u.stop()}},null,null,null,Promise)})},_e.subscribe=function(e){",
        "return u.stop()}},null,null,null,Promise)})})},_e.subscribe=function(e){")
    # 3. status 'cek' -> sheet status MENUNGGU CEK (the Apps Script bridge only takes BELUM TERKIRIM / TERTAHAN) and counts as pending
    rep("'deleted'===e.status?'DIHAPUS DI HP':'BELUM TERKIRIM'}", "'deleted'===e.status?'DIHAPUS DI HP':'cek'===e.status?'MENUNGGU CEK':'BELUM TERKIRIM'}")
    rep("function W(){return{pending:c.queue.filter(function(e){return'pending'===e.status||'sending'===e.status||'held'===e.status}).length",
        "function W(){return{pending:c.queue.filter(function(e){return'pending'===e.status||'sending'===e.status||'held'===e.status||'cek'===e.status}).length")
    rep("e.APP_VERSION='9.5'", "e.APP_VERSION='" + VER + "'")
    return s

def main():
    VER = os.environ.get("FUEL_APK_VERSION", "")
    if not pf.VER_RE.match(VER): raise SystemExit("set FUEL_APK_VERSION (e.g. 9.5.1), got " + repr(VER))
    if sys.argv[1] == "--bundle":
        open(sys.argv[3], "w", encoding="utf8").write(patch_bundle(open(sys.argv[2], encoding="utf8").read(), VER)); print("patched bundle ->", sys.argv[3]); return
    src, out = sys.argv[1], sys.argv[2]
    zin = zipfile.ZipFile(src)
    s = patch_bundle(zin.read("assets/index.android.bundle").decode("utf8"), VER)
    man = pf.patch_manifest(zin.read("AndroidManifest.xml"), VER, pf.version_code(VER))
    with zipfile.ZipFile(out, "w") as zout:
        for info in zin.infolist():
            if info.filename.startswith("META-INF/") and info.filename.upper().endswith((".SF", ".RSA", ".DSA", ".EC", "MANIFEST.MF")):
                continue                     # old signature: re-signed later
            data = (s.encode("utf8") if info.filename == "assets/index.android.bundle"
                    else man if info.filename == "AndroidManifest.xml" else zin.read(info.filename))
            zi = zipfile.ZipInfo(info.filename, date_time=info.date_time); zi.compress_type = info.compress_type; zi.external_attr = info.external_attr
            zout.writestr(zi, data)
    print("patched ->", out, "version", VER, "versionCode", pf.version_code(VER))

if __name__ == "__main__":
    main()
