#!/usr/bin/env python3
"""Patch FUEL APK 9.9 -> 9.10: Chat Fuel Center + anti-flicker layar (icon logo TTD + badge, panel
dikecilin/ditutup). Teman APK pilih admin, bongkaran admin/GL, admin/GL semua
FT login + penerimaan. Komponen tools/fuel_chat_apk.js disuntik ke modul root
(r=React, l=react-native, u.default=AsyncStorage), dirender overlay di atas tab bar.
Login password FuelCenter (field-login) sekarang menyimpan JWT-nya (fuel.fcToken)
supaya chat bisa auth; login SS6 menukar token via /api/auth/exchange.
Update APK sekali ini; sesudahnya JS bisa reload OTA (loader 9.9+).
Usage: FUEL_APK_VERSION=9.10 patch_fuelapk_chat.py <in-9.9.apk> <out-unsigned.apk>
       patch_fuelapk_chat.py --bundle <in.bundle> <out.bundle>
Bundle/APK yang sudah ada chat dua-pane (9.10/9.11): blok FCChat diganti versi
satu kolom tools/fuel_chat_apk.js saja (patch chat satu kolom), versi dinaikkan
ke FUEL_APK_VERSION; hasil bundle bisa dipublish OTA (publish_fuelbundle.py)
atau dibungkus APK baru.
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
    if "function FCChat(" in s:
        # chat satu kolom: ganti blok FCChat lama (dua-pane, daftar maxHeight 150)
        assert "maxHeight: 150" in s and "viewRef" not in s, "bundle chat bukan dua-pane lama"
        chat = open(os.path.join(HERE, "fuel_chat_apk.js"), encoding="utf8").read()
        chat = chat.replace("__FC_LOGO_URI__", logo_uri())
        a = s.index("/* Chat Fuel Center di APK")
        b = s.index("var h=[['isi','Isi BBM','gas-station']", a)
        s = s[:a] + chat.rstrip("\n") + "\n" + s[b:]
        s2, n = re.subn(r"e\.APP_VERSION='[^']+'", "e.APP_VERSION='" + VER + "'", s, count=1)
        assert n == 1, "APP_VERSION tidak ketemu"
        s = s2
        s2, n = re.subn(r"(?<![A-Za-z0-9_])V='9\.[^']+'", "V='" + VER + "'", s, count=1)
        assert n == 1, "V versi tidak ketemu"
        return s2
    rep("e.APP_VERSION='9.9'", "e.APP_VERSION='" + VER + "'")
    rep("V='9.9'", "V='" + VER + "'")
    # field-login: simpan JWT FuelCenter untuk chat (sebelumnya dibuang)
    rep("j(''),J(null),o({token:'',",
        "j(''),J(null),l.default.setItem('fuel.fcToken',e.token),o({token:'',")
    # anti-flicker: NetInfo di HP sinyal goyang memancarkan event beruntun; dulu tiap
    # event langsung O(isConnected)+resync -> pill Online/Offline kedip + layar render
    # ulang terus (gerak-gerak). Sekarang: offline ditahan 3 dtk (batal bila nyambung
    # lagi), resync dari event jaringan maks 1x/15 dtk, indikator Sinkron hanya bila
    # memang ada antrean (resync kosong tidak mengubah layar).
    rep("r=o.default.addEventListener(function(t){(0,_r(_d[16]).setNetType)(t.type),(0,_r(_d[16]).refreshWifiStatus)(),O(!!t.isConnected),t.isConnected&&e()}),u=l.AppState.addEventListener('change',function(t){return'active'===t&&e()});return function(){clearInterval(t),clearInterval(a),clearInterval(n),r&&r(),u&&u.remove&&u.remove()}",
        "fcNet=!0,fcOff=null,fcSync=0,r=o.default.addEventListener(function(t){(0,_r(_d[16]).setNetType)(t.type),(0,_r(_d[16]).refreshWifiStatus)();var fcOn=!!t.isConnected;if(fcOn){if(fcOff){clearTimeout(fcOff);fcOff=null}if(!fcNet){fcNet=!0;O(!0)}if(Date.now()-fcSync>15e3){fcSync=Date.now();e()}}else if(fcNet&&!fcOff){fcOff=setTimeout(function(){fcOff=null;fcNet=!1;O(!1)},3e3)}}),u=l.AppState.addEventListener('change',function(t){return'active'===t&&e()});return function(){fcOff&&clearTimeout(fcOff),clearInterval(t),clearInterval(a),clearInterval(n),r&&r(),u&&u.remove&&u.remove()}")
    rep("case 0:c.syncing=!0,f(),r=0,n=!1,s={},",
        "case 0:c.syncing=!!(e.onlyId||e.includeRejected||c.sheetbox.length||c.queue.some(function(t){return'pending'===t.status||'held'===t.status})),f(),r=0,n=!1,s={},")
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
