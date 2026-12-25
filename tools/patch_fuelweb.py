#!/usr/bin/env python3
"""Patch the iPhone web app (fuel-web, minified app.js) so the FM tab records FM AWAL + FM AKHIR, each with its own photo.
Usage: patch_fuelweb.py <source fuel-web dir> <output dir>.

THREE sources are supported, detected from app.js / index.html:
- VENDOR: the vendor original (Kn="9.5", no fc-build). Applies patches #0-#11 (FM awal photo, transfer tank,
  sync target, Penerimaan tab opening /terima in a new tab). Source MUST be /var/www/fuel-web.backup-20261116-1054.
- V96: the v9.6 build (Kn="9.6", fc-build e84b7d635e37) produced by the vendor run. Applies ONLY the terima
  patches #12-#17 (in-app receiving screen, Ut() receiving loop, fc auth). It does NOT re-apply #0-#11.
- V3A72: the live build 3a723d1cccac (the V96 output). Applies ONLY the hold patch #21 (tahan penerimaan).
  It does NOT re-apply #0-#20.
- VDC83: the live build dc837cc94c66 (the V3A72 output). Applies ONLY patch #22 (hide the Penerimaan tab while held).
  It does NOT re-apply #0-#21.
- V92B2: the live build 92b2a0d97a52 (the VDC83 output). Applies ONLY patch #23 (stop the direct SS6 refuel
  submit while BBM is held). It does NOT re-apply #0-#22.
- V9EA14: the live build 9ea14c9ef877 (already contains #0-#24, the Penerimaan tab hidden). Applies ONLY patch #25
  (photo of the flowmeter akhir on the Transfer tab). It does NOT re-apply #0-#24.
- V20261224: the live build 202612241040. Applies ONLY patch #26 (login fallback: when SS6 refuses the
  NRP + password, try the FuelCenter password an admin set in PENGGUNA via /fc-api/auth/field-login;
  the session then has no SS6 token, transfer/FM/penerimaan run on the FuelCenter JWT).
- V6EAD: a live Kn="9.6" build with fcTerima+fcFieldLogin (6eadfcc997d4, later re-served as
  4b7465e6f858, same content). Applies patch #27 + #28 (Chat Fuel Center: icon logo TTD + badge,
  panel dikecilin/ditutup; teman pilih admin, bongkaran admin/GL, admin/GL semua) + #29 anti-flicker
  (NetInfo debounce 3 dtk, resync event jaringan maks 1x/15 dtk, Sinkron hanya bila ada antrean).
  (9.9 parity with the APK: Kn="9.9", FM Akhir button BUAT FORM + sounding closing + operator/fuelman
  pendamping on the fm record, Transfer FM awal editable, Spreadsheet box hidden in Data).
  Deploy with tools/deploy_fuelweb.sh; phones reload to the new build (update check + SW above).
- VCHAT: the live Kn="9.9" build already containing fcChat two-pane (list maxHeight 150).
  Applies ONLY patch #30 (chat satu kolom gaya WhatsApp: daftar online full -> klik nama ->
  percakapan full + tombol kembali), replacing the fcChat block verbatim from
  tools/fuelweb_terima.js. Deploy sama seperti di atas; HP reload sendiri.
Every replacement must match exactly once, else nothing is written. The input dir is never modified.

Cache / update design (Cloudflare forces "max-age=14400" on .js, so app.js and sw.js may sit in the browser cache for 4 h;
index.html is served "no-cache" and not cached by Cloudflare):
- BUILD = sha256(patched app.js)[:12]. index.html loads app.js?v=BUILD and registers sw.js?v=BUILD, so a new build is a new URL
  that no browser or Cloudflare cache holds (Cloudflare keys its cache on the query string).
- index.html carries <meta name="fc-build" content="BUILD"> = the build this page actually runs (same hash as the app.js URL it loaded).
- The update check fetches index.html?__chk=<now> with cache:'no-store' (the service worker lets __chk requests through untouched),
  reads fc-build from it and reloads when it differs. The reload re-fetches index.html (no-cache) -> the new app.js?v= URL -> new code.
- The service worker (rewritten, not the vendor one) is network-first with cache:'no-cache' (revalidates even when the HTTP cache
  says fresh), its cache name contains BUILD (old caches are deleted on activate), it caches only OK same-origin responses, and it
  never touches .apk downloads or the __chk probe. Offline: cached copy, navigations fall back to the cached index.html.
- Reload only when nothing would be lost: no input the user typed into still holds a value, no camera dialog (input type=file) is
  open, no unsaved photo preview (data: image) is on screen, and the keyboard is not open. Otherwise retry every minute.

Fase 3 (terima) notes:
- #12 Ic(): a receiving event stores photos:[id1,id2] (array) and NO record.id (saveReceiving field=true rejects rec.id).
  Other event types are unchanged (photo:r||null, record.id=n).
- #13 Ut(): batch path excludes receiving events entirely (they are only sent by the photo loop, with fcJwt);
  batch deletion is gated on statuses[eid].ok===true for receiving (U2); receiving events acked with an error are
  marked GAGAL + lastError. Photo loop: receiving events (photos.length===2) go through fcSendRecv() (fcJwt,
  statuses as the success signal, one session refresh + retry, photo-missing -> GAGAL, never sent, never mutates
  record.keterangan — N-B2); other event types keep their exact old behaviour.
- #14 injects tools/fuelweb_terima.js (fc helpers + fcTerima screen) verbatim, right before eC().
- #15 cC: fc state (from fuel.fcToken/fuel.fcUser) + auto exchange on login; renders fcTerima on tab "terima";
  tab Penerimaan is inactive (grey, opacity .45, Ji.alert message) when a logged-in user may not input.
- #16 M_(): optional sub prop for the camera subtitle (used by the sample-photo modal).
- #17 FCT() + window.open removal: ONLY when env FUELWEB_REMOVE_FCT=1 (step 3.5, after 3.2-3.4 pass).

Fase 4 (history + pemulihan) notes:
- #14 (same injection) now also carries fcRecvHist (sub-tab PENERIMAAN) + fcRecvQueue
  (recovery section) + fcTerima edit mode (editEvent prop; save overwrites the same eid,
  never a new event; draft is not written while editing).
- #18 cC: fcEdit state + onRecvEdit(ev) -> setFcEdit(ev) + switch to tab "terima";
  editEvent/onEditDone passed to fcTerima.
- #19 zp: 4th sub-tab PENERIMAAN (fcRecvHist, GET /fc-api/fuel/PENERIMAAN + ?mine=1 for
  FUELMAN); onRecvEdit passed to rC. ANTREAN/TERKIRIM/RIWAYAT untouched.
- #20 rC: ListFooterComponent fcRecvQueue — section "Penerimaan belum terkirim" with
  GAGAL / MENUNGGU PERBAIKAN rows (l.recvStatus + l.lastError) + PERBAIKI/HAPUS.
  The rest of ANTREAN is untouched.
"""
import hashlib, re, shutil, sys, os

def _env(k):
    for l in open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".env")):
        if l.startswith(k + "="): return l.split("=", 1)[1].strip()
    raise SystemExit(k + " missing in .env")
src, out = sys.argv[1], sys.argv[2]
s = open(f"{src}/app.js", encoding="utf8").read()
idx = open(f"{src}/index.html", encoding="utf8").read()
VENDOR = 'Kn="9.5"' in s and "fc-build" not in idx
V96 = 'Kn="9.6"' in s and 'fc-build" content="e84b7d635e37"' in idx
V3A72 = 'Kn="9.6"' in s and 'fc-build" content="3a723d1cccac"' in idx
VDC83 = 'Kn="9.6"' in s and 'fc-build" content="dc837cc94c66"' in idx
V92B2 = 'Kn="9.6"' in s and 'fc-build" content="92b2a0d97a52"' in idx
V9EA14 = 'Kn="9.6"' in s and 'fc-build" content="9ea14c9ef877"' in idx
V20261224 = 'Kn="9.6"' in s and 'fc-build" content="202612241040"' in idx
_m = re.search(r'fc-build" content="([0-9a-z]+)"', idx)
SRC_BUILD = _m.group(1) if _m else ""
V6EAD = 'Kn="9.6"' in s and 'function fcTerima(' in s and 'function fcHold(' in s and 'function fcChat(' not in s
VCHAT = 'Kn="9.9"' in s and 'function fcChat(' in s and 'maxHeight: 150' in s and 'viewRef' not in s
assert VENDOR or V96 or V3A72 or VDC83 or V92B2 or V9EA14 or V20261224 or V6EAD or VCHAT, "source is neither the vendor original (9.5, no fc-build) nor v9.6 (build e84b7d635e37) nor a live Kn=9.6 build with fcTerima+fcFieldLogin (patch #27+#28 source) nor a live Kn=9.9 build with two-pane fcChat (patch #30 source)"
def rep(old, new):
    global s
    assert s.count(old) == 1, f"patch does not match exactly once ({s.count(old)}): {old[:80]}"
    s = s.replace(old, new, 1)
