/* Kelengkapan FT: operator (HP) inspeksi mingguan + masuk/keluar workshop;
   Admin/GL monitor mingguan, per FT, workshop, kebutuhan RKB.
   Inspeksi cuma rekap. Workshop: Admin DONE CHECK pilih GL -> GL APPROVE. */
var KEL={meta:null,forms:[],minggu:'',tab:'monitor',jenis:'INSPEKSI',ft:'',foto:{}};
function kelApi(path,opt){ opt=opt||{};
  return fetch(path,{method:opt.method||'GET',headers:{'Content-Type':'application/json',Authorization:'Bearer '+S.token},
    body:opt.body?JSON.stringify(opt.body):undefined})
    .then(function(r){ return r.json().catch(function(){return {};}).then(function(j){
      if(!r.ok) throw new Error(j.error||('HTTP '+r.status)); return j; }); }); }
function kelJenisLb(j){ return j==='INSPEKSI'?'Inspeksi mingguan':j==='MASUK_WORKSHOP'?'Masuk workshop':'Keluar workshop'; }
function kelChip(f){ var s=f.status||'';
  var cls=s==='APPROVE'||s==='TERCATAT'?'ok':s==='DONE CHECK'?'warn':'bad';
  return '<span class="bq '+cls+'">'+esc(s)+'</span>'; }
function kelIsStaff(){ return isGlUser()||['ADMIN','SCM'].indexOf(String(roleAsli()||'').toUpperCase())>=0; }
function kelLoad(minggu){
  return Promise.all([kelApi('/api/kelengkapan/meta'),
    kelApi('/api/kelengkapan/forms'+(minggu?'?minggu='+encodeURIComponent(minggu):''))])
    .then(function(x){ KEL.meta=x[0]; KEL.forms=x[1].forms||[]; KEL.minggu=x[1].minggu||KEL.meta.minggu; if(typeof kelNotifRefresh==='function') kelNotifRefresh(); }); }
