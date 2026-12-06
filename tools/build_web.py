#!/usr/bin/env python3
"""Build api/public/index.html from the original Apps Script page (source/Index.html).
Every patch must match exactly once, so a changed Index.html fails loudly instead of silently half-patching.
Run:  python3 tools/build_web.py
"""
import os, sys
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
src = open(os.path.join(ROOT, "source", "Index.html"), encoding="utf-8").read()

PATCHES = [
 # 1. no Apps Script iframe base; load the adapter first
 ('<base target="_top">', '<script src="/fc-adapter.js"></script><script src="/fc-admin.js"></script><script src="/fc-adminmenu.js"></script><script src="/fc-ftphoto.js"></script>'),
 # 2. self-hosted SheetJS 0.20.3 instead of CDN 0.18.5 (CVE-2023-30533)
 ('https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js', '/vendor/xlsx.full.min.js'),
 # 3. the single call wrapper: google.script.run -> fetch /rpc
 ('function run(fn){\n  var args=[].slice.call(arguments,1);',
  'function run(fn){ return FCRPC.call.apply(null,arguments); }\nfunction run_apps_script_unused(fn){\n  var args=[].slice.call(arguments,1);'),
 # 4/5. force the one-time password change before entering the app
 ("S.token=r.token; S.user=r; store('tok',r.token); $('#lp').value=''; enterApp();",
  "S.token=r.token; S.user=r; store('tok',r.token); $('#lp').value=''; FCRPC.gate(r,enterApp);"),
 ("run('apiCheck',t).then(function(u){S.user=u;enterApp();})", "run('apiCheck',t).then(function(u){S.user=u;FCRPC.gate(u,enterApp);})"),
 # 6. uploads add/update rows by key now (old data stays) instead of replacing the whole sheet
 ("confirmBox('Ganti data '+t+'?','Data '+t+' yang lama di spreadsheet akan dihapus dan diganti dengan '+nf.format(rows.length)+' baris dari file ini.',function(){",
  "confirmBox('Upload data '+t+'?',nf.format(rows.length)+' baris dari file ini akan ditambahkan; baris yang sudah ada (kunci sama) diperbarui, data lama lainnya tetap tersimpan.',function(){"),
 # 7. transfer-mode logins (fuelmen) also get the Fuel Truck Report (flowmeter) page
 ("var MODE_PG={TRANSFER:['fu-trf'],", "var MODE_PG={TRANSFER:['fu-trf','fu-ft'],"),
 # 8. Transfer form: group the Dari/Ke dropdowns (Maintank / FS10 / Fuel Truck) instead of one long mixed list
 ("function allCodes(){ return mtCodes().concat(ftCodes(false)); }",
  """function allCodes(){ return mtCodes().concat(ftCodes(false)); }
function optGroups(sel){
  var g=function(label,codes){ return codes.length?'<optgroup label="'+label+'">'+opt(codes,sel)+'</optgroup>':''; };
  var codesOf=function(f){ return stoList(f).map(function(s){return s.kode;}); };
  var mt=mtCodes(), ft=codesOf(function(s){return s.jenis!=='MAINTANK'&&s.aktif;});   // FS10 + Fuel Trucks together
  var known=mt.concat(ft), other=(sel&&known.indexOf(sel)<0)?[sel]:[];   // a value saved earlier (e.g. a storage deactivated since) stays selectable when editing
  return g('Maintank',mt)+g('Fuel Truck (FT) & FS10',ft)+(other.length?g('Lainnya',other):'');
}"""),
 ("""<select id="tFrom">'+opt(allCodes(),r.DARI)+'</select>""", """<select id="tFrom">'+optGroups(r.DARI)+'</select>"""),
 ("""<select id="tTo">'+opt(allCodes(),r.KE||(ftCodes(false)[0]))+'</select>""", """<select id="tTo">'+optGroups(r.KE||(ftCodes(false)[0]))+'</select>"""),
 # 9. admin screen JALUR & TANDON: menu entry (admin-only), page registration, and lists that follow the admin's settings
 ('<button data-p="fu-unit" data-m="fuel">UNIT TRANSPORTIR</button>', '<button data-p="fu-unit" data-m="fuel">UNIT TRANSPORTIR</button><button data-p="fu-setting" data-m="fuel" class="adm">JALUR &amp; TANDON</button>'),
 ("'fu-jalur':pgJalur})[", "'fu-jalur':pgJalur,'fu-setting':pgSetting})["),
 ("return run('apiFuelInit',S.token).then(function(r){F.init=r; return r;}); }", "return run('apiFuelInit',S.token).then(function(r){F.init=r; try{applyJalur(r);}catch(e){} return r;}); }"),
 ("$('#tJL').addEventListener('input',fl.load);", "$('#tJL').addEventListener('input',fl.load); FCjalurTandon($('#tJL'),$('#tFrom'),!r.ID,!!r.DARI);"),
 # 10. Transfer mode: FT shown in the header, the form locked to jalur (+shift choice), input time on the transfer cards
 ("applyMode();\n  if(S.mode==='TRANSFER'){ goPage('fu-trf'); return; }", "applyMode(); FCftHeader();\n  if(S.mode==='TRANSFER'){ goPage('fu-trf'); return; }"),
 ("FCjalurTandon($('#tJL'),$('#tFrom'),!r.ID,!!r.DARI);", "FCjalurTandon($('#tJL'),$('#tFrom'),!r.ID,!!r.DARI); FCtrfSimple(r);"),
 ("'Shift '+r.SHIFT+' · Isi '+r.PENGISIAN+'</span></div>'", "'Shift '+r.SHIFT+' · Isi '+r.PENGISIAN+(r.JAM?' · '+esc(r.JAM):'')+'</span></div>'"),
 # 11. after saving, the list/toast follow what the SERVER stored (date, tandon, FT are decided server-side in Transfer mode)
 ("run('apiFuelSave',S.token,'TRANSFER',rec).then(function(){ loading(false);", "run('apiFuelSave',S.token,'TRANSFER',rec).then(function(sv){ var s0=sv&&sv[0]; if(s0){ rec.TANGGAL=s0.TANGGAL||rec.TANGGAL; rec.DARI=s0.DARI||rec.DARI; rec.KE=s0.KE||rec.KE; } loading(false);"),
 # 12. MENU ADMIN: card on the dashboard (admins in General mode) and the PENGGUNA screen
 # dashboard opens at POSISI STOCK: no quick-action buttons and no MENU ADMIN card on top (all reachable from the sidebar)
 ('    \'<div class="qk">\'+[[\'fu-recv\',\'+ PENERIMAAN\',\'Input penerimaan solar\'],[\'fu-trf\',\'+ TRANSFER STOCK\',\'FS → FT / FT → FT\'],[\'fu-ft\',\'FUEL TRUCK REPORT\',\'Flowmeter & sounding FT\'],[\'fu-snd\',\'MAINTANK REPORT\',\'Sounding maintank\'],[\'fu-jalur\',\'JALUR REPORT\',\'Deviasi per jalur\']].filter(function(x){return modeOk(x[0]);}).map(function(x){return \'<button data-go="\'+x[0]+\'">\'+x[1]+\'<small>\'+x[2]+\'</small></button>\';}).join(\'\')+\'</div>\'+\n', ''),
 ("el.querySelectorAll('[data-go]').forEach(function(b){ b.onclick=function(){goPage(b.dataset.go);}; });\n  $('#dsPre').onclick", "el.querySelectorAll('[data-go]').forEach(function(b){ b.onclick=function(){goPage(b.dataset.go);}; }); if(adm&&window.FCdashAdmin) FCdashAdmin();\n  $('#dsPre').onclick"),
 ('<button data-p="fu-setting" data-m="fuel" class="adm">JALUR &amp; TANDON</button>', '<button data-p="fu-setting" data-m="fuel" class="adm">JALUR &amp; TANDON</button><button data-p="fu-users" data-m="fuel" class="adm">PENGGUNA</button><button data-p="fu-db" data-m="fuel" class="adm">DATABASE</button>'),
 ("'fu-setting':pgSetting})[", "'fu-setting':pgSetting,'fu-users':pgUsers,'fu-db':pgDb})["),
 # 12b. flowmeter photos on the FT form (flow awal / flow akhir per pengisian)
 ('''inp(pi,'GROUNDTEST','Groundtest',o.ground)+'</div>'+
    '<div class="tf-lb">Transfer</div>''', '''inp(pi,'GROUNDTEST','Groundtest',o.ground)+'</div>'+FCftPhotoHtml(pi)+
    '<div class="tf-lb">Transfer</div>'''),
 ('''$('#modalRoot .modal').classList.add('m-lg');
  var M=$('#modalRoot');
  var g=function(pi,f)''', '''$('#modalRoot .modal').classList.add('m-lg');
  var M=$('#modalRoot'); FCftPhotoBind(M,S0);
  var g=function(pi,f)'''),
 # after the rows are saved the photos are uploaded; if an upload fails the form STAYS OPEN with the photos still pending and a clear message (Simpan again = retry)
 ('''run('apiFuelSave',S.token,'LOKASI',lokRec):null]).then(function(){
      loading(false); closeModal(); toast(ft.kode+' tersimpan'); if(lokRec.length) F.init=null; fuInit().then(pgFtGrid); }).catch(fail);''', '''run('apiFuelSave',S.token,'LOKASI',lokRec):null]).then(function(rs){ if(lokRec.length){ S0[0].lokasi=lok; F.init=null; } return FCftPhotoUpload(rs[0],S0).then(function(){return null;},function(e){return e;}); }).then(function(perr){
      loading(false); fuInit().then(pgFtGrid);
      if(perr){ FCftPhotoFail(M,perr); toast('⚠ '+ft.kode+' tersimpan, tetapi foto gagal diunggah',6000); return; }
      closeModal(); toast(ft.kode+' tersimpan'); }).catch(fail);'''),
 # a slot with only a pending photo is still saved (the photo needs the row id); Simpan waits for photos still being compressed
 ("return (any||r.ID)?r:null; }).filter(Boolean);", "return (any||r.ID||FCftPhotoPending(pi))?r:null; }).filter(Boolean);"),
 ("if(!recs.length&&!lokRec.length){toast('Belum ada yang diisi');return;}", "if(FCftPhotoBusy()){toast('Foto masih diproses, tunggu sebentar lalu tekan Simpan lagi');return;}\n    if(!recs.length&&!lokRec.length){toast('Belum ada yang diisi');return;}"),
 # 14. mobile: the Apps Script server used to add the viewport meta itself
 ('<meta charset="utf-8">\n<title>FuelCenter</title>', '<meta charset="utf-8">\n<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">\n<title>FuelCenter</title>'),
 # 15. escape storage / supplier / jalur codes and other server strings that the original page wrote raw into HTML
 ("sup.map(function(k){return '<th>'+k+'</th>';}).join('')+ft.map(function(k){return '<th>'+k+'</th>';}).join('')",
  "sup.map(function(k){return '<th>'+esc(k)+'</th>';}).join('')+ft.map(function(k){return '<th>'+esc(k)+'</th>';}).join('')"),
 ("'<span class=\"pill\">'+k+' '+n0(by[k])", "'<span class=\"pill\">'+esc(k)+' '+n0(by[k])"),
 ("'<tr class=\"clk\" data-j=\"'+j+'\"><td><b>'+j+'</b></td>", "'<tr class=\"clk\" data-j=\"'+esc(j)+'\"><td><b>'+esc(j)+'</b></td>"),
 ("al.push(['bad','fu-jalur',j+': '", "al.push(['bad','fu-jalur',esc(j)+': '"),
 ("'<button data-v=\"'+j+'\"'+(j===J?' class=\"on\"':'')+'>'+j+'</button>'", "'<button data-v=\"'+esc(j)+'\"'+(j===J?' class=\"on\"':'')+'>'+esc(j)+'</button>'"),
 ("'<tr><td><b>'+x[0]+'</b></td><td class=\"r num\">'+n0(T.awal)", "'<tr><td><b>'+esc(x[0])+'</b></td><td class=\"r num\">'+n0(T.awal)"),
 ("return '<option value=\"'+x+'\"'+(x===d.month?' selected':'')+'>'", "return '<option value=\"'+esc(x)+'\"'+(x===d.month?' selected':'')+'>'"),
 ("'<tr data-k=\"'+k+'\" class=\"clk\">", "'<tr data-k=\"'+esc(k)+'\" class=\"clk\">"),
 # 16. read cache: per session (the token is part of the key), emptied after admin setting/user writes and on login/logout together with the per-user page state
 ("k=JSON.stringify([fn].concat(a.slice(2)))", "k=JSON.stringify([fn].concat(a.slice(1)))"),
 ("BaDocSave|DashCfgSave)/", "BaDocSave|DashCfgSave|Setting(Jalur|Tandon|App)Save|User(Reset|Unlock|Active)|SetFt|ChangePassword)/"),
 ("  S.token=null; store('tok',null); $('#app').classList.add('hidden'); $('#loginWrap').classList.remove('hidden');\n}",
  "  S.token=null; store('tok',null); fcResetSession(); $('#app').classList.add('hidden'); $('#loginWrap').classList.remove('hidden');\n}\n"
  "function fcResetSession(){   // forget everything of the previous login: read cache, blocking overlays, modal, pending photos, page state\n"
  "  try{ rcClear(); }catch(e){} try{ if(window.FCRPC&&FCRPC.closeOverlays) FCRPC.closeOverlays(); }catch(e){} try{ closeModal(); }catch(e){}\n"
  "  try{ if(typeof FTPH!=='undefined') FTPH={}; }catch(e){}\n"
  "  F={init:null}; S.data=null; S.master=null; S.saved={}; S.dirty=0; S.page='dash'; var pg=$('#page'); if(pg) pg.innerHTML='';\n}"),
 ("function enterApp(){\n  $('#loginWrap').classList.add('hidden');", "function enterApp(){\n  fcResetSession(); $('#loginWrap').classList.add('hidden');"),
 # 17. STOCK AWAL / storage master is admin-only (nav hidden like the other .adm items, page guarded); non-admins get no Hapus buttons, VIEWER no Edit
 ('<button data-p="fu-master" data-m="fuel">STOCK AWAL</button>', '<button data-p="fu-master" data-m="fuel" class="adm">STOCK AWAL</button>'),
 ("'fu-master':pgFMaster,", "'fu-master':pgFMasterAdm,"),
 ("function pgFMaster(){", "function pgFMasterAdm(){ if(!S.user||S.user.role!=='ADMIN'){ $('#page').innerHTML=pageH('STOCK AWAL','','')+'<div class=\"empty\">Hanya admin yang dapat membuka Stock Awal &amp; master storage.</div>'; return; } pgFMaster(); }\nfunction pgFMaster(){"),
 (".hidden{display:none!important}", ".hidden{display:none!important}\nbody.ro-nodel .btn[data-d],body.ro-viewer .btn[data-e]{display:none!important}"),
 ("document.querySelectorAll('.adm').forEach(function(b){b.classList.toggle('hidden',S.user.role!=='ADMIN');});",
  "document.querySelectorAll('.adm').forEach(function(b){b.classList.toggle('hidden',S.user.role!=='ADMIN');});\n  document.body.classList.toggle('ro-nodel',S.user.role!=='ADMIN'); document.body.classList.toggle('ro-viewer',S.user.role==='VIEWER');"),
 # 18. ONE receiving input (api/public/fc-recv.js): field receivers (ticked fuelmen) use this page; /terima only redirects to "/?terima=1"
 ('<script src="/fc-ftphoto.js"></script>', '<script src="/fc-ftphoto.js"></script><script src="/fc-recv.js"></script>'),
 ("$('#lgMode').onclick=function(e){var b=e.target.closest('button'); if(b) setMode(b.dataset.v);};", "$('#lgMode').onclick=function(e){var b=e.target.closest('button'); if(b) setMode(b.dataset.v);}; FCterimaLogin();"),
 ("FCRPC.gate(r,enterApp);", "FCterimaDeny(r)||FCRPC.gate(r,enterApp);"),
 ("FCRPC.gate(u,enterApp);", "FCterimaDeny(u)||FCRPC.gate(u,enterApp);"),
 ("document.body.classList.toggle('md-rcv',S.mode==='RECEIVING');", "document.body.classList.toggle('md-rcv',S.mode==='RECEIVING'); FCbodyClasses();"),
 ("applyMode(); FCftHeader();\n  if(S.mode==='TRANSFER'){ goPage('fu-trf'); return; }", "applyMode(); FCftHeader();\n  if(FCrecvEnter()) return;\n  if(S.mode==='TRANSFER'){ goPage('fu-trf'); return; }"),
 ("function pgRecv(){\n", "function pgRecv(){\n  if(FCfieldRecv()) return FCpgRecvField();\n"),
 ("run('apiFuelSave',S.token,'PENERIMAAN',rec).then(function(){closeModal();toast('Penerimaan tersimpan');pgRecv();})", "run('apiFuelSave',S.token,'PENERIMAAN',rec).then(function(){closeModal();toast('Penerimaan tersimpan');FCrecvSaved(rec);pgRecv();})"),
 ("  calc();\n  $('#pSave').onclick=function(){", "  calc(); FCrecvForm(r);\n  $('#pSave').onclick=function(){"),
 # 19. every list that offers a jalur follows the admin's active/transfer/bongkar flags (see FCjalur* in fc-admin.js)
 ("JALUR_TRF.map(function(j){return [j,j.replace('Jalur ','')];}),r.JALUR||F.trfJalur||JALUR_TRF[0])", "FCjalurOpts(JALUR_TRF,r.JALUR),FCjalurVal(JALUR_TRF,r.JALUR,F.trfJalur))"),
 ("JALUR_RCV.map(function(j){return [j,j.replace('Jalur ','')];}),r.JALUR||F.lastJalurR||JALUR_RCV[0])", "FCjalurOpts(JALUR_RCV,r.JALUR),FCjalurVal(JALUR_RCV,r.JALUR,F.lastJalurR))"),
 ("Object.keys(J).map(function(j){ var g=J[j]; return '<tr class=\"clk\"", "Object.keys(J).filter(function(j){ return FCjalurShow(j,J[j].n); }).map(function(j){ var g=J[j]; return '<tr class=\"clk\""),
 ("var J=F.jlSel||'Jalur 1', rg=", "var J=F.jlSel||FCjalurDefault(), rg="),
 ("JALUR_ALL.map(function(j){return '<button data-v=\"'+esc(j)+'\"'+(j===J?' class=\"on\"':'')+'>'+esc(j)+'</button>';})", "FCjalurRep(J).map(function(j){return '<button data-v=\"'+esc(j)+'\"'+(j===J?' class=\"on\"':'')+'>'+esc(j)+FCjalurTag(j)+'</button>';})"),
 # 13. text
 ('Minta admin SCM-FAW untuk reset di sheet USER.', 'Login dengan NRP dan password yang sama dengan aplikasi Fuel SS6. Akun admin tanpa SS6: minta admin SCM-FAW untuk mereset.'),
]
# 18. theme layer (api/public/fc-theme.css + fc-theme.js) is inlined at the end of <head>, after the page's own <style>, so it overrides it;
#     viewport-fit=cover + iOS web-app meta make the safe-area insets and the installed PWA look right
_th = lambda f: open(os.path.join(ROOT, "api", "public", f), encoding="utf-8").read()
PATCHES.append(("</style>\n</head>\n<body>", '</style>\n<meta name="theme-color" content="#16385F"><meta name="apple-mobile-web-app-capable" content="yes"><meta name="mobile-web-app-capable" content="yes"><meta name="apple-mobile-web-app-status-bar-style" content="default">\n<style id="fc-theme">\n' + _th("fc-theme.css") + '</style>\n<script>\n' + _th("fc-theme.js") + '</script>\n</head>\n<body>'))
out = src
for old, new in PATCHES:
    n = out.count(old)
    if n != 1: sys.exit(f"PATCH FAILED ({n} matches): {old[:70]!r}")
    out = out.replace(old, new)
