#!/usr/bin/env python3
"""Patch 9.13 -> 9.14: startup guard chat + foto 2 opsi (kamera/galeri).
Galeri butuh FuelNative.pickPhoto di classes3.dex baru (smali, GET_CONTENT image/*).
"""
import sys, os, zipfile, importlib.util
_spec = importlib.util.spec_from_file_location("pf", os.path.join(os.path.dirname(os.path.abspath(__file__)), "patch_fuelapk.py"))
pf = importlib.util.module_from_spec(_spec); _spec.loader.exec_module(pf)

def patch_bundle(s, VER):
    def rep(old, new, count=1):
        nonlocal s
        assert s.count(old) == count, f"patch {s.count(old)}x != {count}: {old[:90]}"
        s = s.replace(old, new)
    rep("e.APP_VERSION='9.13'", "e.APP_VERSION='" + VER + "'")
    rep("V='9.13'", "V='" + VER + "'")
    # --- startup: chat poll jangan langsung + jangan rapat, data server divalidasi ---
    rep("  r.useEffect(function () {\n    poll();\n    var t = setInterval(poll, 4000);",
        "  r.useEffect(function () {\n    var t0 = setTimeout(poll, 5000);\n    var t = setInterval(poll, 15000);")
    rep("    return function () { clearInterval(t); };\n  }, []);\n  var unread",
        "    return function () { clearTimeout(t0); clearInterval(t); };\n  }, []);\n  var unread")
    rep("      setContacts(j.contacts || []);",
        "      setContacts(Array.isArray(j.contacts) ? j.contacts.filter(function(c){return c&&c.id;}) : []);")
    rep("      if (selRef.current && viewRef.current === \"chat\") setMsgs(j.messages || []);",
        "      if (selRef.current && viewRef.current === \"chat\") setMsgs(Array.isArray(j.messages) ? j.messages.filter(function(m){return m&&m.id;}) : []);")
    # --- foto galeri: export pickFromGallery di modul capture (424) ---
    rep("e.currentFix=function(){return p}",
        "e.pickFromGallery=function(){if(!o||!o.pickPhoto)return Promise.reject(new Error('Galeri tidak tersedia di versi ini'));return o.pickPhoto().then(function(uri){if(!uri)throw new Error('Foto tidak terpilih');return o.compressImage(uri,_r(d[6]).PHOTO_MAX_DIM,_r(d[6]).PHOTO_QUALITY)})},e.currentFix=function(){return p}")
    # --- CameraModal: tombol Galeri di samping shutter kamera ---
    rep("l.default.createElement(n.View,{style:b.shutterRow},w?l.default.createElement(n.Text,{style:b.camErr},w):null,",
        "l.default.createElement(n.View,{style:b.shutterRow},w?l.default.createElement(n.Text,{style:b.camErr},w):null,"
        "l.default.createElement(n.Pressable,{onPress:x?void 0:function(){C(!0),v(''),(0,_r(d[7]).pickFromGallery)().then(function(e){u(e)}).catch(function(r){v(r.message||'Gagal memilih foto'),C(!1)})},"
        "style:{position:'absolute',left:24,bottom:34,backgroundColor:'rgba(255,255,255,0.92)',borderRadius:22,paddingHorizontal:18,paddingVertical:12}},"
        "l.default.createElement(n.Text,{style:{color:'#111',fontWeight:'bold',fontSize:15}},'Galeri')),"
        "l.default.createElement(n.Text,{style:{position:'absolute',right:24,bottom:44,color:'#fff',fontWeight:'bold',fontSize:15}},'Kamera'),")
    # --- global error: tampilkan, jangan langsung keluar ---
    s += ("\n;(function(){try{var EU=(typeof globalThis!=='undefined'?globalThis:this).ErrorUtils;"
          "if(EU&&EU.setGlobalHandler)EU.setGlobalHandler(function(e,f){try{__r(1).Alert.alert('Error aplikasi',"
          "String(e&&e.message||e)+'\\nAplikasi tetap dibuka. Tutup-buka lagi bila layar tidak bergerak.')}catch(_){}})}catch(e){}})();")
    return s

def main():
    VER = os.environ.get("FUEL_APK_VERSION", "")
    if not pf.VER_RE.match(VER): raise SystemExit("set FUEL_APK_VERSION")
    src, out, dex = sys.argv[1], sys.argv[2], sys.argv[3]
    zin = zipfile.ZipFile(src)
    s = patch_bundle(zin.read("assets/index.android.bundle").decode("utf8"), VER)
    man = pf.patch_manifest(zin.read("AndroidManifest.xml"), VER, pf.version_code(VER))
    newdex = open(dex, "rb").read()
    with zipfile.ZipFile(out, "w") as zout:
        for info in zin.infolist():
            if info.filename.startswith("META-INF/") and info.filename.upper().endswith((".SF", ".RSA", ".DSA", ".EC", "MANIFEST.MF")):
                continue
            data = (s.encode("utf8") if info.filename == "assets/index.android.bundle"
                    else man if info.filename == "AndroidManifest.xml"
                    else newdex if info.filename == "classes3.dex"
                    else zin.read(info.filename))
            zi = zipfile.ZipInfo(info.filename, date_time=info.date_time)
            zi.compress_type = info.compress_type; zi.external_attr = info.external_attr
            zout.writestr(zi, data)
    print("patched ->", out, VER)

if __name__ == "__main__":
    main()
