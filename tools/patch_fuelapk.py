#!/usr/bin/env python3
"""Patch the Android field app (Fuel SS6 APK, JavaScriptCore bundle = plain JS) like the web app:
FM tab = FM AWAL + photo and FM AKHIR + photo (events 'fmawal' + 'fm'); Transfer: tank sounded is always the login FT.
Patch #9 stops the direct SS6 refuel submit while BBM is held (tahanBBM): refuelVia resolves at once and the
record flows through the FuelCenter sync leg only; login/reads still use the SS6 API.
Usage: patch_fuelapk.py <in.apk> <out-unsigned.apk>     (version from env FUEL_APK_VERSION, e.g. 9.4.3)
       patch_fuelapk.py --bundle <in.bundle> <out.bundle>  (only the JS bundle, for testing)
Every replacement must match exactly once, else nothing is written.
Also sets AndroidManifest versionName = version and versionCode = version_code(version) (binary XML edited in place).
Sign afterwards with tools/build_fuelapk.sh (zipalign + apksigner)."""
import sys, zipfile, os, re, struct

def _env(k):
    for l in open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".env")):
        if l.startswith(k + "="): return l.split("=", 1)[1].strip()
    raise SystemExit(k + " missing in .env")
SYNC_URL = "https://fuel.nastrology.my.id/sync"
DL_PREFIX = "https://dl.nastrology.my.id/fuel-web/"   # the only place the update checker may send the user to
FM_MAX = 10                                          # max digits of a flowmeter reading (server column numeric(14,2))
VER_RE = re.compile(r"^\d+(\.\d+){1,3}$")

def version_code(ver):
    """9.4.3 -> 9040300 (a*1e6 + b*1e4 + c*1e2 + d): increases exactly like the checker's newer() while parts 2-4 are < 100.
    The vendor build has versionCode 94, so every patched build is higher (Android refuses a lower versionCode as an update)."""
    p = [int(x) for x in ver.split(".")] + [0, 0, 0]
    if not all(x < 100 for x in p[1:4]) or p[0] > 2000: raise SystemExit("version parts after the first must be < 100: " + ver)
    return p[0] * 1000000 + p[1] * 10000 + p[2] * 100 + p[3]

