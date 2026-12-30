#!/usr/bin/env python3
"""Patch FUEL APK 9.11 -> 9.12: menu Data dapat segment LAPORAN.

Teman lihat daftar form/laporan sendiri + status (Menunggu admin /
Menunggu GL / Sudah GL ACC). Setelah GL ACC tombol DOWNLOAD aktif:
server memberi token unduh 5 menit, file laporan HTML dibuka browser HP
(JWT user tidak masuk URL). Sebelum ACC tombol terkunci.
Data dari GET /api/presisi/rekapan-forms (sudah terfilter per user di
server: admin/SCM semua; pembuat, fuelman pendamping, operator, dan GL
tujuan melihat formnya. Status APPROVE/APPROVED = Sudah GL ACC).
Usage: FUEL_APK_VERSION=9.12 patch_fuelapk912.py <in-9.11.apk> <out-unsigned.apk>
       patch_fuelapk912.py --bundle <in.bundle> <out.bundle>
Every replacement must match exactly once. Sign with the 9.8/9.9 key.
"""
import sys, os, zipfile, importlib.util

_spec = importlib.util.spec_from_file_location(
    "pf", os.path.join(os.path.dirname(os.path.abspath(__file__)), "patch_fuelapk.py"))
pf = importlib.util.module_from_spec(_spec); _spec.loader.exec_module(pf)

# Komponen LAPORAN disuntik ke modul Data (435): l=React, r=react-native,
# _r(d[8])=UI (Btn/Icon/Segmented), _r(d[13])=AsyncStorage (dep ditambah).
LAPORAN_JS = r"""
function fcLapAcc(f){return f.status==='APPROVE'||f.status==='APPROVED'}
function fcLapStatus(f){return fcLapAcc(f)?'Sudah GL ACC':f.status==='DONE CHECK'?'Menunggu GL':'Menunggu admin'}
function fcLapJwt(session){
  function exp(t){try{var p=String(t).split('.')[1].replace(/-/g,'+').replace(/_/g,'/');
    while(p.length%4)p+='=';
    var C='ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/',o='',i,n;
    for(i=0;i<p.length;i+=4){n=(C.indexOf(p[i])<<18)|((C.indexOf(p[i+1])&63)<<12)|
      ((p[i+2]==='='?0:C.indexOf(p[i+2])&63)<<6)|(p[i+3]==='='?0:C.indexOf(p[i+3])&63);
      o+=String.fromCharCode((n>>16)&255);
      if(p[i+2]!=='=')o+=String.fromCharCode((n>>8)&255);
      if(p[i+3]!=='=')o+=String.fromCharCode(n&255);}
    return JSON.parse(o).exp||0}catch(e){return 0}}
  return (_r(d[13]).default||_r(d[13])).getItem('fuel.fcToken').then(function(t){
    if(t&&exp(t)*1000>Date.now()+60000)return t;
    if(!session||!session.token)throw new Error('Sesi FuelCenter tidak ada, login ulang.');
    return fetch('https://fuelppabib.web.id/api/auth/exchange',{method:'POST',
      headers:{'Content-Type':'application/json'},
      body:JSON.stringify({ss6Token:session.token,siteId:'BIB'})})
      .then(function(res){return res.json().catch(function(){return{}}).then(function(j){
        if(!res.ok||!j.token)throw new Error(j.error||'Gagal tukar token');
        (_r(d[13]).default||_r(d[13])).setItem('fuel.fcToken',j.token).catch(function(){});
        return j.token;});});
  });
}
function fcLapApi(session,path,method){
  return fcLapJwt(session).then(function(tok){
    return fetch('https://fuelppabib.web.id/api'+path,{method:method||'GET',
      headers:{'Content-Type':'application/json',Authorization:'Bearer '+tok}})
      .then(function(res){return res.json().catch(function(){return{}}).then(function(j){
        if(res.status===401)(_r(d[13]).default||_r(d[13])).removeItem('fuel.fcToken').catch(function(){});
        if(!res.ok)throw new Error(j.error||('HTTP '+res.status));
        return j;});});
  });
}
function fcLaporan(e){
  var session=e.session;
  var st=(0,l.useState)(null),rows=st[0],setRows=st[1];
  var er=(0,l.useState)(''),err=er[0],setErr=er[1];
  var bs=(0,l.useState)(''),busy=bs[0],setBusy=bs[1];
  function muat(){setErr('');fcLapApi(session,'/presisi/rekapan-forms')
    .then(function(j){setRows(Array.isArray(j)?j:[]);})
    .catch(function(x){setRows([]);setErr(String(x&&x.message||x));});}
  (0,l.useEffect)(function(){muat();},[]);
  function unduh(f){
    if(!fcLapAcc(f)||busy)return;
    setBusy(f.id);setErr('');
    fcLapApi(session,'/presisi/rekapan-form/'+encodeURIComponent(f.id)+'/download-token','POST')
      .then(function(j){return r.Linking.openURL('https://fuelppabib.web.id'+j.url);})
      .catch(function(x){setErr(String(x&&x.message||x));})
      .then(function(){setBusy('');});
  }
  if(rows===null)return l.default.createElement(r.View,{style:{padding:24,alignItems:'center'}},
    l.default.createElement(r.ActivityIndicator,{size:'large'}),
    l.default.createElement(r.Text,{style:{marginTop:10}},'Memuat laporan…'));
  return l.default.createElement(r.FlatList,{data:rows,keyExtractor:function(f){return String(f.id)},
    contentContainerStyle:{padding:16,paddingTop:8,paddingBottom:40},
    ListHeaderComponent:l.default.createElement(r.View,null,
      l.default.createElement(r.Text,{style:{fontWeight:'700',fontSize:16,marginBottom:4}},'Laporan saya'),
      l.default.createElement(r.Text,{style:{color:'#667085',marginBottom:10}},
        'Form refueling kamu. Download aktif setelah GL ACC.'),
      err?l.default.createElement(r.Text,{style:{color:'#b42318',marginBottom:10}},err):null,
      l.default.createElement(_r(d[8]).Btn,{title:'MUAT ULANG',icon:'refresh',onPress:muat})),
    ListEmptyComponent:l.default.createElement(r.View,{style:{alignItems:'center',padding:24}},
      l.default.createElement(r.Text,null,'Belum ada laporan. Buat form dulu di tab FM.')),
    renderItem:function(x){var f=x.item,acc=fcLapAcc(f);
      return l.default.createElement(r.View,{style:{backgroundColor:'#fff',borderWidth:1,borderColor:'#d7dee8',
        borderRadius:12,padding:14,marginTop:10}},
        l.default.createElement(r.Text,{style:{fontWeight:'800',fontSize:16}},
          f.ft+' · '+String(f.tanggal).slice(0,10)+' · Shift '+f.shift),
        l.default.createElement(r.Text,{style:{color:'#667085',marginTop:2}},f.nomor||''),
        l.default.createElement(r.Text,{style:{marginTop:6,fontWeight:'700',
          color:acc?'#137333':f.status==='DONE CHECK'?'#9a5b00':'#b42318'}},fcLapStatus(f)),
        f.gl?l.default.createElement(r.Text,{style:{color:'#667085'}},'GL: '+f.gl):null,
        l.default.createElement(_r(d[8]).Btn,{title:acc?'DOWNLOAD LAPORAN':'DOWNLOAD (setelah GL ACC)',
          icon:'download',disabled:!acc||busy===f.id,loading:busy===f.id,
          onPress:function(){unduh(f);},style:{marginTop:10}}));}});
}
"""