# 18b. inside recvForm the unit editor (admin only) goes through FCunitForm; the per-mode page list through FCmodePages
i, j = out.index("function recvForm(r){"), out.index("/* ---- DATA UNIT")
seg = out[i:j]
if seg.count("dtUnitForm(") != 4: sys.exit(f"PATCH FAILED: recvForm has {seg.count('dtUnitForm(')} dtUnitForm calls, expected 4")
out = out[:i] + seg.replace("dtUnitForm(", "FCunitForm(") + out[j:]
if out.count("MODE_PG[S.mode]") != 2: sys.exit(f"PATCH FAILED: MODE_PG[S.mode] x{out.count('MODE_PG[S.mode]')}")
out = out.replace("MODE_PG[S.mode]", "FCmodePages(MODE_PG[S.mode])")
if "google.script.run" in out.replace("function run_apps_script_unused", ""):
    # the only remaining mention must be inside the dead (renamed) function
    rest = out.split("function run_apps_script_unused", 1)[1].split("\n}\n", 1)[1]
    if "google.script.run" in rest: sys.exit("google.script.run still used outside the dead wrapper")
os.makedirs(os.path.join(ROOT, "api", "public"), exist_ok=True)
open(os.path.join(ROOT, "api", "public", "index.html"), "w", encoding="utf-8").write(out)
print(f"built api/public/index.html ({len(out):,} bytes, {len(PATCHES)} patches)")
