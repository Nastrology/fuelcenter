#!/usr/bin/env python3
"""Patch FUEL APK 9.12 -> 9.13: fix crash menu Data > LAPORAN.

9.12 injected fcLaporan used l.createElement, but in module 435 React is
the interop object l and createElement lives on l.default (as every other
component in that module uses). It also used _r(d[13]).default for
AsyncStorage, but module 363 exports the storage object directly
(m.exports=o), so .default is undefined. Either one throws on opening
LAPORAN and the release app exits. Fix both, bump version.
Usage: FUEL_APK_VERSION=9.13 patch_fuelapk913.py <in-9.12.apk> <out-unsigned.apk>
       patch_fuelapk913.py --bundle <in.bundle> <out.bundle>
Every replacement must match exactly. Sign with the 9.8/9.9/9.12 key.
"""
import sys, os, zipfile, importlib.util

_spec = importlib.util.spec_from_file_location(
    "pf", os.path.join(os.path.dirname(os.path.abspath(__file__)), "patch_fuelapk.py"))
pf = importlib.util.module_from_spec(_spec); _spec.loader.exec_module(pf)

def patch_bundle(s, VER):
    def rep(old, new, count=1):
        nonlocal s
        assert s.count(old) == count, f"patch does not match {count}x ({s.count(old)}): {old[:90]}"
        s = s.replace(old, new)
    rep("e.APP_VERSION='9.12'", "e.APP_VERSION='" + VER + "'")
    rep("V='9.12'", "V='" + VER + "'")
    # Only inside the injected fcLaporan block (module 435 tail): React
    # createElement is l.default.createElement there.
    start = s.index("function fcLapStatus")
    end = s.index("},435,[", start)
    block = s[start:end]
    assert block.count("l.createElement") == 17, block.count("l.createElement")
    assert block.count("_r(d[13]).default") == 3, block.count("_r(d[13]).default")
    block = block.replace("l.createElement", "l.default.createElement")
    block = block.replace("_r(d[13]).default", "(_r(d[13]).default||_r(d[13]))")
    block = block.replace("keyExtractor:function(f){return f.id}",
                          "keyExtractor:function(f){return String(f.id)}")
    s = s[:start] + block + s[end:]
    assert "l.createElement" not in s[s.index("function fcLapStatus"):s.index("},435,[")].replace("l.default.createElement", "")
    return s

def main():
    VER = os.environ.get("FUEL_APK_VERSION", "")
    if not pf.VER_RE.match(VER): raise SystemExit("set FUEL_APK_VERSION (e.g. 9.13), got " + repr(VER))
    if sys.argv[1] == "--bundle":
        open(sys.argv[3], "w", encoding="utf8").write(patch_bundle(open(sys.argv[2], encoding="utf8").read(), VER))
        print("patched bundle ->", sys.argv[3]); return
    src, out = sys.argv[1], sys.argv[2]
    zin = zipfile.ZipFile(src)
    s = patch_bundle(zin.read("assets/index.android.bundle").decode("utf8"), VER)
    man = pf.patch_manifest(zin.read("AndroidManifest.xml"), VER, pf.version_code(VER))
    with zipfile.ZipFile(out, "w") as zout:
        for info in zin.infolist():
            if info.filename.startswith("META-INF/") and info.filename.upper().endswith((".SF", ".RSA", ".DSA", ".EC", "MANIFEST.MF")):
                continue
            data = (s.encode("utf8") if info.filename == "assets/index.android.bundle"
                    else man if info.filename == "AndroidManifest.xml" else zin.read(info.filename))
            zi = zipfile.ZipInfo(info.filename, date_time=info.date_time)
            zi.compress_type = info.compress_type; zi.external_attr = info.external_attr
            zout.writestr(zi, data)
    print("patched ->", out, "version", VER, "versionCode", pf.version_code(VER))

if __name__ == "__main__":
    main()
