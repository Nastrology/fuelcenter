/* SLA Pengisian HD: ketercapaian pengisian HD/H5/SRT per shift per cluster,
   di bawah SLA Unit. Lokasi di-upload di card Upload (LOKASI HD), unit
   terisi otomatis dari input teman/APK + SS6. Laporan belum terisi per
   cluster tampil di dashboard, siap disalin buat grup. */
var SLAHD={tanggal:'',shift:1,data:null,manual:false};
var SLAHD_WARNA={Camar:'#dcfce7',Falcon:'#ffedd5',Elang:'#dbeafe',Muray:'#f3e8ff',Rajawali:'#ccfbf1',Nuri:'#fee2e2'};
function slahdApi(path,opt){ opt=opt||{};
  return fetch(path,{method:opt.method||'GET',headers:{'Content-Type':'application/json',Authorization:'Bearer '+S.token},
    body:opt.body?JSON.stringify(opt.body):undefined})
    .then(function(r){ return r.json().catch(function(){return {};}).then(function(j){
      if(!r.ok) throw new Error(j.error||('HTTP '+r.status)); return j; }); }); }
function slahdToday(){ var d=new Date(Date.now()+8*3600e3); return d.toISOString().slice(0,10); }
function pgSlaHd(){
  var el=$('#page'); if(!el) return;
  if(!SLAHD.manual||!SLAHD.tanggal) SLAHD.tanggal=slahdToday();
  el.innerHTML=pageH('SLA Pengisian HD','Ketercapaian pengisian unit per shift · HD / H5 / SRT','')+
    '<div id="slahdBody"><div class="empty">Memuat…</div></div>';
  slahdLoad();
}
function slahdLoad(){
  slahdApi('/api/sla-hd?tanggal='+encodeURIComponent(SLAHD.tanggal)+'&shift='+SLAHD.shift)
    .then(function(d){ if(S.page!=='fu-sla-hd') return; SLAHD.data=d; slahdRender(); })
    .catch(function(e){ var b=$('#slahdBody'); if(b) b.innerHTML='<div class="empty">Gagal memuat SLA Pengisian HD: '+esc(e.message)+'</div>'; });
}
function slahdChart(g){
  var W=640,H=220,pad=34,max=1;
  g.forEach(function(x){ if(x.terisi>max) max=x.terisi; });
  var bw=(W-pad*2)/g.length, pts=[];
  var bars=g.map(function(x,i){
    var h=Math.round((H-70)*x.terisi/max), bx=pad+i*bw+bw*0.18, by=H-34-h;
    pts.push((pad+i*bw+bw/2)+','+(H-34-Math.round((H-70)*x.persen/100)));
    return '<rect x="'+bx+'" y="'+by+'" width="'+(bw*0.64)+'" height="'+h+'" rx="6" fill="'+(i===g.length-1?'#c2410c':'#f97316')+'"/>'+
      '<text x="'+(pad+i*bw+bw/2)+'" y="'+(by-6)+'" text-anchor="middle" font-size="13" font-weight="700" fill="currentColor">'+x.terisi+'</text>'+
      '<text x="'+(pad+i*bw+bw/2)+'" y="'+(H-12)+'" text-anchor="middle" font-size="11" fill="currentColor" opacity=".65">'+x.tanggal.slice(8,10)+' '+['Jan','Feb','Mar','Apr','Mei','Jun','Jul','Agu','Sep','Okt','Nov','Des'][+x.tanggal.slice(5,7)-1]+'</text>';
  }).join('');
  var dots=g.map(function(x,i){
    return '<circle cx="'+(pad+i*bw+bw/2)+'" cy="'+(H-34-Math.round((H-70)*x.persen/100))+'" r="4" fill="#2563eb"/>'+
      '<text x="'+(pad+i*bw+bw/2)+'" y="'+(H-46-Math.round((H-70)*x.persen/100))+'" text-anchor="middle" font-size="11" font-weight="700" fill="#2563eb">'+x.persen+'%</text>';
  }).join('');
  return '<svg viewBox="0 0 '+W+' '+H+'" style="width:100%;height:auto" role="img" aria-label="Grafik total pengisian tiap hari">'+
    '<line x1="'+pad+'" y1="'+(H-34)+'" x2="'+(W-pad)+'" y2="'+(H-34)+'" stroke="currentColor" opacity=".25"/>'+bars+
    '<polyline points="'+pts.join(' ')+'" fill="none" stroke="#2563eb" stroke-width="2.5"/>'+dots+'</svg>';
}
function slahdRender(){
  var d=SLAHD.data, b=$('#slahdBody'); if(!d||!b) return;
  var tools='<div class="tools" style="display:flex;gap:8px;flex-wrap:wrap;align-items:end;margin-bottom:12px">'+
    '<label>Tanggal <input type="date" id="slahdTgl" value="'+d.tanggal+'"></label>'+
    '<label>Shift <select id="slahdShift"><option value="1"'+(d.shift===1?' selected':'')+'>Shift 1</option>'+
    '<option value="2"'+(d.shift===2?' selected':'')+'>Shift 2</option></select></label>'+
    '<button type="button" class="btn ghost" id="slahdRefresh">Refresh</button>'+
    '<span class="sp"></span><button type="button" class="btn" id="slahdSalin">Salin Laporan Grup</button></div>';
  var lt=d.lokasiTerakhir, adaBaru=lt&&(lt.tanggal>d.tanggal||(lt.tanggal===d.tanggal&&lt.shift>d.shift))&&
    (!d.lokasi||lt.tanggal>d.lokasi.tanggal||(lt.tanggal===d.lokasi.tanggal&&lt.shift>d.lokasi.shift));
  var baruHtml=adaBaru?'<div class="note" style="margin-bottom:12px">Upload lokasi terakhir ada di '+fdate(lt.tanggal)+' Shift '+lt.shift+
    ' ('+n0(lt.unit)+' unit), sesudah tanggal yang sedang dibuka. '+
    '<button type="button" class="btn ghost" id="slahdLihatBaru">Lihat upload terakhir</button></div>':'';
  if(!d.total){
    b.innerHTML=tools+baruHtml+'<div class="card"><div class="empty">'+
      (adaBaru?'Untuk '+fdate(d.tanggal)+' Shift '+d.shift+' belum ada lokasi. Upload terakhirnya di tanggal di atas.':
      'Lokasi HD belum diupload. Upload di menu <b>Upload Data</b>, card <b>UPLOAD SLA HD</b> '+
      '(6 sheet lokasi, isi TANGGAL, SHIFT, UNIT; lokasi baru = sheet baru), lalu dashboard ini terisi otomatis dari input teman-teman.')+
      '</div></div>';
    slahdBind(); return;
  }
  var clusterBars=d.clusters.map(function(c){
    var warna=c.persen>=45?'#16a34a':c.persen>=33?'#f97316':'#dc2626';
    return '<div style="margin-bottom:12px"><div style="display:flex;justify-content:space-between;gap:8px"><b>'+esc(c.nama)+'</b>'+
      '<span class="mu">'+c.sudah+'/'+c.total+' · <b>'+c.persen+'%</b></span></div>'+
      '<div style="height:10px;border-radius:99px;background:rgba(100,116,139,.25);overflow:hidden;margin-top:4px">'+
      '<div style="height:100%;width:'+c.persen+'%;background:'+warna+';border-radius:99px"></div></div></div>';
  }).join('');
  var kritisRows=d.kritis.map(function(k){
    var cls=k.status==='KRITIS'?'bad':k.status==='WASPADA'?'warn':'mute';
    return '<tr><td><b>'+esc(k.unit)+'</b></td><td>'+esc(k.cluster)+'</td>'+
      '<td>'+(k.terakhirIsi?fdate(k.terakhirIsi.tanggal)+' · Shift '+esc(k.terakhirIsi.shift):'-')+'</td>'+
      '<td>'+(k.literPerHm==null?'-':String(k.literPerHm).replace('.',','))+'</td>'+
      '<td>'+(k.sisa==null?'-':n0(k.sisa)+' L · '+k.sisaPersen+'%')+'</td>'+
      '<td>'+(k.estimasiMatiHm==null?'-':n0(k.estimasiMatiHm)+' HM')+'</td>'+
      '<td><span class="bq '+cls+'">'+k.status+'</span></td></tr>';
  }).join('');
  var laporan=d.clusters.map(function(c){
    return '<div class="card" style="padding:0;overflow:hidden">'+
      '<div style="background:'+(SLAHD_WARNA[c.nama]||'#e2e8f0')+';color:#0f172a;padding:10px 14px;display:flex;justify-content:space-between;align-items:center">'+
      '<b style="letter-spacing:.04em">'+esc(c.nama.toUpperCase())+'</b><span class="bq ok">'+c.belum+' unit</span></div>'+
      '<div style="padding:12px;display:flex;flex-wrap:wrap;gap:6px">'+
      (c.belumUnits.length?c.belumUnits.map(function(u){
        return '<span style="border:1px solid rgba(100,116,139,.35);border-radius:8px;padding:4px 8px;font-size:12px;font-weight:600">'+esc(u)+'</span>';
      }).join(''):'<span class="mu">Semua sudah terisi</span>')+'</div></div>';
  }).join('');
  b.innerHTML=tools+baruHtml+
    (d.lokasi&&(d.lokasi.tanggal!==d.tanggal||d.lokasi.shift!==d.shift)
      ? '<div class="note" style="margin-bottom:12px">Lokasi memakai upload terakhir '+fdate(d.lokasi.tanggal)+' Shift '+d.lokasi.shift+' ('+n0(d.lokasi.unit)+' unit).</div>':'')+
    '<div class="kpis k4">'+
    kpiU('Unit Tidak Isi',d.persenTidakIsi+'%','',n0(d.belum)+' dari '+n0(d.total)+' unit',d.persenTidakIsi>50?'bad':'warn')+
    kpiU('Sudah Terisi',d.persenTerisi+'%','',n0(d.sudah)+' unit','ok')+
    kpiU('Total Unit',n0(d.total),'','semua cluster')+
    kpiU('Unit Kritis',n0(d.unitKritis),'','estimasi mati terdekat',d.unitKritis?'bad':'ok')+'</div>'+
    '<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(320px,1fr));gap:14px;margin-bottom:14px">'+
    '<div class="card tc">'+tcHead('Grafik Total Pengisian Tiap Hari','unit terisi per hari · garis = ketercapaian (%)','')+slahdChart(d.grafik)+'</div>'+
    '<div class="card tc">'+tcHead('Achievement per Cluster','Shift '+d.shift+' · sudah terisi / total unit','')+
    '<div style="padding:4px 2px">'+clusterBars+'</div></div></div>'+
    '<div class="card tc">'+tcHead('Unit Kritis — Estimasi Mati Terdekat','estimasi dari kapasitas tangki 1.130 liter dan pemakaian liter per HM','')+
    '<div class="tbl-wrap"><table class="dense"><thead><tr><th>Unit</th><th>Cluster</th><th>Terakhir Isi</th><th>Liter / HM</th><th>Sisa Est.</th><th>Estimasi Mati</th><th>Status</th></tr></thead><tbody>'+
    (kritisRows||'<tr><td class="empty" colspan="7">Semua unit sudah terisi shift ini</td></tr>')+'</tbody></table></div></div>'+
    '<div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;margin:18px 0 10px">'+
    '<div><h3 style="margin:0">Laporan HD / H5 / SRT Belum Terisi per Cluster</h3>'+
    '<small class="mu">Shift '+d.shift+' · acuan pengisian shift berikutnya · siap kirim grup</small></div>'+
    '<span class="bq" style="background:#17365d;color:#fff;padding:8px 14px">TOTAL BELUM '+n0(d.belum)+' UNIT</span></div>'+
    '<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(300px,1fr));gap:14px">'+laporan+'</div>'+
    '<div class="note" style="margin-top:14px">Catatan: unit di atas belum terinput refueling pada Shift '+d.shift+'. Mohon menjadi acuan pengisian shift berikutnya. Terima kasih.</div>';
  slahdBind();
}
function slahdBind(){
  var t=$('#slahdTgl'), s=$('#slahdShift'), r=$('#slahdRefresh'), c=$('#slahdSalin');
  if(t) t.onchange=function(){ SLAHD.manual=true; SLAHD.tanggal=this.value; slahdLoad(); };
  if(s) s.onchange=function(){ SLAHD.manual=true; SLAHD.shift=Number(this.value); slahdLoad(); };
  var lb=$('#slahdLihatBaru');
  if(lb) lb.onclick=function(){ var lt=SLAHD.data&&SLAHD.data.lokasiTerakhir; if(!lt) return;
    SLAHD.manual=true; SLAHD.tanggal=lt.tanggal; SLAHD.shift=lt.shift; slahdLoad(); };
  if(r) r.onclick=function(){ slahdLoad(); };
  if(c) c.onclick=function(){
    var d=SLAHD.data; if(!d) return;
    var lines=['LAPORAN SLA PENGISIAN HD','HD/H5/SRT yang Belum di Refueling',
      fdate(d.tanggal)+' · Shift '+d.shift,
      'Total belum terisi '+d.belum+' dari '+d.total+' unit ('+d.persenTidakIsi+'%)',''];
    d.clusters.forEach(function(x){
      lines.push(x.nama.toUpperCase()+' ('+x.belum+' unit)');
      lines.push(x.belumUnits.length?x.belumUnits.join(', '):'Semua sudah terisi');
      lines.push('');
    });
    lines.push('Catatan: unit di atas belum terinput refueling pada Shift '+d.shift+'.');
    lines.push('Mohon menjadi acuan pengisian shift berikutnya. Terima kasih.');
    var txt=lines.join('\n');
    if(navigator.clipboard&&navigator.clipboard.writeText)
      navigator.clipboard.writeText(txt).then(function(){ toast('Laporan grup tersalin'); }).catch(function(){ fail(new Error('Gagal menyalin laporan')); });
    else fail(new Error('Browser tidak mendukung salin otomatis'));
  };
}
