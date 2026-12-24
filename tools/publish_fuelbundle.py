#!/usr/bin/env python3
"""Publish a JS bundle update for the FUEL APK (OTA reload, no reinstall).

Usage: publish_fuelbundle.py <bundle.js> <bundleVersion> [notes] [--min-app 9.9] [--force]
  e.g. publish_fuelbundle.py /tmp/bundle-9.9.1.js 9.9.1 "perbaikan sounding"
The bundle must already carry the OTA loader (tools/patch_fuelapk_ota.py) so the
next update can reload again. Writes data/bundle/fuel-bundle-v<ver>-<fnv>.js and
data/app-bundle.json (served at /app/bundle.json + /app/bundle/<name>); phones on
APK >= min-app download it and offer RELOAD. Do NOT bump /app/version.json for a
bundle-only update — that one is the install-a-new-APK prompt (native changes).
Data dir: env FC_DATA_DIR, default <repo>/data (same folder as app-version.json).
"""
import datetime, json, os, re, shutil, subprocess, sys

VER_RE = re.compile(r"^\d+(\.\d+){1,3}$")

def fnv(s):
    # same as the loader's JS fnv: FNV-1a over UTF-16 code units (charCodeAt)
    b = s.encode("utf-16-le")
    h = 0x811C9DC5
    for i in range(0, len(b), 2):
        h ^= b[i] | (b[i + 1] << 8)
        h = (h * 0x01000193) & 0xFFFFFFFF
    return format(h, "08x")

def js_len(s):
    return len(s.encode("utf-16-le")) // 2

def newer(a, b):
    pa = [int(x) for x in a.split(".")]; pb = [int(x) for x in b.split(".")]
    for i in range(max(len(pa), len(pb))):
        x = pa[i] if i < len(pa) else 0; y = pb[i] if i < len(pb) else 0
        if x != y: return x > y
    return False

def main():
    args = [a for a in sys.argv[1:] if a != "--force"]
    force = "--force" in sys.argv
    min_app = "9.9"
    if "--min-app" in args:
        i = args.index("--min-app"); min_app = args[i + 1]; del args[i:i + 2]
    if len(args) < 2: raise SystemExit(__doc__)
    src, ver = args[0], args[1]
    notes = args[2] if len(args) > 2 else ""
    assert VER_RE.match(ver) and VER_RE.match(min_app), "bad version"
    code = open(src, encoding="utf8").read()
    assert "registerComponent('fuel'" in code, "not the field app bundle"
    assert "__fcOtaInstalled" in code, "bundle has no OTA loader: run tools/patch_fuelapk_ota.py first"
    subprocess.run(["node", "--check", src], check=True)
    root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    data = os.environ.get("FC_DATA_DIR") or os.path.join(root, "data")
    manifest_path = os.path.join(data, "app-bundle.json")
    if os.path.exists(manifest_path) and not force:
        cur = json.load(open(manifest_path)).get("bundleVersion", "")
        assert newer(ver, cur), f"bundleVersion {ver} is not newer than published {cur} (use --force to override)"
    name = f"fuel-bundle-v{ver}-{fnv(code)}.js"
    os.makedirs(os.path.join(data, "bundle"), exist_ok=True)
    shutil.copyfile(src, os.path.join(data, "bundle", name))
    manifest = {
        "bundleVersion": ver,
        "minAppVersion": min_app,
        "url": "https://fuelppabib.web.id/app/bundle/" + name,
        "size": js_len(code),
        "fnv": fnv(code),
        "notes": notes,
        "built": datetime.datetime.now().isoformat(timespec="seconds"),
    }
    tmp = manifest_path + ".tmp-" + str(os.getpid())
    with open(tmp, "w", encoding="utf8") as f:
        json.dump(manifest, f, ensure_ascii=False); f.flush(); os.fsync(f.fileno())
    os.replace(tmp, manifest_path)
    print("published bundle", ver, "->", manifest["url"], f"({js_len(code)} chars, fnv {manifest['fnv']})")
    print("phones on APK >=", min_app, "offer RELOAD; no reinstall, /app/version.json untouched")

if __name__ == "__main__":
    main()
