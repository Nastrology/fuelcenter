#!/usr/bin/env python3
"""Patch the released Fuel APK 9.4.8 -> 9.8: login fallback to the FuelCenter password.

The app login asks only the SS6 server (/home/login), which does not know passwords an
admin sets in PENGGUNA. On an SS6 refusal ("rejected"), try
POST https://fuelppabib.web.id/api/auth/field-login with the same NRP + password + FT
(same fallback as fuel-web patch #26). Success enters the app with the FuelCenter
profile and token:"" (no SS6 token: the validate effect stays off, the old SS6 token
is removed). Failure shows the original "Login ditolak" message unchanged.
Needs the field-login endpoint live on the server (cache 20261224o+).
Usage: FUEL_APK_VERSION=9.8 patch_fuelapk98.py <in-9.4.8.apk> <out-unsigned.apk>
       patch_fuelapk98.py --bundle <in.bundle> <out.bundle>   (JS only, for testing)
Every replacement must match exactly once, else nothing is written.
Sign afterwards (zipalign + apksigner, see build_fuelapk.sh; use the server key
keys/fuel-fuelcenter.jks so phones can update in place)."""
import sys, os, zipfile, importlib.util

_spec = importlib.util.spec_from_file_location("pf", os.path.join(os.path.dirname(os.path.abspath(__file__)), "patch_fuelapk.py"))
pf = importlib.util.module_from_spec(_spec); _spec.loader.exec_module(pf)   # reuse patch_manifest / version_code

FIELD_LOGIN_URL = "https://fuelppabib.web.id/api/auth/field-login"

def patch_bundle(s, VER):
    def rep(old, new):
        nonlocal s
        assert s.count(old) == 1, f"patch does not match exactly once ({s.count(old)}): {old[:90]}"
        s = s.replace(old, new, 1)
    # login submit, SS6-refusal branch (case 7 of the regenerator state machine):
    # y = NRP, F = password, C = FT, b = siteId, o = setSession, j = clear password,
    # J = set message, l.default = AsyncStorage, _d[9] = storage KEYS, _d[11] = api/pref.
    rep("case 7:if(u.prev=7,'rejected'!==(r=u.catch(2)).kind){u.next=8;break}"
        "J({kind:'bad',title:'Login ditolak',text:400===r.status?'NRP dan password tidak cocok.':r.message}),u.next=10;break;case 8:",
        "case 7:if(u.prev=7,'rejected'!==(r=u.catch(2)).kind){u.next=8;break}"
        "return u.next=12,t.default.awrap(fetch('" + FIELD_LOGIN_URL + "',{method:'POST',headers:{'Content-Type':'application/json'},"
        "body:JSON.stringify({nrp:y.trim(),password:F,ft:C})}).then(function(z){return z.json().catch(function(){return null})}).catch(function(){return null}));"
        "case 12:if(!(e=u.sent)||!e.token||!e.profile){J({kind:'bad',title:'Login ditolak',text:400===r.status?'NRP dan password tidak cocok.':r.message}),u.next=10;break}"
        "return a='public'===(0,_r(_d[11]).getPref)(),u.next=13,t.default.awrap(l.default.multiSet([[_r(_d[9]).KEYS.siteId,String(b)],[_r(_d[9]).KEYS.isPublic,String(a)]]));"
        "case 13:return u.next=14,t.default.awrap(l.default.removeItem(_r(_d[9]).KEYS.token));"
        "case 14:return u.next=15,t.default.awrap((0,_r(_d[9]).setJSON)(_r(_d[9]).KEYS.lastLogin,{siteId:b,isPublic:a,nrp:y.trim(),ft:C}));"
        "case 15:j(''),J(null),o({token:'',siteId:b,isPublic:a,profile:{nrp:e.profile.nrp||y.trim(),nama:e.profile.nama||'',ft:C}}),u.next=10;break;case 8:")
    rep("e.APP_VERSION='9.4.8'", "e.APP_VERSION='" + VER + "'")
    rep("V='9.4.8'", "V='" + VER + "'")   # update checker current version
    return s

def main():
    VER = os.environ.get("FUEL_APK_VERSION", "")
    if not pf.VER_RE.match(VER): raise SystemExit("set FUEL_APK_VERSION (e.g. 9.8), got " + repr(VER))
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
