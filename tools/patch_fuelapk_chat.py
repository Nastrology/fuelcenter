#!/usr/bin/env python3
"""Patch FUEL APK 9.9 -> 9.10: Chat Fuel Center (icon logo TTD + badge, panel
dikecilin/ditutup). Teman APK pilih admin, bongkaran admin/GL, admin/GL semua
FT login + penerimaan. Komponen tools/fuel_chat_apk.js disuntik ke modul root
(r=React, l=react-native, u.default=AsyncStorage), dirender overlay di atas tab bar.
Login password FuelCenter (field-login) sekarang menyimpan JWT-nya (fuel.fcToken)
supaya chat bisa auth; login SS6 menukar token via /api/auth/exchange.
Update APK sekali ini; sesudahnya JS bisa reload OTA (loader 9.9+).
Usage: FUEL_APK_VERSION=9.10 patch_fuelapk_chat.py <in-9.9.apk> <out-unsigned.apk>
       patch_fuelapk_chat.py --bundle <in.bundle> <out.bundle>
Every replacement must match exactly once. Sign with the 9.8/9.9 key (update in place);
official release: Nanas rebuild/sign with the server key."""
import os, re, sys, zipfile, importlib.util

_spec = importlib.util.spec_from_file_location(
    "pf", os.path.join(os.path.dirname(os.path.abspath(__file__)), "patch_fuelapk.py"))
pf = importlib.util.module_from_spec(_spec); _spec.loader.exec_module(pf)
HERE = os.path.dirname(os.path.abspath(__file__))

def logo_uri():
    svg = open(os.path.join(HERE, "..", "api", "public", "img", "qr-logo.svg"), encoding="utf8").read()
    m = re.search(r'href="data:image/png;base64,([A-Za-z0-9+/=]+)"', svg)
    assert m, "qr-logo.svg: PNG logo TTD tidak ditemukan"
    return "data:image/png;base64," + m.group(1)

def patch_bundle(s, VER):
    def rep(old, new):
        nonlocal s
        assert s.count(old) == 1, f"patch does not match exactly once ({s.count(old)}): {old[:90]}"
        s = s.replace(old, new, 1)
    assert "function FCChat(" not in s, "bundle sudah ada chat"
    rep("e.APP_VERSION='9.9'", "e.APP_VERSION='" + VER + "'")
    rep("V='9.9'", "V='" + VER + "'")
    # field-login: simpan JWT FuelCenter untuk chat (sebelumnya dibuang)
    rep("j(''),J(null),o({token:'',",
        "j(''),J(null),l.default.setItem('fuel.fcToken',e.token),o({token:'',")
    chat = open(os.path.join(HERE, "fuel_chat_apk.js"), encoding="utf8").read()
    chat = chat.replace("__FC_LOGO_URI__", logo_uri())
    rep("var h=[['isi','Isi BBM','gas-station']",
        chat.rstrip("\n") + "\nvar h=[['isi','Isi BBM','gas-station']")
    rep("u))})))}var y=function(e)",
        "u))})),r.default.createElement(FCChat,{session:s}))}var y=function(e)")
    return s

def main():
    VER = os.environ.get("FUEL_APK_VERSION", "")
    if not pf.VER_RE.match(VER):
        raise SystemExit("set FUEL_APK_VERSION (e.g. 9.10), got " + repr(VER))
    if sys.argv[1] == "--bundle":
        open(sys.argv[3], "w", encoding="utf8").write(
            patch_bundle(open(sys.argv[2], encoding="utf8").read(), VER))
        print("patched bundle ->", sys.argv[3]); return
    src, out = sys.argv[1], sys.argv[2]
    zin = zipfile.ZipFile(src)
    s = patch_bundle(zin.read("assets/index.android.bundle").decode("utf8"), VER)
    man = pf.patch_manifest(zin.read("AndroidManifest.xml"), VER, pf.version_code(VER))
    with zipfile.ZipFile(out, "w") as zout:
        for info in zin.infolist():
            if info.filename.startswith("META-INF/") and info.filename.upper().endswith(
                    (".SF", ".RSA", ".DSA", ".EC", "MANIFEST.MF")):
                continue
            data = (s.encode("utf8") if info.filename == "assets/index.android.bundle"
                    else man if info.filename == "AndroidManifest.xml" else zin.read(info.filename))
            zi = zipfile.ZipInfo(info.filename, date_time=info.date_time)
            zi.compress_type = info.compress_type; zi.external_attr = info.external_attr
            zout.writestr(zi, data)
    print("patched ->", out, "version", VER, "versionCode", pf.version_code(VER))

if __name__ == "__main__":
    main()