def irep(old, new):
    global idx
    assert idx.count(old) == 1, f"index.html patch does not match exactly once ({idx.count(old)}): {old[:80]}"
    idx = idx.replace(old, new, 1)
def logo_uri():
    svg = open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "api", "public", "img", "qr-logo.svg"), encoding="utf8").read()
    m = re.search(r'href="data:image/png;base64,([A-Za-z0-9+/=]+)"', svg)
    assert m, "qr-logo.svg: PNG logo TTD tidak ditemukan"
    return "data:image/png;base64," + m.group(1)

if VENDOR:
    SYNC_URL, APP_KEY = "https://fuel.nastrology.my.id/sync", _env("SYNC_APP_KEY")
    FM_MAX = 10   # max digits of a flowmeter reading (server column numeric(14,2); a longer value would poison the sync queue)
    EV = ('{waktu:mt(new Date().toISOString()),site:fe[e.siteId]?fe[e.siteId].name:"",nrp:e.profile.nrp,nama:e.profile.nama,ft:e.profile.ft,'
          'fmAwal:xa,keterangan:"",lat:A?A.lat:"",lon:A?A.lon:"",akurasi:A?A.acc:""}')
    CAM = ('Ee.default.createElement(Ne,{onPress:MA,style:[o.photoBtn,k&&!PA&&{borderColor:r.bad}]},Ee.default.createElement(ye,{name:"camera-plus-outline",size:42,color:r.primary}),'
           'Ee.default.createElement(P,{style:o.photoText},"Ambil foto flowmeter AWAL"),Ee.default.createElement(P,{style:n.small},"Wajib \\xB7 foto dikecilkan otomatis agar hemat kuota"))')
    # 0. the shared number field (cn) accepts an optional maxLength and passes it to its TextInput (undefined = no limit, as before)
    rep('onFocus:f},b){let{C:y}=ge(),S=ve(sr),p=Pe(),[m,h]=(0,C.useState)(!1);return',
        'onFocus:f,maxLength:ML},b){let{C:y}=ge(),S=ve(sr),p=Pe(),[m,h]=(0,C.useState)(!1);return')
    rep('C.default.createElement(ql,{ref:b,value:o,editable:!c,', 'C.default.createElement(ql,{ref:b,value:o,editable:!c,maxLength:ML,')
    # 1. state: FM awal value, its photo, its camera dialog; validation covers both numbers (incl. max FM_MAX digits)
    rep('[k,v]=(0,Ee.useState)(!1),x=dn(u),T=u===""?"Isi flowmeter akhir":x===null?"Angka tidak valid":"",',
        '[k,v]=(0,Ee.useState)(!1),[FA,setFA]=(0,Ee.useState)(""),[PA,setPA]=(0,Ee.useState)(null),[SA,setSA]=(0,Ee.useState)(!1),x=dn(u),xa=dn(FA),'
        f'fal=String(FA).replace(/\\D/g,"").length>{FM_MAX},fkl=String(u).replace(/\\D/g,"").length>{FM_MAX},'
        f'T=FA===""?"Isi flowmeter awal":xa===null?"Flowmeter awal bukan angka":fal?"Flowmeter awal maks. {FM_MAX} digit":'
        f'u===""?"Isi flowmeter akhir":x===null?"Angka tidak valid":fkl?"Flowmeter akhir maks. {FM_MAX} digit":x<xa?"Flowmeter akhir lebih kecil dari awal":"",')
    # 2. camera permission + open for the awal photo
    rep('Izinkan kamera di pengaturan HP."})},D=async()=>{if(v(!0),T)',
        'Izinkan kamera di pengaturan HP."})},MA=async()=>{ir.dismiss(),await eC()?setSA(!0):w({kind:"bad",text:"Izin kamera ditolak. Izinkan kamera di pengaturan HP."})},D=async()=>{if(v(!0),T)')
    # 3. save: both photos required; two events (fmawal + fm), each carrying its own photo
    rep('if(!b)return w({kind:"bad",text:"Ambil foto angka flowmeter dulu."});h(!0);let A=oa();await Ic("fm",{',
        'if(!PA)return w({kind:"bad",text:"Ambil foto flowmeter AWAL dulu."});if(!b)return w({kind:"bad",text:"Ambil foto flowmeter AKHIR dulu."});h(!0);let A=oa();await Ic("fmawal",' + EV + ',PA.path);await Ic("fm",{')
    rep('title:"FM akhir tersimpan",text:e.profile.ft+" \\xB7 "+ee(x)+".', 'title:"FM awal & akhir tersimpan",text:e.profile.ft+" \\xB7 "+ee(xa)+" \\u2192 "+ee(x)+".')
    rep('c(""),f(""),y(null),v(!1)};', 'c(""),f(""),y(null),setFA(""),setPA(null),v(!1)};')
    # 4. form: FM awal field + photo above the FM akhir field (error text: awal problems show on awal, the rest on akhir); both max FM_MAX chars
    rep('Ee.default.createElement(cn,{label:"Flowmeter akhir FT",unit:"L",icon:"counter",value:u,onChange:c,error:k?T:"",onFocus:()=>l.scrollTo("fm",120)}),b?',
        f'Ee.default.createElement(cn,{{label:"Flowmeter AWAL FT",unit:"L",icon:"counter",value:FA,onChange:setFA,maxLength:{FM_MAX},error:k&&(FA===""||xa===null||fal)?T:"",onFocus:()=>l.scrollTo("fm",120)}}),'
        'PA?Ee.default.createElement(W4,{path:PA.path,onRetake:MA}):' + CAM + ','
        f'Ee.default.createElement(cn,{{label:"Flowmeter AKHIR FT",unit:"L",icon:"counter",value:u,onChange:c,maxLength:{FM_MAX},error:k&&FA!==""&&xa!==null&&!fal?T:"",onFocus:()=>l.scrollTo("fm",120)}}),b?')
    rep('"Ambil foto angka flowmeter"),', '"Ambil foto flowmeter AKHIR"),')
    rep('title:"Foto flowmeter "+e.profile.ft,onClose:()=>p(!1),onDone:A=>{p(!1),y(A)}}))}',
        'title:"Foto flowmeter AKHIR "+e.profile.ft,onClose:()=>p(!1),onDone:A=>{p(!1),y(A)}}),Ee.default.createElement(U4,{visible:SA,title:"Foto flowmeter AWAL "+e.profile.ft,onClose:()=>setSA(!1),onDone:A=>{setSA(!1),setPA(A)}}))}')
    rep('Kn="9.5"', 'Kn="9.6"')
    rep('Foto & data dikirim ke spreadsheet saat ada internet.', 'Kedua foto & data dikirim ke spreadsheet saat ada internet.')
    # 5. the pending-data badge also counts the new fmawal events (otherwise an unsent FM awal would be invisible there)
    rep('sheetbox.filter(p=>p.type==="transfer"||p.type==="fm").length', 'sheetbox.filter(p=>p.type==="transfer"||p.type==="fm"||p.type==="fmawal").length')
    # 6. Transfer: the tank that is sounded (ditera) is always the FT chosen at login; the TANDON/FT switch is removed
    rep('ue=oe==="ft"?e.profile.ft:X?X.tangkiTera||X.tandon:"",', 'ue=e.profile.ft||"",')
    rep('z.default.createElement(P,{style:[n.label,{marginBottom:6,marginLeft:4}]},"Tangki yang ditera"),z.default.createElement(Xn,{value:oe,onChange:Z,options:[["tandon","TANDON "+(X.tangkiTera||X.tandon),"database"],["ft","FT "+e.profile.ft,"tanker-truck"]]}),',
        'z.default.createElement(P,{style:[n.label,{marginBottom:6,marginLeft:4}]},"Tangki yang ditera: FT "+e.profile.ft+" (dari login)"),')
    # 7. sync target is automatic (FuelCenter server + embedded app key) and the SPREADSHEET menu is hidden
    rep('vc="<SHEETS_SCRIPT_KEY>"', 'vc=' + repr(APP_KEY).replace("'", '"'))
    s = s.replace('cp="<APPS_SCRIPT_URL>', 'cp_old="<APPS_SCRIPT_URL>', 1)
    rep('cp_old="', 'cp=' + '"' + SYNC_URL + '",cp_old="')
    rep('O.meta.sheetUrl||(O.meta.sheetUrl=cp),O.meta.sheetKey||(O.meta.sheetKey=vc)', 'O.meta.sheetUrl=cp,O.meta.sheetKey=vc')
    rep('L.default.createElement(Se,{title:"SPREADSHEET",icon:"google-spreadsheet",kind:"ghost",onPress:()=>d(!0),style:{marginBottom:10}}),', '')
    rep('{k:"sheet",title:"Spreadsheet",url:"Google Apps Script"}', '{k:"sheet",title:"Server FuelCenter",url:"fuel.nastrology.my.id"}')
    # 10. main screen (cC): bottom menu (tab bar uC, next to Isi BBM / Transfer / FM / Data / Akun) gets a "Penerimaan" item
    #     (accessibilityLabel PENERIMAAN, tanker icon in the primary colour). It is not a tab: tapping it opens TERIMA_URL in a new
    #     browser tab (window.open _blank; in an iOS home-screen web app that opens Safari / an in-app Safari sheet, the app stays).
    #     If the browser blocks the popup, the same tab navigates there (iOS standalone shows an out-of-scope URL in a Safari sheet).
    TERIMA_URL = "https://fuel.nastrology.my.id/terima"
    rep('["data","Data","cloud-sync-outline"],["akun","Akun","account-circle-outline"]];function cC(',
        '["terima","Penerimaan","tanker-truck"],["data","Data","cloud-sync-outline"],["akun","Akun","account-circle-outline"]];'
        'function FCT(){var u="' + TERIMA_URL + '",w=null;try{w=window.open(u,"_blank")}catch(e){}if(w){try{w.opener=null}catch(e){}}else location.href=u}'
        'function cC(')
    rep('U.default.createElement(Ne,{key:p,onPress:()=>l(p),style:i.tab}',
        'U.default.createElement(Ne,{key:p,onPress:()=>p==="terima"?FCT():l(p),accessibilityLabel:p==="terima"?"PENERIMAAN":void 0,style:i.tab}')
    rep('U.default.createElement(ye,{name:h,size:23,color:g?n.primaryInk:n.tabInk})',
        'U.default.createElement(ye,{name:h,size:23,color:g?n.primaryInk:p==="terima"?n.primary:n.tabInk})')
    rep('U.default.createElement(P,{style:[i.tabText,{color:g?n.ink:n.tabInk}]},m))})))}var fC',
        'U.default.createElement(P,{numberOfLines:1,style:[i.tabText,{color:g?n.ink:n.tabInk},p==="terima"&&{fontSize:10.5,color:n.primary}]},m))})))}var fC')

    BUILD = hashlib.sha256(s.encode("utf8")).hexdigest()[:12]
    # 8. index.html: versioned app.js / sw.js URLs, build id, auto-update script (see the module docstring)
    irep('<meta charset="utf-8">', f'<meta charset="utf-8">\n<meta name="fc-build" content="{BUILD}">')
    irep('<script src="app.js"></script>', f'<script src="app.js?v={BUILD}"></script>')
    irep("navigator.serviceWorker.register('sw.js')", f"navigator.serviceWorker.register('sw.js?v={BUILD}')")
    UPD = """<script>(function(){var B='%BUILD%',busy=false,pending=null,lastChk=0,typed=[];
document.addEventListener('input',function(e){var t=e.target;if(t&&typed.indexOf(t)<0)typed.push(t);},true);
function unsaved(){
 if(document.querySelector('input[type=file]'))return true;
 if(document.querySelector('img[src^="data:image"]'))return true;
 var a=document.activeElement;if(a&&/^(INPUT|TEXTAREA)$/.test(a.tagName))return true;
 for(var i=typed.length-1;i>=0;i--){var t=typed[i];if(!document.documentElement.contains(t)){typed.splice(i,1);continue;}if(String(t.value||'').trim()!=='')return true;}
 return false;}
function reload(v){try{var k='fc-reload-'+v,n=+(sessionStorage.getItem(k)||0);if(n>=2)return;sessionStorage.setItem(k,n+1);}catch(e){}
 if(navigator.serviceWorker&&navigator.serviceWorker.getRegistration){navigator.serviceWorker.getRegistration().then(function(r){if(r)return r.update();}).catch(function(){}).then(function(){location.reload();});}else location.reload();}
function tryApply(){if(pending&&document.visibilityState==='visible'&&!unsaved()){var v=pending;pending=null;reload(v);}}
function check(){var now=Date.now();if(busy||!navigator.onLine||now-lastChk<60000)return;busy=true;lastChk=now;
 fetch('index.html?__chk='+now,{cache:'no-store',credentials:'same-origin'}).then(function(r){return r.ok?r.text():'';}).then(function(h){busy=false;
  var m=/name="fc-build" content="([0-9a-f]+)"/.exec(h||'');if(m&&m[1]!==B){pending=m[1];tryApply();}}).catch(function(){busy=false;});}
document.addEventListener('visibilitychange',function(){if(document.visibilityState==='visible'){check();tryApply();}});
setTimeout(check,5000);setInterval(function(){if(document.visibilityState!=='visible')return;if(pending)tryApply();else if(Date.now()-lastChk>=900000)check();},60000);})();</script>""".replace("%BUILD%", BUILD)
    # 11. desktop web view: the phone-shaped app is centred in a column (max 560px) on wide screens, soft shadow on a neutral backdrop;
    #     phones are untouched (rules only apply >= 768px). index.html only: the APK bundle is not affected.
    irep("</style>", """@media (min-width:768px){
html{background:#E7EAF0}
body{background:#E7EAF0;display:flex;justify-content:center}
#root{width:100%;max-width:560px;background:#fff;box-shadow:0 0 0 1px rgba(16,41,74,.06),0 12px 48px rgba(16,41,74,.18);transform:translateZ(0);overflow:hidden}
}
html{-webkit-tap-highlight-color:transparent}
</style>""")
    irep("</body>", UPD + "\n</body>")
