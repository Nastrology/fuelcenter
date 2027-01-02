#!/usr/bin/env python3
"""Patch bundle 9.15 -> 9.16: tab native Flowmeter FT (foto awal+akhir wajib,
kamera/galeri, antre offline) posting ke /api/flowmeter-ft/simpan."""
import sys

VER = "9.16"
COMP = r"""
function FMFT(e){var s=e.session;
var st=function(v){return (0,a.default)(r.useState(v),2)};
var A=st(''),awal=A[0],setAwal=A[1],K=st(''),akhir=K[0],setAkhir=K[1];
var PA=st(null),fotoA=PA[0],setFotoA=PA[1],PK=st(null),fotoK=PK[0],setFotoK=PK[1];
var CA=st(!1),camA=CA[0],setCamA=CA[1],CK=st(!1),camK=CK[0],setCamK=CK[1];
var SH=st(1),shift=SH[0],setShift=SH[1];
var FT=st(s.profile.ft||''),ft=FT[0],setFt=FT[1];
var TG=st(new Date(Date.now()+8*3600*1000).toISOString().slice(0,10)),tanggal=TG[0],setTanggal=TG[1];
var MS=st(''),msg=MS[0],setMsg=MS[1],BS=st(!1),busy=BS[0],setBusy=BS[1];
var AN=st(0),antre=AN[0],setAntre=AN[1];
var UI=_r(416);
function b64(path){return fetch('file://'+path).then(function(x){return x.blob()}).then(function(b){return new Promise(function(res,rej){var fr=new FileReader();fr.onload=function(){res(String(fr.result))};fr.onerror=rej;fr.readAsDataURL(b)})})}
function kirim(d){return fetch('https://fuelppabib.web.id/api/flowmeter-ft/simpan',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+s.token},body:JSON.stringify(d)}).then(function(x){return x.json().catch(function(){return{}}).then(function(j){if(!x.ok)throw new Error(j.error||('HTTP '+x.status));return j})})}
function antreBaca(){return _r(_d[14]).getJSON('fmft.antre',[]).then(function(v){return Array.isArray(v)?v:[]}).catch(function(){return[]})}
function antreSimpan(v){setAntre(v.length);return _r(_d[14]).setJSON('fmft.antre',v)}
function kirimAntre(){return antreBaca().then(function(q){setAntre(q.length);if(!q.length)return null;var sisa=[];var chain=Promise.resolve();q.forEach(function(d){chain=chain.then(function(){return kirim(d).catch(function(){sisa.push(d)})})});return chain.then(function(){return antreSimpan(sisa)}).then(function(){if(!sisa.length)setMsg('Antre offline terkirim semua.')})})}
r.useEffect(function(){kirimAntre()},[]);
function simpan(){var a=parseFloat(String(awal).replace(',','.')),k=parseFloat(String(akhir).replace(',','.'));
if(!String(ft).trim())return setMsg('FT wajib diisi.');
if(!isFinite(a)||!isFinite(k))return setMsg('Flow awal dan akhir wajib angka.');
if(k<a)return setMsg('Flow akhir tidak boleh lebih kecil dari flow awal.');
if(!fotoA)return setMsg('Foto flow awal wajib.');
if(!fotoK)return setMsg('Foto flow akhir wajib.');
setBusy(!0);setMsg('Mengirim...');
Promise.all([b64(fotoA.path),b64(fotoK.path)]).then(function(f){
var d={ft:String(ft).trim().toUpperCase(),tanggal:tanggal,shift:shift,flow_awal:a,flow_akhir:k,foto_awal:f[0],foto_akhir:f[1],client_id:'FMFT-APK-'+Date.now()+'-'+Math.random().toString(36).slice(2,10)};
return kirim(d).then(function(j){setBusy(!1);setMsg('Tersimpan. Qty '+j.qty+' L'+(j.duplikat?' (sudah pernah masuk)':''));setFotoA(null);setFotoK(null);setAwal('');setAkhir('')})
.catch(function(err){return antreBaca().then(function(q){q.push(d);return antreSimpan(q)}).then(function(){setBusy(!1);setMsg('Belum terkirim ('+err.message+'). Masuk antre offline, terkirim otomatis saat online.')})});
}).catch(function(err){setBusy(!1);setMsg('Foto tidak bisa dibaca: '+err.message)})}
var qty=(isFinite(parseFloat(awal))&&isFinite(parseFloat(akhir)))?(parseFloat(akhir)-parseFloat(awal))+' L':'-';
var inp={backgroundColor:'#fff',borderWidth:1,borderColor:'#cbd5e1',borderRadius:12,padding:13,fontSize:17,marginBottom:10,color:'#13235b'};
var lbl={fontWeight:'bold',marginTop:10,marginBottom:6,color:'#13235b'};
var btn={backgroundColor:'#13235b',borderRadius:12,padding:14,alignItems:'center',marginBottom:8};
var btnT={color:'#fff',fontWeight:'bold',fontSize:16};
function fotoBtn(label,foto,setFoto,setCam){return foto?r.default.createElement(UI.PhotoPreview,{path:foto.path,onRetake:function(){setFoto(null)}}):
r.default.createElement(l.View,null,
r.default.createElement(l.Pressable,{onPress:function(){setCam(!0)},style:btn},r.default.createElement(l.Text,{style:btnT},'Kamera — '+label)),
r.default.createElement(l.Pressable,{onPress:function(){_r(424).pickFromGallery().then(setFoto).catch(function(err){setMsg(err.message||'Gagal memilih foto')})},style:btn},r.default.createElement(l.Text,{style:btnT},'Galeri — '+label)))}
return r.default.createElement(l.ScrollView,{keyboardShouldPersistTaps:'handled',contentContainerStyle:{padding:16,paddingBottom:110}},
r.default.createElement(l.Text,{style:{fontSize:22,fontWeight:'bold',color:'#13235b'}},'Flowmeter FT'),
r.default.createElement(l.Text,{style:{color:'#64748b',marginBottom:8}},'Flow awal + akhir, foto wajib dua-duanya.'),
antre?r.default.createElement(l.Text,{style:{color:'#8a5a00',fontWeight:'bold',marginBottom:8}},'Antre offline: '+antre+' data'):null,
r.default.createElement(l.Text,{style:lbl},'Fuel Truck'),
r.default.createElement(l.TextInput,{value:ft,onChangeText:setFt,autoCapitalize:'characters',style:inp}),
r.default.createElement(l.Text,{style:lbl},'Tanggal (YYYY-MM-DD)'),
r.default.createElement(l.TextInput,{value:tanggal,onChangeText:setTanggal,style:inp}),
r.default.createElement(l.Text,{style:lbl},'Shift'),
r.default.createElement(l.View,{style:{flexDirection:'row',marginBottom:6}},
[1,2].map(function(n){return r.default.createElement(l.Pressable,{key:n,onPress:function(){setShift(n)},style:{flex:1,padding:13,borderRadius:12,marginRight:n===1?8:0,alignItems:'center',backgroundColor:shift===n?'#c8102e':'#e2e8f0'}},r.default.createElement(l.Text,{style:{fontWeight:'bold',fontSize:16,color:shift===n?'#fff':'#13235b'}},'Shift '+n))})),
r.default.createElement(l.Text,{style:lbl},'Flow Awal'),
r.default.createElement(l.TextInput,{value:awal,onChangeText:setAwal,keyboardType:'numeric',style:inp,placeholder:'angka flowmeter awal'}),
r.default.createElement(l.Text,{style:lbl},'Foto Flow Awal (wajib)'),
fotoBtn('Foto Awal',fotoA,setFotoA,setCamA),
r.default.createElement(l.Text,{style:lbl},'Flow Akhir'),
r.default.createElement(l.TextInput,{value:akhir,onChangeText:setAkhir,keyboardType:'numeric',style:inp,placeholder:'angka flowmeter akhir'}),
r.default.createElement(l.Text,{style:lbl},'Foto Flow Akhir (wajib)'),
fotoBtn('Foto Akhir',fotoK,setFotoK,setCamK),
r.default.createElement(l.Text,{style:{fontSize:24,fontWeight:'bold',textAlign:'center',padding:10,color:'#13235b'}},'Qty: '+qty),
r.default.createElement(l.Pressable,{onPress:busy?void 0:simpan,style:{backgroundColor:'#c8102e',borderRadius:14,padding:16,alignItems:'center'}},r.default.createElement(l.Text,{style:{color:'#fff',fontWeight:'bold',fontSize:17}},busy?'MENGIRIM...':'SIMPAN')),
msg?r.default.createElement(l.Text,{style:{marginTop:12,fontSize:15,color:'#13235b'}},msg):null,
r.default.createElement(UI.CameraModal,{visible:camA,title:'Foto flowmeter AWAL '+ft,onClose:function(){setCamA(!1)},onDone:function(x){setCamA(!1);setFotoA(x)}}),
r.default.createElement(UI.CameraModal,{visible:camK,title:'Foto flowmeter AKHIR '+ft,onClose:function(){setCamK(!1)},onDone:function(x){setCamK(!1);setFotoK(x)}}))}
"""

