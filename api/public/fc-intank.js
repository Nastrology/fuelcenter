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
    var deviceTime=pick(box,["deviceTime","device_time","deviceDatetime","device_datetime","deviceDateTime"]);
    if(deviceTime==null) deviceTime=pick(src,["deviceTime","device_time","sensorDeviceTime"]);
    var waktu=pick(box,["waktu","time","jam","updatedAt","updated_at","terakhir","lastAt","last_at"]);
    if(waktu==null) waktu=pick(src,["sensorWaktu","sensor_waktu","sensorTime","sensor_time","intankWaktu"]);
    if(waktu==null) waktu=deviceTime;
    /* Soundingan Intank = level sensor. Server live mengirim levelCm
       (bandingSensor); bentuk lain level mm. Hanya dari server, tidak dikarang. */
    var level=num(pick(box,["level","levelMm","level_mm","levelMM","tinggi","dip","dipMm"]));
    if(level==null) level=num(pick(src,["sensorLevel","sensor_level","levelSensorMm","intankLevel"]));
    var soundingCm=num(pick(box,["levelCm","level_cm","soundingCm","sounding_cm","soundinganCm"]));
    if(soundingCm==null) soundingCm=num(pick(src,["sensorLevelCm","sensor_level_cm","intankLevelCm","soundingIntankCm"]));
    if(soundingCm==null&&level!=null) soundingCm=level/10;
    var temp=num(pick(box,["temp","temperature","suhu","tempC","temp_c"]));
    if(temp==null) temp=num(pick(src,["sensorTemp","sensor_temp","intankTemp"]));
    var statusRaw=pick(box,["status","kondisi"]);
    if(statusRaw==null) statusRaw=pick(src,["sensorStatus","sensor_status"]);
    var status=String(statusRaw==null?"":statusRaw).toLowerCase();
    var offline=/offline|mati|putus/.test(status)||src.sensorOffline===true||box.offline===true;
    if(waktu&&/^\d{4}-\d{2}-\d{2}/.test(String(waktu))){ var m=String(waktu).match(/(\d{2}):(\d{2})/); if(m) waktu=m[1]+"."+m[2]; }
    return {kode:o.kode,cap:Number(o.cap)||0,sensor:liter,waktu:waktu?String(waktu):"",deviceTime:deviceTime?String(deviceTime):(waktu?String(waktu):""),level:level,soundingCm:soundingCm,temp:temp,offline:offline};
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
      "@media(max-width:640px){.itk-grid{grid-template-columns:repeat(2,1fr);gap:10px}.itk-card:last-child{grid-column:span 2}.itk-card:last-child .itk-scene{padding:10px calc(50% - 125px) 0}}",
      ".itk-card{background:var(--card,#fff);border:1px solid var(--line,#e4e0d8);border-radius:18px;overflow:hidden;box-shadow:0 1px 3px rgba(30,25,15,.07),0 8px 24px rgba(30,25,15,.05)}",
      ".itk-scene{display:block;width:100%;height:auto;box-sizing:border-box;padding:10px 6px 0;background:linear-gradient(#e6eef3,#f6f7f6 70%,#e9eae7)}.itk-scene.off{filter:saturate(.45) opacity(.8)}",
      ".itk-info{padding:10px 14px 14px;text-align:center}",
      ".itk-top{display:flex;align-items:baseline;justify-content:center;gap:9px;flex-wrap:wrap}",
      ".itk-name,.itk-pct{font-size:23px;font-weight:700;letter-spacing:.03em;font-variant-numeric:tabular-nums}",
      ".itk-badge{display:inline-flex;align-items:center;gap:5px;font-size:12px;font-weight:700;border-radius:999px;padding:3px 10px;margin-top:6px}",
      ".itk-badge i{width:7px;height:7px;border-radius:50%;background:currentColor}",
      ".itk-badge.ok{color:#177a4c;background:#e2f4ea}.itk-badge.off{color:#c62f24;background:#fbe9e7}.itk-badge.mute{color:#6f757d;background:#eef0f2}",
      ".itk-nums{margin-top:9px;display:grid;gap:3px;font-size:13px;color:var(--muted,#6f757d);text-align:left}",
      ".itk-nums span{display:flex;justify-content:space-between;gap:8px}",
      ".itk-nums b{color:var(--ink,#1d2126);font-weight:600;font-variant-numeric:tabular-nums}",
      "@media(prefers-reduced-motion:reduce){.intank3d .live-dot{animation:none}}"
    ].join("\n");
    document.head.appendChild(s);
  }

  /* Gambar tangki = hasil render 3D (img/intank-kosong.webp + potongan solar penuh img/intank-solar.webp,
     kamera sama persis). Level sensor memotong gambar solar; ombak + gelembung digambar di atasnya (diam kalau sensor offline). */
  var CX=420, RX=272, RY=65.8, Y100=239, Y0=579;
  function diam(){ return typeof matchMedia==="function"&&matchMedia("(prefers-reduced-motion: reduce)").matches; }
  /* tepi solar melengkung mengikuti dinding tangki, ditambah ombak berjalan. f = jari-jari relatif (1 = nempel kaca) */
  function tepi(y,f,amp,ph,jenis){
    var d="",n=28;
    for(var k=0;k<=n;k++){ var u=-1+2*k/n, xx=CX+RX*f*u,
      yy=y+RY*f*Math.sqrt(Math.max(0,1-u*u))+amp*(0.72*Math.sin(u*f*5.2-ph)+0.28*Math.sin(u*f*10.4-2*ph+1));
      d+=(k?" L":"M")+xx.toFixed(1)+" "+yy.toFixed(1); }
    if(jenis==="atas") d+=" L"+(CX+RX)+" "+y.toFixed(1)+" A"+RX+" "+RY+" 0 0 0 "+(CX-RX)+" "+y.toFixed(1)+" Z";
    if(jenis==="bawah") d+=" L"+(CX+RX)+" 772 L"+(CX-RX)+" 772 Z";
    return d;
  }
  function wavy(attr,y,f,amp,ph0,dur,jenis,gerak,i){
    var v=[]; if(gerak) for(var k=0;k<=12;k++) v.push(tepi(y,f,amp,ph0+i*0.9+k/12*Math.PI*2,jenis));
    return '<path '+attr+' d="'+tepi(y,f,gerak?amp:0,ph0+i*0.9,jenis)+'">'+(gerak?'<animate attributeName="d" dur="'+dur+'s" repeatCount="indefinite" values="'+v.join(";")+'"/>':'')+'</path>';
  }
  function tankSVG(t,i){
    var pct=t.sensor!=null&&t.cap?t.sensor/t.cap*100:null;
    var p=pct==null?0:Math.max(0,Math.min(100,pct));
    var y=Y0-(p/100)*(Y0-Y100), L=CX-RX, R=CX+RX, marks="";
    [0,25,50,75,100].forEach(function(m){ var my=(Y0-(m/100)*(Y0-Y100)+42).toFixed(1);
      marks+='<line x1="188" x2="201" y1="'+my+'" y2="'+my+'" stroke="#5b6570" stroke-width="3"/>'
        +(m&&m%50===0?'<text x="183" y="'+(Number(my)+8)+'" text-anchor="end" font-size="23" font-weight="700" fill="#4a535d">'+m+'</text>':''); });
    var gerak=!t.offline&&!diam(), isi="";
    if(pct!=null&&p>0){
      var bub="",bx=[262,318,372,436,492,548,588];
      if(gerak) for(var b=0;b<bx.length;b++){ var dur=(3.4+(b%4)*0.7).toFixed(1), del=(-(b*1.3+i*0.6)).toFixed(1);
        bub+='<circle cx="'+bx[b]+'" cy="640" r="'+(5+(b%3)*2)+'" fill="#fffdf2" opacity="0"><animate attributeName="cy" from="640" to="'+(y+40).toFixed(0)+'" dur="'+dur+'s" begin="'+del+'s" repeatCount="indefinite"/>'
          +'<animate attributeName="opacity" values="0;.85;.75;0" keyTimes="0;.15;.8;1" dur="'+dur+'s" begin="'+del+'s" repeatCount="indefinite"/></circle>'; }
      isi='<g clip-path="url(#itkWin'+i+')">'
        +wavy('class="itk-wave2" fill="#f7e08e" opacity=".38"',y-9,1,13,1.1,5.2,"atas",gerak,i)
        +wavy('fill="url(#itkTop'+i+')"',y,1,13,0,3.4,"atas",gerak,i)
        +wavy('fill="none" stroke="#fff6cf" stroke-width="4" stroke-linecap="round" opacity=".55"',y,.42,8,2.2,4.2,"garis",gerak,i)
        +wavy('fill="none" stroke="#fff6cf" stroke-width="4" stroke-linecap="round" opacity=".6"',y,.72,9,4,3.8,"garis",gerak,i)
        +'<g clip-path="url(#itkLvl'+i+')"><image href="/img/intank-solar.webp" x="200" y="262" width="440" height="390" preserveAspectRatio="none"/>'+bub+'</g>'
        +wavy('class="itk-wave" fill="none" stroke="#fffbe6" stroke-width="5" opacity=".95"',y,1,13,0,3.4,"garis",gerak,i)
        +'</g>';
    }
    return '<svg class="itk-scene'+(t.offline?" off":"")+'" viewBox="0 0 840 772" role="img" aria-label="Tangki '+esc2(t.kode)+' level sensor '+(pct==null?"belum ada":Math.round(pct)+"%")+'">'
      +'<defs><clipPath id="itkWin'+i+'"><path d="M212 279 A280 67.7 0 0 0 628 279 L628 613 A280 67.7 0 0 1 212 613 Z"/></clipPath>'
      +(isi?'<clipPath id="itkLvl'+i+'">'+wavy('',y,1,13,0,3.4,"bawah",gerak,i)+'</clipPath>':'')
      +'<linearGradient id="itkTop'+i+'" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#dcb64a" stop-opacity=".78"/><stop offset=".55" stop-color="#ecc95c" stop-opacity=".82"/><stop offset="1" stop-color="#fbe594" stop-opacity=".92"/></linearGradient>'
      +'</defs>'
      +'<image href="/img/intank-kosong.webp" width="840" height="772"/>'+marks+isi+'</svg>';
  }

  function card(t,i){
    var pct=t.sensor!=null&&t.cap?t.sensor/t.cap*100:null;
    var pctTxt=pct==null?"—":(Math.round(pct*10)/10).toString().replace(".",",")+"%";
    var badge=t.sensor==null?'<span class="itk-badge mute"><i></i>Sensor belum terhubung</span>'
      :t.offline?'<span class="itk-badge off"><i></i>Sensor offline'+(t.waktu?" · terakhir "+esc2(t.waktu):"")+'</span>'
      :'<span class="itk-badge ok"><i></i>Sensor live'+(t.waktu?" "+esc2(t.waktu):"")+'</span>';
    var tankNo=String(t.kode).replace(/^FS/i,"");
    var rows='<span>Device Time : <b>'+esc2(t.deviceTime||"-")+'</b></span>'
      +'<span>Storage Tank : <b>'+esc2(tankNo)+'</b></span>'
      +'<span>Kapasitas : <b>'+n02(t.cap)+' L</b></span>'
      +'<span>Sounding Intank : <b>'+(t.soundingCm==null?"belum ada":(Math.round(t.soundingCm*10)/10).toString().replace(".",",")+" cm")+'</b></span>'
      +(t.temp!=null?'<span>Temp : <b>'+esc2(String(t.temp).replace(".",","))+'</b></span>':"")
      +'<span>Volume : <b>'+(t.sensor==null?"belum ada":n02(t.sensor)+" L")+'</b></span>';
    return '<article class="itk-card">'+tankSVG(t,i)
      +'<div class="itk-info"><div class="itk-top"><span class="itk-name">'+esc2(t.kode)+'</span><span class="itk-pct">'+pctTxt+'</span></div>'
      +badge
      +'<div class="itk-nums">'+rows+'</div></div></article>';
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
