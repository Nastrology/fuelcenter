#!/usr/bin/env python3
"""Embed the OTA bundle loader (tools/fuel_ota_loader.js) into the FUEL APK bundle.

Once an APK with this loader is installed (9.9), JS-only updates are published as a
bundle (tools/publish_fuelbundle.py) and phones pick them up by RELOAD — no reinstall.
Native changes still need a new APK (existing /app/version.json install prompt).

Usage: patch_fuelapk_ota.py --bundle <in.bundle> <out.bundle>
       patch_fuelapk_ota.py <in.apk> <out-unsigned.apk>   (manifest untouched; sign afterwards
       with the same key as the installed build, e.g. tools/build_fuelapk.sh on the server)
Embedded version is read from APP_VERSION in the bundle (or env FUEL_APK_VERSION).
Refuses a bundle that already has the loader or is not the field app bundle.
"""
import os, re, sys, zipfile

HERE = os.path.dirname(os.path.abspath(__file__))
VER_RE = re.compile(r"^\d+(\.\d+){1,3}$")

def patch_bundle(s, ver=None):
    assert "__fcOtaInstalled" not in s, "OTA loader already embedded"
    assert "registerComponent('fuel'" in s, "not the field app bundle (no 'fuel' component)"
    if not ver:
        m = re.search(r"APP_VERSION='([\d.]+)'", s)
        assert m, "APP_VERSION not found; set FUEL_APK_VERSION"
        ver = m.group(1)
    assert VER_RE.match(ver), "bad version " + repr(ver)
    loader = open(os.path.join(HERE, "fuel_ota_loader.js"), encoding="utf8").read()
    assert loader.count("__FC_EMBEDDED_VERSION__") == 1
    return s.rstrip("\n") + "\n" + loader.replace("__FC_EMBEDDED_VERSION__", ver)

def main():
    ver = os.environ.get("FUEL_APK_VERSION") or None
    if sys.argv[1] == "--bundle":
        out = patch_bundle(open(sys.argv[2], encoding="utf8").read(), ver)
        open(sys.argv[3], "w", encoding="utf8").write(out)
        print("OTA loader embedded ->", sys.argv[3])
        return
    src, dst = sys.argv[1], sys.argv[2]
    zin = zipfile.ZipFile(src)
    s = patch_bundle(zin.read("assets/index.android.bundle").decode("utf8"), ver)
    with zipfile.ZipFile(dst, "w") as zout:
        for info in zin.infolist():
            if info.filename.startswith("META-INF/") and info.filename.upper().endswith((".SF", ".RSA", ".DSA", ".EC", "MANIFEST.MF")):
                continue
            data = s.encode("utf8") if info.filename == "assets/index.android.bundle" else zin.read(info.filename)
            zi = zipfile.ZipInfo(info.filename, date_time=info.date_time)
            zi.compress_type = info.compress_type
            zi.external_attr = info.external_attr
            zout.writestr(zi, data)
    print("OTA loader embedded ->", dst, "(unsigned; sign with the installed build's key)")

if __name__ == "__main__":
    main()
