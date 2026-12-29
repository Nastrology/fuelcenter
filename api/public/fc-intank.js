/* Monitoring Intank 3D — khusus sensor live, di bawah Posisi stock administrasi.
   Angka sensor dibaca dari respons dashboard (field sensor di snap maintank
   atau daftar intank/sensor di respons). Administrasi tidak ditampilkan di sini. */
(function(){
  "use strict";
  function esc2(v){ return typeof esc==="function"?esc(v):String(v==null?"":v).replace(/[&<>"']/g,function(c){return{"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c];}); }
  function n02(v){ return typeof n0==="function"?n0(v):Math.round(Number(v)||0).toString().replace(/\B(?=(\d{3})+(?!\d))/g,"."); }
  function num(v){ if(v==null||v==="") return null; var n=Number(String(v).replace(/\./g,"").replace(",",".")); return isFinite(n)?n:null; }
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
      ".intank3d{margin:26px 0 22px}",
      ".intank3d .sec-l{display:flex;align-items:center;gap:9px;flex-wrap:wrap}",
      ".intank3d .live-dot{width:9px;height:9px;border-radius:50%;background:#22a35f;box-shadow:0 0 0 0 rgba(34,163,95,.5);animation:itkPulse 2.2s infinite}",
      "@keyframes itkPulse{70%{box-shadow:0 0 0 8px rgba(34,163,95,0)}100%{box-shadow:0 0 0 0 rgba(34,163,95,0)}}",
      ".itk-grid{display:grid;grid-template-columns:repeat(5,1fr);gap:14px}",
      "@media(max-width:1080px){.itk-grid{grid-template-columns:repeat(3,1fr)}}",
      "@media(max-width:640px){.itk-grid{grid-template-columns:repeat(2,1fr);gap:10px}.itk-card:last-child{grid-column:span 2}.itk-card:last-child .itk-scene{padding:10px calc(50% - 125px) 0}}",
      ".itk-card{background:var(--card,#fff);border:1px solid var(--line,#e4e0d8);border-radius:18px;overflow:hidden;box-shadow:0 1px 3px rgba(30,25,15,.07),0 8px 24px rgba(30,25,15,.05)}",
      ".itk-scene{display:block;width:100%;height:auto;box-sizing:border-box;padding:10px 6px 0;background:linear-gradient(#e6eef3,#f6f7f6 70%,#e9eae7)}.itk-scene.off image,.itk-scene.off ellipse{opacity:.72}",
      ".itk-info{padding:10px 14px 14px;text-align:center}",
      ".itk-top{display:flex;align-items:baseline;justify-content:center;gap:9px;flex-wrap:wrap}",
      ".itk-name,.itk-pct{font-size:23px;font-weight:700;letter-spacing:.03em;font-variant-numeric:tabular-nums}",
      ".itk-badge{display:inline-flex;align-items:center;gap:5px;font-size:12px;font-weight:700;border-radius:999px;padding:3px 10px;margin-top:6px}",
      ".itk-badge i{width:7px;height:7px;border-radius:50%;background:currentColor}",
      ".itk-badge.ok{color:#177a4c;background:#e2f4ea}.itk-badge.off{color:#c62f24;background:#fbe9e7}.itk-badge.mute{color:#6f757d;background:#eef0f2}",
      ".itk-nums{margin-top:9px;display:grid;gap:3px;font-size:13px;color:var(--muted,#6f757d)}",
      ".itk-nums b{color:var(--ink,#1d2126);font-weight:600;font-variant-numeric:tabular-nums}",
      ".itk-wave{animation:itkWave 3.6s ease-in-out infinite alternate}",
      ".itk-wave2{animation:itkGlow 5.4s ease-in-out infinite alternate}",
      "@keyframes itkWave{from{transform:translateY(-3px)}to{transform:translateY(3px)}}@keyframes itkGlow{from{transform:translateX(-40px)}to{transform:translateX(110px)}}",
      "@media(prefers-reduced-motion:reduce){.itk-wave,.itk-wave2,.intank3d .live-dot{animation:none}}"
    ].join("\n");
    document.head.appendChild(s);
  }

  /* Gambar tangki = hasil render 3D (img/intank-kosong.webp + potongan solar penuh img/intank-solar.webp,
     kamera sama persis). Level sensor cuma memotong gambar solar + menaruh permukaan elips di tinggi yang pas. */
  var CX=420, RX=272, RY=65.8, Y100=239, Y0=579;
  function tankSVG(t,i){
    var pct=t.sensor!=null&&t.cap?t.sensor/t.cap*100:null;
    var p=pct==null?0:Math.max(0,Math.min(100,pct));
    var y=Y0-(p/100)*(Y0-Y100), L=CX-RX, R=CX+RX, marks="";
    [0,25,50,75,100].forEach(function(m){ var my=(Y0-(m/100)*(Y0-Y100)+42).toFixed(1);
      marks+='<line x1="188" x2="201" y1="'+my+'" y2="'+my+'" stroke="#5b6570" stroke-width="3"/>'
        +(m&&m%50===0?'<text x="183" y="'+(Number(my)+8)+'" text-anchor="end" font-size="23" font-weight="700" fill="#4a535d">'+m+'</text>':''); });
    var isi=pct==null||p<=0?"":'<g clip-path="url(#itkWin'+i+')"><g class="itk-wave"'+(t.offline?' style="animation:none"':'')+'>'
      +'<g clip-path="url(#itkLvl'+i+')"><image href="/img/intank-solar.webp" x="200" y="262" width="440" height="390" preserveAspectRatio="none"/></g>'
      +'<ellipse cx="'+CX+'" cy="'+y.toFixed(1)+'" rx="'+RX+'" ry="'+RY+'" fill="url(#itkTop'+i+')"/>'
      +'<ellipse class="itk-wave2" cx="'+(CX-40)+'" cy="'+(y+6).toFixed(1)+'" rx="150" ry="27" fill="url(#itkGlow'+i+')"/>'
      +'<path d="M'+L+' '+y.toFixed(1)+' A'+RX+' '+RY+' 0 0 0 '+R+' '+y.toFixed(1)+'" fill="none" stroke="#ffe0a3" stroke-width="4" opacity=".9"/>'
      +'</g></g>';
    return '<svg class="itk-scene'+(t.offline?" off":"")+'" viewBox="0 0 840 772" role="img" aria-label="Tangki '+esc2(t.kode)+' level sensor '+(pct==null?"belum ada":Math.round(pct)+"%")+'">'
      +'<defs><clipPath id="itkWin'+i+'"><path d="M212 279 A280 67.7 0 0 0 628 279 L628 613 A280 67.7 0 0 1 212 613 Z"/></clipPath>'
      +'<clipPath id="itkLvl'+i+'"><path d="M'+L+' '+y.toFixed(1)+' A'+RX+' '+RY+' 0 0 0 '+R+' '+y.toFixed(1)+' L'+R+' 772 L'+L+' 772 Z"/></clipPath>'
      +'<linearGradient id="itkTop'+i+'" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#a9640f"/><stop offset=".55" stop-color="#d98a22"/><stop offset="1" stop-color="#f6b851"/></linearGradient>'
      +'<radialGradient id="itkGlow'+i+'"><stop offset="0" stop-color="#fff3d6" stop-opacity=".55"/><stop offset="1" stop-color="#fff3d6" stop-opacity="0"/></radialGradient></defs>'
      +'<image href="/img/intank-kosong.webp" width="840" height="772"/>'+marks+isi+'</svg>';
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
