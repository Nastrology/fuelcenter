/* Monitoring Intank 3D — khusus sensor live, di bawah Posisi stock administrasi.
   Angka sensor dibaca dari respons dashboard (field sensor di snap maintank
   atau daftar intank/sensor di respons). Administrasi tidak ditampilkan di sini. */
(function(){
  "use strict";
  function esc2(v){ return typeof esc==="function"?esc(v):String(v==null?"":v).replace(/[&<>"']/g,function(c){return{"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c];}); }
  function n02(v){ return typeof n0==="function"?n0(v):Math.round(Number(v)||0).toString().replace(/\B(?=(\d{3})+(?!\d))/g,"."); }
  /* Angka sensor server live bisa desimal titik (510923.97) atau format
     Indonesia (510.923,97). Titik desimal jangan dibuang: dulu 510923.97
     terbaca 51.092.397 L = 9374,8%. Angka JS dipakai apa adanya. */
  function num(v){
    if(v==null||v==="") return null;
    if(typeof v==="number") return isFinite(v)?v:null;
    var s=String(v).trim().replace(/\s+/g,""), n;
    if(s.indexOf(".")>=0&&s.indexOf(",")>=0)
      s=s.lastIndexOf(",")>s.lastIndexOf(".")?s.replace(/\./g,"").replace(",","."):s.replace(/,/g,"");
    else if(s.indexOf(",")>=0)
      s=(s.match(/,/g)||[]).length>1?s.replace(/,/g,""):s.replace(",",".");
    else if(/^-?\d{1,3}(\.\d{3})+$/.test(s))
      s=s.replace(/\./g,""); /* 510.923 = ribuan Indonesia */
    n=Number(s); return isFinite(n)?n:null;
  }
  function pick(o,keys){ if(!o) return null; for(var i=0;i<keys.length;i++){ if(o[keys[i]]!=null&&o[keys[i]]!=="") return o[keys[i]]; } return null; }

  /* Satu tangki: {kode, cap, sensor (liter|null), waktu, offline} */
  function tankData(o,R){
    var src=o||{};
    var list=(R&&(R.intank||R.sensor||R.sensors||R.sensorLive))||null;
    if(list){
      var found=null;
      if(Array.isArray(list)) found=list.filter(function(x){ return x&&(x.kode===o.kode||x.id===o.kode||x.storage===o.kode||x.tangki===o.kode); })[0];
      else found=list[o.kode];
      if(found) src=Object.assign({},o,typeof found==="object"?found:{sensor:found});
    }
    var nested=pick(src,["sensor","intank","live"]);
    var box=(nested&&typeof nested==="object")?nested:src;
    /* script ini ikut dimuat HP penerima: hindari sintaks baru, WebView lama bisa error */
    var liter=num(pick(box,["liter","volume","qty","nilai","sensorLiter","sensor_liter","levelLiter","stok","stock"]));
    if(liter==null) liter=num(pick(src,["sensorLiter","sensor_liter","sensorLive","sensor_live","levelSensor","volumeSensor","intankLiter"]));
    if(liter==null) liter=(typeof nested==="number"||typeof nested==="string"?num(nested):null);
    var waktu=pick(box,["waktu","time","jam","updatedAt","updated_at","terakhir","lastAt","last_at"]);
    if(waktu==null) waktu=pick(src,["sensorWaktu","sensor_waktu","sensorTime","sensor_time","intankWaktu"]);
    var statusRaw=pick(box,["status","kondisi"]);
    if(statusRaw==null) statusRaw=pick(src,["sensorStatus","sensor_status"]);
    var status=String(statusRaw==null?"":statusRaw).toLowerCase();
    var offline=/offline|mati|putus/.test(status)||src.sensorOffline===true||box.offline===true;
    if(waktu&&/^\d{4}-\d{2}-\d{2}/.test(String(waktu))){ var m=String(waktu).match(/(\d{2}):(\d{2})/); if(m) waktu=m[1]+"."+m[2]; }
    return {kode:o.kode,cap:Number(o.cap)||0,sensor:liter,waktu:waktu?String(waktu):"",offline:offline};
  }

  function css(){
    if(document.getElementById("fcIntankCss")) return;
    var s=document.createElement("style"); s.id="fcIntankCss";
    s.textContent=[
      ".intank3d{margin-top:26px;margin-bottom:18px}",
      ".intank3d .sec-l{display:flex;align-items:center;gap:9px;flex-wrap:wrap}",
      ".intank3d .live-dot{width:9px;height:9px;border-radius:50%;background:#22a35f;box-shadow:0 0 0 0 rgba(34,163,95,.5);animation:itkPulse 2.2s infinite}",
      "@keyframes itkPulse{70%{box-shadow:0 0 0 8px rgba(34,163,95,0)}100%{box-shadow:0 0 0 0 rgba(34,163,95,0)}}",
      ".itk-grid{display:grid;grid-template-columns:repeat(5,1fr);gap:14px}",
      "@media(max-width:1080px){.itk-grid{grid-template-columns:repeat(3,1fr)}}",
      "@media(max-width:640px){.itk-grid{grid-template-columns:repeat(2,1fr);gap:10px}.itk-card:last-child{grid-column:span 2}.itk-card:last-child .itk-scene{max-width:250px;margin:0 auto}}",
      ".itk-card{background:var(--card,#fff);border:1px solid var(--line,#e4e0d8);border-radius:18px;overflow:hidden;box-shadow:0 1px 3px rgba(30,25,15,.07),0 8px 24px rgba(30,25,15,.05)}",
      ".itk-scene{display:block;width:100%;height:auto}",
      ".itk-info{padding:10px 14px 14px;text-align:center}",
      ".itk-top{display:flex;align-items:baseline;justify-content:center;gap:9px;flex-wrap:wrap}",
      ".itk-name,.itk-pct{font-size:23px;font-weight:700;letter-spacing:.03em;font-variant-numeric:tabular-nums}",
      ".itk-badge{display:inline-flex;align-items:center;gap:5px;font-size:12px;font-weight:700;border-radius:999px;padding:3px 10px;margin-top:6px}",
      ".itk-badge i{width:7px;height:7px;border-radius:50%;background:currentColor}",
      ".itk-badge.ok{color:#177a4c;background:#e2f4ea}.itk-badge.off{color:#c62f24;background:#fbe9e7}.itk-badge.mute{color:#6f757d;background:#eef0f2}",
      ".itk-nums{margin-top:9px;display:grid;gap:3px;font-size:13px;color:var(--muted,#6f757d)}",
      ".itk-nums b{color:var(--ink,#1d2126);font-weight:600;font-variant-numeric:tabular-nums}",
      ".itk-wave{animation:itkWave 3.4s linear infinite}",
      ".itk-wave2{animation:itkWave 5.2s linear infinite reverse}",
      "@keyframes itkWave{to{transform:translateX(-190px)}}",
      ".itk-bubble{animation:itkRise linear infinite}",
      "@keyframes itkRise{0%{transform:translateY(0);opacity:0}12%{opacity:.5}82%{opacity:.45}100%{transform:translateY(-90px);opacity:0}}",
      "@media(prefers-reduced-motion:reduce){.itk-wave,.itk-wave2,.itk-bubble,.intank3d .live-dot{animation:none}}"
    ].join("\n");
    document.head.appendChild(s);
  }

  function wavePath(y,amp){
    var d="M-190 "+y;
    for(var x=-190;x<450;x+=95){ d+=" Q "+(x+24)+" "+(y-amp)+" "+(x+48)+" "+y+" T "+(x+95)+" "+y; }
    return d+" L450 262 L-190 262 Z";
  }

  function tankSVG(t,i){
    var pct=t.sensor!=null&&t.cap?t.sensor/t.cap*100:null;
    var p=pct==null?0:Math.max(0,Math.min(100,pct));
    var y=246-(p/100)*(246-90);
    var trees="",tx=[6,34,62,92,122,152,182,212,240],tr=[30,38,30,42,34,40,30,38,28];
    for(var k=0;k<tx.length;k++) trees+='<circle cx="'+tx[k]+'" cy="'+(26-(k%3)*7)+'" r="'+tr[k]+'" fill="'+(k%2?"#2e5d3a":"#38694a")+'"/>';
    var posts="",postsF="";
    for(var j=0;j<16;j++){ var a=j/16*Math.PI*2,sin=Math.sin(a),x=130+92*Math.cos(a),ye=74+20*sin;
      var line='<line x1="'+x.toFixed(1)+'" y1="'+ye.toFixed(1)+'" x2="'+x.toFixed(1)+'" y2="'+(ye-36).toFixed(1)+'" stroke="#e8a90c" stroke-width="3" stroke-linecap="round"/>';
      if(sin>0.02) postsF+=line; else if(sin<-0.02) posts+=line; }
    var bubbles="",bx=[62,88,116,142,168,196];
    for(var b=0;b<bx.length;b++) bubbles+='<circle class="itk-bubble" cx="'+bx[b]+'" cy="240" r="'+(2.2+(b%3))+'" fill="#fff7e0" opacity="0" style="animation-duration:'+(4.6+b*0.5)+'s;animation-delay:'+(b*0.9+i*0.4)+'s"/>';
    var rungs=""; for(var r=0;r<9;r++) rungs+='<line x1="231" y1="'+(96+r*17)+'" x2="241" y2="'+(96+r*17)+'" stroke="#e8a90c" stroke-width="2.6"/>';
    var seams=""; [128,172,214].forEach(function(sy){ seams+='<path d="M35 '+sy+' A95 17 0 0 0 225 '+sy+'" fill="none" stroke="rgba(90,100,110,.28)" stroke-width="1.4"/>'; });
    return '<svg class="itk-scene" viewBox="0 0 260 300" role="img" aria-label="Tangki '+esc2(t.kode)+' level sensor '+(pct==null?"belum ada":Math.round(pct)+"%")+'">'
      +'<defs>'
      +'<linearGradient id="itkSky'+i+'" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#bfe0f2"/><stop offset=".55" stop-color="#e8f2ec"/><stop offset="1" stop-color="#dfe5da"/></linearGradient>'
      +'<linearGradient id="itkBody'+i+'" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#cdd3d9"/><stop offset=".14" stop-color="#f4f6f7"/><stop offset=".42" stop-color="#ffffff"/><stop offset=".78" stop-color="#eef1f3"/><stop offset="1" stop-color="#bcc4cc"/></linearGradient>'
      +'<linearGradient id="itkLiq'+i+'" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f6b73c"/><stop offset=".35" stop-color="#e08a12"/><stop offset="1" stop-color="#a85a06"/></linearGradient>'
      +'<linearGradient id="itkShade'+i+'" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="rgba(60,30,0,.34)"/><stop offset=".18" stop-color="rgba(60,30,0,0)"/><stop offset=".8" stop-color="rgba(60,30,0,0)"/><stop offset="1" stop-color="rgba(60,30,0,.38)"/></linearGradient>'
      +'<linearGradient id="itkConc'+i+'" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#c9cbc6"/><stop offset="1" stop-color="#9fa29c"/></linearGradient>'
      +'<clipPath id="itkClip'+i+'"><path d="M35 74 L35 246 A95 18 0 0 0 225 246 L225 74 A95 22 0 0 1 35 74 Z"/></clipPath>'
      +'</defs>'
      +'<rect width="260" height="300" fill="url(#itkSky'+i+')"/>'+trees
      +'<rect y="238" width="260" height="62" fill="#cfd0c9"/><ellipse cx="130" cy="256" rx="112" ry="15" fill="rgba(70,70,60,.22)"/>'
      +posts+'<path d="M38 38 A92 20 0 0 1 222 38" fill="none" stroke="#f2b705" stroke-width="3.4" stroke-linecap="round"/>'
      +'<path d="M38 56 A92 20 0 0 1 222 56" fill="none" stroke="#f2b705" stroke-width="3.4" stroke-linecap="round"/>'
      +'<ellipse cx="130" cy="74" rx="95" ry="22" fill="url(#itkBody'+i+')" stroke="#b9c0c8" stroke-width="1.4"/>'
      +'<path d="M38 72 Q130 34 222 72" fill="none" stroke="rgba(120,130,140,.35)" stroke-width="1.4"/>'
      +'<rect x="96" y="42" width="26" height="12" rx="3" fill="#e8ecee" stroke="#aeb7bf"/><ellipse cx="109" cy="42" rx="13" ry="4" fill="#f7f9fa" stroke="#aeb7bf"/>'
      +'<line x1="172" y1="58" x2="172" y2="46" stroke="#8a4a3a" stroke-width="4"/><circle cx="172" cy="40" r="10" fill="none" stroke="#c62f24" stroke-width="3.4"/>'
      +'<path d="M162 40 H182 M172 30 V50 M165 33 L179 47 M179 33 L165 47" stroke="#c62f24" stroke-width="2.2"/>'
      +'<path d="M35 74 L35 246 A95 18 0 0 0 225 246 L225 74" fill="url(#itkBody'+i+')"/>'
      +(pct==null?"":'<g clip-path="url(#itkClip'+i+')">'
        +'<path class="itk-wave2" fill="#ffd98a" opacity=".45" d="'+wavePath(y-3,5)+'"/>'
        +'<path class="itk-wave" fill="url(#itkLiq'+i+')" opacity=".94" d="'+wavePath(y,6)+'"/>'
        +bubbles
        +'<rect x="35" y="60" width="190" height="205" fill="url(#itkShade'+i+')"/>'
        +'<rect x="52" y="60" width="20" height="205" fill="rgba(255,255,255,.20)"/></g>')
      +seams
      +'<path d="M35 74 L35 246 A95 18 0 0 0 225 246 L225 74" fill="none" stroke="#aeb7bf" stroke-width="1.6"/>'
      +'<line x1="35" y1="90" x2="225" y2="90" stroke="rgba(198,47,36,.55)" stroke-width="1.6" stroke-dasharray="6 5"/>'
      +'<text x="40" y="85" font-size="10.5" font-weight="700" fill="#c62f24">100%</text>'
      +'<path d="M56 66 L56 248" stroke="#8a4a3a" stroke-width="5" stroke-linecap="round"/>'
      +'<path d="M204 66 L204 248" stroke="#7d8791" stroke-width="4" stroke-linecap="round"/>'
      +'<line x1="231" y1="88" x2="231" y2="248" stroke="#e8a90c" stroke-width="3"/><line x1="241" y1="88" x2="241" y2="248" stroke="#e8a90c" stroke-width="3"/>'+rungs
      +postsF+'<path d="M38 38 A92 20 0 0 0 222 38" fill="none" stroke="#f2b705" stroke-width="3.4" stroke-linecap="round"/>'
      +'<path d="M38 56 A92 20 0 0 0 222 56" fill="none" stroke="#f2b705" stroke-width="3.4" stroke-linecap="round"/>'
      +'<path d="M8 262 L252 262 L252 292 L8 292 Z" fill="url(#itkConc'+i+')"/>'
      +'<path d="M8 262 L252 262" stroke="#8f938e" stroke-width="3"/>'
      +'<path d="M20 292 L240 292" stroke="rgba(90,95,90,.35)" stroke-width="2"/>'
      +'</svg>';
  }

  function card(t,i){
    var pct=t.sensor!=null&&t.cap?t.sensor/t.cap*100:null;
    var pctTxt=pct==null?"—":(Math.round(pct*10)/10).toString().replace(".",",")+"%";
    var badge=t.sensor==null?'<span class="itk-badge mute"><i></i>Sensor belum terhubung</span>'
      :t.offline?'<span class="itk-badge off"><i></i>Sensor offline'+(t.waktu?" · terakhir "+esc2(t.waktu):"")+'</span>'
      :'<span class="itk-badge ok"><i></i>Sensor live'+(t.waktu?" "+esc2(t.waktu):"")+'</span>';
    return '<article class="itk-card">'+tankSVG(t,i)
      +'<div class="itk-info"><div class="itk-top"><span class="itk-name">'+esc2(t.kode)+'</span><span class="itk-pct">'+pctTxt+'</span></div>'
      +badge
      +'<div class="itk-nums"><span>Sensor <b>'+(t.sensor==null?"belum ada":n02(t.sensor)+" L")+'</b></span>'
      +'<span>Kapasitas <b>'+n02(t.cap)+' L</b></span></div></div></article>';
  }

  window.FCintankData=tankData;
  window.FCintankHTML=function(MT,R){
    css();
    var tanks=(MT||[]).map(function(o){ return tankData(o,R); });
    if(!tanks.length) return "";
    return '<section class="intank3d" aria-label="Monitoring Intank">'
      +'<div class="sec-l"><span class="live-dot" aria-hidden="true"></span>Monitoring Intank<small>khusus sensor live</small></div>'
      +'<div class="itk-grid">'+tanks.map(card).join("")+'</div></section>';
  };
})();