elif V96:
    # ---- V96: terima patches #12-#17 (PLAN.md fase 3) ----
    TERIMA_JS = open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "fuelweb_terima.js"), encoding="utf8").read().replace("__FC_LOGO_URI__", logo_uri())
    assert "function fcTerima(" in TERIMA_JS and "function fcSendRecv(" in TERIMA_JS and "function fcRecvHist(" in TERIMA_JS and "function fcRecvQueue(" in TERIMA_JS, "fuelweb_terima.js is incomplete"
    # 12. Ic(): receiving events carry photos:[id1,id2] and NO record.id; other types unchanged.
    IC_OLD = 'function Ic(e,t,r){let n=Uo(),o={eid:e[0]+":"+n,type:e,record:{...t,id:n,device:O.meta.deviceId,appVersion:Kn},photo:r||null,createdAt:new Date().toISOString()};return O.sheetbox.push(o),await it(),Ut(),n}'
    IC_NEW = 'function Ic(e,t,r){let n=Uo(),ph=Array.isArray(r)?r:null,rec={...t,device:O.meta.deviceId,appVersion:Kn};if(e!=="receiving")rec.id=n;let o={eid:e[0]+":"+n,type:e,record:rec,photo:ph?null:r||null,photos:ph,createdAt:new Date().toISOString()};return O.sheetbox.push(o),await it(),Ut(),n}'
    rep(IC_OLD, IC_NEW)
    # 13. Ut(): receiving never goes through the batch path; batch deletion gated on statuses for
    #     receiving (U2); receiving events acked with an error are marked GAGAL. Photo loop: receiving
    #     events (2 photos) go through fcSendRecv() (fcJwt, statuses signal, session retry, N-B2);
    #     transfer/fm/fmawal keep their exact old behaviour.
    UT_OLD = 'function Ut(){if(!(!O.meta.sheetUrl||Cp)){Cp=!0;try{let e=Date.now()-yc*3600*1e3,t=O.queue.filter(l=>!l.reportedAt&&l.status!=="sending"&&(l.status==="held"||new Date(l.createdAt).getTime()<=e)),r=O.queue.filter(l=>l.reportedAt&&l.reportedStatus!==fa(l)),o=[...[...t.map(l=>({eid:"p:"+l.id,type:"pending",record:da(l)})),...r.map(l=>({eid:"u:"+l.id+":"+fa(l),type:"pending",record:da(l)}))],...O.sheetbox.filter(l=>!l.photo)].slice(0,40),i=O.queue.map(l=>l.id),a=[];if(o.length||i.length){let l=await cr({events:o.map(f3),ask:i,device:O.meta.deviceId}),s=new Set(l.done||[]),u=new Date().toISOString();O.queue.forEach(d=>{(s.has("p:"+d.id)||s.has("u:"+d.id+":"+fa(d)))&&(d.reportedAt=d.reportedAt||u,d.reportedStatus=fa(d))}),O.sheetbox=O.sheetbox.filter(d=>!s.has(d.eid));let c=l.statuses||{};O.queue.slice().forEach(d=>{let f=c[d.id];f&&f.status==="TERINPUT"&&Oc(d,"jembatan",f.keterangan||"Diinput lewat HP jembatan")}),a.push(s.size+" baris diperbarui")}for(let l of O.sheetbox.filter(s=>s.photo).slice(0,3)){let s="";try{s=await j4(l.photo)}catch{l.record.keterangan=(l.record.keterangan||"")+" [foto hilang di HP]",l.photo=null;continue}((await cr({events:[{...f3(l),photoB64:s}]},9e4)).done||[]).indexOf(l.eid)>-1&&(O.sheetbox=O.sheetbox.filter(c=>c.eid!==l.eid),V4(l.photo),a.push("1 foto terkirim"))}O.meta.lastSheetAt=new Date().toISOString(),O.meta.lastSheetMsg=a.join(", ")||"Tidak ada yang perlu dikirim"}catch(e){O.meta.lastSheetMsg="Gagal ke spreadsheet: "+(e.message||"tidak ada internet")}finally{Cp=!1,await it()}}}'
    UT_NEW = 'function Ut(){if(!(!O.meta.sheetUrl||Cp)){Cp=!0;try{fcMarkBlocked();let e=Date.now()-yc*3600*1e3,t=O.queue.filter(l=>!l.reportedAt&&l.status!=="sending"&&(l.status==="held"||new Date(l.createdAt).getTime()<=e)),r=O.queue.filter(l=>l.reportedAt&&l.reportedStatus!==fa(l)),o=[...[...t.map(l=>({eid:"p:"+l.id,type:"pending",record:da(l)})),...r.map(l=>({eid:"u:"+l.id+":"+fa(l),type:"pending",record:da(l)}))],...O.sheetbox.filter(l=>!l.photo&&l.type!=="receiving")].slice(0,40),i=O.queue.map(l=>l.id),a=[];if(o.length||i.length){let l=await cr({events:o.map(f3),ask:i,device:O.meta.deviceId}),s=new Set(l.done||[]),u=new Date().toISOString(),c=l.statuses||{};O.queue.forEach(d=>{(s.has("p:"+d.id)||s.has("u:"+d.id+":"+fa(d)))&&(d.reportedAt=d.reportedAt||u,d.reportedStatus=fa(d))}),O.sheetbox=O.sheetbox.filter(d=>!s.has(d.eid)||(d.type==="receiving"&&(!c[d.eid]||c[d.eid].ok!==!0)));O.sheetbox.forEach(d=>{if(d.type==="receiving"&&c[d.eid]&&c[d.eid].ok===!1){d.recvStatus="GAGAL",d.lastError=c[d.eid].error||"Ditolak server"}});O.queue.slice().forEach(d=>{let f=c[d.id];f&&f.status==="TERINPUT"&&Oc(d,"jembatan",f.keterangan||"Diinput lewat HP jembatan")}),a.push(s.size+" baris diperbarui")}for(let l of O.sheetbox.filter(s=>s.photo||(s.type==="receiving"&&s.photos&&s.photos.length===2)).slice(0,3)){if(l.type==="receiving"){if(fcSkip(l))continue;let b1="",b2="";try{b1=await j4(l.photos[0]);b2=await j4(l.photos[1])}catch{l.recvStatus="GAGAL",l.lastError="Foto hilang di HP, ambil ulang foto";await it();continue}let R=await fcSendRecv(l,b1,b2);if(R==="ok"){O.sheetbox=O.sheetbox.filter(c=>c.eid!==l.eid);V4(l.photos[0]);V4(l.photos[1]);a.push("1 penerimaan terkirim");await it()}else if(R==="gagal"){l.recvStatus="GAGAL";await it()}}else{let s="";try{s=await j4(l.photo)}catch{l.record.keterangan=(l.record.keterangan||"")+" [foto hilang di HP]",l.photo=null;continue}((await cr({events:[{...f3(l),photoB64:s}]},9e4)).done||[]).indexOf(l.eid)>-1&&(O.sheetbox=O.sheetbox.filter(c=>c.eid!==l.eid),V4(l.photo),a.push("1 foto terkirim"))}}O.meta.lastSheetAt=new Date().toISOString(),O.meta.lastSheetMsg=a.join(", ")||"Tidak ada yang perlu dikirim"}catch(e){O.meta.lastSheetMsg="Gagal ke spreadsheet: "+(e.message||"tidak ada internet")}finally{Cp=!1,await it()}}}'
    rep(UT_OLD, UT_NEW)
    # 14. inject the receiving screen + fc helpers verbatim, right before eC().
    EC_OLD = 'async function eC(){try{return await lr.check(lr.PERMISSIONS.CAMERA)?!0:await F4()}catch{return!1}}'
    rep(EC_OLD, TERIMA_JS.rstrip("\n") + "\n" + EC_OLD)
    # 15. cC: fc state + auto exchange on login; render fcTerima; badge counts receiving; tab inactive for non-input users.
    rep('b=_r();(0,U.useEffect)(()=>{J4(',
        'b=_r();let[fc,sfc]=(0,U.useState)(()=>{try{let t=localStorage.getItem("fuel.fcToken"),u=localStorage.getItem("fuel.fcUser");return t?{token:t,user:u?JSON.parse(u):null}:null}catch(e){return null}});'
        '(0,U.useEffect)(()=>{if(!e.token)return;fcExchange().then(sfc).catch(()=>{})},[e.token]);(0,U.useEffect)(()=>{J4(')
    rep('sheetbox.filter(p=>p.type==="transfer"||p.type==="fm"||p.type==="fmawal").length',
        'sheetbox.filter(p=>p.type==="transfer"||p.type==="fm"||p.type==="fmawal"||p.type==="receiving").length')
    rep('U.default.createElement(E,{style:S("fm")},U.default.createElement(Fp,{session:e,visible:a==="fm"})),a==="data"?',
        'U.default.createElement(E,{style:S("fm")},U.default.createElement(Fp,{session:e,visible:a==="fm"})),'
        'U.default.createElement(E,{style:S("terima")},U.default.createElement(fcTerima,{session:e,visible:a==="terima",fc:fc,onFc:sfc})),a==="data"?')
    rep('U.default.createElement(Ne,{key:p,onPress:()=>p==="terima"?FCT():l(p),accessibilityLabel:p==="terima"?"PENERIMAAN":void 0,style:i.tab}',
        'U.default.createElement(Ne,{key:p,onPress:()=>{if(p==="terima"){if(fc&&fc.user&&!fcCanInput(fc.user))Ji.alert("Penerimaan","Input penerimaan hanya untuk tim lapangan. Review dan edit lewat aplikasi utama.");else l("terima")}else l(p)},accessibilityLabel:p==="terima"?"PENERIMAAN":void 0,style:[i.tab,p==="terima"&&fc&&fc.user&&!fcCanInput(fc.user)&&{opacity:.45}]}')
    rep('U.default.createElement(ye,{name:h,size:23,color:g?n.primaryInk:p==="terima"?n.primary:n.tabInk})',
        'U.default.createElement(ye,{name:h,size:23,color:g?n.primaryInk:p==="terima"?(fc&&fc.user&&!fcCanInput(fc.user)?n.tabInk:n.primary):n.tabInk})')
    rep('U.default.createElement(P,{numberOfLines:1,style:[i.tabText,{color:g?n.ink:n.tabInk},p==="terima"&&{fontSize:10.5,color:n.primary}]},m))})))}var fC',
        'U.default.createElement(P,{numberOfLines:1,style:[i.tabText,{color:g?n.ink:n.tabInk},p==="terima"&&{fontSize:10.5,color:fc&&fc.user&&!fcCanInput(fc.user)?n.tabInk:n.primary}]},m))})))}var fC')
    # 16. M_(): optional sub prop for the camera subtitle (sample photo modal).
    rep('function M_({visible:e,onDone:t,onClose:r,title:n}){',
        'function M_({visible:e,onDone:t,onClose:r,title:n,sub:v}){')
    rep('C.default.createElement(P,{style:{color:"#ccc",textAlign:"center",marginBottom:24}},"Tekan tombol, kamera iPhone terbuka. Ambil foto angka flowmeter yang jelas."),',
        'C.default.createElement(P,{style:{color:"#ccc",textAlign:"center",marginBottom:24}},v||"Tekan tombol, kamera iPhone terbuka. Ambil foto angka flowmeter yang jelas."),')
    # 17. FCT() removal: ONLY with FUELWEB_REMOVE_FCT=1 (step 3.5, after 3.2-3.4 pass).
    if os.environ.get("FUELWEB_REMOVE_FCT") == "1":
        rep('function FCT(){var u="https://fuel.nastrology.my.id/terima",w=null;try{w=window.open(u,"_blank")}catch(e){}if(w){try{w.opener=null}catch(e){}}else location.href=u}function cC(',
            'function cC(')
    # ---- Fase 4 (PLAN.md §3.6 + §3.4 T5): history di tab Data + jalur pemulihan ----
    # 18. cC: state fcEdit (event yang sedang diperbaiki) + onRecvEdit ke zp +
    #     editEvent/onEditDone ke fcTerima.
    rep('let[fc,sfc]=(0,U.useState)(()=>{try{let t=localStorage.getItem("fuel.fcToken"),u=localStorage.getItem("fuel.fcUser");return t?{token:t,user:u?JSON.parse(u):null}:null}catch(e){return null}});',
        'let[fc,sfc]=(0,U.useState)(()=>{try{let t=localStorage.getItem("fuel.fcToken"),u=localStorage.getItem("fuel.fcUser");return t?{token:t,user:u?JSON.parse(u):null}:null}catch(e){return null}});'
        'let[fcEdit,setFcEdit]=(0,U.useState)(null);')
    rep('U.default.createElement(fcTerima,{session:e,visible:a==="terima",fc:fc,onFc:sfc})',
        'U.default.createElement(fcTerima,{session:e,visible:a==="terima",fc:fc,onFc:sfc,editEvent:fcEdit,onEditDone:function(){setFcEdit(null)}})')
    rep('a==="data"?U.default.createElement(zp,{session:e}):null',
        'a==="data"?U.default.createElement(zp,{session:e,onRecvEdit:function(ev){setFcEdit(ev);l("terima")}}):null')
    # 19. zp: sub-tab keempat PENERIMAAN (fcRecvHist) + onRecvEdit diteruskan ke rC.
    rep('function zp({session:e}){let[t,r]=(0,N.useState)("antrean"),n=At();',
        'function zp({session:e,onRecvEdit:g}){let[t,r]=(0,N.useState)("antrean"),n=At();')
    rep('["riwayat","RIWAYAT","history"]]',
        '["riwayat","RIWAYAT","history"],["penerimaan","PENERIMAAN","tanker-truck"]]')
    rep('t==="antrean"?N.default.createElement(rC,null):t==="terkirim"?N.default.createElement(nC,null):N.default.createElement(oC,{session:e}))}',
        't==="antrean"?N.default.createElement(rC,{onRecvEdit:g}):t==="terkirim"?N.default.createElement(nC,null):t==="riwayat"?N.default.createElement(oC,{session:e}):N.default.createElement(fcRecvHist,{session:e}))}')
    # 20. rC: footer "Penerimaan belum terkirim" (fcRecvQueue) — baris GAGAL /
    #     MENUNGGU PERBAIKAN + PERBAIKI/HAPUS. Hanya footer; isi ANTREAN tidak disentuh.
    rep('function rC(){let{C:e}=ge(),t=Pe(),r=ve(jp),n=At(),[o,i]=(0,N.useState)(!1),a=async f=>{',
        'function rC({onRecvEdit:g}){let{C:e}=ge(),t=Pe(),r=ve(jp),n=At(),[o,i]=(0,N.useState)(!1),a=async f=>{')
    rep('style:{flex:1}})))}})}function nC(){',
        'style:{flex:1}})))},ListFooterComponent:N.default.createElement(fcRecvQueue,{onRecvEdit:g})})}function nC(){')
    BUILD = hashlib.sha256(s.encode("utf8")).hexdigest()[:12]
    # index.html (v9.6): only the build references change; the update script + CSS from #8/#11 stay.
    irep('app.js?v=e84b7d635e37', f'app.js?v={BUILD}')
    irep('sw.js?v=e84b7d635e37', f'sw.js?v={BUILD}')
    irep('fc-build" content="e84b7d635e37"', f'fc-build" content="{BUILD}"')
    irep("var B='e84b7d635e37'", f"var B='{BUILD}'")