function pgKelengkapan(){
  var el=$('#page'); if(!el) return;
  el.innerHTML=pageH('Kelengkapan FT','','')+'<div id="kelBody"><div class="empty">Memuat…</div></div>';
  kelLoad(KEL.minggu).then(function(){
    if(S.page!=='fu-kelengkapan') return;
    if(String(S.user.role||'').toUpperCase()==='OPERATOR') kelOperator(); else kelStaff();
  }).catch(function(e){ var b=$('#kelBody'); if(b) b.innerHTML='<div class="empty">Gagal memuat Kelengkapan FT: '+esc(e.message)+'</div>'; });
}
/* ---------- OPERATOR (HP) ---------- */
function kelOperator(){
  var m=KEL.meta;
  if(!KEL.ft) KEL.ft=m.fts[0]||'';
  var open=(m.workshopTerbuka||[]).filter(function(x){return x.ft===KEL.ft;})[0];
  var items=m.items.map(function(it,i){
    var seg=KEL.jenis==='INSPEKSI'
      ? '<div class="seg kel-seg" data-i="'+i+'">'+['ADA','HILANG','RUSAK'].map(function(s){
          return '<button type="button" data-v="'+s+'"'+(s==='ADA'?' class="on"':'')+'>'+s.charAt(0)+s.slice(1).toLowerCase()+'</button>'; }).join('')+'</div>'
      : '<label style="font-size:13px">Qty ada <input class="kel-qty" data-i="'+i+'" type="number" min="0" max="99" value="'+it.std+'" style="width:76px"></label>';
    return '<div class="card" style="padding:12px;margin-bottom:8px"><div style="display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap;align-items:center">'+
      '<b>'+esc(it.nama)+'</b><span class="mu">Standar '+it.std+'</span></div>'+
      '<div style="margin-top:8px">'+seg+'</div>'+
      '<div class="kel-extra hidden" data-i="'+i+'" style="margin-top:8px;display:grid;gap:8px">'+
      (KEL.jenis==='INSPEKSI'?'<label style="font-size:13px">Jumlah hilang/rusak <input class="kel-qty" data-i="'+i+'" type="number" min="1" max="99" value="1" style="width:76px"></label>':'')+
      '<input class="kel-ket" data-i="'+i+'" placeholder="Keterangan">'+
      '<label style="font-size:13px">Foto <input class="kel-foto" data-i="'+i+'" type="file" accept="image/*"></label></div></div>';
  }).join('');
  var mine=KEL.forms.slice(0,10).map(function(f){
    return '<tr data-kel="'+f.id+'" style="cursor:pointer"><td>'+fdate(f.tanggal)+'</td><td><b>FT '+esc(f.ft)+'</b></td><td>'+kelJenisLb(f.jenis)+'</td><td>'+kelChip(f)+'</td></tr>'; }).join('');
  $('#kelBody').innerHTML=
    '<div style="max-width:640px;margin:0 auto">'+
    '<div class="field"><label for="kelFt">Pilih FT</label><select id="kelFt">'+
      m.fts.map(function(k){return '<option'+(k===KEL.ft?' selected':'')+'>'+esc(k)+'</option>';}).join('')+'</select></div>'+
    '<div style="display:grid;gap:8px;margin:12px 0">'+
      ['INSPEKSI','MASUK_WORKSHOP','KELUAR_WORKSHOP'].map(function(j){
        var dis=j==='KELUAR_WORKSHOP'&&!open;
        return '<button type="button" class="btn '+(KEL.jenis===j?'':'ghost')+' kel-jenis" data-j="'+j+'"'+(dis?' disabled title="Tidak ada form masuk workshop terbuka"':'')+'>'+kelJenisLb(j)+(j==='KELUAR_WORKSHOP'&&open?' (masuk '+fdate(open.tanggal)+')':'')+'</button>'; }).join('')+'</div>'+
    (KEL.jenis==='MASUK_WORKSHOP'?'<div class="field"><label for="kelAlasan">Alasan masuk workshop</label><input id="kelAlasan" placeholder="Contoh: perbaikan rem"></div>':'')+
    '<div style="margin-top:12px">'+items+'</div>'+
    '<button type="button" class="btn" id="kelKirim" style="width:100%;padding:14px;font-size:16px">Kirim ke Admin</button>'+
    '<div class="card tc" style="margin-top:16px">'+tcHead('Form saya','','','')+
    '<div class="tbl-wrap"><table class="dense"><thead><tr><th>Tanggal</th><th>FT</th><th>Form</th><th>Status</th></tr></thead><tbody>'+
    (mine||'<tr><td class="empty" colspan="4">Belum ada form</td></tr>')+'</tbody></table></div></div></div>';
  $('#kelFt').onchange=function(){ KEL.ft=this.value; KEL.foto={}; kelOperator(); };
  document.querySelectorAll('.kel-jenis').forEach(function(b){ b.onclick=function(){ KEL.jenis=b.dataset.j; KEL.foto={}; kelOperator(); }; });
  document.querySelectorAll('.kel-seg button').forEach(function(b){ b.onclick=function(){
    var seg=b.parentNode; seg.querySelectorAll('button').forEach(function(x){x.classList.toggle('on',x===b);});
    var ex=document.querySelector('.kel-extra[data-i="'+seg.dataset.i+'"]');
    if(ex) ex.classList.toggle('hidden',b.dataset.v==='ADA'); }; });
  document.querySelectorAll('.kel-qty').forEach(function(inp){ inp.oninput=function(){
    if(KEL.jenis==='INSPEKSI') return;
    var it=m.items[+inp.dataset.i], ex=document.querySelector('.kel-extra[data-i="'+inp.dataset.i+'"]');
    if(ex) ex.classList.toggle('hidden',Number(inp.value)>=it.std); }; });
  document.querySelectorAll('.kel-foto').forEach(function(inp){ inp.onchange=function(){
    var f=inp.files&&inp.files[0]; if(!f) return;
    var rd=new FileReader();
    rd.onload=function(){ kelApi('/api/kelengkapan/foto',{method:'POST',body:{image:rd.result}})
      .then(function(j){ KEL.foto[inp.dataset.i]=j.foto; toast('Foto tersimpan'); }).catch(fail); };
    rd.readAsDataURL(f); }; });
  $('#kelKirim').onclick=function(){
    var btn=this; btn.disabled=true;
    var rows=m.items.map(function(it,i){
      var seg=document.querySelector('.kel-seg[data-i="'+i+'"] button.on');
      var q=document.querySelector('.kel-qty[data-i="'+i+'"]');
      var ket=document.querySelector('.kel-ket[data-i="'+i+'"]');
      return {kode:it.kode,status:seg?seg.dataset.v:'ADA',qty:q?Number(q.value):it.std,
        ket:ket?ket.value.trim():'',foto:KEL.foto[i]||''}; });
    kelApi('/api/kelengkapan/forms',{method:'POST',body:{jenis:KEL.jenis,ft:KEL.ft,
      alasan:($('#kelAlasan')||{}).value||'',items:rows}})
      .then(function(f){ toast(kelJenisLb(f.jenis)+' FT '+f.ft+' terkirim'+
          (f.selisih&&f.selisih.length?' · beda '+f.selisih.length+' item':''),5000);
        KEL.foto={}; return kelLoad(KEL.minggu).then(kelOperator); })
      .catch(function(e){ btn.disabled=false; fail(e); }); };
  document.querySelectorAll('[data-kel]').forEach(function(tr){ tr.onclick=function(){
    kelDetail(KEL.forms.filter(function(f){return f.id===tr.dataset.kel;})[0]); }; });
}
/* ---------- ADMIN / GL ---------- */
function kelInspMinggu(){ return KEL.forms.filter(function(f){return f.jenis==='INSPEKSI'&&f.minggu===KEL.minggu;}); }
function kelStaff(){
  var m=KEL.meta, insp=kelInspMinggu();
  var hilang=0,rusak=0;
  insp.forEach(function(f){ f.items.forEach(function(it){
    if(it.status==='HILANG') hilang+=Number(it.qty)||0;
    if(it.status==='RUSAK') rusak+=Number(it.qty)||0; }); });
  var tabs=[['monitor','Monitor Mingguan'],['perft','Per FT'],['workshop','Workshop'],['rkb','Kebutuhan RKB']];
  $('#kelBody').innerHTML=
    '<div class="tools" style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:12px">'+
    '<label>Minggu <input type="date" id="kelMinggu" value="'+KEL.minggu+'"></label>'+
    tabs.map(function(t){return '<button type="button" class="btn '+(KEL.tab===t[0]?'':'ghost')+' kel-tab" data-t="'+t[0]+'">'+t[1]+'</button>';}).join('')+
    '<span class="sp"></span><button type="button" class="btn ghost" id="kelExport">Export Rekap</button></div>'+
    '<div class="kpis k4">'+kpiU('Sudah inspeksi',insp.length+'/'+m.fts.length,'FT','minggu '+fdate(KEL.minggu))+
    kpiU('Belum inspeksi',String(m.fts.length-insp.length),'FT','',m.fts.length-insp.length?'warn':'ok')+
    kpiU('Hilang',String(hilang),'item','',hilang?'bad':'ok')+
    kpiU('Rusak',String(rusak),'item','',rusak?'warn':'ok')+'</div>'+
    '<div id="kelTab"></div>';
  $('#kelMinggu').onchange=function(){ kelLoad(this.value).then(kelStaff).catch(fail); };
  document.querySelectorAll('.kel-tab').forEach(function(b){ b.onclick=function(){ KEL.tab=b.dataset.t; kelStaff(); }; });
  $('#kelExport').onclick=kelExport;
  if(KEL.tab==='monitor') kelMonitor();
  else if(KEL.tab==='perft') kelPerFt();
  else if(KEL.tab==='workshop') kelWorkshop();
  else kelRkb();
}
function kelDot(it){
  if(!it) return '<span title="Belum inspeksi" style="color:#9ca3af">●</span>';
  if(it.status==='HILANG') return '<span title="Hilang '+it.qty+'" style="color:#dc2626;font-weight:700">● '+it.qty+'</span>';
  if(it.status==='RUSAK') return '<span title="Rusak '+it.qty+'" style="color:#d97706;font-weight:700">● '+it.qty+'</span>';
  return '<span title="Ada" style="color:#16a34a">●</span>'; }