def patch_bundle(s, VER, APP_KEY):
    def rep(old, new):
        nonlocal s
        assert s.count(old) == 1, f"patch does not match exactly once ({s.count(old)}): {old[:90]}"
        s = s.replace(old, new, 1)
    Q = "(0,_r(d[10]).queueSheetRecord)"
    REC = "{waktu:(0,_r(d[9]).stamp)((new Date).toISOString()),site:_r(d[11]).SITES[u.siteId]?_r(d[11]).SITES[u.siteId].name:'',nrp:u.profile.nrp,nama:u.profile.nama,ft:u.profile.ft,"
    # 0. the shared NumField accepts an optional maxLength and passes it to its TextInput (undefined = no limit, as before)
    rep("x=e.auto,C=e.onFocus,T=(0,_r(d[6]).useT)().C", "x=e.auto,C=e.onFocus,ML=e.maxLength,T=(0,_r(d[6]).useT)().C")
    rep("l.default.createElement(n.TextInput,{ref:t,value:s,editable:!E,", "l.default.createElement(n.TextInput,{ref:t,value:s,editable:!E,maxLength:ML,")
    # 1. FM state + validation (both numbers, max FM_MAX digits each: a longer value overflowed the server column and blocked the queue)
    rep("H=G[0],q=G[1],J=(0,_r(d[9]).toNumber)(x),Q=''===x?'Isi flowmeter akhir':null===J?'Angka tidak valid':'',",
        "H=G[0],q=G[1],FA0=(0,a.useState)(''),FA1=(0,n.default)(FA0,2),FA=FA1[0],setFA=FA1[1],PA0=(0,a.useState)(null),PA1=(0,n.default)(PA0,2),PA=PA1[0],setPA=PA1[1],"
        "SA0=(0,a.useState)(!1),SA1=(0,n.default)(SA0,2),SA=SA1[0],setSA=SA1[1],J=(0,_r(d[9]).toNumber)(x),xa=(0,_r(d[9]).toNumber)(FA),"
        f"fal=String(FA).replace(/\\D/g,'').length>{FM_MAX},fkl=String(x).replace(/\\D/g,'').length>{FM_MAX},"
        f"Q=''===FA?'Isi flowmeter awal':null===xa?'Flowmeter awal bukan angka':fal?'Flowmeter awal maks. {FM_MAX} digit':"
        f"''===x?'Isi flowmeter akhir':null===J?'Angka tidak valid':fkl?'Flowmeter akhir maks. {FM_MAX} digit':J<xa?'Flowmeter akhir lebih kecil dari awal':'',")
    # 2. camera opener for the awal photo
    rep("W({kind:'bad',text:'Izin kamera ditolak. Izinkan kamera di pengaturan HP.'});case 3:case\"end\":return e.stop()}},null,null,null,Promise)};return a.default.createElement(r.View,{style:{flex:1}},a.default.createElement(r.ScrollView,{ref:h.ref",
        "W({kind:'bad',text:'Izin kamera ditolak. Izinkan kamera di pengaturan HP.'});case 3:case\"end\":return e.stop()}},null,null,null,Promise)},"
        "MA=function(){return t.default.async(function(e){for(;;)switch(e.prev=e.next){case 0:return r.Keyboard.dismiss(),e.next=1,t.default.awrap(o());case 1:if(!e.sent){e.next=2;break}setSA(!0),e.next=3;break;case 2:W({kind:'bad',text:'Izin kamera ditolak. Izinkan kamera di pengaturan HP.'});case 3:case\"end\":return e.stop()}},null,null,null,Promise)}"
        ";return a.default.createElement(r.View,{style:{flex:1}},a.default.createElement(r.ScrollView,{ref:h.ref")
    # 3. save: both photos required, two events
    rep("case 1:if(I){n.next=2;break}return n.abrupt(\"return\",W({kind:'bad',text:'Ambil foto angka flowmeter dulu.'}));case 2:return z(!0),e=(0,_r(d[7]).fixForRecord)(),n.next=3,t.default.awrap(" + Q + "('fm',",
        "case 1:if(!PA)return n.abrupt(\"return\",W({kind:'bad',text:'Ambil foto flowmeter AWAL dulu.'}));if(I){n.next=2;break}return n.abrupt(\"return\",W({kind:'bad',text:'Ambil foto flowmeter AKHIR dulu.'}));"
        "case 2:return z(!0),e=(0,_r(d[7]).fixForRecord)(),n.next=3,t.default.awrap(" + Q + "('fmawal'," + REC + "fmAwal:xa,keterangan:'',lat:e?e.lat:'',lon:e?e.lon:'',akurasi:e?e.acc:''},PA.path).then(function(){return " + Q + "('fm',")
    rep("akurasi:e?e.acc:''},I.path));case 3:", "akurasi:e?e.acc:''},I.path)}));case 3:")
    rep("title:'FM akhir tersimpan',text:u.profile.ft+' \\xb7 '+(0,_r(d[9]).fmtNum)(J)+'. Foto & data",
        "title:'FM awal & akhir tersimpan',text:u.profile.ft+' \\xb7 '+(0,_r(d[9]).fmtNum)(xa)+' \\u2192 '+(0,_r(d[9]).fmtNum)(J)+'. Kedua foto & data")
    rep("w(''),F(''),M(null),q(!1);", "w(''),F(''),M(null),setFA(''),setPA(null),q(!1);")
    # 4. form fields (both max FM_MAX characters)
    CAM = ("a.default.createElement(r.Pressable,{onPress:MA,style:[p.photoBtn,H&&!PA&&{borderColor:f.bad}]},a.default.createElement(_r(d[8]).Icon,{name:\"camera-plus-outline\",size:42,color:f.primary}),"
           "a.default.createElement(r.Text,{style:p.photoText},\"Ambil foto flowmeter AWAL\"),a.default.createElement(r.Text,{style:c.small},\"Wajib \\xb7 foto dikecilkan otomatis agar hemat kuota\"))")
    rep("a.default.createElement(_r(d[8]).NumField,{label:\"Flowmeter akhir FT\",unit:\"L\",icon:\"counter\",value:x,onChange:w,error:H?Q:'',onFocus:function(){return h.scrollTo('fm',120)}}),I?",
        f"a.default.createElement(_r(d[8]).NumField,{{label:\"Flowmeter AWAL FT\",unit:\"L\",icon:\"counter\",value:FA,onChange:setFA,maxLength:{FM_MAX},error:H&&(''===FA||null===xa||fal)?Q:'',onFocus:function(){{return h.scrollTo('fm',120)}}}}),"
        "PA?a.default.createElement(_r(d[8]).PhotoPreview,{path:PA.path,onRetake:MA}):" + CAM + ","
        f"a.default.createElement(_r(d[8]).NumField,{{label:\"Flowmeter AKHIR FT\",unit:\"L\",icon:\"counter\",value:x,onChange:w,maxLength:{FM_MAX},error:H&&''!==FA&&null!==xa&&!fal?Q:'',onFocus:function(){{return h.scrollTo('fm',120)}}}}),I?")
    rep("\"Ambil foto angka flowmeter\"),", "\"Ambil foto flowmeter AKHIR\"),")
    rep("a.default.createElement(_r(d[8]).CameraModal,{visible:B,title:'Foto flowmeter '+u.profile.ft,onClose:function(){return O(!1)},onDone:function(e){O(!1),M(e)}}))",
        "a.default.createElement(_r(d[8]).CameraModal,{visible:B,title:'Foto flowmeter AKHIR '+u.profile.ft,onClose:function(){return O(!1)},onDone:function(e){O(!1),M(e)}}),"
        "a.default.createElement(_r(d[8]).CameraModal,{visible:SA,title:'Foto flowmeter AWAL '+u.profile.ft,onClose:function(){return setSA(!1)},onDone:function(e){setSA(!1),setPA(e)}}))")
    # 5. pending badge counts fmawal too
    rep("return'transfer'===e.type||'fm'===e.type}", "return'transfer'===e.type||'fm'===e.type||'fmawal'===e.type}")
    # 6. Transfer: tank sounded = login FT; switch removed
    rep("ye='ft'===fe?s.profile.ft:ce?ce.tangkiTera||ce.tandon:'',", "ye=s.profile.ft||'',")
    rep("a.default.createElement(n.Text,{style:[g.label,{marginBottom:6,marginLeft:4}]},\"Tangki yang ditera\"),a.default.createElement(_r(d[9]).Segmented,{value:fe,onChange:de,options:[['tandon','TANDON '+(ce.tangkiTera||ce.tandon),'database'],['ft','FT '+s.profile.ft,'tanker-truck']]}),",
        "a.default.createElement(n.Text,{style:[g.label,{marginBottom:6,marginLeft:4}]},\"Tangki yang ditera: FT \"+s.profile.ft+\" (dari login)\"),")
    rep("e.APP_VERSION='9.4'", "e.APP_VERSION='" + VER + "'")
    # 7. sync target automatic + SPREADSHEET menu hidden
    rep("e.DEFAULT_SHEET_URL='https://script.google.com/macros/s/AKfycbxqd8aJ17f0ZwuVh2EYVBx5rgohHV6PEh7Xf6GeAhxn90HxyAIbixtj_lD6wdciwKSTgQ/exec',e.DEFAULT_SHEET_KEY='SS6-FUEL-RESYNC'",
        "e.DEFAULT_SHEET_URL='" + SYNC_URL + "',e.DEFAULT_SHEET_KEY='" + APP_KEY + "'")
    rep("c.meta.sheetUrl||(c.meta.sheetUrl=_r(_d[6]).DEFAULT_SHEET_URL),c.meta.sheetKey||(c.meta.sheetKey=_r(_d[6]).DEFAULT_SHEET_KEY)",
        "c.meta.sheetUrl=_r(_d[6]).DEFAULT_SHEET_URL,c.meta.sheetKey=_r(_d[6]).DEFAULT_SHEET_KEY")
    rep('l.default.createElement(_r(_d[11]).Btn,{title:"SPREADSHEET",icon:"google-spreadsheet",kind:"ghost",onPress:function(){return F(!0)},style:{marginBottom:10}}),', '')
    rep('{k:"sheet",title:"Spreadsheet",url:"Google Apps Script"}', '{k:"sheet",title:"Server FuelCenter",url:"fuel.nastrology.my.id"}')
    # 7b. main screen (component E): bottom menu (tab list h, next to Isi BBM / Transfer / FM / Data / Akun) gets a "Penerimaan"
    #     item (accessibilityLabel PENERIMAAN, tanker icon in the primary colour). It is not a tab: tapping it opens TERIMA_URL in
    #     the phone's browser via RN Linking (l = react-native in this module).
    TERIMA_URL = "https://fuel.nastrology.my.id/terima"
    rep("['data','Data','cloud-sync-outline'],['akun','Akun','account-circle-outline']];function E(e)",
        "['terima','Penerimaan','tanker-truck'],['data','Data','cloud-sync-outline'],['akun','Akun','account-circle-outline']];function E(e)")
    rep("return r.default.createElement(l.Pressable,{key:n,onPress:function(){return C(n)},style:k.tab}",
        "return r.default.createElement(l.Pressable,{key:n,onPress:function(){if('terima'!==n)return C(n);l.Linking.openURL('" + TERIMA_URL + "').catch(function(){"
        "l.Alert.alert('Tidak bisa membuka browser','Buka manual: " + TERIMA_URL + "')})},accessibilityLabel:'terima'===n?'PENERIMAAN':void 0,style:k.tab}")
    rep("r.default.createElement(_r(_d[20]).Icon,{name:o,size:23,color:s?S.primaryInk:S.tabInk})",
        "r.default.createElement(_r(_d[20]).Icon,{name:o,size:23,color:s?S.primaryInk:'terima'===n?S.primary:S.tabInk})")
    rep("r.default.createElement(l.Text,{style:[k.tabText,{color:s?S.ink:S.tabInk}]},u))})))}var y=",
        "r.default.createElement(l.Text,{numberOfLines:1,adjustsFontSizeToFit:!0,style:[k.tabText,{color:s?S.ink:S.tabInk},'terima'===n&&{fontSize:10.5,color:S.primary}]},u))})))}var y=")
    # 8. update check: on start and whenever the app comes back to the foreground (max every 6 h) read the server's
    #    version.json; if newer, offer UPDATE which opens the APK download (Android then asks to install it; data stays).
    #    Only a well-formed version and an .apk on our download folder are accepted (anything else in version.json is ignored).
    assert s.endswith("__r(0);"), "unexpected bundle tail"
    RN_ID = re.compile(r"\},(\d+),\[[0-9,]*\]\);?\n?__d\(").search(s, s.index("get AppRegistry(){return r(d[")).group(1)
    URL_RE = "/^" + DL_PREFIX.replace(".", "\\.").replace("/", "\\/") + "[A-Za-z0-9._-]+\\.apk$/"
    s += ("\n;(function(){try{var RN=__r(" + RN_ID + "),V='" + VER + "',U='" + SYNC_URL.rsplit('/', 1)[0] + "/app/version.json',last=0,shown='';"
          "function newer(a,b){a=String(a).split('.').map(Number);b=String(b).split('.').map(Number);for(var i=0;i<Math.max(a.length,b.length);i++){var x=a[i]||0,y=b[i]||0;if(x!==y)return x>y}return false}"
          "function okUrl(u){return typeof u==='string'&&" + URL_RE + ".test(u)&&u.indexOf('/..')<0}"
          "function chk(){var now=Date.now();if(now-last<216e5)return;last=now;fetch(U+'?t='+now,{headers:{'cache-control':'no-cache'}}).then(function(r){return r.json()}).then(function(j){"
          "if(!j||!/^\\d+(\\.\\d+){1,3}$/.test(String(j.version||''))||!okUrl(j.url)||!newer(j.version,V)||shown===j.version)return;shown=j.version;"
          "RN.Alert.alert('Update aplikasi tersedia','Versi '+j.version+' (sekarang '+V+').'+(j.notes?'\\n'+String(j.notes).slice(0,500):'')+'\\n\\nKetuk UPDATE untuk mengunduh, lalu pasang file-nya. Data di HP tidak hilang.',"
          "[{text:'Nanti',style:'cancel'},{text:'UPDATE',onPress:function(){if(okUrl(j.url))RN.Linking.openURL(j.url)}}])}).catch(function(){last=0})}"
          "setTimeout(chk,8000);RN.AppState.addEventListener('change',function(st){if(st==='active')chk()})}catch(e){}})();")
    # 9. stop the direct SS6 refuel submit while BBM is held (tahanBBM): the field app sends every
    #    Isi BBM twice — DIRECT to the SS6 API via refuelVia (POST /home) and SYNC to FuelCenter as a
    #    refuel event. The server hold only gates the sync leg, so a held row still landed in SS6.
    #    9a. refreshConfig maps tahanBBM into the cached config AND mirrors it onto the shared global
    #        (g.__fcTahanBBM); loadCachedConfig restores it from the persisted config too. The API
    #        client module cannot import the config module (not in its deps), so the global is the bridge.
    #    9b. refuelVia resolves at once while the flag is set, without calling the SS6 API — Ip()
    #        reports "sent" and the record flows through the sync leg only (queue -> refuel event ->
    #        /sync -> bbm_review). Login, validate, units, locations, fuelTrucks, history and
    #        changePassword still use the SS6 API untouched; while the hold is OFF the direct submit
    #        works exactly as before.
    rep("blokirKembar:!!n.blokirKembar,master:n.master||{},lastHm:n.lastHm||{},title:n.title,version:n.version||1},s=Date.now(),l.next=3,",
        "blokirKembar:!!n.blokirKembar,tahanBBM:!!n.tahanBBM,master:n.master||{},lastHm:n.lastHm||{},title:n.title,version:n.version||1},g.__fcTahanBBM=!!n.tahanBBM,s=Date.now(),l.next=3,")
    rep("(n=u.sent)&&(o=n.cfg,s=n.at,v())",
        "(n=u.sent)&&(o=n.cfg,s=n.at,g.__fcTahanBBM=!!(o&&o.tahanBBM),v())")
    rep("refuelVia:function(e,t){return s.default.async(function(r){for(;;)switch(r.prev=r.next){case 0:return r.next=1,s.default.awrap(j(e,'POST','/home',R(t),_r(_d[11]).POST_TIMEOUT_MS)",
        "refuelVia:function(e,t){if(g.__fcTahanBBM)return Promise.resolve({message:\"Ditahan - menunggu review admin\"});return s.default.async(function(r){for(;;)switch(r.prev=r.next){case 0:return r.next=1,s.default.awrap(j(e,'POST','/home',R(t),_r(_d[11]).POST_TIMEOUT_MS)")
    return s