elif V3A72:
    # ---- V3A72: hold patch #21 (tahan penerimaan, APP_CFG.tahanPenerimaan) ----
    # Source is the live 3a723d1cccac build (already contains #0-#20). Only the hold is added:
    # fr() carries the flag in the cached /sync config (Ue, refreshed <= 5 min) and the exchange
    # user carries it too (fc.user.tahanPenerimaan, refreshed on login / token renewal).
    # 21a. fr(): the cached config gains the flag.
    rep('blokirKembar:!!t.blokirKembar,master:t.master||{},lastHm:t.lastHm||{},title:t.title,version:t.version||1}',
        'blokirKembar:!!t.blokirKembar,tahanPenerimaan:!!t.tahanPenerimaan,master:t.master||{},lastHm:t.lastHm||{},title:t.title,version:t.version||1}')
    # 21b. fcHold(): one check for the hold, from the exchange user or the cached config.
    #     (Same code as tools/fuelweb_terima.js — that file is the source of truth for future rebuilds.)
    rep('function fcCanInput(u){ return !!u && u.role === "FUELMAN" && u.mode === "RECEIVING" && u.boleh_terima === true; }',
        'function fcCanInput(u){ return !!u && u.role === "FUELMAN" && u.mode === "RECEIVING" && u.boleh_terima === true; }\n'
        '/* Penerimaan ditahan admin (APP_CFG.tahanPenerimaan): dari user hasil exchange (fc.user.tahanPenerimaan)\n'
        ' * atau dari config /sync yang di-cache bundle (Ue.tahanPenerimaan, segar <= 5 menit). */\n'
        'function fcHold(fc){ return !!(fc && fc.user && fc.user.tahanPenerimaan) || (typeof Ue !== "undefined" && !!Ue && !!Ue.tahanPenerimaan); }')
    # 21c. fcTerima: the form does not render while held; the message says why.
    rep('  var canInput = !(fc && fc.user && !fcCanInput(fc.user));',
        '  var canInput = !(fc && fc.user && !fcCanInput(fc.user)) && !fcHold(fc);')
    rep('"Input penerimaan hanya untuk tim lapangan. Review dan edit lewat aplikasi utama."));',
        'fcHold(fc) ? "Penerimaan sedang ditahan oleh admin. Input penerimaan baru tidak bisa disimpan sekarang." : "Input penerimaan hanya untuk tim lapangan. Review dan edit lewat aplikasi utama."));')
    # 21d. tab bar: the Penerimaan tab is inactive + alerts while held (checked before the input check).
    rep('U.default.createElement(Ne,{key:p,onPress:()=>{if(p==="terima"){if(fc&&fc.user&&!fcCanInput(fc.user))Ji.alert("Penerimaan","Input penerimaan hanya untuk tim lapangan. Review dan edit lewat aplikasi utama.");else l("terima")}else l(p)},accessibilityLabel:p==="terima"?"PENERIMAAN":void 0,style:[i.tab,p==="terima"&&fc&&fc.user&&!fcCanInput(fc.user)&&{opacity:.45}]}',
        'U.default.createElement(Ne,{key:p,onPress:()=>{if(p==="terima"){if(fcHold(fc))Ji.alert("Penerimaan","Penerimaan sedang ditahan oleh admin. Input penerimaan baru tidak bisa disimpan sekarang.");else if(fc&&fc.user&&!fcCanInput(fc.user))Ji.alert("Penerimaan","Input penerimaan hanya untuk tim lapangan. Review dan edit lewat aplikasi utama.");else l("terima")}else l(p)},accessibilityLabel:p==="terima"?"PENERIMAAN":void 0,style:[i.tab,p==="terima"&&(fcHold(fc)||(fc&&fc.user&&!fcCanInput(fc.user)))&&{opacity:.45}]}')
    rep('U.default.createElement(ye,{name:h,size:23,color:g?n.primaryInk:p==="terima"?(fc&&fc.user&&!fcCanInput(fc.user)?n.tabInk:n.primary):n.tabInk})',
        'U.default.createElement(ye,{name:h,size:23,color:g?n.primaryInk:p==="terima"?((fcHold(fc)||(fc&&fc.user&&!fcCanInput(fc.user)))?n.tabInk:n.primary):n.tabInk})')
    rep('U.default.createElement(P,{numberOfLines:1,style:[i.tabText,{color:g?n.ink:n.tabInk},p==="terima"&&{fontSize:10.5,color:fc&&fc.user&&!fcCanInput(fc.user)?n.tabInk:n.primary}]},m))})))}var fC',
        'U.default.createElement(P,{numberOfLines:1,style:[i.tabText,{color:g?n.ink:n.tabInk},p==="terima"&&{fontSize:10.5,color:(fcHold(fc)||(fc&&fc.user&&!fcCanInput(fc.user)))?n.tabInk:n.primary}]},m))})))}var fC')
    BUILD = hashlib.sha256(s.encode("utf8")).hexdigest()[:12]
    irep('app.js?v=3a723d1cccac', f'app.js?v={BUILD}')
    irep('sw.js?v=3a723d1cccac', f'sw.js?v={BUILD}')
    irep('fc-build" content="3a723d1cccac"', f'fc-build" content="{BUILD}"')
    irep("var B='3a723d1cccac'", f"var B='{BUILD}'")