def patch_bundle(s, VER):
    def rep(old, new):
        nonlocal s
        assert s.count(old) == 1, f"patch does not match exactly once ({s.count(old)}): {old[:90]}"
        s = s.replace(old, new, 1)
    rep("e.APP_VERSION='9.11'", "e.APP_VERSION='" + VER + "'")
    rep("V='9.11'", "V='" + VER + "'")
    # segment LAPORAN di menu Data + render-nya
    rep("['riwayat','RIWAYAT','history']]", "['riwayat','RIWAYAT','history'],['laporan','LAPORAN','file-download-outline']]")
    rep("'antrean'===c?l.default.createElement(o,null):'terkirim'===c?l.default.createElement(i,null):l.default.createElement(s,{session:t})",
        "'antrean'===c?l.default.createElement(o,null):'terkirim'===c?l.default.createElement(i,null):'laporan'===c?l.default.createElement(fcLaporan,{session:t}):l.default.createElement(s,{session:t})")
    # suntik komponen sebelum akhir modul Data (435) + tambah dep AsyncStorage (363)
    rep("},435,[429,3,76,23,24,130,1,426,416,415,430,431,425]);",
        LAPORAN_JS + "},435,[429,3,76,23,24,130,1,426,416,415,430,431,425,363]);")
    return s

def main():
    VER = os.environ.get("FUEL_APK_VERSION", "")
    if not pf.VER_RE.match(VER): raise SystemExit("set FUEL_APK_VERSION (e.g. 9.12), got " + repr(VER))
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