function kelMonitor(){
  var m=KEL.meta, byFt={};
  kelInspMinggu().forEach(function(f){ byFt[f.ft]=f; });
  var head='<tr><th>Item (standar)</th>'+m.fts.map(function(k){return '<th class="c">'+esc(k)+'</th>';}).join('')+'</tr>';
  var rows=m.items.map(function(it){
    return '<tr><td><b>'+esc(it.nama)+'</b> ('+it.std+')</td>'+m.fts.map(function(k){
      var f=byFt[k], x=f&&f.items.filter(function(y){return y.kode===it.kode;})[0];
      return '<td class="c"'+(f?' data-kel="'+f.id+'" style="cursor:pointer"':'')+'>'+kelDot(x)+'</td>'; }).join('')+'</tr>'; }).join('');
  $('#kelTab').innerHTML='<div class="card tc">'+tcHead('Monitor mingguan · '+fdate(KEL.minggu),'hijau Ada · merah Hilang · kuning Rusak · abu Belum inspeksi','')+
    '<div class="tbl-wrap"><table class="dense"><thead>'+head+'</thead><tbody>'+rows+'</tbody></table></div></div>';
  kelBindRows();
}
function kelPerFt(){
  var m=KEL.meta, byFt={};
  kelInspMinggu().forEach(function(f){ byFt[f.ft]=f; });
  var open={}; (m.workshopTerbuka||[]).forEach(function(x){ open[x.ft]=x; });
  var rows=m.fts.map(function(k){
    var f=byFt[k], prob=f?f.items.filter(function(it){return it.status==='HILANG'||it.status==='RUSAK';}):[];
    return '<tr'+(f?' data-kel="'+f.id+'" style="cursor:pointer"':'')+'><td><b>FT '+esc(k)+'</b></td>'+
      '<td>'+(f?fdate(f.tanggal)+' · '+esc(f.created_by||'-'):'<span class="bq warn">BELUM INSPEKSI</span>')+'</td>'+
      '<td>'+(prob.length?prob.map(function(it){return esc(it.nama)+' '+it.status.toLowerCase()+' '+it.qty;}).join(', '):(f?'Lengkap':'-'))+'</td>'+
      '<td>'+(open[k]?'<span class="bq warn">DI WORKSHOP</span>':'-')+'</td></tr>'; }).join('');
  $('#kelTab').innerHTML='<div class="card tc">'+tcHead('Per FT · minggu '+fdate(KEL.minggu),'','')+
    '<div class="tbl-wrap"><table class="dense"><thead><tr><th>FT</th><th>Inspeksi</th><th>Kurang</th><th>Workshop</th></tr></thead><tbody>'+rows+'</tbody></table></div></div>';
  kelBindRows();
}
function kelWorkshop(){
  var rows=KEL.forms.filter(function(f){return f.jenis!=='INSPEKSI';}).map(function(f){
    var beda=(f.selisih||[]).map(function(s){return esc(s.nama)+' '+(s.beda>0?'+':'')+s.beda;}).join(', ');
    return '<tr data-kel="'+f.id+'" style="cursor:pointer"><td>'+fdate(f.tanggal)+'</td><td><b>FT '+esc(f.ft)+'</b></td>'+
      '<td>'+kelJenisLb(f.jenis)+'</td><td>'+esc(f.created_by||'-')+'</td><td>'+esc(f.gl||'-')+'</td>'+
      '<td>'+(beda?'<b style="color:#dc2626">'+beda+'</b>':'-')+'</td><td>'+kelChip(f)+'</td></tr>'; }).join('');
  $('#kelTab').innerHTML='<div class="card tc">'+tcHead('Masuk & keluar workshop','','')+
    '<div class="tbl-wrap"><table class="dense"><thead><tr><th>Tanggal</th><th>FT</th><th>Form</th><th>Operator</th><th>GL</th><th>Beda qty</th><th>Status</th></tr></thead><tbody>'+
    (rows||'<tr><td class="empty" colspan="7">Belum ada form workshop</td></tr>')+'</tbody></table></div></div>';
  kelBindRows();
}
function kelRkb(){
  $('#kelTab').innerHTML='<div class="empty">Memuat kebutuhan RKB…</div>';
  kelApi('/api/kelengkapan/kebutuhan-rkb').then(function(j){
    if(S.page!=='fu-kelengkapan'||KEL.tab!=='rkb') return;
    KEL.kebutuhan=j.rows||[];
    var rows=KEL.kebutuhan.map(function(n){
      return '<tr><td><b>'+esc(n.nama)+'</b></td><td class="r num">'+n.qty+'</td><td class="r num">'+n.sudah_rkb+'</td>'+
        '<td class="r num"><b>'+n.sisa+'</b></td><td>'+esc((n.dari||[]).join('; '))+'</td></tr>'; }).join('');
    $('#kelTab').innerHTML='<div class="card tc">'+tcHead('Kebutuhan RKB','hilang + rusak − sudah di RKB','')+
      '<div class="tbl-wrap"><table class="dense"><thead><tr><th>Item</th><th class="r">Kebutuhan</th><th class="r">Sudah RKB</th><th class="r">Sisa</th><th>Dari</th></tr></thead><tbody>'+
      (rows||'<tr><td class="empty" colspan="5">Tidak ada kebutuhan</td></tr>')+'</tbody></table></div>'+
      (KEL.kebutuhan.some(function(n){return n.sisa>0;})?'<div style="padding:12px"><button type="button" class="btn" id="kelBuatRkb">Buat RKB</button></div>':'')+'</div>';
    var b=$('#kelBuatRkb');
    if(b) b.onclick=function(){
      runC('apiRkb',S.token).then(function(list){ F.rkb=list||[];
        var items=KEL.kebutuhan.filter(function(n){return n.sisa>0;}).map(function(n){
          return {barang:n.nama,qty:n.sisa,satuan:'PCS',ket:'Kelengkapan FT: '+(n.dari||[]).join('; ')}; });
        try{ localStorage.setItem('fc_rkb_draft',JSON.stringify({tgl:fuToday(),gl:'',items:items})); }catch(e){}
        rkbForm(null);
      }).catch(fail); };
  }).catch(fail);
}
function kelBindRows(){
  document.querySelectorAll('[data-kel]').forEach(function(tr){ tr.onclick=function(){
    kelDetail(KEL.forms.filter(function(f){return f.id===tr.dataset.kel;})[0]); }; }); }
