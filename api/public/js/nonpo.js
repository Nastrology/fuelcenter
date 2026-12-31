/* Halaman Non-PO + Form Transaksi (31 Des 2026, mockup disetujui Josep).
   Satu tombol, satu form, enam jenis. Server: src/nonpo_transaksi.js, migrasi db/040.
   File ini dimuat setelah main.js dan mengganti pgNonPo + nonpoForm di sana. Semua nama lain tetap di dalam
   bungkusan fungsi ini supaya tidak menimpa fungsi global menu lain. nonpoForm lama tetap dipakai untuk mengubah
   data dan draft lama yang belum punya jenis transaksi. */
(function(){
var JN=[['PENERIMAAN','Penerimaan Non PO','ok'],['TRANSFER','Transfer FT-FS','info'],['KURAS','Pengurasan FT','warn'],
  ['IBC','Pengembalian IBC','ok'],['SESUAI','Penyesuaian','info'],['LIMBAH','Limbah','bad']];
var JM={}; JN.forEach(function(j){ JM[j[0]]=j; });
var KATBIB=['GA','ENVIRO','ASI','HBSM'], VIS=['BERSIH','KERUH','BERAIR','LAINNYA'];
var V={j:'',q:'',rows:[],draft:[]}, formLama=window.nonpoForm;

/* angka Indonesia: 1.500 = 1500, 1.500,5 = 1500.5, 36,5 = 36.5 ; dikirim ke server sebagai number */
function ang(v){ if(typeof v==='number') return v; var s=String(v==null?'':v).replace(/\s/g,''); if(!s) return '';
  if(/^\d{1,3}(\.\d{3})+(,\d+)?$/.test(s)) s=s.replace(/\./g,'').replace(',','.'); else if(/^\d{1,3}(,\d{3})+$/.test(s)) s=s.replace(/,/g,''); else s=s.replace(',','.');
  var n=Number(s); return isNaN(n)?'':n; }
function ftKode(c){ return !!c&&mtCodes().indexOf(c)<0; }
function staf(){ return S.mode==='GENERAL'&&S.user&&['ADMIN','SCM','GL'].indexOf(S.user.role)>=0; }
/* baris lama (sebelum Form Transaksi) tidak punya KATEGORI: jenisnya diturunkan dari data yang ada */
function katDari(r){ if(r.KATEGORI) return r.KATEGORI; if(r.JENIS==='LIMBAH') return 'LIMBAH';
  if(r.JENIS==='PASOK') return r.SUMBER!=='UNIT'?'PENERIMAAN':/\bIBC\b/i.test(r.UNIT_SUMBER||'')?'IBC':'KURAS';
  return ftKode(r.DARI)&&r.KE&&!ftKode(r.KE)?'TRANSFER':'SESUAI'; }
function det(r){ return r.DETAIL&&typeof r.DETAIL==='object'?r.DETAIL:{}; }
function stat(r){ return r._D?'Draft':r.APPROVED_AT?'Approved':r.KATEGORI?'Menunggu approve':'Data lama'; }
function asal(r){ return det(r).asal||r.DARI||r.UNIT_SUMBER||'(luar)'; }
function tuju(r){ return det(r).tujuan||r.KE||(r.JENIS==='LIMBAH'?'LIMBAH':'-'); }
function jalurT(r){ return r.JALUR||det(r).jl||''; }
function kirim(url,body){ return fetch(url,{method:'POST',headers:{'content-type':'application/json',authorization:'Bearer '+S.token},body:JSON.stringify(body)})
  .then(function(x){ return x.json().catch(function(){ return {}; }).then(function(j){ if(!x.ok) throw new Error(j.error||('HTTP '+x.status)); return j; }); }); }

/* ---------- halaman: kartu per jenis + tabel transaksi ---------- */
window.pgNonPo=function(){
  if(!modeOk('fu-nonpo')){ $('#page').innerHTML='<div class="empty">Menu ini hanya untuk Mode General dan penerima lapangan.</div>'; return; }
  var r0=F.npRng||[fuMonth()+'-01',fuToday()];
  $('#page').innerHTML=(typeof FCrcvTabs==='function'?FCrcvTabs('fu-nonpo'):'')+pageH('Non-PO','','<button class="btn-add" id="npNew"><i>+</i>Form Transaksi</button>')+
    '<div class="kpis np-k" id="npKpi"></div>'+
    '<div class="card tc tc-full np-t">'+tcHead('Daftar transaksi','','<select id="npJ" aria-label="Jenis"><option value="">Semua jenis</option>'+opt(JN,V.j)+'</select>'+
      '<span class="np-rg"><input type="date" id="npA" aria-label="Dari tanggal" value="'+r0[0]+'"><span>–</span><input type="date" id="npB" aria-label="Sampai tanggal" value="'+r0[1]+'"></span>'+
      '<input id="npQ" class="np-q" type="search" aria-label="Cari" placeholder="Cari…" value="'+esc(V.q)+'">','npN')+
      '<div class="tbl-wrap" id="npTbl"><div class="empty">Memuat…</div></div></div>';
  var ch=function(){ var a=$('#npA').value,b=$('#npB').value||a; if(!a) return; if(b<a) b=a; F.npRng=[a,b]; pgNonPo(); };
  $('#npA').onchange=ch; $('#npB').onchange=ch;
  $('#npNew').onclick=function(){ form({}); };
  $('#npJ').onchange=function(){ V.j=this.value; gambar(); };
  $('#npQ').oninput=function(){ V.q=this.value; gambar(); };
  $('#npTbl').onclick=function(e){ var b=e.target.closest('[data-ba]'); if(b){ if(!b.disabled) cetak(V.view[+b.dataset.ba]); return; }
    var t=e.target.closest('tr[data-np]'); if(!t) return; var r=V.view[+t.dataset.np];
    if(r._D) nonpoForm(r); else if(r.KATEGORI) detail(r); else nonpoDetail(r); };
  Promise.all([runC('apiFuelList',S.token,'NONPO',r0[0],r0[1]),run('apiRecvDraftList',S.token,'NONPO').catch(function(){ return []; })]).then(function(x){
    if(S.page!=='fu-nonpo') return;
    V.rows=x[0]; V.draft=(x[1]||[]).map(function(d){ return Object.assign({},d.data,{_D:1,_DRAFT_ID:d.id,FOTO_ADA:Number(d.foto_count||0)>0,FOTO_SLOTS:d.foto_slots||[],CREATED_BY:d.updated_by_name||d.created_by_name||''}); })
      .filter(function(d){ return !d.TANGGAL||(d.TANGGAL>=r0[0]&&d.TANGGAL<=r0[1]); });
    gambar(); }).catch(fail);
};
function gambar(){ var q=V.q.trim().toUpperCase();
  var L=V.draft.concat(V.rows).filter(function(r){ return !q||[asal(r),tuju(r),r.NO_DOKUMEN,r.NO_BA,r.ALASAN,r.KETERANGAN,r.UNIT_SUMBER,jalurT(r),r.CREATED_BY].join(' ').toUpperCase().indexOf(q)>=0; });
  L.sort(function(a,b){ return String(b.TANGGAL||'').localeCompare(String(a.TANGGAL||''))||(b.SHIFT||0)-(a.SHIFT||0)||String(b.CREATED_AT||'9').localeCompare(String(a.CREATED_AT||'9')); });
  var T={}; JN.forEach(function(j){ T[j[0]]={q:0,n:0}; });
  L.forEach(function(r){ if(r._D) return; var t=T[katDari(r)]; t.q+=Number(r.QTY)||0; t.n++; });
  $('#npKpi').innerHTML=JN.map(function(j){ var t=T[j[0]]; return kpiU(j[1],n0(t.q),'L',t.n+' transaksi'); }).join('');
  V.view=L.filter(function(r){ return !V.j||katDari(r)===V.j; });
  $('#npN').textContent=V.view.length+' transaksi';
  $('#npTbl').innerHTML='<table class="dense"><thead><tr>'+['Tanggal','Shift','Jenis','Dari','Ke','Jalur','Qty (L)','Status','Alasan','Input oleh','Foto','BA'].map(function(h){ return '<th>'+h+'</th>'; }).join('')+'</tr></thead><tbody>'+
    (V.view.map(function(r,i){ var k=JM[katDari(r)], s=stat(r), ba=s==='Approved'||(s==='Data lama'&&r.JENIS==='LIMBAH');
      return '<tr class="rv-row" data-np="'+i+'" title="Klik untuk '+(r._D?'lanjut isi draft':'detail')+'"><td>'+fdate(r.TANGGAL)+'</td><td class="c">'+esc(r.SHIFT)+'</td><td class="c">'+chip(k[1],k[2])+'</td>'+
        '<td class="c"><b>'+esc(asal(r))+'</b></td><td class="c"><b>'+esc(tuju(r))+'</b></td><td class="c">'+esc(jalurN(jalurT(r)).replace('Jalur ','')||'-')+'</td><td class="r num"><b>'+n0(ang(r.QTY)||0)+'</b></td>'+
        '<td class="c">'+chip(s,s==='Approved'?'ok':s==='Menunggu approve'?'warn':'mute')+'</td><td class="np-al">'+esc(r.ALASAN||r.KETERANGAN||'-')+'</td><td class="np-ol">'+esc(r.CREATED_BY||'')+'</td><td class="c">'+(r.FOTO_ADA?'Ada':'-')+'</td>'+
        '<td class="c"><button type="button" class="btn ghost sm" data-ba="'+i+'"'+(ba?'':' disabled title="Aktif setelah Approved"')+'>Lihat BA</button></td></tr>'; }).join('')||'<tr><td colspan="12" class="empty">Belum ada transaksi</td></tr>')+'</tbody></table>';
}
function segar(){ rcClear(); if(S.page==='fu-recv') pgRecv(); else if(S.page==='fu-nonpo') pgNonPo(); }

/* ---------- FORM TRANSAKSI ---------- */
function E(id){ return document.getElementById('nt_'+id); }
function f(id,lab,v,o){ return fldH('nt_'+id,lab,v,o); }
function sg(id,lab,L,v){ return segH('nt_'+id,lab,L,v); }
function sel(id,lab,h){ return '<div class="field"><label for="nt_'+id+'">'+lab+'</label><select id="nt_'+id+'">'+h+'</select></div>'; }
function sec(h){ return '<div class="tf-sec">'+h+'</div>'; }
function pil(h){ return '<option value="">— pilih —</option>'+h; }
function oMT(v){ return pil(opt(mtCodes().concat(v&&mtCodes().indexOf(v)<0?[v]:[]),v)); }
function oFT(v){ var L=ftCodes(false); return pil(opt(L.concat(v&&L.indexOf(v)<0?[v]:[]),v)); }
function oAll(v,ibc){ return pil(optGroups(v==='IBC'?'':v)+(ibc?'<optgroup label="IBC">'+opt(['IBC'],v)+'</optgroup>':'')); }
function awalForm(j,t){ return {jenis:j,tgl:(t&&t.tgl)||fuToday(),sh:(t&&t.sh)||'1',vis:'BERSIH',jl:j==='SESUAI'?'-':'5',sumber:'BIB',kat:'GA',src:'FT',tuj:'IBC',bentuk:'PINDAH',arah:'TAMBAH',adaflow:'ADA',sto:[{}]}; }
var FOTO={PENERIMAAN:['Foto Flow','Foto Sample Solar','Foto Actual BA'],TRANSFER:['Foto Flow FT','Foto Sample Solar'],KURAS:['Foto Flow FT','Foto IBC / Sample'],
  IBC:['Foto IBC','Foto Sample','Foto Flow'],SESUAI:['Foto bukti'],LIMBAH:['Foto Flow','Foto Limbah / Sample']};

/* isian form dari baris tersimpan */
function dariBaris(r){ var d=det(r), D=awalForm(r.KATEGORI,{tgl:r.TANGGAL,sh:String(r.SHIFT)});
  Object.keys(d).forEach(function(k){ D[k]=d[k]; });
  D.jl=jalurT(r)?jalurN(jalurT(r)).replace('Jalur ',''):(r.KATEGORI==='SESUAI'?'-':'5');
  D.alasan=r.ALASAN; D.ket=String(r.KETERANGAN||'').replace(/\[Sudah tercatat di flowmeter [^\]]*\]\s*/g,''); D.kat=r.KATEGORI_BIB||'GA'; D.qty=r.QTY; D.sudah=!!d.sudah; D.doc=r.NO_DOKUMEN;
  D.dari=r.DARI||r.FLOW_FT||(r.KATEGORI==='SESUAI'&&d.bentuk==='KOREKSI'?r.KE:'')||(d.sudah?r.UNIT_SUMBER:'')||(r.KATEGORI==='LIMBAH'&&d.asal==='IBC'?'IBC':''); D.ke=r.KE;
  if(r.KATEGORI==='PENERIMAAN') D.sto=[{st:r.KE,fa:r.FLOW_AWAL,q:r.QTY,j1:d.j1,j2:d.j2}];
  return D; }

/* nonpoForm dipanggil juga dari form penerimaan, tombol Penyedotan/Non-PO di web receiving, dan daftar draft */
window.nonpoForm=function(r){ r=r||{};
  if((r.ID&&!r.KATEGORI)||(r._DRAFT_ID&&!r.TRX)) return formLama(r);
  form(r); };
function form(r){
  if(!F.gl||!F.units){ loading(true,'Memuat…'); Promise.all([F.units?0:loadUnits(),F.gl?0:runC('apiGlList',S.token).then(function(g){ F.gl=g; })]).catch(function(){ F.gl=F.gl||[]; F.units=F.units||[]; }).then(function(){ loading(false); form(r); }); return; }
  var D=null, simpanan={}, foto={}, fl=null, adaFoto={};
  if(r.ID) D=dariBaris(r);
  else if(r.TRX){ try{ D=Object.assign(awalForm('PENERIMAAN'),JSON.parse(r.TRX)); }catch(e){ D=null; } }
  if(!D){ var j0=r.JENIS==='TRANSFER'?'TRANSFER':r.JENIS==='LIMBAH'?'LIMBAH':r.JENIS==='PASOK'&&r.SUMBER==='UNIT'?'KURAS':'PENERIMAAN';
    D=awalForm(j0,{tgl:r.TANGGAL,sh:r.SHIFT?String(r.SHIFT):''}); if(j0==='KURAS'){ D.src='UNIT'; D.tuj='FS'; } }
  if(!r.ID) (r.FOTO_SLOTS||[]).forEach(function(s){ adaFoto[s]=1; }); else if(r.FOTO_ADA) [1,2,3].forEach(function(s){ adaFoto[s]=1; });
  var jenisFoto=D.jenis;
  modal(r.ID?'EDIT TRANSAKSI':'FORM TRANSAKSI','<div class="tf np-f" id="nt_F"></div>',
    '<button class="btn ghost" data-close>Batal</button>'+(r.ID?'':'<button class="btn ghost" id="nt_draft" title="Simpan dulu walau belum lengkap. Draft tidak masuk total &amp; laporan.">Simpan draft</button>')+'<span class="sp"></span><button class="btn" id="nt_save">Simpan</button>');
  $('#modalRoot .modal').classList.add('m-lg');
  var vis=function(){ return sg('vis','Visual',VIS,D.vis); };
  var jl=function(bebas){ return sg('jl',bebas?'Jalur (opsional)':'Jalur',(bebas?[['-','Tanpa']]:[]).concat(['5','6','7']),D.jl); };
  var alasan=function(lab){ return f('alasan',lab||'Alasan',D.alasan,{ph:'wajib diisi'}); };
  var qtyBox=function(lab){ return '<div class="tf-qty"><small>'+lab+'</small><b id="nt_Q">-</b><span>liter</span></div>'; };
  var flow=function(a,b,q){ return '<div class="tf-g3">'+f('fa',a,D.fa,{num:1,ph:'0'})+f('fe',b,D.fe,{num:1,ph:'0'})+q+'</div>'; };
  var qtyIsi=function(lab){ return f('qty',lab,D.qty,{num:1,ph:'isi liter, atau otomatis dari flow'}); };
  var sudah=function(){ return staf()?'<label class="np-ck mt" id="nt_sdW"><input type="checkbox" id="nt_sudah"'+(D.sudah?' checked':'')+'><span>Keluar FT ini <b>sudah tercatat di flowmeter FT</b>, stok FT jangan dipotong lagi</span></label>':''; };
  var fotoH=function(){ var L=FOTO[D.jenis]; return sec('<div class="tf-g'+(L.length>2?3:2)+' foto-g3">'+L.map(function(l,i){ return fotoRowHtml('nt_ph'+(i+1),l); }).join('')+'</div>'); };
  var B={
  PENERIMAAN:function(){ var bib=D.sumber!=='LAIN';
    return sec('<div class="tf-g2 np-src">'+sg('sumber','Sumber / Transportir',[['BIB','BIB'],['LAIN','Bagian lain']],D.sumber)+(bib?sg('kat','Kategori BIB',KATBIB,D.kat):f('trs','Nama bagian / transportir',D.trs,{ph:'ketik nama bagian'}))+'</div>')+
    sec('<div class="tf-g4">'+f('kap','Kapasitas / Qty DO (L)',D.kap,{num:1,ph:'0'})+f('doc','No. BA / dokumen',D.doc,{ph:'nomor saja, mis. 33587'})+f('matdoc','Mat.Doc',D.matdoc,{ph:'nomor Mat.Doc SAP'})+f('keke','Pengembalian ke-',D.keke,{num:1,ph:'mis. 1'})+'</div>')+
    sec('<div class="tf-g3">'+f('np','No. polisi',D.np,{ph:'ketik / pilih no polisi',list:'nt_dlNP'})+f('lb','FT / No. lambung',D.lb,{ph:'otomatis dari no polisi'})+f('drv','Nama driver',D.drv,{ph:'nama driver'})+'</div><datalist id="nt_dlNP">'+(F.units||[]).map(function(u){ return '<option value="'+esc(u.NOPOL)+'">'+esc(u.NO_LAMBUNG)+'</option>'; }).join('')+'</datalist><div class="u-info" id="nt_ui"></div>')+
    sec('<div class="tf-g3w">'+pairH('Tera site (cm)','nt_td','nt_tb',D.td,D.tb)+'<div class="tf-qty"><small>Selisih depan / belakang</small><b id="nt_sel" class="np-sel">-</b></div><div class="tf-qty"><small>Selisih total</small><b id="nt_selT">-</b><span>cm</span></div></div>')+
    sec('<div class="tf-gjl">'+jl()+vis()+f('den','Density (kg/m³)',D.den,{num:1,ph:'845'})+f('tmp','Temp. (°C)',D.tmp,{num:1,ph:'30'})+'</div>')+
    sec('<div id="nt_sto">'+D.sto.map(function(s,i){ var x=function(k,lab,o){ o=o||{}; return '<div class="field"><label>'+lab+'</label><input data-k="'+k+'"'+(o.t?' type="time"':' inputmode="decimal" placeholder="0"')+(i&&k==='fa'?' readonly':'')+' value="'+esc(fv(s[k]))+'"></div>'; };
      return '<div class="sto-row" data-i="'+i+'"><div class="field"><label>Storage tujuan</label><select data-k="st">'+oAll(s.st)+'</select></div>'+x('fa','Flow awal')+x('fe','Flow akhir')+x('q','Qty flow (L)')+x('j1','Jam input awal',{t:1})+x('j2','Jam input akhir',{t:1})+(i?'<button type="button" class="btn ghost sm sto-del" title="Hapus baris">×</button>':'')+'</div>'; }).join('')+'</div>'+
      (r.ID?'':'<button type="button" class="btn ghost" id="nt_stoAdd">+ Tambah Storage</button>')+'<div id="nt_fl"></div>')+fotoH()+
    sec(f('ket','Keterangan',D.ket,{ph:'contoh: SARANA BIB / POMPA HBSM / ALL ASI',list:'nt_dlK'})+'<datalist id="nt_dlK"><option value="SARANA BIB"><option value="POMPA HBSM"><option value="ALL ASI"></datalist>')+'<div class="ana" id="nt_ana"></div>'; },
  TRANSFER:function(){ return sec('<div class="tf-g2">'+jl()+alasan()+'</div>')+sec('<div class="tf-g2">'+sel('dari','FT asal',oFT(D.dari))+sel('ke','FS tujuan',oMT(D.ke))+'</div><div class="mt">'+flow('Flow awal FT','Flow akhir FT',qtyBox('Qty transfer'))+'</div>'+sudah())+sec(vis())+fotoH(); },
  KURAS:function(){ var fs=D.tuj==='FS', un=D.src==='UNIT'; return sec('<div class="tf-g2">'+sg('tuj','Tujuan',['IBC','FS'],D.tuj)+alasan()+'</div>')+
    sec('<div class="tf-g2">'+sg('src','Sumber',[['FT','FT'],['UNIT','Unit lain']],D.src)+(un?f('unit','Unit sumber',D.unit,{ph:'nomor unit yang disedot'}):sel('dari','FT sumber',oFT(D.dari)))+'</div><div class="mt">'+(un?flow('Flow awal (bila ada)','Flow akhir (bila ada)',qtyIsi('Qty kuras (L)')):flow('Flow awal FT','Flow akhir FT',qtyBox('Qty kuras')))+'</div>'+(un?'':sudah()))+
    sec('<div class="tf-g2">'+(fs?sel('ke','FS tujuan',oMT(D.ke))+jl():f('ibc','No. IBC',D.ibc,{ph:'mis. IBC 1-14'}))+'</div>')+sec(vis())+fotoH(); },
  IBC:function(){ var fs=!ftKode(D.ke); return sec('<div class="tf-g2">'+f('ibc','Sumber IBC',D.ibc,{ph:'mis. IBC 1-3'})+sel('ke','Tujuan FS / FT',oAll(D.ke))+'</div>'+(fs?'<div class="tf-g2 mt">'+jl()+'</div>':''))+
    sec(flow('Flow awal (bila ada)','Flow akhir (bila ada)',qtyIsi('Qty kembali (L)')))+sec('<div class="tf-g2">'+vis()+alasan('Alasan / keterangan')+'</div>')+fotoH(); },
  SESUAI:function(){ var k=D.bentuk==='KOREKSI'; return sec('<div class="tf-g2">'+sg('bentuk','Bentuk',[['PINDAH','Solar pindah'],['KOREKSI','Koreksi angka']],D.bentuk)+alasan()+'</div>')+
    (k?sec('<div class="tf-g3">'+sel('dari','FT / FS',oAll(D.dari))+sg('arah','Tambah / Kurang',[['TAMBAH','Tambah'],['KURANG','Kurang']],D.arah)+f('qty','Qty (L)',D.qty,{num:1,ph:'0'})+'</div>')
      :sec('<div class="tf-route">'+sel('dari','Dari FT / FS',oAll(D.dari))+'<div class="tf-arrow">→</div>'+sel('ke','Ke FT / FS',oAll(D.ke))+'</div>')+sec('<div class="tf-g2">'+jl(1)+'</div><div class="mt">'+flow('Flow awal (bila ada)','Flow akhir (bila ada)',qtyIsi('Qty (L)'))+'</div>'+sudah()))+fotoH(); },
  LIMBAH:function(){ var a=D.adaflow!=='TIDAK'; return sec('<div class="tf-g2">'+sel('dari','Asal FT / FS / IBC',oAll(D.dari,1))+sg('adaflow','Flow',[['ADA','Ada flow'],['TIDAK','Tanpa flow']],D.adaflow)+'</div><div class="mt">'+(a?flow('Flow awal','Flow akhir',qtyBox('Qty limbah')):'<div class="tf-g2">'+f('qty','Qty limbah (L)',D.qty,{num:1,ph:'isi liter'})+'</div>')+'</div>'+sudah())+
    sec('<div class="tf-g2">'+vis()+alasan()+'</div>')+fotoH(); }};
  var baca=function(){ $('#nt_F').querySelectorAll('input[id^="nt_"],select[id^="nt_"]').forEach(function(e){ var k=e.id.slice(3); if(e.type==='file'||k==='jenis') return; D[k]=e.type==='checkbox'?e.checked:e.value; });
    if(D.jenis==='PENERIMAAN') D.sto=[].map.call($('#nt_sto').querySelectorAll('.sto-row'),function(el){ var o={}; el.querySelectorAll('[data-k]').forEach(function(e){ o[e.dataset.k]=e.value; }); return o; }); };
  var gambarFoto=function(i){ var b=foto[i]; if(!b&&!(adaFoto[i]&&jenisFoto===D.jenis)) return; var nm=$('#nt_ph'+i+'Nm'), th=$('#nt_ph'+i+'Th'); if(!nm.id) return;
    var pasang=function(src){ if(th.isConnected){ th.src=src; th.classList.remove('hidden'); var ic=th.parentNode.querySelector('.foto-ic'); if(ic) ic.classList.add('hidden'); } };
    if(b){ nm.textContent='Siap diunggah'; pasang('data:image/jpeg;base64,'+b); return; }
    fetch(r.ID?'/api/fuel/NONPO/'+r.ID+'/foto/'+i:'/api/recv-draft/'+r._DRAFT_ID+'/foto/'+i,{headers:{authorization:'Bearer '+S.token}}).then(function(x){ if(!x.ok) throw 0; return x.blob(); }).then(function(bl){ nm.textContent='Sudah ada foto'; pasang(URL.createObjectURL(bl)); }).catch(function(){}); };
  var render=function(){
    $('#nt_F').innerHTML=sec('<div class="tf-g3">'+sel('jenis','Jenis',opt(JN,D.jenis))+f('tgl','Tanggal',D.tgl,{type:'date'})+sg('sh','Shift',['1','2'],D.sh)+'</div>')+B[D.jenis]();
    if(r.ID) E('jenis').disabled=true;
    FOTO[D.jenis].forEach(function(_,i){ gambarFoto(i+1); });
    fl=null;
    if(D.jenis==='PENERIMAAN'){ var st=$('#nt_sto [data-k=fa]');
      fl=flowLink({box:$('#nt_fl'),st:st,jl:function(){ return 'Jalur '+E('jl').value; },d:function(){ return E('tgl').value; },sh:function(){ return E('sh').value; },id:r.ID||'',isNew:!r.ID,rev:{FLOW_PREV:r.FLOW_PREV,REV_ALASAN:r.REV_ALASAN,REV_GL:r.REV_GL}}); }
    hitung(); };
  var hitung=function(src){ baca(); var j=D.jenis;
    if(j==='PENERIMAAN'){ var prev='', tot=0, lama=D.sto[0], hid=D.sto.some(function(s){ return s.st==='FS10'; });
      $('#nt_sto').querySelectorAll('.sto-row').forEach(function(el,i){ var a=el.querySelector('[data-k=fa]'),e=el.querySelector('[data-k=fe]'),q=el.querySelector('[data-k=q]'); a.type=e.type=hid?'password':'text';
        if(i) a.value=prev===''?'':prev; var av=ang(a.value);
        if(src===e){ var ev=ang(e.value); q.value=av!==''&&ev!==''?ev-av:''; } else { var qv=ang(q.value); e.value=av!==''&&qv!==''?av+qv:''; }
        prev=ang(e.value); tot+=ang(q.value)||0; });
      $('#nt_fl').classList.toggle('hidden',hid); baca();
      var u=unitFind(D.np), fx=function(x,n){ return x==null?'-':String(+x.toFixed(n)).replace('.',','); };
      if(src&&src.id==='nt_np'&&u){ E('lb').value=u.NO_LAMBUNG||''; D.lb=E('lb').value; }
      $('#nt_ui').innerHTML=!D.np?'<span class="mu">Pilih no polisi, data tera terisi otomatis</span>':!u?'<span class="mu">No polisi '+esc(D.np)+' belum ada di Unit Transportir, tera tidak dihitung</span>':
        '<div class="ui-g"><div><small>No lambung</small><b>'+esc(u.NO_LAMBUNG||'-')+'</b></div><div><small>T2 depan / belakang</small><b>'+esc(u.T2_DEPAN||'-')+' / '+esc(u.T2_BELAKANG||'-')+'</b></div><div><small>Kepekaan depan / belakang</small><b>'+esc(u.KEP_DEPAN||'-')+' / '+esc(u.KEP_BELAKANG||'-')+'</b></div></div>';
      var fa=ang(lama.fa), c=recvCalc({KAPASITAS:ang(D.kap),TERA_DEPAN:ang(D.td),TERA_BELAKANG:ang(D.tb),START_FLOW:tot?(fa===''?0:fa):'',END_FLOW:tot?(fa===''?0:fa)+tot:'',DENSITY:ang(D.den),TEMP:ang(D.tmp)},u||{}), bt=bTxt(c);
      $('#nt_sel').textContent=fx(c.selD,1)+' / '+fx(c.selB,1); $('#nt_selT').textContent=fx(c.sel,1);
      var bad=function(p){ return p!=null&&Math.abs(p)>FAME.dev; }, bx=function(l,v,p){ return '<div class="an'+(bad(p)?' bad':'')+'"><small>'+l+'</small><b>'+v+'</b>'+(p==null?'':'<i>'+fpct(p)+'</i>')+'</div>'; }, L=function(v){ return v==null?'-':n0(v)+' L'; };
      $('#nt_ana').innerHTML='<div class="an-h">ANALISA PENERIMAAN</div><div class="an-g">'+bx('Volume sounding tera',L(c.vol))+bx('Total qty flow',L(c.qty))+bx('Deviasi actual (tera − flow)',L(c.devAct),c.lost)+bx('Deviasi DO (flow − DO)',L(c.devDo),c.devDoP)+bx('Tera vs DO (tera − DO)',L(c.devTeraDo))+'</div>'+
        '<div class="an-b '+bt.c+'"><div><small>Densitas @15°C</small><b>'+(c.d15==null?'-':fx(c.d15,1)+' kg/m³')+'</b></div><div class="an-s">'+esc(bt.s)+'</div></div>'+(bad(c.lost)||bad(c.devDoP)?'<div class="an-w">⚠ Deviasi di atas '+fpct(FAME.dev)+', cek sounding, flowmeter &amp; dokumen</div>':'');
      return; }
    var a=ang(D.fa), b=ang(D.fe), q=a!==''&&b!==''&&E('fa')?b-a:'';
    if(E('Q')){ E('Q').textContent=q===''?'-':n0(q); E('Q').parentNode.classList.toggle('bad',q!==''&&q<=0); }
    if(E('qty')&&E('fa')){ E('qty').readOnly=q!==''; E('qty').classList.toggle('auto',q!==''); if(q!==''){ E('qty').value=q; D.qty=q; } }
    if(E('fa')){ var h=D.dari==='FS10'||D.ke==='FS10'; E('fa').type=E('fe').type=h?'password':'text'; }
    if(E('sdW')){ var ok=ftKode(D.dari)&&D.dari!=='IBC'; E('sdW').classList.toggle('hidden',!ok); if(!ok){ E('sudah').checked=false; D.sudah=false; } } };

  /* isian form -> kiriman server; penerimaan ke beberapa storage jadi satu baris per storage, Qty DO dibagi sebanding */
  var susun=function(){ var j=D.jenis, d={sumber:D.sumber,src:D.src,tuj:D.tuj,bentuk:D.bentuk,arah:D.arah,adaflow:D.adaflow,ibc:D.ibc,unit:D.unit,trs:D.trs,vis:D.vis};
    var pakai={PENERIMAAN:['sumber','trs','vis'],TRANSFER:['vis'],KURAS:['src','tuj','ibc','unit','vis'],IBC:['ibc','vis'],SESUAI:['bentuk','arah'],LIMBAH:['adaflow','vis']}[j], dd={}; pakai.forEach(function(k){ dd[k]=d[k]; });
    var o={KATEGORI:j,TANGGAL:D.tgl,SHIFT:Number(D.sh),ALASAN:D.alasan||'',KETERANGAN:D.ket||'',DARI:D.dari||'',KE:D.ke||'',QTY:ang(D.qty),JALUR:/^[567]$/.test(D.jl)?'Jalur '+D.jl:'',FLOW_AWAL:ang(D.fa),FLOW_AKHIR:ang(D.fe),SUDAH_FLOWMETER:D.sudah?1:'',DETAIL:dd};
    if(j==='LIMBAH'&&D.adaflow==='TIDAK'||j==='SESUAI'&&D.bentuk==='KOREKSI'){ o.FLOW_AWAL=''; o.FLOW_AKHIR=''; }
    if(r.ID) o.ID=r.ID; if(r._DRAFT_ID) o.DRAFT_ID=r._DRAFT_ID;
    if(j!=='PENERIMAAN') return [o];
    ['kap','matdoc','keke','np','lb','drv','td','tb','den','tmp'].forEach(function(k){ dd[k]=D[k]; });
    var u=unitFind(D.np); if(u) Object.assign(dd,{t2d:u.T2_DEPAN,t2b:u.T2_BELAKANG,kd:u.KEP_DEPAN,kb:u.KEP_BELAKANG});
    var kap=ang(D.kap), tot=D.sto.reduce(function(a,s){ return a+(ang(s.q)||0); },0), sisa=kap, n=D.sto.length;
    return D.sto.map(function(s,i){ var x=Object.assign({},o,{NO_DOKUMEN:D.doc||'',KATEGORI_BIB:D.sumber==='LAIN'?'':D.kat,KE:s.st||'',FLOW_AWAL:ang(s.fa),FLOW_AKHIR:ang(s.fe),DETAIL:Object.assign({},dd,{j1:s.j1,j2:s.j2})});
      if(n>1){ x.DETAIL.bagian=(i+1)+'/'+n; if(kap!==''&&tot){ var k=i===n-1?sisa:Math.round(kap*(ang(s.q)||0)/tot); sisa-=k; x.DETAIL.kap=k; } }
      if(!i&&fl) Object.assign(x,fl.get()); if(i) delete x.DRAFT_ID; return x; }); };
  var salah=function(){ var j=D.jenis; if(!D.tgl) return 'Tanggal wajib diisi';
    if(j==='PENERIMAAN'){ if(D.sumber==='LAIN'&&!String(D.trs||'').trim()) return 'Isi nama bagian / transportir'; if(!String(D.doc||'').trim()) return 'No. BA / dokumen wajib diisi';
      for(var i=0;i<D.sto.length;i++){ if(!D.sto[i].st) return 'Pilih storage tujuan'; if(ang(D.sto[i].fa)==='') return 'Isi flow awal'; if(!(ang(D.sto[i].q)>0)) return 'Qty flow '+D.sto[i].st+' harus lebih dari 0'; }
      if(!D.sto.some(function(s){ return s.st==='FS10'; })&&fl){ if(fl.editing()) return 'Selesaikan revisi flow awal dulu'; if(fl.blocked()) return 'Flow awal beda dengan flow akhir sebelumnya. Klik Revisi flow awal'; } return ''; }
    if(!String(D.alasan||'').trim()) return 'Alasan wajib diisi';
    if(E('dari')&&!D.dari) return 'Pilih asalnya dulu'; if(E('unit')&&!String(D.unit||'').trim()) return 'Isi unit sumber'; if(E('ke')&&!D.ke) return 'Pilih tujuannya dulu';
    if(E('dari')&&E('ke')&&D.dari===D.ke) return 'Dari dan Ke tidak boleh sama';
    if(E('fa')){ var a=ang(D.fa),b=ang(D.fe); if((a==='')!==(b==='')||(E('Q')&&a==='')) return 'Isi flow awal dan flow akhir'; if(a!==''&&b<=a) return 'Flow akhir harus lebih besar dari flow awal'; }
    if(E('qty')&&!(ang(D.qty)>0)) return 'Qty harus lebih dari 0'; return ''; };
  var STRUK=['sumber','tuj','src','bentuk','adaflow'];
  $('#nt_F').addEventListener('input',function(e){ var t=e.target, k=String(t.id||'').slice(3);
    if(!t.closest('#nt_F')||t.closest('#nt_fl')) return;
    if(t.type==='file'){ var i=Number(k.slice(2)), nm=$('#'+t.id+'Nm'), file=t.files[0]; if(!file) return; nm.textContent='Memproses…';
      FCphotoCompress(file).then(function(b){ foto[i]=b; gambarFoto(i); }).catch(function(x){ nm.textContent='⚠ '+x.message; }); return; }
    if(k==='jenis'){ var j=t.value; baca(); simpanan[D.jenis]=D; var w={tgl:D.tgl,sh:D.sh}; D=Object.assign(simpanan[j]||awalForm(j),w); D.jenis=j; foto={}; render(); return; }
    if(STRUK.indexOf(k)>=0){ baca(); if(k==='src'||k==='bentuk'||k==='adaflow'){ D.fa=''; D.fe=''; D.qty=''; } render(); return; }
    if(D.jenis==='IBC'&&k==='ke'){ baca(); render(); return; }
    if(fl&&(k==='jl'||k==='sh'||k==='tgl')) fl.load();
    hitung(t); });
  $('#nt_F').addEventListener('click',function(e){ if(e.target.id==='nt_stoAdd'){ baca(); var p=D.sto.map(function(s){ return s.st; }); D.sto.push({st:mtCodes().filter(function(c){ return p.indexOf(c)<0; })[0]||'',j1:D.sto[D.sto.length-1].j2}); render(); }
    if(e.target.classList.contains('sto-del')){ baca(); D.sto.splice(Number(e.target.parentNode.dataset.i),1); render(); } });
  if($('#nt_draft').id) $('#nt_draft').onclick=function(){ baca(); var x=susun()[0], isi=Object.assign({},D);
    FCnpDraftSave(r,{TANGGAL:D.tgl,SHIFT:D.sh,JENIS:({TRANSFER:'TRANSFER',SESUAI:'TRANSFER',LIMBAH:'LIMBAH'})[D.jenis]||'PASOK',KATEGORI:D.jenis,DARI:x.DARI,KE:x.KE,JALUR:x.JALUR,QTY:D.jenis==='PENERIMAAN'?D.sto.reduce(function(a,s){ return a+(ang(s.q)||0); },0)||'':(x.FLOW_AWAL!==''&&x.FLOW_AKHIR!==''?x.FLOW_AKHIR-x.FLOW_AWAL:x.QTY),
      NO_DOKUMEN:D.doc,UNIT_SUMBER:D.jenis==='PENERIMAAN'?(D.sumber==='LAIN'?D.trs:'BIB '+D.kat):D.jenis==='IBC'?'IBC':D.unit,ALASAN:D.alasan,KETERANGAN:D.ket,TRX:JSON.stringify(isi)},this,foto); };
  $('#nt_save').onclick=function(){ baca(); var m=salah(); if(m){ toast('⚠ '+m,5000); return; }
    loading(true,'Menyimpan transaksi…');
    run('apiFuelSave',S.token,'NONPO',susun()).then(function(sv){ var jobs=[]; sv.forEach(function(s){ Object.keys(foto).forEach(function(i){ jobs.push([s.ID,i]); }); });
      var sudahFt=sv.some(function(s){ return det(s).sudah; });
      return jobs.reduce(function(p,x){ return p.then(function(){ return kirim('/api/fuel/NONPO/'+x[0]+'/foto/'+x[1],{image:foto[x[1]]}); }); },Promise.resolve())
        .then(function(){ return 'Transaksi tersimpan, menunggu approve GL'+(sudahFt?'. Stok FT tidak dipotong lagi, sudah ada di flowmeter FT':''); },function(e){ return 'Transaksi tersimpan, tetapi foto gagal diunggah: '+e.message+' (buka lagi untuk mengulang)'; });
    }).then(function(t){ loading(false); closeModal(); toast(t,6000); segar(); }).catch(function(e){ loading(false); toast('⚠ '+e.message,7000); }); };
  render(); }

/* ---------- detail, approve GL, BA ---------- */
function detail(r){ var d=det(r), ok=!!r.APPROVED_AT, gl=S.mode==='GENERAL'&&isGlUser(), bisa=staf()||(typeof tgFieldReceiver==='function'&&tgFieldReceiver()), hid=[r.KE,r.DARI,r.FLOW_FT].indexOf('FS10')>=0;
  var kv=[['Tanggal',fdate(r.TANGGAL)+' · Shift '+esc(r.SHIFT)],['Jenis',JM[r.KATEGORI][1]],['Status',chip(stat(r),ok?'ok':'warn')],['Dari → Ke',esc(asal(r))+' → '+esc(tuju(r))],['Jalur',esc(jalurT(r)||'-')],['Qty','<b>'+n0(r.QTY)+' L</b>']];
  if(d.fa&&d.fe) kv.push(['Flow awal → akhir',hid?'-':n0(Number(d.fa))+' → '+n0(Number(d.fe))]);
  if(r.KATEGORI==='PENERIMAAN'){ kv.push(['No. BA / dokumen',esc(r.NO_DOKUMEN||'-')],['Mat.Doc',esc(d.matdoc||'-')],['Qty DO',d.kap?n0(ang(d.kap))+' L':'-'],['Unit / driver',esc([d.np,d.lb,d.drv].filter(Boolean).join(' · ')||'-')],['Tera site',esc((d.td||'-')+' / '+(d.tb||'-'))+' cm'],['Density / temp',esc((d.den||'-')+' / '+(d.tmp||'-'))]); if(d.bagian) kv.push(['Bagian',esc(d.bagian)]); if(d.keke) kv.push(['Pengembalian ke-',esc(d.keke)]); }
  if(d.ibc) kv.push(['No. IBC',esc(d.ibc)]);
  kv.push(['Visual',esc(d.vis||'-')],['Alasan',esc(r.ALASAN||'-')],['Keterangan',esc(r.KETERANGAN||'-')]);
  if(r.REV_ALASAN) kv.push(['Revisi flow awal',esc(r.REV_ALASAN)+(r.REV_GL?' · diketahui '+esc(r.REV_GL):'')]);
  kv.push(['Foto',r.FOTO_ADA?'<span id="nt_fotoL">Memuat…</span>':'-'],['Input oleh',esc(r.CREATED_BY||'-')+(r.UPDATED_BY?' · diubah '+esc(r.UPDATED_BY):'')],['Approve',ok?esc(r.APPROVED_BY||'-'):'-'],['No. BA web',ok?esc(r.NO_BA):'<span class="mu">dibuat otomatis setelah approve</span>']);
  modal('Detail Non-PO','<table class="kv-t">'+kv.map(function(x){ return '<tr><td>'+x[0]+'</td><td>'+x[1]+'</td></tr>'; }).join('')+'</table>',
    '<button class="btn ghost" data-close>Tutup</button><span class="sp"></span>'+(ok?(gl?'<button class="btn ghost" id="nt_bt">Batal approve</button>':'')+'<button class="btn" id="nt_ba">Lihat / Print BA</button>':(bisa?'<button class="btn ghost" id="nt_del">Hapus</button><button class="btn'+(gl?' ghost':'')+'" id="nt_ed">Edit</button>':'')+(gl?'<button class="btn" id="nt_ok">Approve</button>':'')));
  var setuju=function(batal){ loading(true,batal?'Membatalkan…':'Approve…'); kirim('/api/fuel/NONPO/'+r.ID+'/approve',{batal:batal}).then(function(j){ loading(false); closeModal(); toast(batal?'Approve dibatalkan, transaksi bisa diubah lagi':'Approved. BA '+j.no_ba+' sudah bisa di-print',5000); segar(); }).catch(function(e){ loading(false); toast('⚠ '+e.message,6000); }); };
  $('#nt_ok').onclick=function(){ setuju(false); }; $('#nt_bt').onclick=function(){ confirmBox('Batalkan approve?','BA '+r.NO_BA+' tidak berlaku sampai di-approve lagi. Nomornya tetap.',function(){ setuju(true); }); };
  $('#nt_ba').onclick=function(){ cetak(r); }; $('#nt_ed').onclick=function(){ closeModal(); form(r); }; $('#nt_del').onclick=function(){ closeModal(); delBtn('NONPO',r.ID,segar)(); };
  if(r.FOTO_ADA) ambilFoto(r).then(function(L){ var el=$('#nt_fotoL'); el.innerHTML=L.map(function(_,i){ return '<button type="button" class="btn ghost sm" data-fo="'+i+'">Foto '+(i+1)+'</button> '; }).join('')||'-'; el.onclick=function(e){ var b=e.target.closest('[data-fo]'); if(b) FCftPhotoShow(L[+b.dataset.fo]); }; });
}
function ambilFoto(r){ return Promise.all([1,2,3].map(function(i){ return fetch('/api/fuel/NONPO/'+r.ID+'/foto/'+i,{headers:{authorization:'Bearer '+S.token}}).then(function(x){ return x.ok?x.blob():null; })
  .then(function(b){ return b&&new Promise(function(ok){ var fr=new FileReader(); fr.onload=function(){ ok(fr.result); }; fr.onerror=function(){ ok(null); }; fr.readAsDataURL(b); }); }).catch(function(){ return null; }); })).then(function(a){ return a.filter(Boolean); }); }
function baIsi(r,qr){ var d=det(r), t=new Date(r.TANGGAL+'T00:00:00'), q='<b>'+n0(r.QTY)+' liter</b>', a='<b>'+esc(asal(r))+'</b>', k='<b>'+esc(tuju(r))+'</b>', jl=jalurT(r)?' melalui '+esc(jalurT(r)):'';
  var K={PENERIMAAN:['PENERIMAAN SOLAR NON PO','penerimaan solar tanpa PO sebanyak '+q+' dari '+a+' ke '+k+jl],TRANSFER:['TRANSFER SOLAR FT KE FS','transfer solar sebanyak '+q+' dari '+a+' ke '+k+jl],
    KURAS:['PENGURASAN SOLAR','pengurasan solar sebanyak '+q+' dari '+a+' ke '+k+(d.ibc?' ('+esc(d.ibc)+')':'')+jl],IBC:['PENGEMBALIAN SOLAR DARI IBC','pengembalian solar sebanyak '+q+' dari IBC'+(d.ibc?' ('+esc(d.ibc)+')':'')+' ke '+k+jl],
    SESUAI:['PENYESUAIAN STOK SOLAR',d.bentuk==='KOREKSI'?'koreksi stok ('+(d.arah==='KURANG'?'kurang':'tambah')+') sebanyak '+q+' pada <b>'+esc(d.arah==='KURANG'?asal(r):tuju(r))+'</b>':'pemindahan solar sebanyak '+q+' dari '+a+' ke '+k+jl]}[r.KATEGORI];
  var hid=[r.KE,r.DARI,r.FLOW_FT].indexOf('FS10')>=0, L=[]; if(d.fa&&d.fe&&!hid) L.push(['Flow awal '+n0(Number(d.fa))+' s/d flow akhir '+n0(Number(d.fe)),'-']); L.push([K[0].charAt(0)+K[0].slice(1).toLowerCase(),n0(r.QTY)]);
  var sig=function(role,n,j,h){ return '<td><div>'+role+',</div><div class="sp">'+(h||'')+'</div><div class="nm">('+esc(n)+')</div><div class="jb">'+j+'</div></td>'; };
  return [K[0],'<table class="meta"><tr><td>Nomor</td><td>: '+esc(r.NO_BA)+'</td></tr>'+(r.KATEGORI==='PENERIMAAN'?'<tr><td>No. dokumen</td><td>: '+esc(r.NO_DOKUMEN||'-')+'</td></tr><tr><td>Mat.Doc</td><td>: '+esc(d.matdoc||'-')+'</td></tr>':'')+'</table>'+
    '<h1>BERITA ACARA '+K[0]+'</h1><p>Pada hari '+BA_HARI[t.getDay()]+', '+baTgl(t)+' Shift '+p2(Number(r.SHIFT)||0)+' telah dilakukan '+K[1]+'.</p><p>Alasan: '+esc(r.ALASAN||'-')+'</p><p>Adapun rincian kegiatan sebagai berikut:</p>'+
    '<table class="dt"><tr><th>NO</th><th>DESKRIPSI</th><th>QTY (Ltr)</th></tr>'+L.map(function(x,i){ return '<tr><td>'+(i+1)+'</td><td class="l">'+esc(x[0])+'</td><td>'+x[1]+'</td></tr>'; }).join('')+'</table><p>Demikian Berita Acara ini dibuat dengan sebenar-benarnya.</p>'+
    '<div class="kota">Girimulya, '+baTgl(t)+'</div><table class="sg"><tr>'+sig('Dibuat oleh',r.CREATED_BY||'','Admin Fuel',qr['NONPO|'+r.ID+'|dibuat'])+sig('Diperiksa oleh',r.APPROVED_BY||'','Group Leader Fuel',qr['NONPO|'+r.ID+'|gl'])+sig('Mengetahui','Eko Arianto','Act. Sec. Head SCM-Fuel')+'</tr></table>']; }
var BA_CSS='.bd{left:20mm;right:20mm;font-size:11pt}h1{font-size:12pt;text-align:center;margin:14px auto;padding-bottom:3px;border-bottom:1.5px solid #111;display:table}p{line-height:1.45;text-align:justify;margin:8px 0}table.meta td{padding:1px 0}table.meta td:first-child{width:28mm;font-weight:bold}'+
  'table.dt{border-collapse:collapse;width:100%;margin:8px 0}table.dt th,table.dt td{border:1px solid #111;padding:1.2mm 3mm;text-align:center}table.dt td.l{text-align:left}.kota{text-align:right;margin-top:8mm}table.sg{width:100%;table-layout:fixed;margin-top:4mm}table.sg td{text-align:center;vertical-align:top}.sp{height:22mm;padding-top:2mm}.nm{font-weight:bold}.jb{font-style:italic}.lamp{display:block;max-width:100%;max-height:64mm;margin:5mm auto;object-fit:contain}';
function cetak(r){
  if(katDari(r)==='LIMBAH'){ nonpoLimbahPrint(r); return; }   // template BA limbah resmi yang sudah ada
  if(!r.APPROVED_AT) return;
  var w=window.open('','_blank'); if(!w){ toast('Pop-up diblokir browser. Izinkan pop-up untuk situs ini.',6000); return; }
  w.document.write('<!doctype html><p style="font-family:Arial;padding:40px;color:#555">Menyiapkan BA…</p>');
  var k='NONPO|'+r.ID+'|';
  Promise.all([ttdQrs([{kunci:k+'dibuat',nama:r.CREATED_BY},{kunci:k+'gl',nama:r.APPROVED_BY}],68).catch(function(){ return {}; }),r.FOTO_ADA?ambilFoto(r):[]]).then(function(x){ var b=baIsi(r,x[0]), P=[b[1]];
    if(x[1].length) P.push('<h1>LAMPIRAN</h1>'+x[1].map(function(s){ return '<img class="lamp" src="'+s+'">'; }).join(''));
    w.document.open(); w.document.write(baDoc('BA '+esc(b[0]),P,BA_CSS)); w.document.close(); baPrintWin(w); }).catch(function(e){ w.close(); fail(e); });
}
window.FCnonpo={ang:ang,katDari:katDari};
})();
