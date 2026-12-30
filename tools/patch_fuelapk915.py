#!/usr/bin/env python3
"""Patch 9.14 -> 9.15: kunci total update (tanpa Nanti, alert tidak bisa ditutup)
+ tanam OTA loader (alert RELOAD juga tanpa Nanti).
Alert muncul lagi tiap aplikasi kembali ke depan selama versi baru belum terpasang.
"""
import sys, os, zipfile, importlib.util
HERE = os.path.dirname(os.path.abspath(__file__))
_spec = importlib.util.spec_from_file_location("pf", os.path.join(HERE, "patch_fuelapk.py"))
pf = importlib.util.module_from_spec(_spec); _spec.loader.exec_module(pf)

UPDATER_OLD_START = ";(function(){try{var RN=__r(1),V='9.14',U='https://fuelppabib.web.id/app/version.json'"
UPDATER_OLD_END = "RN.AppState.addEventListener('change',function(st){if(st==='active')chk()})}catch(e){}})();"

def force_updater(ver):
    return (
        ";(function(){try{var RN=__r(1),V='" + ver + "',U='https://fuelppabib.web.id/app/version.json',"
        "last=0,pending=null,open=false,active=true;"
        "function newer(a,b){a=String(a).split('.').map(Number);b=String(b).split('.').map(Number);"
        "for(var i=0;i<Math.max(a.length,b.length);i++){var x=a[i]||0,y=b[i]||0;if(x!==y)return x>y}return false}"
        "function okUrl(u){return typeof u==='string'&&/^https:\\/\\/(dl\\.fuelppabib\\.web\\.id|dl\\.nastrology\\.my\\.id)\\/fuel-web\\/[A-Za-z0-9._-]+\\.apk$/.test(u)&&u.indexOf('/..')<0}"
        "function show(){if(!pending||open||!active)return;open=true;var j=pending;"
        "RN.Alert.alert('WAJIB UPDATE','Versi '+j.version+' (sekarang '+V+'). Versi lama tidak dipakai lagi.'"
        "+(j.notes?'\\n'+String(j.notes).slice(0,500):'')"
        "+'\\n\\nKetuk UPDATE untuk mengunduh, lalu pasang file-nya. Data di HP tidak hilang.',"
        "[{text:'UPDATE',onPress:function(){open=false;if(okUrl(j.url))RN.Linking.openURL(j.url)}}],"
        "{cancelable:false})}"
        "function chk(){var now=Date.now();if(!pending&&now-last<9e5)return;last=now;"
        "fetch(U+'?t='+now,{headers:{'cache-control':'no-cache'}}).then(function(r){return r.json()}).then(function(j){"
        "if(j&&/^\\d+(\\.\\d+){1,3}$/.test(String(j.version||''))&&okUrl(j.url)&&newer(j.version,V)){pending=j;show()}"
        "else if(j&&/^\\d+(\\.\\d+){1,3}$/.test(String(j.version||''))){pending=null}"
        "}).catch(function(){last=0;show()})}"
        "setTimeout(chk,2000);setInterval(show,60000);"
        "RN.AppState.addEventListener('change',function(st){active=(st==='active');if(active)chk()})"
        "}catch(e){}})();"
    )

def patch_bundle(s, VER):
    def rep(old, new, count=1):
        nonlocal s
        assert s.count(old) == count, f"patch {s.count(old)}x != {count}: {old[:90]}"
        s = s.replace(old, new)
    rep("e.APP_VERSION='9.14'", "e.APP_VERSION='" + VER + "'")
    # ganti updater lama (ada tombol Nanti) dengan updater kunci total
    i = s.index(UPDATER_OLD_START)
    j = s.index(UPDATER_OLD_END, i) + len(UPDATER_OLD_END)
    s = s[:i] + force_updater(VER) + s[j:]
    assert "'Nanti'" not in s and '"Nanti"' not in s, "tombol Nanti masih ada"
    # tanam OTA loader (sumber sudah tanpa Nanti)
    assert "__fcOtaInstalled" not in s, "OTA loader sudah ada"
    loader = open(os.path.join(HERE, "fuel_ota_loader.js"), encoding="utf8").read()
    assert loader.count("__FC_EMBEDDED_VERSION__") == 1
    assert "'Nanti'" not in loader, "OTA loader masih ada Nanti"
    s = s.rstrip("\n") + "\n" + loader.replace("__FC_EMBEDDED_VERSION__", VER)
    return s

def main():
    VER = os.environ.get("FUEL_APK_VERSION", "")
    if not pf.VER_RE.match(VER): raise SystemExit("set FUEL_APK_VERSION")
    src, out = sys.argv[1], sys.argv[2]
    zin = zipfile.ZipFile(src)
    s = patch_bundle(zin.read("assets/index.android.bundle").decode("utf8"), VER)
    man = pf.patch_manifest(zin.read("AndroidManifest.xml"), VER, pf.version_code(VER))
    with zipfile.ZipFile(out, "w") as zout:
        for info in zin.infolist():
            if info.filename.startswith("META-INF/") and info.filename.upper().endswith((".SF", ".RSA", ".DSA", ".EC", "MANIFEST.MF")):
                continue
            data = (s.encode("utf8") if info.filename == "assets/index.android.bundle"
                    else man if info.filename == "AndroidManifest.xml"
                    else zin.read(info.filename))
            zi = zipfile.ZipInfo(info.filename, date_time=info.date_time)
            zi.compress_type = info.compress_type; zi.external_attr = info.external_attr
            zout.writestr(zi, data)
    print("patched ->", out, VER)

if __name__ == "__main__":
    main()