function kelExport(){
  var m=KEL.meta, byFt={};
  kelInspMinggu().forEach(function(f){ byFt[f.ft]=f; });
  var aoa=[['Kelengkapan FT · minggu '+KEL.minggu],[],
    ['FT','Inspeksi','Operator'].concat(m.items.map(function(it){return it.nama+' ('+it.std+')';}))];
  m.fts.forEach(function(k){ var f=byFt[k];
    aoa.push(['FT '+k,f?f.tanggal:'BELUM',f?f.created_by||'':''].concat(m.items.map(function(it){
      var x=f&&f.items.filter(function(y){return y.kode===it.kode;})[0];
      return x?(x.status==='ADA'?'Ada':x.status.charAt(0)+x.status.slice(1).toLowerCase()+' '+x.qty):''; }))); });
  fcXlsxDownload([{name:'Kelengkapan FT',aoa:aoa,
    cols:[12,14,20].concat(m.items.map(function(){return 16;})),
    opts:{ctr:[1],dec:[]}}],'Kelengkapan-FT-'+KEL.minggu+'.xlsx');
}
/* ---------- DETAIL / APPROVAL / PRINT ---------- */
function kelDetail(f){
  if(!f) return;
  var rows=f.items.map(function(it){
    var s=(f.selisih||[]).filter(function(x){return x.kode===it.kode;})[0];
    return '<tr><td><b>'+esc(it.nama)+'</b></td><td class="c">'+it.std+'</td><td class="c">'+it.qty+'</td>'+
      '<td>'+esc(it.status)+'</td><td>'+(s?'<b style="color:#dc2626">'+(s.beda>0?'+':'')+s.beda+' (masuk '+s.masuk+')</b>':'-')+'</td>'+
      '<td>'+esc(it.ket||'')+(it.foto?' <button type="button" class="btn ghost sm kel-foto-lihat" data-f="'+esc(it.foto)+'">Foto</button>':'')+'</td></tr>'; }).join('');
  var hist=(f.hist||[]).slice().reverse().map(function(h){
    return '<tr><td class="nowrap">'+esc(String(h.t).slice(0,16).replace('T',' '))+'</td><td>'+esc(h.aksi)+'</td><td>'+esc(h.oleh||'-')+'</td></tr>'; }).join('');
  var admin=['ADMIN','SCM'].indexOf(String(roleAsli()||'').toUpperCase())>=0, glMine=isGlUser()&&namaNorm(f.gl)===namaNorm(S.user.name);
  var foot='<button class="btn ghost" data-close>Tutup</button><span class="sp"></span>';
  if(f.jenis!=='INSPEKSI'&&f.status==='MENUNGGU CHECK'&&admin)
    foot+='<select id="kelGlPick" style="max-width:220px"><option value="">— pilih GL —</option>'+
      (KEL.meta.gls||[]).map(function(g){return '<option>'+esc(g)+'</option>';}).join('')+'</select> '+
      '<button class="btn" id="kelCheck">DONE CHECK</button>';
  if(f.jenis!=='INSPEKSI'&&f.status==='DONE CHECK'&&glMine)
    foot+='<button class="btn" id="kelApprove">APPROVE</button>';
  if(f.jenis==='INSPEKSI'||f.status==='APPROVE')
    foot+='<button class="btn ghost" id="kelPrint">Print</button>';
  else foot+=rkbLockBtn('Print');
  modal('Kelengkapan FT · '+kelJenisLb(f.jenis)+' FT '+f.ft,
    '<div style="color:var(--muted);margin-bottom:10px">'+esc(f.nomor)+' · '+fdate(f.tanggal)+' · Operator '+esc(f.created_by||'-')+
    (f.alasan?' · Alasan: '+esc(f.alasan):'')+' · '+kelChip(f)+(f.gl?' · GL '+esc(f.gl):'')+'</div>'+
    ((f.selisih||[]).length?'<div style="background:#fef2f2;border:1px solid #fecaca;border-radius:8px;padding:10px;margin-bottom:10px"><b>Beda qty dari form masuk:</b> '+
      f.selisih.map(function(s){return esc(s.nama)+' masuk '+s.masuk+' keluar '+s.keluar+' ('+(s.beda>0?'+':'')+s.beda+')';}).join(', ')+'</div>':'')+
    '<div class="tbl-wrap"><table class="dense"><thead><tr><th>Item</th><th class="c">Standar</th><th class="c">Qty</th><th>Status</th><th>Beda</th><th>Keterangan</th></tr></thead><tbody>'+rows+'</tbody></table></div>'+
    (hist?'<div style="margin-top:14px"><b>Riwayat</b><div class="tbl-wrap" style="margin-top:6px"><table class="dense"><thead><tr><th>Waktu</th><th>Aksi</th><th>Oleh</th></tr></thead><tbody>'+hist+'</tbody></table></div></div>':''),
    foot);
  var md=$('#modalRoot .modal'); if(md) md.classList.add('m-lg');
  document.querySelectorAll('.kel-foto-lihat').forEach(function(b){ b.onclick=function(){
    fetch('/api/kelengkapan/foto?f='+encodeURIComponent(b.dataset.f),{headers:{Authorization:'Bearer '+S.token}})
      .then(function(r){ return r.blob(); }).then(function(bl){ window.open(URL.createObjectURL(bl),'_blank'); }).catch(fail); }; });
  var reload=function(){ return kelLoad(KEL.minggu).then(function(){
    if(String(S.user.role||'').toUpperCase()==='OPERATOR') kelOperator(); else kelStaff();
    if(S.page==='fu-rkb-approval') pgApprovalDokumen(); }); };
  if($('#kelCheck')) $('#kelCheck').onclick=function(){
    var gl=$('#kelGlPick').value; if(!gl){ toast('Pilih GL dulu'); return; }
    kelApi('/api/kelengkapan/forms/'+encodeURIComponent(f.id)+'/check',{method:'POST',body:{gl:gl}})
      .then(function(v){ toast('DONE CHECK'); reload().then(function(){ kelDetail(v); }); }).catch(fail); };
  if($('#kelApprove')) $('#kelApprove').onclick=function(){
    kelApi('/api/kelengkapan/forms/'+encodeURIComponent(f.id)+'/approve',{method:'POST',body:{}})
      .then(function(v){ toast('APPROVE, form siap print'); reload().then(function(){ kelDetail(v); }); }).catch(fail); };
  if($('#kelPrint')) $('#kelPrint').onclick=function(){ kelPrint(f); };
}
function kelPrint(f){
  var w=window.open('','_blank');
  if(!w){ toast('Popup print diblokir browser'); return; }
  w.document.write('<p style="font-family:Arial;padding:40px;color:#555">Menyiapkan print…</p>');
  kelApi('/api/kelengkapan/forms/'+encodeURIComponent(f.id)+'/print',{method:'POST',body:{}})
    .then(function(v){
      /* QR hanya tahap yang sudah terjadi: operator selalu, Admin sesudah DONE
         CHECK, GL sesudah APPROVE. Dibuat dulu, baru dokumen disusun (pola
         rekQrs Form Refueling). */
      var per='Kelengkapan Fuel Truck · '+kelJenisLb(v.jenis)+' FT '+v.ft;
      var list=v.created_by?[{kunci:'KEL|'+v.id+'|operator',no:v.nomor||'',perihal:per,nama:v.created_by,jabatan:'Operator',waktu:v.created_at}]:[];
      if(v.checked_by) list.push({kunci:'KEL|'+v.id+'|admin',no:v.nomor||'',perihal:per,nama:v.checked_by,jabatan:'Admin Fuel',waktu:v.checked_at});
      if(v.approved_by) list.push({kunci:'KEL|'+v.id+'|gl',no:v.nomor||'',perihal:per,nama:v.approved_by,jabatan:'GL Fuel',waktu:v.approved_at});
      return ttdQrs(list,84).then(function(qr){ return {v:v,qr:qr}; });
    })
    .then(function(o){
      var v=o.v, qr=o.qr;
      var td='border:1px solid #999;padding:6px;vertical-align:top;word-break:break-word';
      var rows=v.items.map(function(it,i){
        var s=(v.selisih||[]).filter(function(x){return x.kode===it.kode;})[0];
        var st=String(it.status||'');
        var stHtml=st==='ADA'?'<span style="color:#15803d;font-weight:700">ADA</span>'
          :'<span style="color:#b91c1c;font-weight:700">'+esc(st)+'</span>';
        return '<tr><td style="'+td+';text-align:center">'+(i+1)+'</td><td style="'+td+'">'+esc(it.nama)+'</td>'+
          '<td style="'+td+';text-align:center">'+it.std+'</td><td style="'+td+';text-align:center">'+it.qty+'</td>'+
          '<td style="'+td+';text-align:center">'+stHtml+'</td>'+
          '<td style="'+td+';text-align:center">'+(s?('masuk '+s.masuk+' beda '+(s.beda>0?'+':'')+s.beda):'-')+'</td>'+
          '<td style="'+td+'">'+esc(it.ket||'-')+'</td></tr>'; });
      var nAda=v.items.filter(function(it){return it.status==='ADA';}).length;
      var nHilang=v.items.filter(function(it){return it.status==='HILANG';}).length;
      var nRusak=v.items.filter(function(it){return it.status==='RUSAK';}).length;
      var head='<h1 style="text-align:center;font-size:16px;margin:0;letter-spacing:.4px">KELENGKAPAN FUEL TRUCK</h1>'+
        '<p style="text-align:center;margin:4px 0 2px;font-size:12.5px">'+kelJenisLb(v.jenis)+' · FT '+esc(v.ft)+'</p>'+
        '<p style="text-align:center;margin:0 0 12px;font-size:12px;color:#444">'+esc(v.nomor)+' · '+fdate(v.tanggal)+'</p>'+
        (v.alasan?'<p style="font-size:12px;margin:0 0 10px">Alasan masuk workshop: '+esc(v.alasan)+'</p>':'')+
        '<p style="font-size:12px;margin:0 0 8px">Total <b>'+v.items.length+' item</b> · Ada <b>'+nAda+'</b>'+
        (nHilang?' · <span style="color:#b91c1c">Hilang <b>'+nHilang+'</b></span>':'')+
        (nRusak?' · <span style="color:#b91c1c">Rusak <b>'+nRusak+'</b></span>':'')+'</p>';
      var thead='<table style="width:100%;table-layout:fixed;border-collapse:collapse;font-size:12px">'+
        '<colgroup><col style="width:5%"><col style="width:28%"><col style="width:10%"><col style="width:8%">'+
        '<col style="width:14%"><col style="width:15%"><col style="width:20%"></colgroup><thead><tr>'+
        ['No','Item','Standar','Qty','Status','Beda dari masuk','Keterangan'].map(function(h,hi){
          return '<th style="border:1px solid #999;padding:6px;background:#eee;text-align:'+(hi===1||hi===6?'left':'center')+'">'+h+'</th>'; }).join('')+
        '</tr></thead><tbody>';
      var sigCell=function(label,nama,jabatan,kunci){
        return '<td style="width:33.33%;text-align:center;vertical-align:top;padding:0 8px">'+
          '<div style="font-size:12px;margin-bottom:6px">'+label+'</div>'+
          '<div style="height:84px;line-height:84px">'+(qr[kunci]||'')+'</div>'+
          '<div style="margin-top:6px;font-size:12.5px"><b><u>'+esc(nama||'-')+'</u></b></div>'+
          '<div style="font-size:11px;color:#555">'+jabatan+'</div></td>'; };
      var ttd='<table style="width:100%;table-layout:fixed;border-collapse:collapse;margin-top:28px"><tr>'+
        sigCell('Operator',v.created_by,'Operator','KEL|'+v.id+'|operator')+
        sigCell('Admin DONE CHECK',v.checked_by,'Admin Fuel','KEL|'+v.id+'|admin')+
        sigCell('GL APPROVE',v.approved_by||v.gl,'GL Fuel','KEL|'+v.id+'|gl')+
        '</tr></table>';
      /* header/footer tetap tiap lembar, isi lanjut lembar berikutnya (aturan print BA) */
      var blocks=[{h:30,html:head}];
      for(var ci=0;ci<rows.length;ci+=18){
        var chunk=rows.slice(ci,ci+18);
        blocks.push({h:8+chunk.length*6.8,html:(ci?'<div style="font-weight:800;margin:8px 0 4px">Lanjutan</div>':'')+thead+chunk.join('')+'</tbody></table>'});
      }
      blocks.push({h:46,html:ttd});
      w.document.open();
      w.document.write(baDoc('Kelengkapan FT '+esc(v.ft),baPaginate(blocks,212),'body{font-family:Arial,sans-serif}'));
      w.document.close(); baPrintWin(w);
    }).catch(function(e){ w.close(); fail(e); });
}

