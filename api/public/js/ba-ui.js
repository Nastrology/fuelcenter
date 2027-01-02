/* Tampilan menu Berita Acara (beranda, halaman jenis, layar buat/revisi BA).
   Berkas tambahan: hanya mengganti tampilan. Data, nomor, isi cetak, dan penyimpanan
   tetap memakai fungsi lama (bcDocKat, srDoc, bauText, bauHtml, bcHtmlAll, apiBaDocSave, apiBaNomor).
   Untuk kembali ke tampilan lama: hapus baris css/ba-ui.css dan js/ba-ui.js di index.html. */
(function(){
'use strict';
if(window.__bxBA||typeof goPage!=='function'||typeof pgTrack!=='function') return;
window.__bxBA=1;

/* ---------- alat kecil ---------- */
const G='Berita Acara', HUB='ba-hub';
const one=(s,r)=>(r||document).querySelector(s), all=(s,r)=>[...(r||document).querySelectorAll(s)];
const P={back:'M15 18l-6-6 6-6',prev:'M15 18l-6-6 6-6',next:'M9 18l6-6-6-6',down:'M6 9l6 6 6-6',cal:'M4 6h16v14H4zM4 10h16M8 3v4M16 3v4',ex:'M12 3v12M7 10l5 5 5-5M5 21h14',doc:'M6 3h8l4 4v14H6zM14 3v4h4M9 12h6M9 16h6',ok:'M5 12.5l4.5 4.5L19 7.5',warn:'M12 4l9 16H3zM12 10v4M12 17v.01',x:'M6 6l12 12M18 6L6 18',pr:'M7 9V3h10v6M7 17H4V9h16v8h-3M7 14h10v7H7z',ed:'M4 20h4L19 9l-4-4L4 16z',q:'M11 4a7 7 0 100 14 7 7 0 000-14zM16 16l4.5 4.5',dot:'M12 5v.01M12 12v.01M12 19v.01',cl:'M12 3a9 9 0 100 18 9 9 0 000-18zM12 7v5l3 2',sort:'M8 9l4-4 4 4M8 15l4 4 4-4',asc:'M12 20V5M7 10l5-5 5 5',desc:'M12 4v15M7 14l5 5 5-5',plus:'M12 5v14M5 12h14',box:'M4 8l8-4 8 4v8l-8 4-8-4zM4 8l8 4 8-4M12 12v8',min:'M6 12h12',up:'M12 16V4M7 9l5-5 5 5M5 20h14'};
const I=k=>`<svg class="bx-i" viewBox="0 0 24 24" aria-hidden="true"><path d="${P[k]}"/></svg>`;
const BL=['Januari','Februari','Maret','April','Mei','Juni','Juli','Agustus','September','Oktober','November','Desember'];
const num=v=>n0(Math.round(Number(v)||0)).replace('-','−');
const pct=v=>(v*100).toLocaleString('id-ID',{minimumFractionDigits:2,maximumFractionDigits:2}).replace('-','−')+'%';
const mLast=m=>new Date(Date.UTC(+m.slice(0,4),+m.slice(5,7),0)).getUTCDate();
const mRng=m=>[m+'-01',m+'-'+p2(mLast(m))];
const mAdd=(m,n)=>{const d=new Date(Date.UTC(+m.slice(0,4),+m.slice(5,7)-1+n,1));return d.toISOString().slice(0,7)};
const mLbl=m=>BL[+m.slice(5,7)-1]+' '+m.slice(0,4);
const dLbl=(k,y)=>k?(+k.slice(8,10))+' '+BL[+k.slice(5,7)-1].slice(0,3)+(y===0?'':' '+k.slice(0,4)):'-';
const isMonth=(a,b)=>!!a&&a.slice(0,7)===b.slice(0,7)&&a.slice(8)==='01'&&+b.slice(8,10)===mLast(a.slice(0,7));
const rLbl=(a,b)=>a===b?dLbl(a):a.slice(0,7)===b.slice(0,7)?(+a.slice(8,10))+'–'+dLbl(b):a.slice(0,4)===b.slice(0,4)?dLbl(a,0)+' – '+dLbl(b):dLbl(a)+' – '+dLbl(b);
const pLbl=(a,b)=>isMonth(a,b)?mLbl(a.slice(0,7)):rLbl(a,b);
const atLbl=s=>{s=String(s||'');return /^\d{4}-\d\d-\d\d/.test(s)?dLbl(s.slice(0,10))+(s.length>15?', '+s.slice(11,16).replace(':','.'):''):s};
const btnOf=p=>one('#tabs button[data-p="'+p+'"]');
const keyOf=p=>{const b=btnOf(p);return b?b.textContent.trim():''};
const isBA=p=>{const b=btnOf(p),t=b&&b.closest('.tg');return !!t&&t.dataset.l===G};
const pagesBA=()=>all('#tabs .tg[data-l="'+G+'"] .tg-pages button[data-p]').filter(b=>!b.classList.contains('hidden')&&modeOk(b.dataset.p)).map(b=>b.dataset.p);
const canMake=()=>{const u=S.user||{},r=[u.role];try{r.push(roleAsli())}catch(e){}return S.mode==='GENERAL'&&r.some(x=>['ADMIN','SCM','GL'].includes(String(x||'').toUpperCase()))};
const errMsg=e=>String(e&&e.message||e||'Gagal').replace(/^Error:\s*/,'');
const expired=e=>/SESSION_EXPIRED/.test(errMsg(e));

/* ---------- jenis BA ---------- */
const TY=[
 {p:'tp-backcharge',n:'Backcharge BIB',d:'Fuel unit ASI, BIB, dan ENVIRO',g:0},
 {p:'tp-9',n:'Unit Backcharger',d:'Pemakaian per unit A2B dan A2S',g:0},
 {p:'tp-29',n:'Monitoring Sarana',d:'Pemakaian sarana per vendor dan departemen',g:0},
 {p:'tp-8',n:'Monthly Stock Opname',d:'Stok fisik tangki dibanding SAP',g:1},
 {p:'tp-11',n:'Rencana & Realisasi',d:'Rencana, penerimaan, dan pemakaian solar',g:1},
 {p:'tp-1',n:'Presisi Unit',d:'SS6 dibanding SAP per hari',g:2},
 {p:'tp-4',n:'Presisi Flowmeter',d:'Flowmeter fuel truck dibanding SS6 dan SAP',g:2},
 {p:'tp-bast',n:'BAST PO Kapal',d:'Serah terima solar dari kapal',g:3},
 {p:'tp-rekapan',n:'Form Refueling',d:'Formulir pengisian per fuel truck',g:3},
 {p:'tp-22',n:'Stock Akhir ENG',g:5,off:1},{p:'tp-24',n:'Evidence Opname',g:5,off:1},{p:'tp-32',n:'Report AMM',g:5,off:1}];
const GR=['Pemakaian fuel unit','Stok dan rencana','Pemeriksaan presisi','Kapal dan formulir','Lainnya','Belum tersedia di FuelCenter'];
const types=()=>pagesBA().map(p=>TY.find(t=>t.p===p)||{p,n:keyOf(p),d:'',g:4}).sort((a,b)=>{const i=x=>{const k=TY.findIndex(t=>t.p===x.p);return k<0?99:k};return a.g-b.g||i(a)-i(b)});
const nameOf=p=>(TY.find(t=>t.p===p)||{n:keyOf(p)}).n;

const U={hub:'',todo:false,hubR:null,hubN:0,tab:'isi',sort:null,sub:'',per:null,D:{},exp:null,bcN:0,srN:0,err:''};

/* ---------- potongan tampilan ---------- */
const empty=(ic,t,d,b)=>`<div class="bx-empty"><div class="bx-f">${I(ic)}</div><b>${t}</b>${d?`<p>${d}</p>`:''}${b||''}</div>`;
const skel=()=>`<div aria-busy="true"><span class="bx-sr" role="status">Memuat data</span><div class="bx-sks">${[92,78,88,70,84,76].map(w=>`<i class="bx-sk" style="width:${w}%"></i>`).join('')}</div></div>`;
const errBox=(m,a)=>empty('warn','Data belum bisa dimuat',esc(m),`<button type="button" class="bx-btn" data-bx="${a}">Coba lagi</button>`);
const facts=a=>`<div class="bx-facts">${a.map(([k,v,c])=>`<div><span>${k}</span><b class="bx-num ${c||''}">${v}</b></div>`).join('')}</div>`;
const strip=o=>`<div class="bx-doc ${o.c||''}"><div class="bx-f">${I(o.i||'doc')}</div><div class="bx-x"><b class="${o.mono?'bx-mono':''}">${o.t}</b><p>${o.d}</p></div><div class="bx-b bx-acts">${o.b||''}</div></div>`;
const tabs=l=>`<div class="bx-tabs" role="tablist">${l.map(([v,t,n])=>`<button type="button" role="tab" data-bx="tab" data-v="${v}" data-f="tab${v}" aria-selected="${U.tab===v}">${t}${n==null?'':` <span class="bx-mu bx-num">${n}</span>`}</button>`).join('')}</div>`;
function perUI(c){ // c = {a,b,month:true bila hanya per bulan,set(a,b)}
 U.per=c; const m=c.b.slice(0,7), now=fuMonth();
 return `<div class="bx-per"><button type="button" data-bx="per" data-d="-1" aria-label="Bulan sebelumnya">${I('prev')}</button><button type="button" class="bx-pl bx-num" data-bx="perpop" aria-haspopup="dialog">${I('cal')}${pLbl(c.a,c.b)}</button><button type="button" data-bx="per" data-d="1" aria-label="Bulan berikutnya" ${m>=now?'disabled':''}>${I('next')}</button></div>`}
const expUI=()=>`<button type="button" class="bx-btn" data-bx="exp" aria-haspopup="menu">${I('ex')}Ekspor</button>`;
function head(p,tools){return `<div class="bx-ph"><div class="bx-t">${backUI()}<h1>${swUI(p)}</h1></div><div class="bx-acts">${typeof baWordingBtn==='function'?baWordingBtn():''}${tools}</div></div>`}
const hubOn=()=>pagesBA().length>1;
const backUI=()=>hubOn()?`<button type="button" class="bx-back" data-bx="hub">${I('back')}${G}</button>`:'';
const swUI=p=>hubOn()?`<button type="button" class="bx-sw" data-bx="switch" aria-haspopup="dialog" aria-label="${esc(nameOf(p))}, ganti jenis BA">${esc(nameOf(p))}${I('down')}</button>`:esc(nameOf(p));
function srt(rows){ if(!U.sort) return rows; const{k,d}=U.sort;const key=v=>v==null?-Infinity:v;
 return [...rows].sort((a,b)=>{const x=key(a[k]),y=key(b[k]);if(typeof x==='string'&&typeof y==='string')return x.localeCompare(y,'id',{numeric:true})*d;return (x<y?-1:x>y?1:0)*d})}
function tbl(cols,rows,o){ const L=srt(rows);
 return `<div class="bx-tw ${o.list?'bx-hasl':''}" tabindex="0" role="region" aria-label="${o.label}"><table class="bx-t" data-tflt-skip data-noxp><thead><tr>${cols.map(c=>{const on=U.sort&&U.sort.k===c.k;return `<th class="${c.r?'bx-r':''}" ${on?`aria-sort="${U.sort.d>0?'ascending':'descending'}"`:''}>${c.s===0?c.t:`<button type="button" data-bx="sort" data-k="${c.k}" data-f="s${c.k}" class="${on?'bx-on':''}">${c.t}${I(on?(U.sort.d>0?'asc':'desc'):'sort')}</button>`}</th>`}).join('')}</tr></thead><tbody>${L.map(r=>`<tr>${cols.map(c=>`<td class="${c.r?'bx-r':''} ${c.c||''}">${c.f?c.f(r):esc(r[c.k])}</td>`).join('')}</tr>`).join('')}</tbody>${o.foot?`<tfoot><tr>${o.foot}</tr></tfoot>`:''}</table></div>${o.list?`<div class="bx-lst">${L.map(o.list).join('')}${o.lfoot||''}</div>`:''}`}
/* gambar ulang halaman tanpa kehilangan fokus dan posisi ketik */
function put(el,html){ if(!el) return; const a=document.activeElement,inside=a&&el.contains(a),f=inside&&a.dataset?a.dataset.f:'',s=inside&&a.type==='search'?a.selectionStart:null; el.innerHTML=html;
 if(f){const e=one('[data-f="'+CSS.escape(f)+'"]',el); if(e){e.focus({preventScroll:true}); if(s!=null&&e.setSelectionRange) e.setSelectionRange(s,s);} } }

/* ---------- dokumen tersimpan ---------- */
const docs=()=>runC('apiBaDocs',S.token,'*').then(L=>{L=L||[];L.forEach(d=>{U.D[d.id]=d});return L});
const same=(d,a,b)=>d.from===a&&d.to===b, touch=(d,a,b)=>d.from<=b&&d.to>=a, full=(d,a,b)=>d.from<=a&&d.to>=b;
const verLbl=d=>d.rev?'Revisi '+d.rev:'Versi asli';
function docBtns(d,sm){return `<button type="button" class="bx-btn ${sm?'bx-sm':''}" data-bx="print" data-id="${esc(d.id)}">${I('pr')}Cetak</button>${canMake()?`<button type="button" class="bx-btn ${sm?'bx-sm':''}" data-bx="rev" data-id="${esc(d.id)}">${I('ed')}Revisi</button>`:''}`}
function docStrip(o){ // {d,name,a,b,need,make,wait}
 if(o.d) return strip({c:'bx-ok',i:'ok',mono:1,t:esc(o.d.nomor),d:`${o.x?esc(o.x)+'. ':''}Dibuat ${esc(o.d.createdBy)}, ${atLbl(o.d.createdAt)}. ${verLbl(o.d)}.`,b:docBtns(o.d)+(canMake()&&o.ready?`<button type="button" class="bx-btn bx-ic" data-bx="more" aria-label="Pilihan lain" aria-haspopup="menu">${I('dot')}</button>`:'')});
 const t=`BA ${esc(o.name)} ${pLbl(o.a,o.b)} belum dibuat`;
 if(!canMake()) return strip({t,d:'BA dibuat oleh Admin, SCM, atau GL dalam mode General.'});
 return strip({t,d:o.need,b:`<button type="button" class="bx-btn bx-pri" data-bx="make" ${o.ready?'':'disabled'}>Buat BA</button>`})}
const docWhat=d=>{const k=String(d.key||'');if(/^MONTHLY BACKCHARGE BIB · /.test(k))return k.split(' · ').slice(1).join(', ').replace('SEMUA KATEGORI','Semua kategori');
 if(d.mode==='SARANA'||d.mode==='REKONSIL')return d.owner||'semua vendor';return nameByKey(k)};
const nameByKey=k=>/STOCK AKHIR FUEL BIB/.test(k)?'Stock Opname':/RENCANA FUEL/.test(k)?'Rencana & Realisasi':/FLOWMETER/.test(k)?'Presisi Flowmeter':k;
function riwayat(L){
 if(!L) return skel();
 if(!L.length) return empty('doc','Belum ada BA tersimpan','BA yang disimpan muncul di sini, lengkap dengan nomor dan revisinya.');
 const last=d=>(d.edits||[])[(d.edits||[]).length-1], rows=L.map(d=>({no:d.nomor,x:docWhat(d),pt:d.from,by:d.createdAt,rev:d.rev||0,d}));
 const ver=r=>{const e=last(r.d);return `${r.rev?'Revisi '+r.rev:'Asli'}${e?`<small class="bx-sub">${esc(e.alasan)}<br>${esc(e.pengganti)}, ${atLbl(e.at)}. GL ${esc(e.gl)}</small>`:''}`};
 return tbl([{k:'no',t:'Nomor',c:'bx-mono bx-key'},{k:'x',t:'Isi',c:'bx-w'},{k:'pt',t:'Periode',f:r=>pLbl(r.d.from,r.d.to)},{k:'by',t:'Dibuat oleh',f:r=>`${esc(r.d.createdBy)}<small class="bx-sub">${atLbl(r.d.createdAt)}</small>`},{k:'rev',t:'Versi',c:'bx-w',f:ver},{k:'z',t:'<span class="bx-sr">Aksi</span>',s:0,r:1,f:r=>docBtns(r.d,1)}],rows,
  {label:'Riwayat BA',list:r=>`<div><b class="bx-mono">${esc(r.no)}</b><small class="bx-r">${r.rev?'Revisi '+r.rev:'Asli'}</small><small class="bx-full">${esc(r.x)}, ${pLbl(r.d.from,r.d.to)}<br>${esc(r.d.createdBy)}, ${atLbl(r.d.createdAt)}${last(r.d)?'<br>Alasan revisi: '+esc(last(r.d).alasan):''}</small><span class="bx-a">${docBtns(r.d,1)}</span></div>`})}

/* ---------- beranda Berita Acara ---------- */
function openHub(){
 if(!S.token) return; const g=one('#tabs .tg[data-l="'+G+'"]'),ng=g&&g.closest('.ng'),again=S.page===HUB;
 all('#tabs button[data-p]').forEach(x=>x.classList.remove('on')); all('#tabs .tg').forEach(x=>x.classList.toggle('cur',x===g)); all('#tabs .ng').forEach(x=>x.classList.toggle('cur',x===ng));
 if(ng&&ng.classList.contains('closed')){ng.classList.remove('closed');const h=one('.ng-h',ng);if(h)h.setAttribute('aria-expanded','true')}
 S.module='tp'; all('.m-presisi').forEach(x=>x.classList.remove('hidden'));
 one('#crumb').innerHTML=(ng&&ng.dataset.l!==G?esc(ng.dataset.l)+' › ':'')+'<b>'+G+'</b>';
 one('#app').classList.remove('sb-on'); S.page=HUB; closePop(); window.scrollTo(0,0); ptabsRender(); one('#page').onclick=null;
 if(again){rcClear();U.hubR=null} hub()}
function hub(){
 if(!U.hub) U.hub=srBulanDef(); const n=++U.hubN,ts=types(); hubDraw();
 const safe=p=>p.then(v=>({v}),e=>({e})), has=p=>ts.some(t=>t.p===p);
 Promise.all([safe(docs()),has('tp-bast')?safe(runC('apiBast',S.token)):{},has('tp-rekapan')?safe(runC('apiRekapanForms',S.token)):{}]).then(r=>{
  if(n!==U.hubN||S.page!==HUB) return;
  if(r.every(x=>!('v' in x))&&r[0].e){ if(expired(r[0].e)){fail(r[0].e);return} }
  U.hubR={docs:r[0],bast:r[1],form:r[2]}; hubDraw()})}
function stat(t){ // [kelas, ikon, teks, keterangan, belum selesai]
 const R=U.hubR,[a,b]=mRng(U.hub),no=(x,y,z)=>['bx-no','min',x,y||'',z!==0],w=(x,y)=>['bx-warn','cl',x,y||'',true],ok=(x,y)=>['bx-ok','ok',x,y||'',false],bad=()=>['bx-bad','warn','Status gagal dimuat','Buka untuk melihat isinya',false];
 if(t.p==='tp-1') return no('Cetak langsung','Tidak masuk riwayat',0);
 if(t.p==='tp-bast'){const r=R.bast;if(r.e)return bad();const n=(r.v||[]).filter(x=>!x.feedback).length;return n?w(num(n)+' menunggu TTD','File bertanda tangan belum diunggah'):ok('Semua sudah TTD',num((r.v||[]).length)+' BAST')}
 if(t.p==='tp-rekapan'){const r=R.form;if(r.e)return bad();const n=(r.v||[]).filter(f=>!(typeof isTrfRekF==='function'&&isTrfRekF(f))&&String(f.status_tampil||f.status||'').toUpperCase()==='MENUNGGU CHECK').length;return n?w(num(n)+' menunggu check','Periksa lalu tanda tangani'):ok('Tidak ada yang menunggu check')}
 if(t.g===4) return no('Buka untuk melihat isinya','',0);
 if(R.docs.e) return bad();
 const L=(R.docs.v||[]).filter(d=>touch(d,a,b));
 if(t.p==='tp-backcharge'){const P=L.filter(d=>full(d,a,b)),all3=P.some(d=>d.key===bcKeyAll()),d=BC_KAT.filter(k=>all3||P.some(x=>x.key===bcKeyKat(k)||String(x.key).indexOf(bcKeyKat(k)+' · ')===0)),s=BC_KAT.filter(k=>!d.includes(k));
  return !s.length?ok('Lengkap',BC_KAT.join(', ')):d.length?w(d.length+' dari '+BC_KAT.length+' dibuat',s.join(', ')+' belum'):no('Belum dibuat',BC_KAT.join(', '))}
 const key=t.p==='tp-stock-opname'?'BERITA ACARA STOCK OPNAME':t.p==='tp-8'?'MONTHLY STOCK AKHIR FUEL BIB · '+U.hub:t.p==='tp-11'?'MONTHLY RENCANA FUEL · '+U.hub:t.p==='tp-4'?'PRESISI FLOWMETER':keyOf(t.p),q=L.filter(d=>d.key===key),m=t.p==='tp-8'||t.p==='tp-11'?q:q.filter(d=>full(d,a,b));
 if(!m.length&&q.length) return w('BA sebulan penuh belum dibuat',num(q.length)+' BA untuk sebagian tanggal');
 return m.length?ok('Sudah dibuat',`<span class="bx-mono">${esc(m[0].nomor)}</span>${m.length>1?` dan ${m.length-1} lainnya`:''}`):no('Belum dibuat')}
function hubDraw(){
 const el=one('#page'),ts=types(),R=U.hubR,live=ts.filter(t=>!t.off),st=R?new Map(live.map(t=>[t.p,stat(t)])):null,left=st?live.filter(t=>st.get(t.p)[4]):[];
 const a=mRng(U.hub);
 const row=t=>{ if(t.off) return `<div class="bx-row bx-off"><span><b>${esc(t.n)}</b></span><span class="bx-st"></span><span></span></div>`;
  const s=st&&st.get(t.p),mk=s&&canMake()&&s[4]&&!['tp-bast','tp-rekapan'].includes(t.p);
  return `<button type="button" class="bx-row" data-bx="open" data-p="${t.p}" data-f="r${t.p}"><span><b>${esc(t.n)}</b><span class="bx-d">${esc(t.d||'')}</span></span><span class="bx-st ${s?s[0]:''}">${s?`${I(s[1])}<span>${s[2]}${s[3]?`<small>${s[3]}</small>`:''}</span>`:'<i class="bx-sk" style="width:130px"></i>'}</span><span class="bx-go ${mk?'bx-mk':''}">${mk?'Buat BA':'Buka'}${I('next')}</span></button>`};
 const body=GR.map((g,i)=>{const l=ts.filter(t=>t.g===i&&(!U.todo||(!t.off&&left.includes(t))));return l.length?`<section class="bx-grp"><h2>${g}</h2><div class="bx-panel">${l.map(row).join('')}</div></section>`:''}).join('');
 put(el,`<div class="bx"><div class="bx-ph"><div class="bx-t"><h1>${G}</h1><p>Pilih dokumen yang mau dibuat, dicetak, atau direvisi.</p></div><div class="bx-acts">${typeof baWordingBtn==='function'?baWordingBtn('stock-opname'):''}${perUI({a:a[0],b:a[1],month:true,set:x=>{U.hub=x.slice(0,7);hubDraw()}})}</div></div>
 <div class="bx-sum"><button type="button" class="bx-chip" data-bx="todo" data-v="" data-f="c0" aria-pressed="${!U.todo}">Semua <small>${live.length}</small></button><button type="button" class="bx-chip" data-bx="todo" data-v="1" data-f="c1" aria-pressed="${U.todo}">Belum selesai <small>${st?left.length:'…'}</small></button></div>${body||`<div class="bx-panel">${empty('ok','Semua sudah selesai','Tidak ada dokumen '+mLbl(U.hub)+' yang menunggu.')}</div>`}</div>`)}
/* periode di beranda ikut dibawa saat membuka satu jenis */
function carry(p){
 const m=U.hub,r=mRng(m),cap=[r[0],r[1]>fuToday()?fuToday():r[1]]; if(!m||r[0]>fuToday()) return;
 if(p==='tp-backcharge'){ if((BC.dari||'').slice(0,7)!==m||(BC.sampai||'').slice(0,7)!==m){BC.dari=r[0];BC.sampai=r[1];BC.data=null}
  const R=U.hubR&&U.hubR.docs.v; if(R){const L=R.filter(d=>touch(d,r[0],r[1])),k=BC_KAT.find(k=>!L.some(d=>d.key===bcKeyKat(k)||d.key===bcKeyAll()));if(k)BC.kat=k} }
 else if(p==='tp-8'||p==='tp-11'){ if(SR.bulan!==m){SR.bulan=m;SR.data=null} }
 else if(p==='tp-4'){ const c=F.pfRng||[fuMonth()+'-01',fuToday()]; if(c[0].slice(0,7)!==m||c[1].slice(0,7)!==m) F.pfRng=cap }
 else if(p==='tp-9'||p==='tp-29') U.carry={p,r}}

/* ---------- Backcharge BIB ---------- */
const bcJenis=x=>x.jenisUnit&&x.jenisUnit!=='-'?x.jenisUnit:(x.tipe||'-');
const subN=s=>({SARANA:'Sarana',EXCHA:'Excha',DOZER:'Dozer','TANGKI FS':'Tangki FS',DRILLING:'Drilling',RADAR:'Radar'}[s]||s);
function newPage(p){ if(U.pg!==p){U.pg=p;U.tab='isi';U.sort=null;U.sub='';BC.q='';U.err='';U.L=null} one('#page').onclick=null }
pgBaBackcharge=function(){
 newPage(S.page); if(!BC.dari){const r=bauDefRng();BC.dari=r[0];BC.sampai=r[1]}
 const fresh=BC.data&&BC.data.dari===BC.dari&&BC.data.sampai===BC.sampai; if(!fresh){BC.data=null;U.err=''}
 bcDraw(); loadL(d=>String(d.key||'').indexOf('MONTHLY BACKCHARGE BIB · ')===0,bcDraw); if(!fresh) bcAmbil()};
bcAmbil=function(){ const n=++U.bcN,a=BC.dari,b=BC.sampai; U.err='';
 run('apiBaBackcharge',S.token,{dari:a,sampai:b}).then(R=>{ if(n!==U.bcN||S.page!=='tp-backcharge') return; BC.data=R; bcDraw() }).catch(e=>{ if(n!==U.bcN) return; if(expired(e)){fail(e);return} U.err=errMsg(e); if(S.page==='tp-backcharge') bcDraw() })};
bcGambar=function(){ bcDraw() };
function loadL(f,draw){ const p=S.page; docs().then(L=>{ if(S.page!==p) return; U.L=L.filter(f); U.Le=''; draw() }).catch(e=>{ if(S.page!==p) return; if(expired(e)){fail(e);return} U.Le=errMsg(e); draw() })}
const riwTab=()=>U.Le&&!U.L?errBox(U.Le,'reloadL'):riwayat(U.L);
const bcDone=k=>U.L&&(U.L.find(d=>d.key===bcKeyKat(k)&&same(d,BC.dari,BC.sampai))||U.L.find(d=>d.key===bcKeyAll()&&same(d,BC.dari,BC.sampai)));
function bcRowsV(){ const q=(BC.q||'').trim().toLowerCase(); return bcRows(BC.kat,U.sub).filter(x=>!q||[x.unit,x.nomor,x.picBib,x.picSpbu,x.keterangan].some(v=>String(v||'').toLowerCase().includes(q)))}
function bcDraw(){
 if(S.page!=='tp-backcharge') return; const el=one('#page'),R=BC.data,k=BC.kat;
 U.redraw=bcDraw; U.make=bcBuat;
 U.exp=()=>R?[[`Excel ${k}`,'Satu sheet per kategori unit',()=>bcExportKat(k)],['Excel '+BC_KAT.join(', '),'Semua kategori dalam satu file',()=>bcExport(bcPairs())]]:[];
 let b; const H=head(S.page,perUI({a:BC.dari,b:BC.sampai,set:(a,z)=>{BC.dari=a;BC.sampai=z;pgBaBackcharge()}})+expUI());
 if(U.err) b=errBox(U.err,'bcretry'); else if(!R) b=skel();
 else{
  const X=R.ringkas[k]||{transaksi:0,liter:0,unit:0},done=bcDone(k);
  b=`<div class="bx-cats" role="tablist" aria-label="Kategori backcharge">${BC_KAT.map(c=>{const x=R.ringkas[c]||{transaksi:0,liter:0,unit:0},d=bcDone(c);return `<button type="button" class="bx-cat" role="tab" data-bx="kat" data-k="${c}" data-f="k${c}" aria-selected="${c===k}"><b>${c}</b>${U.L?`<span class="bx-tag ${d?'bx-ok':x.transaksi?'bx-warn':''}">${I(d?'ok':x.transaksi?'cl':'min')}${d?'BA dibuat':x.transaksi?'Belum ada BA':'Tidak ada data'}</span>`:'<span></span>'}<span class="bx-l bx-num">${num(x.liter)} L</span><span class="bx-d"><span class="bx-num">${num(x.transaksi)}</span> transaksi<span class="bx-tr">, ${num(x.unit)} unit</span></span></button>`}).join('')}</div>`
   +(U.L||U.Le?docStrip({d:done,x:done&&done.key===bcKeyAll()?'Semua kategori':'',name:k,a:BC.dari,b:BC.sampai,ready:X.transaksi>0,need:X.transaksi?`${num(X.transaksi)} transaksi, ${num(X.liter)} liter siap dimasukkan.`:'Tidak ada transaksi di periode ini.'}):'<div class="bx-doc"><i class="bx-sk" style="width:260px"></i></div>')
   +tabs([['isi','Rincian transaksi'],['riw','Riwayat BA',U.L?U.L.length:null]])+(U.tab==='riw'?riwTab():bcIsi(X))}
 put(el,`<div class="bx">${H}<div class="bx-panel bx-work">${b}</div></div>`)}
function bcIsi(X){
 const k=BC.kat,sb=X.sub||{},list=bcSubs(k); if(!X.transaksi) return empty('box',`Tidak ada transaksi ${k}`,`Periode ${pLbl(BC.dari,BC.sampai)} tidak punya voucher ${k}.`);
 return `<div class="bx-tools"><button type="button" class="bx-chip" data-bx="sub" data-s="" data-f="u" aria-pressed="${!U.sub}">Semua <small>${num(X.transaksi)}</small></button>${list.map(s=>`<button type="button" class="bx-chip" data-bx="sub" data-s="${esc(s)}" data-f="u${esc(s)}" aria-pressed="${U.sub===s}">${esc(subN(s))} <small>${num((sb[s]||{}).transaksi||0)}</small></button>`).join('')}<span class="bx-sp"></span><div class="bx-q">${I('q')}<input type="search" id="bcQ" data-f="q" value="${esc(BC.q||'')}" placeholder="Cari unit, voucher, PIC" aria-label="Cari unit, voucher, PIC"></div></div><div id="bxT">${bcTbl()}</div>
 <details class="bx-src"><summary>Sumber data</summary><p>Voucher iServe station PT. PPA yang tersimpan di database. GA = BIB, Enviro = ENVIRO termasuk pompa HBSM, Project GTA = ASI termasuk auger. PO penerimaan DO tangki tidak masuk laporan backcharge.</p></details>`}
function bcTbl(){
 const src=bcRowsV(),q=(BC.q||'').trim(),rows=src.map(x=>({d:x.tanggal+' '+(x.jam||''),t:bcTgl(x.tanggal),j:x.jam||'-',u:x.unit||'-',s:x.subkategori||'-',jn:bcJenis(x),l:Number(x.liter)||0,km:Number(x.odometer)||null,v:x.nomor||'-',p:x.picBib||'-',k:x.keterangan||'-'}));
 if(!rows.length) return q?empty('q',`Tidak ada hasil untuk “${esc(q)}”`,'Periksa kode unit atau nomor vouchernya.','<button type="button" class="bx-btn" data-bx="clearq">Hapus pencarian</button>'):empty('box',`Tidak ada transaksi ${esc(subN(U.sub))}`,'Pilih kategori unit lain.');
 const tot=num(rows.reduce((a,r)=>a+r.l,0)),lb=q?'Total hasil pencarian':'Total '+esc(U.sub?subN(U.sub):BC.kat);
 return tbl([{k:'d',t:'Tanggal',c:'bx-num',f:r=>r.t},{k:'j',t:'Jam',c:'bx-num bx-mu',s:0},{k:'u',t:'Unit',c:'bx-key'},{k:'s',t:'Kategori',f:r=>esc(subN(r.s))},{k:'jn',t:'Jenis'},{k:'l',t:'Fuel (L)',r:1,f:r=>num(r.l)},{k:'km',t:'KM unit',r:1,f:r=>r.km?num(r.km):'-'},{k:'v',t:'No voucher',c:'bx-mono',s:0},{k:'p',t:'PIC BIB'},{k:'k',t:'Keterangan',s:0}],rows,
  {label:'Rincian transaksi',foot:`<td colspan="5">${lb}</td><td class="bx-r">${tot}</td><td colspan="4"></td>`,list:r=>`<div><b>${esc(r.u)}</b><span class="bx-r">${num(r.l)} L</span><small>${r.t.slice(0,5)} ${esc(r.j)}, ${esc(subN(r.s))}</small><small class="bx-r">${r.km?num(r.km)+' km':''}</small><small class="bx-full"><span class="bx-mono">${esc(r.v)}</span> · ${esc(r.p)}</small></div>`,lfoot:`<div class="bx-tot"><b>${lb}</b><span class="bx-r">${tot} L</span></div>`})}

/* ---------- Stock Opname dan Rencana ---------- */
pgBaStockRencana=function(){
 newPage(S.page); if(!SR.bulan) SR.bulan=srBulanDef(); const fresh=SR.data&&SR.data.bulan===SR.bulan; if(!fresh){SR.data=null;U.err=''}
 const pre=(S.page==='tp-8'?'MONTHLY STOCK AKHIR FUEL BIB':'MONTHLY RENCANA FUEL')+' · ';
 srDraw(); loadL(d=>String(d.key||'').indexOf(pre)===0,srDraw); if(!fresh) srAmbil()};
const srOn=()=>['tp-8','tp-11','tp-12'].includes(S.page);
srAmbil=function(){ const n=++U.srN; U.err=''; run('apiBaStockRencana',S.token,{bulan:SR.bulan}).then(R=>{ if(n!==U.srN||!srOn()) return; SR.data=R; srDraw() }).catch(e=>{ if(n!==U.srN) return; if(expired(e)){fail(e);return} U.err=errMsg(e); if(srOn()) srDraw() })};
srGambar=function(){ srDraw() };
function srDraw(){
 if(!srOn()) return; const R=SR.data,st=S.page==='tp-8',r=mRng(SR.bulan); U.redraw=srDraw; U.make=srBuat;
 U.exp=()=>R?[['Excel '+nameOf(S.page),st?'Administrasi dan fisik per tangki':'Rencana, diterima, dipakai, biaya',srExport]]:[];
 let b; if(U.err) b=errBox(U.err,'srretry'); else if(!R) b=skel();
 else{
  const d=U.L&&U.L.find(x=>x.key===srKey()),n=(R.stock||[]).length,kos=(R.stock||[]).filter(x=>x.fisik===null),ready=!st||n>0;
  b=(U.L||U.Le?docStrip({d,name:nameOf(S.page),a:r[0],b:r[1],ready,need:!st?(R.rencana===null?'Angka rencana bulan ini belum diisi.':'Rencana, penerimaan, dan pemakaian sudah terisi.'):n?`${n} tangki${kos.length?', '+kos.length+' belum punya angka sounding':''}.`:'Tidak ada stok akhir bulan ini.'}):'<div class="bx-doc"><i class="bx-sk" style="width:260px"></i></div>')
   +tabs([['isi',st?'Rincian tangki':'Ringkasan'],['riw','Riwayat BA',U.L?U.L.length:null]])+(U.tab==='riw'?riwTab():st?opIsi(R,kos):rnIsi(R))}
 put(one('#page'),`<div class="bx">${head(S.page,perUI({a:r[0],b:r[1],month:true,set:a=>{SR.bulan=a.slice(0,7);SR.data=null;pgBaStockRencana()}})+expUI())}<div class="bx-panel bx-work">${b}</div></div>`)}
function opIsi(R,kos){
 const t=R.total||{},rows=(R.stock||[]).map(x=>({k:x.kode,a:x.admin,f:x.fisik,d:x.deviasi,p:x.persen})),g=(v,f)=>v==null?'<span class="bx-mu">-</span>':`<span class="${v<0?'bx-neg':''}">${(f||num)(v)}</span>`;
 if(!rows.length) return empty('box','Tidak ada stok akhir '+mLbl(SR.bulan),'Pilih bulan lain.');
 const td=t.deviasi==null?null:t.deviasi;
 return facts([['Administrasi/SAP',num(t.admin)+' L'],['Stok fisik',t.adaFisik?num(t.fisik)+' L':'-'],['Deviasi',td==null?'-':num(td)+' L',td<0?'bx-neg':'']])
  +(kos.length?`<div class="bx-in bx-note">${I('warn')}<span>Sounding akhir bulan belum masuk untuk <b>${esc(kos.slice(0,6).map(x=>x.kode).join(', '))}</b>${kos.length>6?' dan '+(kos.length-6)+' tangki lain':''}. BA tetap bisa dibuat, kolom fisiknya kosong.</span></div><div class="bx-gap"></div>`:'')
  +tbl([{k:'k',t:'Tangki',c:'bx-key'},{k:'a',t:'Administrasi/SAP (L)',r:1,f:r=>num(r.a)},{k:'f',t:'Stok fisik (L)',r:1,f:r=>g(r.f)},{k:'d',t:'Deviasi (L)',r:1,f:r=>g(r.d)},{k:'p',t:'Deviasi (%)',r:1,f:r=>g(r.p,pct)}],rows,{label:'Stock opname per tangki',foot:`<td>Total</td><td class="bx-r">${num(t.admin)}</td><td class="bx-r">${t.adaFisik?num(t.fisik):'-'}</td><td class="bx-r">${g(td)}</td><td></td>`,
   list:r=>`<div><b>${esc(r.k)}</b><span class="bx-r">${g(r.d)}${r.d==null?'':' L'}</span><small>SAP ${num(r.a)}, fisik ${r.f==null?'belum ada':num(r.f)}</small><small class="bx-r">${g(r.p,pct)}</small></div>`,lfoot:`<div class="bx-tot"><b>Total deviasi</b><span class="bx-r">${g(td)}${td==null?'':' L'}</span></div>`})
  +`<details class="bx-src"><summary>Sumber data</summary><p>Administrasi dari ledger FuelCenter akhir bulan shift 2. Stok fisik dari sounding akhir bulan. Deviasi = stok fisik − administrasi. Fisik kosong berarti sounding belum masuk, tidak ditebak.</p></details>`}
function rnIsi(R){
 const L=[['Rencana',R.rencana],['Diterima',R.diterima],['Dipakai',R.dipakai]],mx=Math.max(1,...L.map(x=>Number(x[1])||0));
 return facts([['Dipakai dibanding rencana',R.rencana?pct(R.dipakai/R.rencana):'-'],['Biaya pemakaian',srRp(R.biaya)],['Supplier',esc(R.supplier||'-')]])+`<div class="bx-bars">${L.map(r=>`<div class="bx-bar"><span>${r[0]}</span><span class="bx-tk"><i style="width:${Math.max(0,(Number(r[1])||0)/mx*100)}%"></i></span><b class="bx-num">${r[1]===null?'Belum diisi':num(r[1])+' L'}</b></div>`).join('')}</div>
 <details class="bx-src"><summary>Sumber data</summary><p>Diterima = GR SAP maintank FS11–FS15, movement 101 dan 102 net (${num(R.grTrx)} baris). Dipakai dan biaya dari data SAP posting date bulan ini, kolom Amount in LC (${num(R.sapTrx)} baris).</p></details>`}

/* ---------- Unit Backcharger dan Monitoring Sarana: logika lama, susunan baru ---------- */
const oUnit=pgBaUnit;
pgBaUnit=function(){
 newPage(S.page); const key=bauKey(),p=S.page,c=U.carry; U.carry=null;
 if(c&&c.p===p&&F.bau&&F.bau[key]){const g=F.bau[key].rng;if(g[0].slice(0,7)!==c.r[0].slice(0,7)||g[1].slice(0,7)!==c.r[0].slice(0,7))F.bau[key].rng=c.r}
 let d0=null; if(c&&c.p===p&&!(F.bau&&F.bau[key])){d0=bauDefRng;bauDefRng=()=>c.r.slice()}
 try{oUnit()}finally{if(d0)bauDefRng=d0}
 const st=F.bau[key],pg=one('#page'),auto=st.mode==='SARANA',T=s=>one(s,pg),sum=T('#bauSummary');
 const stash=document.createElement('div');stash.hidden=true;stash.className='bx-stash';while(pg.firstChild)stash.append(pg.firstChild);
 const r=document.createElement('div');r.className='bx';
 if(U.tab==='isi'&&!sum) U.tab='rin';
 r.innerHTML=head(p,perUI({a:st.rng[0],b:st.rng[1],range:true,set:(a,b)=>{st.rng=[a,b];pgBaUnit()}})+expUI())
  +`<div class="bx-panel bx-work"><div id="bxStrip"></div><div class="bx-pick bx-pick-auto${auto?'':' bx-nodept'}"><div class="bx-ln"><span>Vendor</span><div data-s="v"></div></div>${auto?'<div class="bx-ln" data-ln="d"><span>Departemen PPA</span><div data-s="d"></div></div>':''}<div class="bx-ln"><span>Unit</span><div data-s="u"></div></div><div class="bx-ln bx-ln-kpi"><div data-s="k"></div></div></div><div id="bxTabs"></div>${sum?'<div data-pane="isi"></div>':''}<div data-pane="rin"></div><div data-pane="riw"></div></div>`;
 pg.append(r,stash); const sl=s=>one('[data-s="'+s+'"]',r),mv=(to,s)=>{const e=T(s);if(to&&e)to.append(e);return e};
 mv(sl('v'),'#bauVendors'); mv(sl('d'),'#bauDepts'); const u=sl('u');
 const dLn=one('[data-ln="d"]',r),dField=T('#bauDeptField'),pick=one('.bx-pick',r);
 const syncDept=()=>{const off=!auto||!!(dField&&dField.classList.contains('bau-hide'));if(dLn)dLn.hidden=off;if(pick)pick.classList.toggle('bx-nodept',off)};
 syncDept(); if(U.deptObs)U.deptObs.disconnect();
 if(dField&&window.MutationObserver){U.deptObs=new MutationObserver(syncDept);U.deptObs.observe(dField,{attributes:true,attributeFilter:['class']})}
 mv(u,'#bauUnits');
 const kBox=sl('k'); if(kBox){const act=T('#bauActive'),kpi=T('#bauKpis');if(act)kBox.append(act);if(kpi)kBox.append(kpi)}
 const perCard=()=>{const kpi=one('#bauKpis',r);if(!kpi)return;all('.bau-kpi',kpi).forEach(c=>{const s=one('small',c);if(!s||s.textContent.trim()!=='Periode'||c.dataset.bxPer)return;c.dataset.bxPer='1';c.classList.add('bx-percard');const b=one('b',c);if(!b||!U.per)return;const lbl=mLbl(U.per.a.slice(0,7)),now=U.per.b.slice(0,7)>=fuMonth();b.outerHTML='<div class="bx-percard-cal"><button type="button" class="bx-percard-nav" data-pernav="-1" aria-label="Bulan sebelumnya">'+I('prev')+'</button><button type="button" class="bx-percard-main" data-bx="perpop" aria-haspopup="dialog" title="Ganti periode: '+esc(pLbl(U.per.a,U.per.b))+'">'+I('cal')+'<span>'+esc(lbl)+'</span></button><button type="button" class="bx-percard-nav" data-pernav="1" aria-label="Bulan berikutnya"'+(now?' disabled':'')+'>'+I('next')+'</button></div>';const main=one('.bx-percard-main',c);if(main)c.onclick=e=>{if(e.target.closest('[data-pernav],.bx-percard-main'))return;e.stopPropagation();perPop(main)};all('[data-pernav]',c).forEach(x=>x.onclick=()=>{const p=one('[data-bx=per][data-d="'+x.dataset.pernav+'"]',r);if(p)p.click()})})};
 perCard(); if(kBox&&window.MutationObserver){if(U.perObs)U.perObs.disconnect();U.perObs=new MutationObserver(perCard);U.perObs.observe(kBox,{childList:true,subtree:true})}
 mv(u,'#bauBad');
 const dtEnhance=(box,key,label)=>{if(!box||box.dataset.bxDt)return;box.dataset.bxDt='1';box.classList.add('bx-dt');
  const bar=document.createElement('div');bar.className='bx-dtbar';
  bar.innerHTML='<label class="bx-dtlen">Show <select aria-label="Show entries, '+label+'">'+[10,25,50,100,150].map(n=>'<option value="'+n+'">'+n+'</option>').join('')+'<option value="0">All</option></select> entries</label><label class="bx-dtsearch">Search: <input type="search" aria-label="Search, '+label+'" autocomplete="off"></label>';
  const foot=document.createElement('div');foot.className='bx-dtfoot';
  foot.innerHTML='<span class="bx-dtinfo" role="status"></span><nav class="bx-dtpage" aria-label="Pagination, '+label+'"></nav>';
  box.before(bar);box.after(foot);
  const sel=one('select',bar),q=one('input',bar),info=one('.bx-dtinfo',foot),nav=one('.bx-dtpage',foot);
  const st={lim:+(lsGet(key)==null?10:lsGet(key)),q:'',page:1};sel.value=String(st.lim);
  const pages=(cur,total)=>{if(total<=7)return Array.from({length:total},(_,i)=>i+1);const out=[1];if(cur>3)out.push('…');for(let i=Math.max(2,cur-1);i<=Math.min(total-1,cur+1);i++)out.push(i);if(cur<total-2)out.push('…');out.push(total);return out};
  const apply=()=>{const rows=all('tbody tr',box).filter(tr=>!one('td.empty',tr));const total=rows.length;
   const needle=st.q.trim().toLowerCase().replace(/\s+/g,' ');
   const hit=rows.filter(tr=>!needle||tr.textContent.toLowerCase().replace(/\s+/g,' ').includes(needle));
   const lim=st.lim||hit.length||1,pageCount=Math.max(1,Math.ceil(hit.length/lim));st.page=Math.min(Math.max(1,st.page),pageCount);
   const a=hit.length?(st.page-1)*lim:0,b=Math.min(hit.length,a+lim),show=new Set(hit.slice(a,b));
   rows.forEach(tr=>tr.hidden=!show.has(tr));
   info.textContent='Showing '+(hit.length?a+1:0)+' to '+b+' of '+hit.length+' entries'+(needle&&hit.length!==total?' (filtered from '+total+' total entries)':'');
   nav.innerHTML='<button type="button" data-dtpage="prev"'+(st.page<=1?' disabled':'')+'>Previous</button>'+pages(st.page,pageCount).map(x=>x==='…'?'<span class="bx-dtmore">…</span>':'<button type="button" data-dtpage="'+x+'"'+(x===st.page?' class="bx-dton" aria-current="page"':'')+'>'+x+'</button>').join('')+'<button type="button" data-dtpage="next"'+(st.page>=pageCount?' disabled':'')+'>Next</button>';
   all('[data-dtpage]',nav).forEach(x=>x.onclick=()=>{const v=x.dataset.dtpage;st.page=v==='prev'?st.page-1:v==='next'?st.page+1:+v;apply();box.scrollTop=0})};
  sel.onchange=()=>{st.lim=+sel.value;lsSet(key,st.lim);st.page=1;apply();box.scrollTop=0};
  q.oninput=()=>{st.q=q.value;st.page=1;apply()};
  new MutationObserver(()=>apply()).observe(box,{childList:true});apply()};
 if(sum){const pane=one('[data-pane=isi]',r);pane.append(sum);dtEnhance(sum,'bauSumLim','Ringkasan')}
 const det=one('[data-pane=rin]',r);det.append(T('#bauTbl'));dtEnhance(one('#bauTbl',det),'bauDetLim','Rincian');det.insertAdjacentHTML('beforeend','<div class="bx-ft"><span><i class="bx-red"></i>Merah: SAP belum diinput atau belum presisi.</span></div>');
 U.exp=()=>[['Excel rincian unit','Unit sesuai pilihan di layar',()=>one('#bauExport').click()]]; U.make=()=>one('#bauSave').click();
 const old=st.reloadDocs; st.reloadDocs=()=>{if(old)old();ld()};
 const dr=()=>{ if(!one('#bxStrip')||S.page!==p) return; const L=U.L,vs=(st.vendors&&st.vendors.length?st.vendors:[st.owner||'']).map(x=>String(x).trim().toUpperCase()).filter(Boolean).sort(),sameSet=(a,b)=>a.length===b.length&&a.every((x,i)=>x===b[i]),docMatch=x=>{if(x.mode!==st.mode||!same(x,st.rng[0],st.rng[1]))return false;const ov=String(x.owner||'').split(',').map(v=>v.trim().toUpperCase()).filter(Boolean).sort();if(!sameSet(ov,vs))return false;const per=String(x.perihal||'').toUpperCase(),dept=auto&&vs.includes('PPA')&&st.depts&&st.depts.length&&st.depts.length<9?'DEPARTEMEN PPA '+st.depts.join(', ').toUpperCase():'';if(dept?!per.includes(dept):per.includes('DEPARTEMEN PPA'))return false;const unit=st.unitsSel&&st.unitsSel.length?st.unitsSel.length+' UNIT TERTENTU':'';return unit?per.includes(unit):!per.includes('UNIT TERTENTU')},d=L&&[...L].sort((a,b)=>String(b.createdAt||'').localeCompare(String(a.createdAt||''))).find(docMatch),filt='Filter terpilih: vendor '+(vs.join(', ')||'-')+(auto&&vs.includes('PPA')&&st.depts&&st.depts.length<9?', departemen '+st.depts.join(', '):'')+(st.unitsSel&&st.unitsSel.length?', '+st.unitsSel.length+' unit tertentu':', semua unit hasil filter')+'. ';
  put(one('#bxStrip'),L||U.Le?docStrip({d,x:d?docWhat(d):'',name:nameOf(p),a:st.rng[0],b:st.rng[1],ready:true,need:filt+'Isi BA mengikuti filter ini, bukan BA tersimpan vendor lain.'}):'<div class="bx-doc"><i class="bx-sk" style="width:260px"></i></div>');
  put(one('#bxTabs'),tabs([].concat(sum?[['isi','Ringkasan']]:[],[['rin','Rincian'],['riw','Riwayat BA',L?L.length:null]])));
  all('[data-pane]',r).forEach(x=>{x.hidden=x.dataset.pane!==U.tab}); const h=one('[data-pane=riw]',r); if(U.tab==='riw') put(h,riwTab()); else h.innerHTML=''};
 const ld=()=>loadL(x=>x.key===key,dr); U.redraw=dr; st.onFilterChange=dr; dr(); ld()};

/* ---------- Presisi Flowmeter ---------- */
const oFlow=pgPFM;
pgPFM=function(){
 newPage(S.page); oFlow(); const pg=one('#page'),p=S.page,rg=F.pfRng||[fuMonth()+'-01',fuToday()],card=one('#pfTbl').closest('.card'),save=!!one('#pfSave');
 const stash=document.createElement('div');stash.hidden=true;stash.className='bx-stash';while(pg.firstChild)stash.append(pg.firstChild);
 const r=document.createElement('div');r.className='bx';
 r.innerHTML=head(p,perUI({a:rg[0],b:rg[1],set:(a,b)=>{const t=fuToday();F.pfRng=[a,b>t&&a<=t?t:b];pgPFM()}}))+'<div class="bx-panel bx-work"><div id="bxStrip"></div><div id="bxTabs"></div><div data-pane="isi"></div><div data-pane="riw"></div></div>';
 pg.append(r,stash); one('[data-pane=isi]',r).append(card);
 U.exp=null; U.make=()=>one('#pfSave').click();
 const dr=()=>{ if(!one('#bxStrip')||S.page!==p) return; const L=U.L,d=L&&L.find(x=>same(x,rg[0],rg[1]));
  put(one('#bxStrip'),L||U.Le?docStrip({d,name:nameOf(p),a:rg[0],b:rg[1],ready:save,need:'Angka flowmeter per fuel truck, dibanding SS6 dan SAP.'}):'<div class="bx-doc"><i class="bx-sk" style="width:260px"></i></div>');
  put(one('#bxTabs'),tabs([['isi','Rincian fuel truck'],['riw','Riwayat BA',L?L.length:null]]));
  all('[data-pane]',r).forEach(x=>{x.hidden=x.dataset.pane!==U.tab}); const h=one('[data-pane=riw]',r); if(U.tab==='riw') put(h,riwTab()); else h.innerHTML=''};
 U.redraw=dr; U.key='PRESISI FLOWMETER'; dr(); loadL(x=>x.key==='PRESISI FLOWMETER',dr)};

/* ---------- halaman lama: kepala halaman disamakan ---------- */
const oSelH=baSelHtml,oSelB=baSelBind;
baSelHtml=function(){return isBA(S.page)?'':oSelH.apply(this,arguments)};
baSelBind=function(){ if(!isBA(S.page)) return oSelB.apply(this,arguments); const h=one('#page .page-h'); if(!h||h.dataset.bx) return; h.dataset.bx='1';h.classList.add('bx','bx-dec');
 const t=one('h2',h); if(!t) return; t.innerHTML=swUI(S.page); const s=one('p',t.parentElement); if(s) s.remove(); t.insertAdjacentHTML('beforebegin',backUI());
 const ba=one('#ppBa',h); if(ba){ba.innerHTML=I('pr')+'Cetak BA';ba.classList.add('bx-mainb')} const nw=one('#bpNew',h); if(nw){nw.innerHTML=I('plus')+'BAST baru';nw.classList.add('bx-mainb')}};

/* ---------- layar buat / revisi BA ---------- */
let C=null;
const SG=['Dibuat oleh','Diketahui oleh (GL)','Disetujui oleh (Sect. Head)'];
const sgDef=()=>{const s=lsGet('baSig');return Array.isArray(s)&&s.length===3?s.map(x=>[String(x[0]||''),String(x[1]||'')]):[[S.user.name,'Admin Fuel'],['Ahmad Zaenal Muntaha','Group Leader Fuel'],['Bayu Setiawan','Act. Sect. Head SCM-Fuel']]};
const docHtml=(d,n)=>typeof bcIsBackchargeDoc==='function'&&bcIsBackchargeDoc(d)?bcHtmlAll(d,n):bauHtml(d,n);
const isLand=()=>C.land;
/* o: {mode:'new'|'rev'|'print', title, per, doc, sum:{h,r}, notes:[], html(n,sg), nomorKey, after(d)} */
function openMake(o){
 if(C) return; closePop(); C=Object.assign({v:'isi',err:{},busy:false,done:null,dirty:false,ask:false,fail:'',notes:[],sg:o.mode!=='rev'&&o.doc&&o.doc.wordingType&&typeof baWordingSg==='function'?baWordingSg(o.doc.wordingType,sgDef()):o.mode==='rev'?[0,1,2].map(i=>[((o.doc.sg||[])[i]||[])[0]||'',((o.doc.sg||[])[i]||[])[1]||'']):sgDef(),r:{pengganti:S.user.name||'',alasan:'',gl:''},ret:document.activeElement},o);
 C.land=!!(o.doc&&o.doc.table&&o.doc.table.mode==='REKONSIL');
 if(o.mode==='rev'){C.T=JSON.parse(JSON.stringify(o.doc.table));C.f={judul:o.doc.judul||'',perihal:o.doc.perihal||'',tempat:o.doc.tempat||'',kota:o.doc.kota||'',tgl:o.doc.tgl||'',intro:o.doc.intro||'',penutup:o.doc.penutup||''};C.auto=autoCols(o.doc.table);C.v='tabel'; if(window.innerWidth<=820)C.v='isi'}
 const e=document.createElement('div');e.className='bx bx-ov';e.id='bxOv';e.setAttribute('role','dialog');e.setAttribute('aria-modal','true');e.setAttribute('aria-labelledby','bxOvh');document.body.append(e);
 one('#app').inert=true;document.documentElement.classList.add('bx-lock');
 const c=C;bauGl().then(g=>{if(C!==c)return;C.gl=(g||[]).map(x=>typeof x==='string'?{nama:x,jabatan:''}:{nama:x.nama||x.name||'',jabatan:x.jabatan||''});
  const dl=one('#bxGl');if(dl)dl.innerHTML=glOpt();const s=one('#bxRg');if(s)drawGl(s)});
 e.innerHTML=frame();form();pvInit();if(o.mode==='rev')one('.bx-tb',e).innerHTML=tblEdit();one('#bxOvh').focus()}
function closeMake(f){ if(!C||C.busy) return; if(C.mode==='rev'&&C.dirty&&!C.done&&!f){C.ask=true;foot();const b=one('#bxOv [data-bx=stay]');if(b)b.focus();return} killMake()}
function killMake(){ if(!C) return; const r=C.ret;clearTimeout(C.pt);C=null;const o=one('#bxOv');if(o)o.remove();one('#app').inert=false;document.documentElement.classList.remove('bx-lock');if(r&&r.isConnected&&r.focus)r.focus();else{const h=one('#page [data-bx=make],#page [data-bx=rev],#page [data-bx=switch]');if(h)h.focus()}}
const glOpt=()=>(C.gl||[]).map(g=>`<option value="${esc(g.nama)}">${esc(g.jabatan)}</option>`).join('');
function drawGl(s){ if(!(C.gl||[]).length){const i=document.createElement('input');i.id='bxRg';i.dataset.in='gl';i.placeholder='Nama group leader';i.value=C.r.gl;s.replaceWith(i);return} s.innerHTML='<option value="">Pilih group leader</option>'+C.gl.map(g=>`<option value="${esc(g.nama)}" ${g.nama===C.r.gl?'selected':''}>${esc(g.nama)}${g.jabatan?' · '+esc(g.jabatan):''}</option>`).join('')}
function frame(){ const rv=C.mode==='rev',pt=C.mode==='print',seg=(l,cl)=>`<div class="${cl}"><div class="bx-seg">${l.map(x=>`<button type="button" data-bx="mtab" data-v="${x[0]}">${x[1]}</button>`).join('')}</div>${cl==='bx-rs'?'<span class="bx-mu" id="bxCap"></span>':''}</div>`;
 return `<div class="bx-oh"><div class="bx-sp"><h2 id="bxOvh" tabindex="-1">${rv?'Revisi':pt?'Cetak':'Buat'} BA ${esc(C.title)}</h2><p>${rv?`<span class="bx-mono">${esc(C.doc.nomor)}</span>, `:''}${C.per}${C.mode==='new'?'. Nomor terisi otomatis saat disimpan.':''}</p></div><button type="button" class="bx-btn bx-ic bx-quiet" data-bx="closemk" aria-label="Tutup">${I('x')}</button></div>
 <div class="bx-ob" data-v="${C.v}">${seg(rv?[['isi','Isian'],['tabel','Tabel'],['lihat','Pratinjau']]:[['isi','Isian'],['lihat','Pratinjau']],'bx-vt')}<div class="bx-fm"><div class="bx-fs"></div><div class="bx-fa"></div></div><div class="bx-rp">${rv?seg([['tabel','Ubah tabel'],['lihat','Pratinjau']],'bx-rs'):'<div class="bx-rs"><span class="bx-mu" id="bxCap"></span></div>'}${rv?'<div class="bx-tb"></div>':''}<div class="bx-pv" tabindex="0" role="region" aria-label="Pratinjau dokumen"><div class="bx-pw"></div></div></div></div>`}
const er=(k,t)=>C.err[k]?`<span class="bx-err" id="bxE${k}">${I('warn')}${t}</span>`:'', inv=k=>C.err[k]?`aria-invalid="true" aria-describedby="bxE${k}"`:'';
function form(){
 const o=one('#bxOv'),s=one('.bx-fs',o),rv=C.mode==='rev',y=s.scrollTop,fd=(k,l,x)=>`<div class="bx-fld"><label for="bxF${k}">${l}</label>${x||`<input id="bxF${k}" data-in="f.${k}" value="${esc(C.f[k])}" autocomplete="off">`}</div>`;
 if(C.done){const d=C.done;s.innerHTML=`<div class="bx-done" role="status"><div class="bx-f">${I('ok')}</div><h3>${rv?'Revisi tersimpan':'BA tersimpan'}</h3><span class="bx-no">${esc(d.nomor)}</span><p class="bx-mu">${esc(C.title)}, ${C.per}. ${rv?'Tercatat sebagai revisi '+d.rev+'.':'Isinya sudah dikunci. Perubahan berikutnya lewat Revisi.'}</p></div>`;s.scrollTop=0;foot();tabsSync();return}
 const sg=C.sg.map((x,i)=>`<div class="bx-sg"><span class="bx-lg">${SG[i]}</span><input data-in="sn" data-i="${i}" value="${esc(x[0])}" list="bxGl" placeholder="Nama lengkap" aria-label="Nama, ${SG[i]}" autocomplete="off" ${inv('s'+i)}><input data-in="sj" data-i="${i}" value="${esc(x[1])}" placeholder="Jabatan" aria-label="Jabatan, ${SG[i]}" autocomplete="off">${er('s'+i,'Isi nama penandatangan.')}</div>`).join('');
 s.innerHTML=(C.fail?`<div class="bx-note bx-bad" role="alert">${I('warn')}<span><b>${rv?'Revisi':'BA'} belum tersimpan.</b> ${esc(C.fail)} Isian masih ada, silakan coba lagi.</span></div>`:'')+C.notes.map(n=>`<div class="bx-note">${I('warn')}<span>${n}</span></div>`).join('')
 +(rv?`<section><h3>Catatan revisi</h3><div class="bx-stk"><div class="bx-fld"><label for="bxRp">Nama pengganti</label><input id="bxRp" data-in="pengganti" value="${esc(C.r.pengganti)}" ${inv('pengganti')}>${er('pengganti','Isi nama yang mengubah.')}</div><div class="bx-fld"><label for="bxRa">Alasan diganti</label><textarea id="bxRa" rows="2" data-in="alasan" placeholder="Contoh: voucher unit salah ketik" ${inv('alasan')}>${esc(C.r.alasan)}</textarea>${er('alasan','Tulis alasan revisinya.')}</div><div class="bx-fld"><label for="bxRg">Diketahui oleh GL</label><select class="bx-s" id="bxRg" data-in="gl" ${inv('gl')}><option value="">Pilih group leader</option></select>${er('gl','Pilih group leader.')}</div></div></section>`:'')
 +(C.sum?`<section><h3>Isi BA</h3><table class="bx-mini" data-tflt-skip data-noxp><thead><tr>${C.sum.h.map((x,i)=>`<th class="${i?'bx-r':''}">${x}</th>`).join('')}</tr></thead><tbody>${C.sum.r.map(r=>`<tr>${r.map((x,i)=>`<td class="${i?'bx-r':''}">${x}</td>`).join('')}</tr>`).join('')}</tbody></table></section>`:'')
 +`<section><h3>Penandatangan</h3>${sg}<datalist id="bxGl">${glOpt()}</datalist></section>`
 +(rv?`<section><h3>Teks dokumen</h3><div class="bx-stk">${fd('judul','Judul')}${fd('perihal','Perihal')}<div class="bx-sg2">${fd('tempat','Tempat')}${fd('kota','Kota')}</div>${fd('tgl','Tanggal BA',`<input type="date" id="bxFtgl" data-in="f.tgl" value="${esc(C.f.tgl)}">`)}${fd('intro','Paragraf pembuka',`<textarea id="bxFintro" rows="5" data-in="f.intro">${esc(C.f.intro)}</textarea>`)}${fd('penutup','Paragraf penutup',`<textarea id="bxFpenutup" rows="2" data-in="f.penutup">${esc(C.f.penutup)}</textarea>`)}</div></section>`:'');
 const g=one('#bxRg',s);if(g&&C.gl)drawGl(g); s.scrollTop=y;foot();tabsSync()}
function foot(){
 const f=one('#bxOv .bx-fa'),b=C.busy,bz='<i class="bx-spin"></i>Menyimpan'; if(!f) return;
 f.innerHTML=C.done?`<button type="button" class="bx-btn" data-bx="closemk">Kembali</button><span class="bx-sp"></span><button type="button" class="bx-btn bx-pri bx-wide" data-bx="printmk">${I('pr')}Cetak BA</button>`
 :C.ask?`<span class="bx-q2" role="alert">Perubahan belum disimpan.</span><span class="bx-sp"></span><button type="button" class="bx-btn bx-danger" data-bx="drop">Buang</button><button type="button" class="bx-btn bx-pri" data-bx="stay">Lanjut mengisi</button>`
 :C.mode==='rev'?`<button type="button" class="bx-btn" data-bx="closemk" ${b?'disabled':''}>Batal</button><span class="bx-sp"></span><button type="button" class="bx-btn bx-pri bx-wide" data-bx="save" ${b?'disabled':''}>${b?bz:'Simpan revisi'}</button>`
 :C.mode==='print'?`<button type="button" class="bx-btn" data-bx="closemk">Batal</button><span class="bx-sp"></span><button type="button" class="bx-btn bx-pri bx-wide" data-bx="printmk">${I('pr')}Cetak</button>`
 :`<button type="button" class="bx-btn bx-quiet" data-bx="printmk" ${b?'disabled':''}>Cetak draf</button><span class="bx-sp"></span><button type="button" class="bx-btn" data-bx="save" ${b?'disabled':''}>Simpan saja</button><button type="button" class="bx-btn bx-pri bx-wide" data-bx="save" data-pr="1" ${b?'disabled':''}>${b?bz:'Simpan & cetak'}</button>`}
function tabsSync(){ const o=one('#bxOv .bx-ob');if(!o)return;if(C.done&&C.v==='tabel')C.v='isi';o.dataset.v=C.v;o.classList.toggle('bx-dn',!!C.done);const wide=window.innerWidth>820;
 all('[data-bx=mtab]',o).forEach(b=>{const rs=b.closest('.bx-rs'),v=b.dataset.v;if(v==='isi')b.textContent=C.done?'Hasil':'Isian';b.hidden=!!C.done&&v==='tabel';b.setAttribute('aria-pressed',rs&&wide&&C.v==='isi'?(C.done?v==='lihat':v==='tabel'):C.v===v)});fit()}
/* pratinjau memakai template cetak yang sama persis */
function curHtml(n){ if(C.html) return C.html(n,C.sg); return docHtml(C.done||curDoc(),n)}
function curDoc(){ if(C.mode==='rev') return Object.assign({},C.doc,C.f,{sg:C.sg,table:C.T}); return Object.assign({},C.doc,{nomor:C.doc.nomor||'(otomatis saat disimpan)',sg:C.sg})}
const PVC='<style>html,body{background:transparent!important;padding:0!important;margin:0!important;overflow:hidden!important}.pg{margin:0 0 16px!important;box-shadow:0 1px 6px rgba(20,20,24,.3)!important}</style>';
const pvText=()=>curHtml(0).replace(/PRINT-000/g,'PRATINJAU').replace(/(NO: )0+(?=\/FUEL)/g,'$1…');
function pvInit(){ const w=one('#bxOv .bx-pw'),f=document.createElement('iframe');f.setAttribute('sandbox','allow-same-origin');f.tabIndex=-1;f.title='Pratinjau BA';f.onload=fit;f.srcdoc=pvText().replace('</head>',PVC+'</head>');w.replaceChildren(f);C.pf=f}
function pvLater(){ clearTimeout(C.pt);C.pt=setTimeout(pvNow,250)}
function pvNow(){ if(!C||!C.pf)return;const d=C.pf.contentDocument;if(!d||!d.body||!one('.pg',d)){pvLater();return}d.body.innerHTML=new DOMParser().parseFromString(pvText(),'text/html').body.innerHTML;fit()}
function fit(){ if(!C||!C.pf)return;const p=one('#bxOv .bx-pv'),d=C.pf.contentDocument;if(!p||!p.clientWidth||!d)return;const g=all('.pg',d);if(!g.length)return;
 const cs=getComputedStyle(p),W=g[0].offsetWidth,av=p.clientWidth-parseFloat(cs.paddingLeft)-parseFloat(cs.paddingRight),w=Math.min(W,av),k=w/W,H=g.reduce((a,x)=>a+x.offsetHeight+16,0);
 C.pf.style.cssText=`width:${W}px;height:${H}px;transform:scale(${k})`;const b=one('.bx-pw',p);b.style.width=w+'px';b.style.height=H*k+'px';const c=one('#bxCap');if(c)c.textContent=`A4 ${C.land?'mendatar':'tegak'}, ${g.length} halaman`}
/* tabel revisi */
const n1=s=>Number(String(s==null?'':s).replace(/[−–]/g,'-').replace(/[^\d,.-]/g,'').replace(/\./g,'').replace(',','.'))||0;
const numish=s=>/^[−–-]?[\d.]+(,\d+)?$/.test(String(s||'').trim());
function autoCols(T){ if(!T||T.mode!=='TABLE'||!T.foot) return []; return T.foot.map((f,j)=>j).filter(j=>numish(T.foot[j])&&T.cols[j].a==='r'&&Math.abs(T.rows.reduce((a,r)=>a+n1(r.c[j]),0)-n1(T.foot[j]))<0.5)}
function tblEdit(){ const T=C.T; return `<div class="bx-tools"><div class="bx-q">${I('q')}<input type="search" id="bxRq" placeholder="Cari baris" aria-label="Cari baris di tabel"></div><span class="bx-mu">Klik sel untuk mengubah. ${T.mode==='TABLE'&&!C.auto.length?'Baris total diubah manual.':'Total dihitung ulang otomatis.'}</span></div><div class="bx-te no-filter" id="bxTe" data-noxp data-tflt-skip></div>`}
function tblDraw(){ const b=one('#bxTe');if(!b||b.firstChild)return;b.innerHTML=bauTable(C.T,true);const t=one('table',b);if(t){t.setAttribute('data-tflt-skip','');t.setAttribute('data-noxp','');C.auto.forEach(j=>{const f=one('[data-fc="'+j+'"]',t);if(f)f.removeAttribute('contenteditable')})}}
function tblRead(td){ const T=C.T,tr=td.closest('tr'),v=td.textContent.trim(),num0=s=>{const x=String(s).replace(/\./g,'').replace(',','.').trim();return x===''||x==='-'?'':Number(x)}; C.dirty=true;
 if(td.dataset.fc!=null){T.foot[+td.dataset.fc]=v;pvLater();return}
 const r=T.rows[+tr.dataset.i];if(!r)return;let bad=false;
 if(td.dataset.c!=null){r.c[+td.dataset.c]=v;C.auto.forEach(j=>{T.foot[j]=n0(T.rows.reduce((a,x)=>a+n1(x.c[j]),0));const f=one('#bxTe [data-fc="'+j+'"]');if(f)f.textContent=T.foot[j]});
  if(T.sections&&T.foot){const old=C.tot||C.doc.table.foot[5],nw=T.foot[5];if(old!==nw&&C.f.intro.includes('total '+old+' liter')){C.f.intro=C.f.intro.replace('total '+old+' liter','total '+nw+' liter');const e=one('#bxFintro');if(e)e.value=C.f.intro}C.tot=nw;
   T.sections.forEach(s=>{const L=T.rows.filter(x=>x.c[2]===s.kat&&x.c[3]===s.sub);s.transaksi=L.length;s.total=L.reduce((a,x)=>a+n1(x.c[5]),0)})}}
 else if(td.dataset.j!=null){const c=r.vals[+td.dataset.j],x=num0(v);bad=x!==''&&!isFinite(x);if(!bad&&c.v!==x){c.v=x;c.edited=true}}
 else if(td.dataset.f){const f=td.dataset.f;if(f==='vol'||f==='km'){const x=num0(v);bad=x!==''&&!isFinite(x);if(!bad)r[f]=x}else r[f]=v}
 td.classList.toggle('bx-ce',bad);
 if(T.mode==='SARANA'){T.total=T.rows.reduce((a,x)=>a+(Number(x.vol)||0),0);T.summary=bauSummary(T.rows);const f=one('#bxTe tfoot .num');if(f)f.textContent=n0(T.total)}
 else if(T.mode==='REKONSIL'){T.dayTot=T.days.map((_,j)=>T.rows.reduce((a,x)=>a+(Number(x.vals[j].v)||0),0));T.rows.forEach(x=>{x.total=x.vals.reduce((a,c)=>a+(Number(c.v)||0),0)});T.total=T.dayTot.reduce((a,b)=>a+b,0);T.summary=bauSummaryUnit(T);T.totalSap=T.summary.reduce((a,x)=>a+x.sap,0);
  const f=all('#bxTe tfoot td.num');T.dayTot.concat(T.total).forEach((x,j)=>{if(f[j])f[j].textContent=x?n0(x):'-'});const l=tr.lastElementChild;if(l)l.innerHTML='<b>'+(r.total?n0(r.total):'-')+'</b>'}
 pvLater()}

function save(pr){
 if(!C||C.busy||C.done) return; const c=C,rv=c.mode==='rev'; c.err={}; c.sg=c.sg.map(x=>[x[0].trim(),x[1].trim()]); c.sg.forEach((x,i)=>{if(!x[0])c.err['s'+i]=1});
 if(rv){['pengganti','alasan','gl'].forEach(k=>{c.r[k]=String(c.r[k]||'').trim();if(!c.r[k])c.err[k]=1});
  const b=one('#bxTe .bx-ce');if(b){C.v='tabel';tabsSync();b.focus();toast('Ada angka yang belum benar di tabel. Sel itu ditandai merah.');return}}
 if(Object.keys(c.err).length){c.v=window.innerWidth<=820?'isi':c.v;form();const i=one('#bxOv [aria-invalid=true]');if(i)i.focus();return}
 let w=null;if(pr){w=window.open('','_blank');if(w)w.document.write(WAIT)}
 c.busy=true;c.fail='';c.ask=false;form();
 const d=rv?curDoc():Object.assign({},c.doc,{sg:c.sg}); delete d.id_;
 run('apiBaDocSave',S.token,d,rv?{pengganti:c.r.pengganti,alasan:c.r.alasan,gl:c.r.gl}:null).then(x=>{
  lsSet('baSig',c.sg);rcClear();U.D[x.id]=x;if(C!==c){if(w)w.close();return}
  c.busy=false;c.done=x;c.v='isi';if(c.after)c.after(x);form();pvNow();const b=one('#bxOv .bx-fa .bx-pri');if(b)b.focus();
  if(pr){if(w)printDoc(x,w);else toast(POPB,6000)}
 }).catch(e=>{if(w)w.close();if(expired(e)){if(C===c){c.busy=false;killMake()}fail(e);return}if(C!==c)return;c.busy=false;c.fail=errMsg(e);form();one('#bxOv .bx-fs').scrollTop=0})}

const WAIT='<p style="font-family:Arial;padding:40px;color:#555">Menyiapkan Berita Acara…</p>',POPB='Pop-up diblokir browser. Izinkan pop-up untuk situs ini.';
function printVia(key,a,b,html,w){ w=w||window.open('','_blank');if(!w){toast(POPB,6000);return}if(w.document.body&&!w.document.body.textContent)w.document.write(WAIT);
 run('apiBaNomor',S.token,key,a,b).then(r=>{w.document.open();w.document.write(html(r.n));w.document.close();baPrintWin(w)}).catch(e=>{w.close();fail(e)})}
const printDoc=(d,w)=>printVia('BADOC|'+d.id,d.from,d.to,n=>docHtml(d,n),w);
function printMk(){ if(C.done) return printDoc(C.done);
 if(C.html){const c=C;c.sg=c.sg.map(x=>[x[0].trim(),x[1].trim()]);if(c.sg.some(x=>!x[0])){c.sg.forEach((x,i)=>{if(!x[0])c.err['s'+i]=1});form();one('#bxOv [aria-invalid=true]').focus();return}lsSet('baSig',c.sg);return printVia(c.nomorKey,c.a,c.b,n=>c.html(n,c.sg))}
 printDoc(Object.assign(curDoc(),{nomor:'(belum disimpan)'}))}

/* ---------- isi tiap jenis untuk layar buat BA ---------- */
function dupNote(f){const d=(U.L||[]).find(f);return d?[`Periode ini sudah punya BA <b class="bx-mono">${esc(d.nomor)}</b>. BA baru akan mendapat nomor lain.`]:[]}
const reload=()=>{if(U.redraw&&U.reL)U.reL()};
bcBuat=function(){ if(!BC.data){toast('Data belum termuat, tunggu sebentar');return}const kat=BC.kat,doc=bcDocKat(kat);if(!doc.table.rows.length){toast('Tidak ada transaksi '+kat+' pada periode ini, BA tidak dibuat');return}
 const s=doc.table.sections;doc.id='backcharge-'+kat.toLowerCase()+'-'+BC.dari+'-'+BC.sampai;
 openMake({mode:'new',title:'Backcharge '+kat,per:pLbl(BC.dari,BC.sampai),doc,sum:{h:['Kategori unit','Transaksi','Liter'],r:s.map(x=>[esc(subN(x.sub)),num(x.transaksi),num(x.total)]).concat([['Total',num(doc.table.rows.length),num(s.reduce((a,x)=>a+x.total,0))]])},notes:dupNote(d=>d.key===doc.key&&same(d,doc.from,doc.to)),after:()=>pgBaBackcharge()})};
srBuat=function(){ if(!SR.data){toast('Data belum termuat, tunggu sebentar');return}const R=SR.data,st=S.page==='tp-8',doc=srDoc(),t=R.total||{};doc.id='stock-rencana-'+S.page+'-'+SR.bulan;if(!doc.table.rows.length){toast('Tidak ada stok akhir bulan ini, BA tidak dibuat');return}
 openMake({mode:'new',title:nameOf(S.page),per:mLbl(SR.bulan),doc,sum:{h:['Isi','Liter'],r:st?[['Administrasi/SAP',num(t.admin)],['Stok fisik',t.adaFisik?num(t.fisik):'-'],['Deviasi',t.deviasi==null?'-':num(t.deviasi)]]:[['Rencana',R.rencana===null?'-':num(R.rencana)],['Diterima',num(R.diterima)],['Dipakai',num(R.dipakai)]]},notes:dupNote(d=>d.key===doc.key),after:()=>pgBaStockRencana()})};
bauSaveDlg=function(key,st){
 if(st.mode==='SARANA'&&st.vendors&&st.vendors.length&&st.T&&st.T.rows.some(r=>st.vendors.indexOf(String(r.vendor||'').trim().toUpperCase())<0)){toast('Data belum sesuai vendor terpilih, tunggu muat ulang selesai');return}
 const T=st.T,doc=Object.assign({key,mode:st.mode,from:st.rng[0],to:st.rng[1],table:T,owner:(st.vendors&&st.vendors.length?st.vendors.join(', '):st.owner||'')},bauText(st.mode,T,st.rng[0],st.rng[1]));
 if(st.vendors&&st.vendors.length)doc.perihal+=' · VENDOR '+st.vendors.join(', ');else if(st.owner)doc.perihal+=' · OWNER '+st.owner;
 if(st.vendors&&st.vendors.indexOf('PPA')>=0&&st.depts&&st.depts.length&&st.depts.length<9)doc.perihal+=' · DEPARTEMEN PPA '+st.depts.join(', ').toUpperCase();
 if(st.unitsSel&&st.unitsSel.length)doc.perihal+=' · '+st.unitsSel.length+' UNIT TERTENTU';
 doc.id='draf-'+S.page+'-'+st.rng[0]+'-'+st.rng[1];
 const sm=T.summary||[],add=k=>num(sm.reduce((a,x)=>a+(Number(x[k])||0),0)),sum=T.mode==='SARANA'?{h:['Isi','Jumlah'],r:[['Unit',num(new Set(T.rows.map(r=>r.unit)).size)],['Transaksi',num(T.rows.length)],['Total liter',num(T.total)]]}:T.mode==='REKONSIL'?{h:['Isi','Jumlah'],r:[['Unit',num(T.rows.length)],['SS6 (liter)',add('ss6')],['SAP (liter)',add('sap')],['Selisih (liter)',add('selisih')]]}:T.foot&&T.foot.length===10?{h:['Isi','Liter'],r:[['Qty flow',T.foot[4]],['SS6',T.foot[6]],['SAP',T.foot[7]]]}:null;
 const notes=dupNote(d=>d.key===key&&d.mode===doc.mode&&same(d,doc.from,doc.to)&&String(d.owner||'')===doc.owner);
 if(T.nred)notes.push(`${num(T.nred)} ${st.mode==='SARANA'?'transaksi':st.mode==='FLOWMETER'?'fuel truck':'unit'} masih merah. BA tetap bisa disimpan.`);
 openMake({mode:'new',title:nameOf(S.page),per:rLbl(st.rng[0],st.rng[1]),doc,sum,notes,after:()=>{if(st.reloadDocs)st.reloadDocs();if(S.page==='tp-4')loadL(x=>x.key===key,U.redraw)}})};
bauEdit1=function(doc,after){ openMake({mode:'rev',title:docTitle(doc),per:rLbl(doc.from,doc.to),doc,after:x=>{if(after)after(x)}});if(C&&C.T)tblDraw()};
const docTitle=d=>/^MONTHLY BACKCHARGE BIB/.test(d.key)?'Backcharge '+docWhat(d):(t=>t?t.n:nameByKey(d.key))(TY.find(t=>keyOf(t.p)===d.key));
bauPrint=function(d){printDoc(d)};bcPrintDoc=function(d){printDoc(d)};
baDialog=function(D){ openMake({mode:'print',title:'Presisi Unit',per:rLbl(D.from,D.to),a:D.from,b:D.to,nomorKey:'PRESISI_UNIT',html:(n,sg)=>baHtml(D,n,sg),sum:{h:['Isi','Liter'],r:[['SS6',num(D.T.s)],['SAP',num(D.T.a)],['Selisih',num(D.T.s-D.T.a)]]}})};

/* ---------- popover ---------- */
let pB=null;
function pop(b,html,role){ const sm=pB===b;closePop();if(sm)return;const p=document.createElement('div');p.className='bx bx-pop';p.id='bxPop';p.setAttribute('role',role||'dialog');p.innerHTML=html;document.body.append(p);place(b,p);pB=b;b.setAttribute('aria-expanded','true');const f=one('[aria-current=true]',p)||one('button,input',p);if(f)f.focus({preventScroll:true})}
function place(b,p){ const r=b.getBoundingClientRect(),w=p.offsetWidth,h=p.offsetHeight;let x=b.classList.contains('bx-sw')||r.right-w<12?r.left:r.right-w;x=Math.max(12,Math.min(x,innerWidth-w-12));let y=r.bottom+6;if(y+h>innerHeight-8&&r.top-h-6>8)y=r.top-h-6;p.style.left=x+scrollX+'px';p.style.top=Math.max(8,y)+scrollY+'px'}
function closePop(f){ const p=one('#bxPop');if(p)p.remove();if(pB){pB.removeAttribute('aria-expanded');if(f&&pB.isConnected)pB.focus()}pB=null}
const dAddM=(k,n)=>{const y=+k.slice(0,4),m=+k.slice(5,7)-1+n,d=+k.slice(8,10),t=new Date(Date.UTC(y,m,1)),mm=t.toISOString().slice(0,7);return mm+'-'+p2(Math.min(d,mLast(mm)))};
function calPop(b){ const c=U.per;if(!c)return; if(!U.cal||U.cal.for!==c)U.cal={for:c,m:c.b.slice(0,7),a:c.a,b:c.b};
 const C=U.cal,today=fuToday(),first=C.m+'-01',lead=(new Date(first+'T00:00:00Z').getUTCDay()+6)%7,n=mLast(C.m);
 const cell=d=>{const k=C.m+'-'+p2(d),cls=[C.a&&C.b&&k>=C.a&&k<=C.b?'bx-cal-in':'',k===C.a?'bx-cal-a':'',k===C.b?'bx-cal-b':'',k===today?'bx-cal-t':''].join(' ');
  return `<button type="button" class="bx-cal-d ${cls}" data-bx="cald" data-d="${k}" ${k>today?'disabled':''} aria-label="${dLbl(k)}">${d}</button>`};
 const h=`<div class="bx-yr"><button type="button" class="bx-btn bx-ic bx-quiet" data-bx="calm" data-d="-1" aria-label="Bulan sebelumnya">${I('prev')}</button><b>${mLbl(C.m)}</b><button type="button" class="bx-btn bx-ic bx-quiet" data-bx="calm" data-d="1" aria-label="Bulan berikutnya" ${C.m>=fuMonth()?'disabled':''}>${I('next')}</button></div>`
 +`<div class="bx-cal-h">${['Sen','Sel','Rab','Kam','Jum','Sab','Min'].map(x=>`<span>${x}</span>`).join('')}</div><div class="bx-cal">${'<span></span>'.repeat(lead)}${Array.from({length:n},(_,i)=>cell(i+1)).join('')}</div>`
 +`<div class="bx-cal-f"><span>${C.a?dLbl(C.a):'Pilih tanggal dari'}${C.b?' – '+dLbl(C.b):C.a?' – pilih tanggal sampai':''}</span><button type="button" class="bx-btn bx-sm bx-pri" data-bx="calok" ${C.a&&C.b?'':'disabled'}>Pakai periode ini</button></div>`;
 const p=one('#bxPop');if(p&&pB===b)p.innerHTML=h;else pop(b,h)}
function perPop(b,y){ const c=U.per;if(!c)return;if(c.range){calPop(b);return}const cur=isMonth(c.a,c.b)?c.a.slice(0,7):'',now=fuMonth();y=y||+c.b.slice(0,4);
 const h=`<div class="bx-yr"><button type="button" class="bx-btn bx-ic bx-quiet" data-bx="yr" data-y="${y-1}" aria-label="Tahun sebelumnya">${I('prev')}</button><b class="bx-num">${y}</b><button type="button" class="bx-btn bx-ic bx-quiet" data-bx="yr" data-y="${y+1}" aria-label="Tahun berikutnya" ${y>=+now.slice(0,4)?'disabled':''}>${I('next')}</button></div><div class="bx-mg">${BL.map((m,i)=>{const k=y+'-'+p2(i+1);return `<button type="button" class="bx-o" data-bx="setm" data-m="${k}" aria-current="${k===cur}" ${k>now?'disabled':''}>${m.slice(0,3)}</button>`}).join('')}</div>${c.month?'':`<hr><h4>Rentang tanggal</h4><div class="bx-two"><input type="date" id="bxP1" aria-label="Dari tanggal" value="${c.a}"><input type="date" id="bxP2" aria-label="Sampai tanggal" value="${c.b}"></div><div class="bx-pf"><button type="button" class="bx-btn bx-sm" data-bx="setr">Pakai rentang ini</button></div>`}`;
 const p=one('#bxPop');if(p&&pB===b){p.innerHTML=h;const f=one('[data-bx=yr][data-y="'+(y-1)+'"]',p);if(f)f.focus()}else pop(b,h)}
const op=(x,i,ic)=>`<button type="button" class="bx-o" role="menuitem" data-bx="${x[2]}" data-i="${i}">${I(ic)}<span>${x[0]}${x[1]?`<small>${x[1]}</small>`:''}</span></button>`;

/* ---------- aksi ---------- */
const again=s=>{const e=one('#page '+s);if(e)e.focus({preventScroll:true})};
const A={
 hub:()=>openHub(),open:b=>{carry(b.dataset.p);closePop();goPage(b.dataset.p)},go:b=>{closePop();if(b.dataset.p!==S.page)goPage(b.dataset.p)},todo:b=>{U.todo=!!b.dataset.v;hubDraw()},
 switch:b=>pop(b,GR.map((g,i)=>{const l=types().filter(t=>t.g===i);return l.length?`<h4>${g}</h4>`+l.map(t=>`<button type="button" class="bx-o" data-bx="go" data-p="${t.p}" aria-current="${t.p===S.page}"><span>${esc(t.n)}</span></button>`).join(''):''}).join('')),
 per:b=>{const d=+b.dataset.d;closePop();if(U.per.range){const a=dAddM(U.per.a,d),z=dAddM(U.per.b,d);if(a>fuToday())return;U.per.set(a,z>fuToday()?fuToday():z)}else{const m=mAdd((d<0?U.per.a:U.per.b).slice(0,7),d);if(m>fuMonth())return;const r=mRng(m);U.per.set(r[0],r[1])}again('[data-bx=per][data-d="'+d+'"]')},
 calm:b=>{U.cal.m=mAdd(U.cal.m,+b.dataset.d);calPop(pB)},
 cald:b=>{const d=b.dataset.d,C=U.cal;if(!C.a||(C.a&&C.b)){C.a=d;C.b=null}else if(d<C.a){C.b=C.a;C.a=d}else C.b=d;calPop(pB)},
 calok:()=>{const C=U.cal;if(!C.a||!C.b)return;closePop();U.per.set(C.a,C.b);again('.bx-pl')},
 perpop:b=>perPop(b),yr:b=>perPop(pB,+b.dataset.y),setm:b=>{const r=mRng(b.dataset.m);closePop();U.per.set(r[0],r[1]);again('.bx-pl')},
 setr:()=>{const a=one('#bxP1').value,b=one('#bxP2').value;if(!a||!b||a>b){toast('Tanggal awal harus sebelum tanggal akhir.');return}closePop();U.per.set(a,b);again('.bx-pl')},
 exp:b=>{const l=U.exp?U.exp():[];if(!l.length){toast('Data belum termuat, tunggu sebentar');return}pop(b,l.map((x,i)=>op([x[0],x[1],'doexp'],i,'ex')).join(''),'menu')},
 doexp:b=>{const x=U.exp()[+b.dataset.i];closePop(1);try{x[2]()}catch(e){fail(e)}},
 kat:b=>{BC.kat=b.dataset.k;BC.sub=BC_SUB[BC.kat][0];U.sub='';BC.q='';bcDraw()},sub:b=>{U.sub=b.dataset.s;bcDraw()},tab:b=>{U.tab=b.dataset.v;U.sort=null;if(U.redraw)U.redraw()},
 clearq:()=>{BC.q='';bcDraw();again('#bcQ')},sort:b=>{const k=b.dataset.k;U.sort=U.sort&&U.sort.k===k?(U.sort.d>0?{k,d:-1}:null):{k,d:1};if(U.redraw)U.redraw()},
 bcretry:()=>{U.err='';bcDraw();bcAmbil()},srretry:()=>{U.err='';srDraw();srAmbil()},reloadL:()=>{U.Le='';rcClear();goRender()},
 make:()=>U.make&&U.make(),more:b=>pop(b,op(['Buat BA baru untuk periode ini','BA lama tetap tersimpan','make2'],0,'plus'),'menu'),make2:()=>{closePop();if(U.make)U.make()},
 print:b=>{const d=U.D[b.dataset.id];if(d)printDoc(d)},rev:b=>{const d=U.D[b.dataset.id];if(d)bauEdit1(d,()=>goRender())},
 umode:b=>{const k=bauKey(),st=F.bau[k];if(st.mode===b.dataset.v)return;st.mode=b.dataset.v;lsSet('bauMode_'+k,st.mode);U.tab='isi';pgBaUnit();again('[data-bx=umode][aria-pressed=true]')},uupload:()=>{const b=one('#bauMode [data-v=REKONSIL]');if(b)b.click()},
 mtab:b=>{C.v=b.dataset.v;tabsSync()},closemk:()=>closeMake(),drop:()=>closeMake(1),stay:()=>{C.ask=false;foot()},save:b=>save(!!b.dataset.pr),printmk:()=>printMk()};
const goRender=()=>{ if(isBA(S.page)) render() };
document.addEventListener('click',e=>{ const b=e.target.closest&&e.target.closest('[data-bx]'),p=one('#bxPop');if(p&&!p.contains(e.target)&&!(b&&b===pB))closePop();if(!b||b.disabled||!b.closest('.bx')||!A[b.dataset.bx])return;A[b.dataset.bx](b)});
document.addEventListener('input',e=>{ const t=e.target;if(t.id==='bcQ'&&t.closest('.bx')){BC.q=t.value;const x=one('#bxT');if(x)x.innerHTML=bcTbl();return}
 if(!C||!t.closest||!t.closest('#bxOv'))return;
 if(t.id==='bxRq'){const q=t.value.trim().toLowerCase();all('#bxTe tbody tr[data-i]').forEach(r=>{r.hidden=!!q&&!r.textContent.toLowerCase().includes(q)});return}
 const td=t.closest('td[contenteditable]');if(td){tblRead(td);return}
 const k=t.dataset.in;if(!k)return;const clr=x=>{if(C.err[x]&&t.value.trim()){delete C.err[x];t.removeAttribute('aria-invalid');const m=one('#bxE'+x);if(m)m.remove()}};
 if(k==='sn'||k==='sj'){const i=+t.dataset.i;C.sg[i][k==='sn'?0:1]=t.value;if(k==='sn'){clr('s'+i);const g=(C.gl||[]).find(x=>x.nama===t.value);if(g&&g.jabatan&&i===1){C.sg[i][1]=g.jabatan;const j=one('#bxOv [data-in=sj][data-i="1"]');if(j)j.value=g.jabatan}}}
 else if(k.startsWith('f.'))C.f[k.slice(2)]=t.value;else{C.r[k]=t.value;clr(k)}
 C.dirty=true;pvLater()});
document.addEventListener('paste',e=>{const t=e.target.closest&&e.target.closest('#bxTe td[contenteditable]');if(!t)return;e.preventDefault();document.execCommand('insertText',false,(e.clipboardData.getData('text/plain')||'').replace(/\s+/g,' ').trim())});
document.addEventListener('keydown',e=>{ const p=one('#bxPop');
 if(C&&e.key==='Enter'&&e.target.closest&&e.target.closest('#bxTe td')){e.preventDefault();e.target.blur();return}
 if(e.key==='Escape'){if(p){e.stopPropagation();closePop(1);return}if(C){e.stopPropagation();closeMake()}return}
 if(p&&(e.key==='ArrowDown'||e.key==='ArrowUp')&&e.target.type!=='date'){const l=all('.bx-o',p).filter(x=>!x.disabled);if(!l.length)return;const i=l.indexOf(document.activeElement);e.preventDefault();l[(i+(e.key==='ArrowDown'?1:-1)+l.length)%l.length].focus()}
 if(e.key==='Tab'&&C){const l=all('#bxOv button,#bxOv input,#bxOv select,#bxOv textarea,#bxOv [contenteditable],#bxOv [tabindex="0"]').filter(x=>x.offsetParent&&!x.disabled),a=l[0],z=l[l.length-1];if(!l.length)return;if(e.shiftKey&&document.activeElement===a){e.preventDefault();z.focus()}else if(!e.shiftKey&&document.activeElement===z){e.preventDefault();a.focus()}}},true);
let ww=innerWidth;window.addEventListener('resize',()=>{if(innerWidth!==ww)closePop();ww=innerWidth;if(C)tabsSync()});

/* ---------- sambungan ke navigasi lama ---------- */
const tabsEl=one('#tabs');
tabsEl.addEventListener('click',e=>{ const h=e.target.closest('.tg-h');if(!h||h.closest('.tg').dataset.l!==G||!hubOn())return;e.stopPropagation();e.preventDefault();openHub()},true);
const drop=()=>{BC.data=null;SR.data=null;U.err=''};
const oGo=goPage;goPage=function(p){closePop();if(p===S.page&&isBA(p))drop();return oGo.apply(this,arguments)};
const oRender=render;render=function(){if(S.page===HUB){if(hubOn())hub();return}return oRender.apply(this,arguments)};
const oReset=fcResetSession;fcResetSession=function(){closePop();if(C){C.busy=false;killMake()}drop();Object.assign(U,{hub:'',todo:false,hubR:null,D:{},L:null,Le:'',pg:'',carry:null});return oReset.apply(this,arguments)};
document.addEventListener('click',e=>{if(e.target.closest&&e.target.closest('#fcRefreshBtn')){drop();U.hubR=null}},true);
})();