def main():
    src, out = sys.argv[1], sys.argv[2]
    s = open(src, encoding="utf8").read()
    def rep(old, new):
        nonlocal s
        assert s.count(old) == 1, f"{s.count(old)}x: {old[:80]}"
        s = s.replace(old, new)
    rep("e.APP_VERSION='9.15'", f"e.APP_VERSION='{VER}'")
    # force updater versi tertanam
    rep("V='9.15'", f"V='{VER}'")
    # komponen + tab baru
    rep("var h=[['isi','Isi BBM','gas-station'],['transfer','Transfer','swap-horizontal-bold'],['fm','FM Akhir','counter'],['data','Data','cloud-sync-outline'],['akun','Akun','account-circle-outline']];",
        COMP + "\nvar h=[['isi','Isi BBM','gas-station'],['transfer','Transfer','swap-horizontal-bold'],['fm','FM Akhir','counter'],['fmft','Flowmeter','counter'],['data','Data','cloud-sync-outline'],['akun','Akun','account-circle-outline']];")
    rep("'akun'===I?r.default.createElement(m.default,{session:s,onLogout:E}):null)",
        "'akun'===I?r.default.createElement(m.default,{session:s,onLogout:E}):null,'fmft'===I?r.default.createElement(FMFT,{session:s}):null)")
    assert "flowmeter-ft/simpan" in s and "FMFT-APK-" in s
    open(out, "w", encoding="utf8").write(s)
    print("patched bundle ->", out, len(s))

if __name__ == "__main__":
    main()