/* ---------- NOTIFIKASI LONCENG FT BELUM INSPEKSI ----------
   Hanya ADMIN/GL mode GENERAL. Fuelman, Driver/OPERATOR, receiver tidak
   melihat (tombol tidak dibuat + endpoint 403). Daftar = FT aktif yang belum
   inspeksi minggu berjalan; sesudah inspeksi masuk, FT hilang dari daftar. */
var KEL_NOTIF={data:null,open:false,timer:null};
function kelNotifEligible(){
  if(typeof S==='undefined'||!S.token||!S.user) return false;
  if(String(S.mode||S.user.mode||'GENERAL').toUpperCase()!=='GENERAL') return false;
  return String(roleAsli()||'').toUpperCase()==='ADMIN'||isGlUser();
}
function kelNotifInit(){
  if(!kelNotifEligible()){ var old=document.getElementById('kelNotifWrap'); if(old) old.remove(); return; }
  if(document.getElementById('kelNotifWrap')){ kelNotifRefresh(); return; }
  var host=document.querySelector('header.top .user')||document.querySelector('header.top');
  if(!host) return;
  var st=document.createElement('style');
  st.textContent='#kelNotifWrap{position:relative;margin-right:8px}'+
    '#kelNotifBtn{position:relative;width:38px;height:38px;border-radius:50%;border:1px solid var(--border,#d1d5db);background:var(--card,#fff);color:inherit;cursor:pointer;display:grid;place-items:center}'+
    '#kelNotifBtn svg{width:20px;height:20px;fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round;stroke-linejoin:round}'+
    '#kelNotifBadge{position:absolute;top:-5px;right:-5px;min-width:20px;height:20px;padding:0 5px;border-radius:999px;background:#dc2626;color:#fff;font-size:11px;font-weight:800;display:grid;place-items:center;border:2px solid var(--bg,#fff)}'+
    '#kelNotifPanel{position:absolute;right:0;top:46px;width:min(340px,calc(100vw - 24px));max-height:min(480px,75vh);overflow:auto;background:var(--card,#fff);color:inherit;border:1px solid var(--border,#d1d5db);border-radius:14px;box-shadow:0 18px 45px rgba(0,0,0,.22);z-index:1200;padding:14px}'+
    '.kel-notif-ft{display:inline-flex;margin:0 6px 6px 0;padding:6px 10px;border-radius:999px;border:1px solid #fecaca;background:#fef2f2;color:#991b1b;font-weight:700;cursor:pointer}';
  document.head.appendChild(st);
  var wrap=document.createElement('div'); wrap.id='kelNotifWrap';
  wrap.innerHTML='<button type="button" id="kelNotifBtn" aria-label="Notifikasi FT belum inspeksi" title="FT belum inspeksi Kelengkapan">'+
    '<svg viewBox="0 0 24 24"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 8-3 8h18s-3-1-3-8"/><path d="M13.7 20a2 2 0 0 1-3.4 0"/></svg>'+
    '<span id="kelNotifBadge" class="hidden">0</span></button>'+
    '<div id="kelNotifPanel" class="hidden"></div>';
  host.parentNode.insertBefore(wrap,host);
  document.getElementById('kelNotifBtn').onclick=function(ev){
    ev.stopPropagation(); KEL_NOTIF.open=!KEL_NOTIF.open; kelNotifRender();
    if(KEL_NOTIF.open) kelNotifRefresh();
  };
  document.addEventListener('click',function(ev){
    if(KEL_NOTIF.open&&!wrap.contains(ev.target)){ KEL_NOTIF.open=false; kelNotifRender(); }
  });
  kelNotifRefresh();
  if(!KEL_NOTIF.timer) KEL_NOTIF.timer=setInterval(function(){
    if(!document.hidden) kelNotifRefresh();
  },60000);
}
function kelNotifRefresh(){
  if(!kelNotifEligible()) return Promise.resolve();
  return kelApi('/api/kelengkapan/notifikasi-belum-inspeksi').then(function(j){
    KEL_NOTIF.data=j; kelNotifRender();
  }).catch(function(){ /* lonceng diam bila endpoint belum siap */ });
}
function kelNotifRender(){
  var badge=document.getElementById('kelNotifBadge'), panel=document.getElementById('kelNotifPanel');
  if(!badge||!panel) return;
  var d=KEL_NOTIF.data, n=d?Number(d.jumlah)||0:0;
  badge.textContent=String(n); badge.classList.toggle('hidden',n===0);
  panel.classList.toggle('hidden',!KEL_NOTIF.open);
  if(!KEL_NOTIF.open) return;
  if(!d){ panel.innerHTML='<b>FT belum inspeksi</b><div class="mu" style="margin-top:6px">Memuat…</div>'; return; }
  var list=(d.belum||[]).map(function(ft){
    return '<button type="button" class="kel-notif-ft" data-ft="'+esc(ft)+'">FT '+esc(ft)+'</button>'; }).join('');
  panel.innerHTML='<div style="display:flex;justify-content:space-between;gap:8px;align-items:start">'+
    '<b>FT belum inspeksi</b><span class="bq '+(n?'bad':'ok')+'">'+n+' FT</span></div>'+
    '<div class="mu" style="margin:6px 0 10px">'+fdate(d.tanggal)+' · Shift '+d.shift+' · minggu '+fdate(d.minggu)+
    '<br>Sudah inspeksi '+d.sudah+'/'+d.total+' FT</div>'+
    (n?'<div>'+list+'</div>':'<div style="color:#15803d;font-weight:700">Semua FT sudah inspeksi minggu ini.</div>')+
    '<button type="button" class="btn" id="kelNotifGo" style="width:100%;margin-top:10px">Buka Kelengkapan FT</button>';
  panel.querySelectorAll('.kel-notif-ft').forEach(function(b){ b.onclick=function(){ kelNotifGo(b.dataset.ft); }; });
  document.getElementById('kelNotifGo').onclick=function(){ kelNotifGo(''); };
}
function kelNotifGo(ft){
  KEL_NOTIF.open=false; kelNotifRender();
  KEL.tab='perft'; if(ft) KEL.ft=ft;
  goPage('fu-kelengkapan');
}
(function kelNotifBoot(){
  setInterval(function(){
    if(kelNotifEligible()&&!document.getElementById('kelNotifWrap')) kelNotifInit();
    else if(!kelNotifEligible()) kelNotifInit();
  },2000);
  document.addEventListener('visibilitychange',function(){ if(!document.hidden) kelNotifRefresh(); });
})();