elif VDC83:
    # ---- VDC83: hide the Penerimaan tab while held (patch #22) ----
    # Source is the live dc837cc94c66 build (already contains #21 fcHold). Only the tab is hidden:
    # the tab bar skips "terima" while fcHold(fc) is true; the #21 alert/dimming stays as a fallback
    # for a tab that is already on screen before the next render. The Data-tab history is untouched.
    rep('uC.map(([p,m,h])=>{let g=a===p;return ',
        'uC.map(([p,m,h])=>{if(p==="terima"&&fcHold(fc))return null;let g=a===p;return ')
    BUILD = hashlib.sha256(s.encode("utf8")).hexdigest()[:12]
    irep('app.js?v=dc837cc94c66', f'app.js?v={BUILD}')
    irep('sw.js?v=dc837cc94c66', f'sw.js?v={BUILD}')
    irep('fc-build" content="dc837cc94c66"', f'fc-build" content="{BUILD}"')
    irep("var B='dc837cc94c66'", f"var B='{BUILD}'")
elif V9EA14:
    # ---- V9EA14: photo of the flowmeter akhir on the Transfer tab (patch #25) ----
    # Source is the live 9ea14c9ef877 build. The Transfer tab (Dp) gets the same photo button / preview / camera as the
    # FM tab (Fp: Ne + photoBtn style tC, W4 preview, U4 camera, eC permission). The photo is required, like on the FM tab.
    # Ic("transfer", record, photo.path) makes it a photo event: Ut() sends it alone with photoB64 through the photo loop,
    # and the server (sync.js applyTransfer) stores it in transfers.foto_akhir. Older servers ignore the photo.
    rep('[oe,Z]=(0,z.useState)("tandon"),de=async()=>{g(!0);try{await fr(!0)}',
        '[oe,Z]=(0,z.useState)("tandon"),[fcTP,fcTPset]=(0,z.useState)(null),[fcTS,fcTSset]=(0,z.useState)(!1),fcTo=ve(tC),'
        'fcTM=async()=>{ir.dismiss(),await eC()?fcTSset(!0):k({kind:"bad",text:"Izin kamera ditolak. Izinkan kamera di pengaturan HP."})},'
        'de=async()=>{g(!0);try{await fr(!0)}')
    rep(':ce<=J?"Harus lebih besar dari FM awal ("+ee(J)+")":"",teraAwal:',
        ':ce<=J?"Harus lebih besar dari FM awal ("+ee(J)+")":"",foto:fcTP?"":"Ambil foto flowmeter akhir",teraAwal:')
    rep('akurasi:te?te.acc:""}),D(!1),_(!1),k({kind:"ok",title:"Transfer tersimpan"',
        'akurasi:te?te.acc:""},fcTP.path),D(!1),_(!1),fcTPset(null),k({kind:"ok",title:"Transfer tersimpan"')
    rep(r'z.default.createElement(cn,{label:"2 \xB7 Flowmeter akhir",unit:"L",icon:"counter",value:f,onChange:b,error:v?Ae.fmAkhir:"",onFocus:()=>A.scrollTo("fm",120)}),',
        r'z.default.createElement(cn,{label:"2 \xB7 Flowmeter akhir",unit:"L",icon:"counter",value:f,onChange:b,error:v?Ae.fmAkhir:"",onFocus:()=>A.scrollTo("fm",120)}),'
        r'fcTP?z.default.createElement(W4,{path:fcTP.path,onRetake:fcTM}):z.default.createElement(Ne,{onPress:fcTM,style:[fcTo.photoBtn,v&&!fcTP&&{borderColor:r.bad}]},'
        r'z.default.createElement(ye,{name:"camera-plus-outline",size:42,color:r.primary}),z.default.createElement(P,{style:fcTo.photoText},"Ambil foto flowmeter akhir"),'
        r'z.default.createElement(P,{style:n.small},"Wajib \xB7 foto dikecilkan otomatis agar hemat kuota")),')
    rep('style:{flex:1.6}}))))))}function L3(',
        'style:{flex:1.6}}))))),z.default.createElement(U4,{visible:fcTS,title:"Foto flowmeter akhir "+e.profile.ft,onClose:()=>fcTSset(!1),onDone:te=>{fcTSset(!1),fcTPset(te)}}))}function L3(')
    BUILD = hashlib.sha256(s.encode("utf8")).hexdigest()[:12]
    irep('app.js?v=9ea14c9ef877', f'app.js?v={BUILD}')
    irep('sw.js?v=9ea14c9ef877', f'sw.js?v={BUILD}')
    irep('fc-build" content="9ea14c9ef877"', f'fc-build" content="{BUILD}"')
    irep("var B='9ea14c9ef877'", f"var B='{BUILD}'")