# ---------- binary AndroidManifest.xml: versionCode / versionName ----------
ATTR_VERSION_CODE, ATTR_VERSION_NAME = 0x0101021B, 0x0101021C
def patch_manifest(d, ver_name, ver_code):
    """Set android:versionCode (int, in place) and android:versionName (new string appended to the UTF-16/UTF-8 string pool,
    the attribute pointed at it). Pure struct editing of the AXML chunks; refuses anything it does not recognise."""
    d = bytearray(d)
    t, hs, size = struct.unpack_from("<HHI", d, 0); assert (t, hs, size) == (3, 8, len(d)), "not a binary XML file"
    pt, phs, psize, n, nstyle, flags, sstart, ystart = struct.unpack_from("<HHIIIIII", d, 8)
    assert pt == 1 and phs == 28 and nstyle == 0 and ystart == 0, "unexpected string pool layout"
    utf8 = bool(flags & 0x100)
    if utf8:
        b = ver_name.encode("utf8"); assert len(b) < 128
        enc = bytes([len(ver_name), len(b)]) + b + b"\0"
    else:
        enc = struct.pack("<H", len(ver_name)) + ver_name.encode("utf-16-le") + b"\0\0"
    pool_end = 8 + psize
    offs = list(struct.unpack_from(f"<{n}I", d, 8 + 28))
    # the string data may end with alignment padding: cut it after the last string, append the new string, re-pad to 4
    data = bytes(d[8 + sstart:pool_end])
    last_end = 0
    for o in offs:                      # end of the last real string = where the padding starts
        if utf8:
            p = o; p += 2 if data[p] & 0x80 else 1; bl = data[p]; p += 1
            if bl & 0x80: bl = ((bl & 0x7F) << 8) | data[p]; p += 1
            e = p + bl + 1
        else:
            cl = struct.unpack_from("<H", data, o)[0]; p = o + 2
            if cl & 0x8000: cl = ((cl & 0x7FFF) << 16) | struct.unpack_from("<H", data, p)[0]; p += 2
            e = p + cl * 2 + 2
        last_end = max(last_end, e)
    data = data[:last_end]
    new_idx = n
    offs.append(len(data)); data += enc
    data += b"\0" * (-len(data) % 4)
    new_sstart = 28 + 4 * (n + 1)
    pool = struct.pack("<HHIIIIII", 1, 28, new_sstart + len(data), n + 1, 0, flags, new_sstart, 0) + struct.pack(f"<{n + 1}I", *offs) + data
    out = bytearray(d[:8]) + pool + d[pool_end:]
    struct.pack_into("<I", out, 4, len(out))
    # resource id map -> which string indices name versionCode / versionName
    pos, ids = 8 + len(pool), []
    done = set()
    while pos < len(out):
        ct, chs, csz = struct.unpack_from("<HHI", out, pos)
        if ct == 0x0180:
            ids = list(struct.unpack_from(f"<{(csz - chs) // 4}I", out, pos + chs))
        elif ct == 0x0102:              # start element
            a_start, a_size, a_count = struct.unpack_from("<HHH", out, pos + chs + 8)
            for k in range(a_count):
                ap = pos + chs + a_start + k * a_size
                name = struct.unpack_from("<I", out, ap + 4)[0]
                rid = ids[name] if name < len(ids) else 0
                if rid == ATTR_VERSION_CODE:
                    assert out[ap + 15] in (0x10, 0x11), "versionCode is not an int"
                    struct.pack_into("<I", out, ap + 16, ver_code); done.add("code")
                elif rid == ATTR_VERSION_NAME:
                    assert out[ap + 15] == 0x03, "versionName is not a string"
                    struct.pack_into("<I", out, ap + 8, new_idx); struct.pack_into("<I", out, ap + 16, new_idx); done.add("name")
            if done == {"code", "name"}: break
        pos += csz
    assert done == {"code", "name"}, "versionCode/versionName attribute not found"
    return bytes(out)