elif V20261224:
    # ---- V20261224: login fallback to the FuelCenter password (patch #26) ----
    # The app login asks only the SS6 server, which does not know passwords an admin sets in
    # PENGGUNA. On an SS6 refusal, try /fc-api/auth/field-login with the same NRP + password;
    # success enters the app with profile from FuelCenter and NO SS6 token (token:"" keeps the
    # SS6 validate/exchange effects off), JWT stored as fuel.fcToken like the exchange does.
    _terima = open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "fuelweb_terima.js"), encoding="utf8").read()
    _a = _terima.index("/* Login aplikasi lapangan dengan password FuelCenter")
    _b = _terima.index("/* JWT yang masih berlaku")
    rep("/* JWT yang masih berlaku", _terima[_a:_b] + "/* JWT yang masih berlaku")
    rep('catch(j){if(j.kind==="rejected")g({kind:"bad",title:"Login ditolak",text:j.status===400?"NRP dan password tidak cocok.":j.message});else{await Le();return}}',
        'catch(j){if(j.kind==="rejected"){let fcj=await fcFieldLogin(s.trim(),c,f);'
        'if(fcj){let J=Pr()==="public";await Ht.multiSet([[be.siteId,String(o)],[be.isPublic,String(J)]]),'
        'await Ze(be.lastLogin,{siteId:o,isPublic:J,nrp:s.trim(),ft:f}),d(""),g(null),'
        'e({token:"",siteId:o,isPublic:J,profile:{nrp:fcj.profile.nrp,nama:fcj.profile.nama,ft:f}})}'
        'else g({kind:"bad",title:"Login ditolak",text:j.status===400?"NRP dan password tidak cocok.":j.message})}'
        'else{await Le();return}}')
    BUILD = hashlib.sha256(s.encode("utf8")).hexdigest()[:12]
    irep('app.js?v=202612241040', f'app.js?v={BUILD}')
    irep('sw.js?v=202612241040', f'sw.js?v={BUILD}')
    irep('fc-build" content="202612241040"', f'fc-build" content="{BUILD}"')
    irep("var B='202612241040'", f"var B='{BUILD}'")