def main():
    VER = os.environ.get("FUEL_APK_VERSION", "")
    if not VER_RE.match(VER): raise SystemExit("set FUEL_APK_VERSION (e.g. 9.4.3), got " + repr(VER))
    APP_KEY = _env("SYNC_APP_KEY")
    if sys.argv[1] == "--bundle":
        s = patch_bundle(open(sys.argv[2], encoding="utf8").read(), VER, APP_KEY)
        open(sys.argv[3], "w", encoding="utf8").write(s); print("patched bundle ->", sys.argv[3]); return
    src, out = sys.argv[1], sys.argv[2]
    zin = zipfile.ZipFile(src)
    s = patch_bundle(zin.read("assets/index.android.bundle").decode("utf8"), VER, APP_KEY)
    man = patch_manifest(zin.read("AndroidManifest.xml"), VER, version_code(VER))
    with zipfile.ZipFile(out, "w") as zout:
        for info in zin.infolist():
            if info.filename.startswith("META-INF/") and info.filename.upper().endswith((".SF", ".RSA", ".DSA", ".EC", "MANIFEST.MF")):
                continue                     # old signature: re-signed later
            data = (s.encode("utf8") if info.filename == "assets/index.android.bundle"
                    else man if info.filename == "AndroidManifest.xml" else zin.read(info.filename))
            zi = zipfile.ZipInfo(info.filename, date_time=info.date_time); zi.compress_type = info.compress_type; zi.external_attr = info.external_attr
            zout.writestr(zi, data)
    print("patched ->", out, "version", VER, "versionCode", version_code(VER))

if __name__ == "__main__":
    main()