elif V6EAD:
    # ---- V6EAD: 9.9 parity with the APK (patch #27) ----
    # Source is the live 6eadfcc997d4 build (patch #26 output, Kn still "9.6", SIMPAN FM AKHIR).
    # Same changes as tools/patch_fuelapk99.py, in fuel-web names (cn=NumField, Cr=TextField,
    # dn=toNumber, Ep=teraToLiter, ee=fmtNum): version 9.9, Spreadsheet box hidden in Data
    # (still runs behind, download from FuelCenter web), Transfer FM awal locked-but-editable,
    # FM Akhir = BUAT FORM with sounding closing (liter otomatis) + operator/pendamping opsional
    # carried on the fm record (buatForm/soundingClosing/operator/fuelmanPendamping).
    # Live bisa tertinggal di #24 (4b7465e6f858: belum foto transfer #25 + field-login #26):
    # terapkan yang belum ada dulu, baru #27+#28, supaya satu deploy langsung terbaru.
    if 'fcTP' not in s:
        rep('[oe,Z]=(0,z.useState)("tandon"),de=async()=>{g(!0);try{await fr(!0)}',
            '[oe,Z]=(0,z.useState)("tandon"),[fcTP,fcTPset]=(0,z.useState)(null),[fcTS,fcTSset]=(0,z.useState)(!1),fcTo=ve(tC),'
            'fcTM=async()=>{ir.dismiss(),await eC()?fcTSset(!0):k({kind:"bad",text:"Izin kamera ditolak. Izinkan kamera di pengaturan HP."})},'
            'de=async()=>{g(!0);try{await fr(!0)}')
        rep(':ce<=J?"Harus lebih besar dari FM awal ("+ee(J)+")":"",teraAwal:',
            ':ce<=J?"Harus lebih besar dari FM awal ("+ee(J)+")":"",foto:fcTP?"":"Ambil foto flowmeter akhir",teraAwal:')
        rep('akurasi:te?te.acc:""}),D(!1),_(!1),k({kind:"ok",title:"Transfer tersimpan"',
            'akurasi:te?te.acc:""},fcTP.path),D(!1),_(!1),fcTPset(null),k({kind:"ok",title:"Transfer tersimpan"')
        rep(r'z.default.createElement(cn,{label:"2 \xB7 Flowmeter akhir",unit:"L",icon:"counter",value:f,onChange:b,error:v?Ae.fmAkhir:"",onFocus:()=>A.scrollTo("fm",120)}),',
            r'z.default.createElement(cn,{label:"2 \xB7 Flowmeter akhir",unit:"L",icon:"counter",value:f,onChange:b,error:v?Ae.fmAkhir:"",onFocus:()=>A.scrollTo("fm",120)}),'
            r'fcTP?z.default.createElement(W4,{path:fcTP.path,onRetake:fcTM}):z.default.createElement(Ne,{onPress:fcTM,style:[fcTo.photoBtn,v&&!fcTP&&{borderColor:r.bad}]},'
            r'z.default.createElement(ye,{name:"camera-plus-outline",size:42,color:r.primary}),z.default.createElement(P,{style:fcTo.photoText},"Ambil foto flowmeter akhir"),'
            r'z.default.createElement(P,{style:n.small},"Wajib \xB7 foto dikecilkan otomatis agar hemat kuota")),')
        rep('style:{flex:1.6}}))))))}function L3(',
            'style:{flex:1.6}}))))),z.default.createElement(U4,{visible:fcTS,title:"Foto flowmeter akhir "+e.profile.ft,onClose:()=>fcTSset(!1),onDone:te=>{fcTSset(!1),fcTPset(te)}}))}function L3(')
    if 'fcFieldLogin' not in s:
        _t26 = open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "fuelweb_terima.js"), encoding="utf8").read()
        _a = _t26.index("/* Login aplikasi lapangan dengan password FuelCenter")
        _b = _t26.index("/* JWT yang masih berlaku")
        rep("/* JWT yang masih berlaku", _t26[_a:_b] + "/* JWT yang masih berlaku")
        rep('catch(j){if(j.kind==="rejected")g({kind:"bad",title:"Login ditolak",text:j.status===400?"NRP dan password tidak cocok.":j.message});else{await Le();return}}',
            'catch(j){if(j.kind==="rejected"){let fcj=await fcFieldLogin(s.trim(),c,f);'
            'if(fcj){let J=Pr()==="public";await Ht.multiSet([[be.siteId,String(o)],[be.isPublic,String(J)]]),'
            'await Ze(be.lastLogin,{siteId:o,isPublic:J,nrp:s.trim(),ft:f}),d(""),g(null),'
            'e({token:"",siteId:o,isPublic:J,profile:{nrp:fcj.profile.nrp,nama:fcj.profile.nama,ft:f}})}'
            'else g({kind:"bad",title:"Login ditolak",text:j.status===400?"NRP dan password tidak cocok.":j.message})}'
            'else{await Le();return}}')
    rep('Kn="9.6"', 'Kn="9.9"')
    rep('N.default.createElement(E,{style:r.sheetBox},N.default.createElement(ye,{name:"google-spreadsheet"',
        'N.default.createElement(E,{style:[r.sheetBox,{display:"none"}]},N.default.createElement(ye,{name:"google-spreadsheet"')
    rep('[fcTS,fcTSset]=(0,z.useState)(!1),fcTo=ve(tC),',
        '[fcTS,fcTSset]=(0,z.useState)(!1),[FAX,setFAX]=(0,z.useState)(""),fcTo=ve(tC),')
    rep('J=X?Math.max(Number(X.fmAwal)||0,j):null,',
        'J=FAX!==""&&dn(FAX)!==null?dn(FAX):X?Math.max(Number(X.fmAwal)||0,j):null,')
    rep('"FM awal mengikuti transfer terakhir di HP ini yang belum terkirim."):null,',
        '"FM awal mengikuti transfer terakhir di HP ini yang belum terkirim."):null,'
        'X?z.default.createElement(cn,{label:"FM awal (terkunci, bisa diedit bila selisih)",unit:"L",icon:"counter",'
        'value:FAX,onChange:setFAX,placeholder:String(J===null?"":J),'
        'hint:"Kosong = flow akhir sebelumnya. Ketik ulang bila salah, langsung update."}):null,')
    rep('[SA,setSA]=(0,Ee.useState)(!1),x=dn(u)',
        '[SA,setSA]=(0,Ee.useState)(!1),[SC,setSC]=(0,Ee.useState)(""),[OP,setOP]=(0,Ee.useState)(""),'
        '[PD,setPD]=(0,Ee.useState)(""),x=dn(u)')
    rep('Ee.default.createElement(E,{onLayout:l.onLayout("note")}),Ee.default.createElement(Cr,{label:"Keterangan (opsional)"',
        'Ee.default.createElement(cn,{label:"Sounding closing akhir (cm)",unit:"cm",icon:"ruler",value:SC,onChange:setSC,'
        'hint:(()=>{let q=dn(SC);if(q===null)return"Liter closing otomatis dari tabel tera";'
        'let L=Ep(e.profile.ft,q);return L===null?"Tabel tera belum ada \\u2014 liter dihitung server":"= "+ee(L)+" L"})()}),'
        'Ee.default.createElement(Cr,{label:"Nama operator (opsional)",icon:"account-outline",value:OP,onChange:setOP,autoCapitalize:"words"}),'
        'Ee.default.createElement(Cr,{label:"Fuelman pendamping (opsional)",icon:"account-multiple-outline",value:PD,onChange:setPD,autoCapitalize:"words"}),'
        'Ee.default.createElement(E,{onLayout:l.onLayout("note")}),Ee.default.createElement(Cr,{label:"Keterangan (opsional)"')
    rep('fmAkhir:x,keterangan:d.trim(),',
        'fmAkhir:x,buatForm:!0,soundingClosing:dn(SC),soundingClosingL:(()=>{let q=dn(SC);return q===null?null:Ep(e.profile.ft,q)})(),'
        'operator:OP.trim(),fuelmanPendamping:PD.trim(),keterangan:d.trim(),')
    rep('title:"SIMPAN FM AKHIR"', 'title:"BUAT FORM"')
    rep('title:"FM awal & akhir tersimpan"', 'title:"Form dibuat"')
    # ---- patch #28: Chat Fuel Center (icon logo TTD + badge, panel dikecilin/ditutup) ----
    _terima = open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "fuelweb_terima.js"), encoding="utf8").read()
    _chat = _terima[_terima.index("/* ---------- Chat Fuel Center"):].replace("__FC_LOGO_URI__", logo_uri())
    rep('async function eC(){try{return await lr.check(lr.PERMISSIONS.CAMERA)?!0:await F4()}catch{return!1}}',
        _chat.rstrip("\n") + "\n" + 'async function eC(){try{return await lr.check(lr.PERMISSIONS.CAMERA)?!0:await F4()}catch{return!1}}')
    rep('m))})))}var fC', 'm))})),U.default.createElement(fcChat,{session:e}))}var fC')
    rep(r'". Kedua foto & data dikirim ke spreadsheet saat ada internet."',
        r'". Form masuk FuelCenter: admin cek + pilih GL, lalu GL approve. Form yang sudah approve bisa di-download."')
    rep('c(""),f(""),y(null),setFA(""),setPA(null),v(!1)};',
        'c(""),f(""),y(null),setFA(""),setPA(null),setSC(""),setOP(""),setPD(""),v(!1)};')
    # ---- patch #29: anti-flicker layar/pill Online ----
    # Event online/offline beruntun (sinyal goyang) dulu langsung u(isConnected)+resync:
    # pill Online/Offline kedip dan layar render ulang terus. Offline ditahan 3 dtk,
    # resync dari event maks 1x/15 dtk, Sinkron hanya bila ada antrean.
    rep('w=Zi.addEventListener(v=>{_c(v.type),ua(),u(!!v.isConnected),v.isConnected&&p()}),k=Gi.addEventListener("change",v=>v==="active"&&p());return()=>{clearInterval(m),clearInterval(g),clearInterval(h),w&&w(),k&&k.remove&&k.remove()}',
        'fcNet=!0,fcOff=null,fcSync=0,w=Zi.addEventListener(v=>{_c(v.type),ua();let fcOn=!!v.isConnected;if(fcOn){if(fcOff){clearTimeout(fcOff),fcOff=null}fcNet||(fcNet=!0,u(!0)),Date.now()-fcSync>15e3&&(fcSync=Date.now(),p())}else fcNet&&!fcOff&&(fcOff=setTimeout(()=>{fcOff=null,fcNet=!1,u(!1)},3e3))}),k=Gi.addEventListener("change",v=>v==="active"&&p());return()=>{fcOff&&clearTimeout(fcOff),clearInterval(m),clearInterval(g),clearInterval(h),w&&w(),k&&k.remove&&k.remove()}')
    rep('function Ko(e={}){return Op(async()=>{O.syncing=!0,Jl();',
        'function Ko(e={}){return Op(async()=>{O.syncing=!!(e.onlyId||e.includeRejected||O.sheetbox.length||O.queue.some(i=>i.status==="pending"||i.status==="held")),Jl();')
    BUILD = hashlib.sha256(s.encode("utf8")).hexdigest()[:12]
    irep(f'app.js?v={SRC_BUILD}', f'app.js?v={BUILD}')
    irep(f'sw.js?v={SRC_BUILD}', f'sw.js?v={BUILD}')
    irep(f'fc-build" content="{SRC_BUILD}"', f'fc-build" content="{BUILD}"')
    irep(f"var B='{SRC_BUILD}'", f"var B='{BUILD}'")
elif VCHAT:
    # ---- patch #30: chat satu kolom gaya WhatsApp ----
    # Panel lama kebagi dua (daftar online maxHeight 150 di atas percakapan). Ganti blok
    # fcChat utuh dengan versi tools/fuelweb_terima.js: daftar online full, klik nama
    # masuk percakapan full, tombol kembali. Fungsi lain (badge, kirim, \u2713\u2713,
    # minimize/close, polling anti-flicker, error panel) tetap.
    _terima = open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "fuelweb_terima.js"), encoding="utf8").read()
    _chat = _terima[_terima.index("/* ---------- Chat Fuel Center"):].replace("__FC_LOGO_URI__", logo_uri())
    _a = s.index("/* ---------- Chat Fuel Center")
    _b = s.index("async function eC(){", _a)
    assert s.count("/* ---------- Chat Fuel Center") == 1 and "maxHeight: 150" in s[_a:_b]
    s = s[:_a] + _chat.rstrip("\n") + "\n" + s[_b:]
    BUILD = hashlib.sha256(s.encode("utf8")).hexdigest()[:12]
    irep(f'app.js?v={SRC_BUILD}', f'app.js?v={BUILD}')
    irep(f'sw.js?v={SRC_BUILD}', f'sw.js?v={BUILD}')
    irep(f'fc-build" content="{SRC_BUILD}"', f'fc-build" content="{BUILD}"')
    irep(f"var B='{SRC_BUILD}'", f"var B='{BUILD}'")
else:
    # ---- V92B2: stop the direct SS6 refuel submit while BBM is held (patch #23) ----
    # Source is the live 92b2a0d97a52 build (already contains #0-#22). Only the refuel submit is gated:
    # the field app sends every Isi BBM TWICE: (1) DIRECT to the SS6 API via refuelVia (POST /home),
    # (2) SYNC to FuelCenter as a refuel event. The tahanBBM hold only gates (2); (1) bypassed it,
    # so a held row still landed in SS6. Now:
    # 23a. fr(): the cached /sync config gains tahanBBM (Ue.tahanBBM, refreshed <= 5 min) — the flag
    #     the server already sends in buildConfig, which the app never mapped.
    # 23b. refuelVia(): while Ue.tahanBBM is true it resolves at once WITHOUT calling the SS6 API,
    #     so Ip() reports "sent" and the record flows through the sync leg only (Oc -> refuel event
    #     -> /sync -> bbm_review queue -> sheet). Login, validate, units, locations, fuelTrucks,
    #     history and changePassword still use the SS6 API untouched. While the hold is OFF the direct
    #     submit works exactly as before (SS6 still receives data the old way).
    rep('blokirKembar:!!t.blokirKembar,tahanPenerimaan:!!t.tahanPenerimaan,master:t.master||{}',
        'blokirKembar:!!t.blokirKembar,tahanPenerimaan:!!t.tahanPenerimaan,tahanBBM:!!t.tahanBBM,master:t.master||{}')
    rep('async refuelVia(e,t){let r=await xc(e,"POST","/home",F_(t),fp)',
        'async refuelVia(e,t){if(Ue&&Ue.tahanBBM)return{message:"Ditahan - menunggu review admin"};let r=await xc(e,"POST","/home",F_(t),fp)')
    BUILD = hashlib.sha256(s.encode("utf8")).hexdigest()[:12]
    irep('app.js?v=92b2a0d97a52', f'app.js?v={BUILD}')
    irep('sw.js?v=92b2a0d97a52', f'sw.js?v={BUILD}')
    irep('fc-build" content="92b2a0d97a52"', f'fc-build" content="{BUILD}"')
    irep("var B='92b2a0d97a52'", f"var B='{BUILD}'")

# 9. service worker: network-first + no-cache revalidation, per-build cache, OK responses only, .apk and __chk bypass
SW = """// FuelCenter build %BUILD%: network-first (revalidates, cache:'no-cache'), cache = offline copy only. Generated by tools/patch_fuelweb.py.
const V = 'fuel-web-%BUILD%';
const SHELL = ['./', 'index.html', 'app.js?v=%BUILD%', 'manifest.webmanifest', 'mci.ttf', 'bb.ttf', 'bs.ttf', 'icon-180.png', 'icon-192.png', 'icon-512.png'];
self.addEventListener('install', e => { e.waitUntil(caches.open(V).then(c => c.addAll(SHELL.map(u => new Request(u, { cache: 'no-cache' })))).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== V).map(k => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', e => {
  const q = e.request, u = new URL(q.url);
  if (q.method !== 'GET' || u.origin !== location.origin) return;
  if (/\\.apk$/i.test(u.pathname) || u.searchParams.has('__chk') || q.headers.has('range')) return;   // straight to the network
  // navigations: the original request (a navigate Request cannot take an init; index.html is "no-cache" anyway);
  // everything else (app.js, sw imports, fonts, icons): revalidate even if the HTTP cache (Cloudflare max-age) says fresh
  const nav = q.mode === 'navigate';
  e.respondWith((nav ? fetch(q) : fetch(q, { cache: 'no-cache' })).then(r => {
    if (r.ok && r.type === 'basic' && !r.redirected) { const c = r.clone(); caches.open(V).then(x => x.put(q, c)).catch(() => {}); }
    return r;
  }).catch(() => caches.match(q).then(m => m || (nav ? caches.match('index.html') : Response.error()))));
});
""".replace("%BUILD%", BUILD)

os.makedirs(out, exist_ok=True)
for f in os.listdir(src):
    if f.startswith(("app.js", "index.html", "sw.js")): continue
    if not os.path.isfile(f"{src}/{f}"): continue   # skip dirs (e.g. a staging .git)
    shutil.copy2(f"{src}/{f}", f"{out}/{f}")
open(f"{out}/app.js", "w", encoding="utf8").write(s)
open(f"{out}/index.html", "w", encoding="utf8").write(idx)
open(f"{out}/sw.js", "w", encoding="utf8").write(SW)
print("patched ->", out, "build", BUILD)
