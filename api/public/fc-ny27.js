/* Tema tahun baru 2027. Aktif sendiri 31 Des 2026 00.01 sampai 1 Jan 2027 24.00 WITA, di luar itu file ini tidak melakukan apa-apa.
   31 Des: hitung mundur. 1 Jan: angka flowmeter berputar ke 2027 + kembang api. Boleh dihapus setelah 2 Jan 2027
   (file ini, baris script di index.html, dan rutenya di server.js). */
(function () {
  'use strict';
  var MULAI = Date.UTC(2026, 11, 30, 16, 1), GANTI = Date.UTC(2026, 11, 31, 16, 0), SELESAI = Date.UTC(2027, 0, 1, 16, 0);
  function fase(t) { return t < MULAI || t >= SELESAI ? '' : t < GANTI ? 'menuju' : 'baru'; }
  function sisa(t) { var s = Math.max(0, Math.ceil((GANTI - t) / 1000)), d = function (n) { return (n < 10 ? '0' : '') + n; }; return d(s / 3600 | 0) + ':' + d((s % 3600) / 60 | 0) + ':' + d(s % 60); }
  if (typeof module !== 'undefined' && module.exports) { module.exports = { fase: fase, sisa: sisa }; return; }
  if (Date.now() >= SELESAI) return;

  var CSS = ".ny27 #login{background:linear-gradient(180deg,#070d2b 0%,#13235b 55%,#3a2350 78%,#7a3a3f 100%)!important}\n.ny27 .lg-shade{display:none}\n.ny27 .lg-bg{filter:brightness(.42) saturate(.8) hue-rotate(-8deg)}\n.ny27 .lg-wm h1,.ny27 .lg-wm .tag,.ny27 .lg-head,.ny27 .lg-top small{color:#fff!important}\n.ny27 .lg-wm h1 i,.ny27 .lg-wm h1 em,.ny27 .lg-wm h1 span,.ny27 .lg-head .hl{color:#ffcf5a!important}\n.ny27 .lg-top b{color:#fff!important}\n.ny27 .lg-wm svg [stroke=\"#13235B\"]{stroke:#fff}.ny27 .lg-wm svg [fill=\"#13235B\"]{fill:#fff}\n.ny27 .lg-wm svg{filter:none!important}\n.ny27 .side{background:linear-gradient(180deg,#0b1336,#13235b)!important;border-color:#13235b!important}\n.ny27 .side *{color:#dfe5fb!important;border-color:rgba(255,255,255,.16)!important}\n.ny27 .side .sb-it.on,.ny27 .side .sb-it.active,.ny27 .side .sb-it[aria-current]{background:#e3141b!important;color:#fff!important}\n.ny27 .side .sb-it:hover,.ny27 .side .sb-it:hover *{color:#13235b!important}\n.ny27 .side .sb-it.on:hover,.ny27 .side .sb-it.active:hover,.ny27 .side .sb-it[aria-current]:hover,.ny27 .side .sb-it.on:hover *,.ny27 .side .sb-it.active:hover *,.ny27 .side .sb-it[aria-current]:hover *{background:#e3141b!important;color:#fff!important}\n.ny27 .side #themeBtn,.ny27 .side>div button:not(.sb-it):not(.lb){background:rgba(255,255,255,.1)!important}\n.ny27 .side .sb-brand,.ny27 .side>div,.ny27 .side footer{background:transparent!important}\n.nyb{position:relative;overflow:hidden;display:flex;align-items:center;gap:20px;margin:0 0 20px;padding:16px 24px;border-radius:22px;color:#fff;\n background:url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 420 90' fill='none' stroke-width='2' stroke-linecap='round'%3E%3Cpath d='M350 40L370 40' stroke='%23ffcf5a'/%3E%3Ccircle cx='375' cy='40' r='1.6' fill='%23ffcf5a'/%3E%3Cpath d='M349 45L367 53' stroke='%23ffcf5a'/%3E%3Ccircle cx='372' cy='55' r='1.6' fill='%23ffcf5a'/%3E%3Cpath d='M347 48L359 63' stroke='%23ffcf5a'/%3E%3Ccircle cx='362' cy='68' r='1.6' fill='%23ffcf5a'/%3E%3Cpath d='M342 50L347 69' stroke='%23ffcf5a'/%3E%3Ccircle cx='348' cy='75' r='1.6' fill='%23ffcf5a'/%3E%3Cpath d='M338 50L333 69' stroke='%23ffcf5a'/%3E%3Ccircle cx='332' cy='75' r='1.6' fill='%23ffcf5a'/%3E%3Cpath d='M333 48L321 63' stroke='%23ffcf5a'/%3E%3Ccircle cx='318' cy='68' r='1.6' fill='%23ffcf5a'/%3E%3Cpath d='M331 45L313 53' stroke='%23ffcf5a'/%3E%3Ccircle cx='308' cy='55' r='1.6' fill='%23ffcf5a'/%3E%3Cpath d='M330 40L310 40' stroke='%23ffcf5a'/%3E%3Ccircle cx='305' cy='40' r='1.6' fill='%23ffcf5a'/%3E%3Cpath d='M331 35L313 27' stroke='%23ffcf5a'/%3E%3Ccircle cx='308' cy='25' r='1.6' fill='%23ffcf5a'/%3E%3Cpath d='M333 32L321 17' stroke='%23ffcf5a'/%3E%3Ccircle cx='318' cy='12' r='1.6' fill='%23ffcf5a'/%3E%3Cpath d='M338 30L333 11' stroke='%23ffcf5a'/%3E%3Ccircle cx='332' cy='5' r='1.6' fill='%23ffcf5a'/%3E%3Cpath d='M342 30L347 11' stroke='%23ffcf5a'/%3E%3Ccircle cx='348' cy='5' r='1.6' fill='%23ffcf5a'/%3E%3Cpath d='M347 32L359 17' stroke='%23ffcf5a'/%3E%3Ccircle cx='362' cy='12' r='1.6' fill='%23ffcf5a'/%3E%3Cpath d='M349 35L367 27' stroke='%23ffcf5a'/%3E%3Ccircle cx='372' cy='25' r='1.6' fill='%23ffcf5a'/%3E%3Cpath d='M256 62L268 62' stroke='%23ff5a5f'/%3E%3Ccircle cx='271' cy='62' r='1.6' fill='%23ff5a5f'/%3E%3Cpath d='M255 65L266 71' stroke='%23ff5a5f'/%3E%3Ccircle cx='268' cy='73' r='1.6' fill='%23ff5a5f'/%3E%3Cpath d='M253 67L259 78' stroke='%23ff5a5f'/%3E%3Ccircle cx='261' cy='80' r='1.6' fill='%23ff5a5f'/%3E%3Cpath d='M250 68L250 80' stroke='%23ff5a5f'/%3E%3Ccircle cx='250' cy='83' r='1.6' fill='%23ff5a5f'/%3E%3Cpath d='M247 67L241 78' stroke='%23ff5a5f'/%3E%3Ccircle cx='239' cy='80' r='1.6' fill='%23ff5a5f'/%3E%3Cpath d='M245 65L234 71' stroke='%23ff5a5f'/%3E%3Ccircle cx='232' cy='73' r='1.6' fill='%23ff5a5f'/%3E%3Cpath d='M244 62L232 62' stroke='%23ff5a5f'/%3E%3Ccircle cx='229' cy='62' r='1.6' fill='%23ff5a5f'/%3E%3Cpath d='M245 59L234 53' stroke='%23ff5a5f'/%3E%3Ccircle cx='232' cy='51' r='1.6' fill='%23ff5a5f'/%3E%3Cpath d='M247 57L241 46' stroke='%23ff5a5f'/%3E%3Ccircle cx='239' cy='44' r='1.6' fill='%23ff5a5f'/%3E%3Cpath d='M250 56L250 44' stroke='%23ff5a5f'/%3E%3Ccircle cx='250' cy='41' r='1.6' fill='%23ff5a5f'/%3E%3Cpath d='M253 57L259 46' stroke='%23ff5a5f'/%3E%3Ccircle cx='261' cy='44' r='1.6' fill='%23ff5a5f'/%3E%3Cpath d='M255 59L266 53' stroke='%23ff5a5f'/%3E%3Ccircle cx='268' cy='51' r='1.6' fill='%23ff5a5f'/%3E%3Cpath d='M185 24L194 24' stroke='%239fb4ff'/%3E%3Ccircle cx='197' cy='24' r='1.6' fill='%239fb4ff'/%3E%3Cpath d='M184 27L191 32' stroke='%239fb4ff'/%3E%3Ccircle cx='193' cy='34' r='1.6' fill='%239fb4ff'/%3E%3Cpath d='M182 29L184 37' stroke='%239fb4ff'/%3E%3Ccircle cx='185' cy='40' r='1.6' fill='%239fb4ff'/%3E%3Cpath d='M178 29L176 37' stroke='%239fb4ff'/%3E%3Ccircle cx='175' cy='40' r='1.6' fill='%239fb4ff'/%3E%3Cpath d='M176 27L169 32' stroke='%239fb4ff'/%3E%3Ccircle cx='167' cy='34' r='1.6' fill='%239fb4ff'/%3E%3Cpath d='M175 24L166 24' stroke='%239fb4ff'/%3E%3Ccircle cx='163' cy='24' r='1.6' fill='%239fb4ff'/%3E%3Cpath d='M176 21L169 16' stroke='%239fb4ff'/%3E%3Ccircle cx='167' cy='14' r='1.6' fill='%239fb4ff'/%3E%3Cpath d='M178 19L176 11' stroke='%239fb4ff'/%3E%3Ccircle cx='175' cy='8' r='1.6' fill='%239fb4ff'/%3E%3Cpath d='M182 19L184 11' stroke='%239fb4ff'/%3E%3Ccircle cx='185' cy='8' r='1.6' fill='%239fb4ff'/%3E%3Cpath d='M184 21L191 16' stroke='%239fb4ff'/%3E%3Ccircle cx='193' cy='14' r='1.6' fill='%239fb4ff'/%3E%3C/svg%3E\") right center/auto 118% no-repeat,linear-gradient(100deg,#0b1336,#1b2f78)}\n.nyb>*{position:relative}.nyb b{display:block;font-size:20px;line-height:1.2}.nyb small{font-size:14px;color:#cfd8f7}\n.nyb .d{display:flex;gap:3px;flex:none}.nyb .d i{font:700 26px/38px ui-monospace,\"Fira Mono\",monospace;width:27px;text-align:center;border-radius:5px;background:linear-gradient(#000,#3a3d46 50%,#000);color:#fff}\n.nyb .d i:last-child{background:linear-gradient(#8e0c11,#e3141b 50%,#8e0c11)}\n@media(max-width:600px){.nyb{padding:12px 16px;gap:12px;margin-bottom:14px}.nyb b{font-size:16px}.nyb small{font-size:12.5px}.nyb .d i{font-size:20px;line-height:32px;width:21px}.nyb{background-position:right -170px center,0 0}}\n\n.ny-lampu{position:fixed;inset:0 0 auto;width:100%;height:auto;pointer-events:none;z-index:45}\n.ny-lampu circle{animation:nyK 1.6s infinite alternate}.ny-lampu g:nth-child(even) circle{animation-delay:-1.1s}@keyframes nyK{from{opacity:.35}to{opacity:1}}\n.ny-langit{position:fixed;inset:0;width:100%;height:100%;pointer-events:none;z-index:6;mix-blend-mode:screen}\n#nyb{margin:16px var(--ny-pad,32px) 0}#nyb[hidden]{display:none}#nyb .d i.t{background:none!important;width:9px}\n#nyBuka{position:fixed;inset:0;z-index:9500;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:3.2vh;text-align:center;color:#fff;font-family:var(--fc-font,system-ui),sans-serif;background:linear-gradient(#050920,#13235b 62%,#5a2b4d 86%,#a8433b);transition:opacity .6s}\n#nyBuka.tutup{opacity:0;pointer-events:none}#nyBuka canvas,#nyBuka .ny-tanah{position:absolute;inset:0;width:100%;height:100%}#nyBuka .ny-tanah{top:auto;height:auto}\n#nyBuka>div,#nyBuka>p,#nyBuka>img{position:relative;margin:0}#nyBuka>img{width:clamp(38px,9vmin,72px)}\n.ny-meter{background:linear-gradient(#f5f6f8,#b9bfcc 48%,#8f96a6);border-radius:3vmin;padding:2.2vmin 2.8vmin 1.4vmin;box-shadow:0 3vmin 7vmin rgba(0,0,0,.55),inset 0 2px 0 #fff;color:#0b1336}\n.ny-kaca{display:flex;gap:1.1vmin;background:#0a0c12;padding:1.4vmin;border-radius:1.6vmin;--h:22vmin}\n.ny-roda{position:relative;overflow:hidden;width:calc(var(--h)*.68);height:var(--h);border-radius:1vmin;background:#1d2029;color:#fff}\n.ny-roda::after{content:\"\";position:absolute;inset:0;background:linear-gradient(rgba(0,0,0,.8),transparent 32%,rgba(255,255,255,.14) 50%,transparent 68%,rgba(0,0,0,.8))}\n.ny-roda b{display:block;height:var(--h);font:700 calc(var(--h)*.82)/var(--h) \"Fira Mono\",ui-monospace,monospace}.ny-roda.m{background:#e3141b}\n.ny-mundur .ny-kaca{--h:min(22vmin,17vw)}.ny-mundur .ny-roda{width:calc(var(--h)*.62)}.ny-kaca u{text-decoration:none;color:#fff;font:700 calc(var(--h)*.6)/var(--h) system-ui}\n.ny-meter small{display:flex;justify-content:space-around;font-weight:700;font-size:max(11px,2.5vmin);padding:1vmin .6vmin 0}\n.ny-ucap b{display:block;font-size:clamp(24px,7.4vmin,58px);line-height:1.1;font-weight:800}.ny-ucap span{font-size:clamp(15px,3.6vmin,26px);color:#ffcf5a;font-weight:700}\n.ny-ucap{opacity:0;transform:translateY(2vh);transition:.6s}.ny-ucap.ada{opacity:1;transform:none}\n#nyBuka button{position:absolute;right:14px;top:calc(14px + env(safe-area-inset-top,0px));border:0;background:rgba(5,9,32,.6);color:#fff;border-radius:22px;min-height:44px;padding:0 18px;font:600 15px var(--fc-font,system-ui),sans-serif;cursor:pointer}\n@media(max-width:640px){#nyb{margin:12px 14px 0;flex-wrap:wrap;gap:8px 14px;background:linear-gradient(100deg,#0b1336,#1b2f78)!important}}\n@media print{.ny-lampu,.ny-langit,#nyb,#nyBuka{display:none!important}}\n@media (prefers-reduced-motion:reduce){.ny-lampu circle{animation:none}.ny-ucap,#nyBuka{transition:none}}";
  var TANAH = "<svg class=\"ny-tanah\" viewBox=\"0 0 1440 210\" preserveAspectRatio=\"xMidYMax slice\" aria-hidden=\"true\"><path d=\"M0 120 180 70l160 44 220-74 210 66 190-50 220 58 260-54v150H0Z\" fill=\"#1b1838\"/><g fill=\"#0a0c1f\"><path d=\"M0 172h1440v38H0z\"/><path d=\"M90 92h110v82H90zM216 92h110v82H216zM342 92h110v82H342zM84 86h122v8H84zM210 86h122v8H210zM336 86h122v8H336z\"/><path d=\"M980 176v-22h-14v-44q0-14 14-14h196q14 0 14 14v44h10v-52h44q10 0 14 8l16 34 18 6v26z\"/><circle cx=\"1010\" cy=\"178\" r=\"17\"/><circle cx=\"1052\" cy=\"178\" r=\"17\"/><circle cx=\"1238\" cy=\"178\" r=\"17\"/><path d=\"M720 176v-64h34v64zm34-42h12v28h8v-36l-12-12 5-5 14 14v44h-22v-24h-5z\"/></g><path d=\"M1207 112h34l12 26h-46z\" fill=\"#ffcf5a\" opacity=\".85\"/><path d=\"M727 119h20v14h-20z\" fill=\"#ffcf5a\"/></svg>";
  var root = document.documentElement, now = '', lampu, langit, banner, buka, putaran = 0, diam = window.matchMedia && matchMedia('(prefers-reduced-motion:reduce)').matches;
  function el(tag, cls, html) { var e = document.createElement(tag); if (cls) e.className = cls; if (html) e.innerHTML = html; return e; }
  function masuk() { return typeof S !== 'undefined' && !!S.user && !document.getElementById('app').classList.contains('hidden'); }
  /* orang lapangan tidak diberi animasi pembuka: mereka membuka web sambil menerima atau mengisi solar */
  function lapangan() {
    var k = 'fc.ny27.lapangan', v;
    try { if (masuk()) localStorage.setItem(k, v = S.mode !== 'GENERAL' || S.user.role === 'OPERATOR' ? '1' : '0'); else v = localStorage.getItem(k); } catch (e) { v = masuk() && S.mode !== 'GENERAL' ? '1' : '0'; }
    return v === '1';
  }

  function kembang(cv, kotak) {
    var x = cv.getContext('2d'), p = [], last = 0, jeda = 0, on = false, id = 0, W = ['#ffcf5a', '#ff5a5f', '#9fb4ff', '#ffffff', '#ff9d3c'];
    function gambar(t) {
      var w = cv.clientWidth, h = cv.clientHeight, d = Math.min(window.devicePixelRatio || 1, 2), k = Math.min(w, h) * .34, i, q, a, b, c;
      if (cv.width !== (w * d | 0) || cv.height !== (h * d | 0)) { cv.width = w * d; cv.height = h * d; }
      var dt = Math.min((t - last) / 1000, .05); last = t; x.setTransform(d, 0, 0, d, 0, 0); x.clearRect(0, 0, w, h);
      if (on && (jeda -= dt) < 0) { jeda = .35 + Math.random() * kotak.jeda; a = w * (kotak.x + Math.random() * kotak.w); b = h * (kotak.y + Math.random() * kotak.h); c = W[Math.random() * W.length | 0];
        for (i = 0; i < 84; i++) { var r = i / 84 * 6.283, v = .25 + Math.sqrt(Math.random()) * .85; p.push({ x: a, y: b, u: Math.cos(r) * v, v: Math.sin(r) * v, l: 1, c: c }); } }
      x.lineWidth = Math.max(1.3, k / 110); x.lineCap = 'round';
      for (i = 0; i < p.length; i++) { q = p[i]; q.x += q.u * k * dt; q.y += q.v * k * dt; q.v += .42 * dt; q.u *= 1 - .9 * dt; q.v *= 1 - .9 * dt; q.l -= dt * .62;
        x.globalAlpha = Math.max(q.l, 0); x.strokeStyle = q.c; x.beginPath(); x.moveTo(q.x - q.u * k * .1, q.y - q.v * k * .1); x.lineTo(q.x, q.y); x.stroke(); }
      x.globalAlpha = 1; p = p.filter(function (z) { return z.l > 0; }); id = on ? requestAnimationFrame(gambar) : 0;
    }
    return { mulai: function () { if (diam || on) return; on = true; jeda = 0; last = performance.now(); id = requestAnimationFrame(gambar); }, henti: function () { on = false; cancelAnimationFrame(id); p = []; x.clearRect(0, 0, cv.width, cv.height); } };
  }

  function tutup() { if (!buka) return; var b = buka; buka = null; putaran++; b.classList.add('tutup'); document.removeEventListener('keydown', tutup, true); setTimeout(function () { b.api.henti(); b.remove(); }, diam ? 0 : 600); }
  function pembuka() {
    tutup();
    var baru = now === 'baru', m = ++putaran, b = buka = el('div'), roda, t0;
    b.id = 'nyBuka'; b.setAttribute('role', 'presentation');
    b.innerHTML = '<canvas></canvas>' + TANAH + '<img src="/img/logo.png" alt=""><div class="ny-meter' + (baru ? '' : ' ny-mundur') + '"><div class="ny-kaca" aria-hidden="true">' +
      (baru ? [0, 1, 2, 3].map(function (i) { var h = ''; for (var n = 0; n < 21; n++) h += '<b>' + n % 10 + '</b>'; return '<div class="ny-roda' + (i === 3 ? ' m' : '') + '"><div>' + h + '</div></div>'; }).join('')
        : sisa(Date.now()).split('').map(function (c, i) { return c === ':' ? '<u>:</u>' : '<div class="ny-roda' + (i > 5 ? ' m' : '') + '"><b>' + c + '</b></div>'; }).join('')) +
      '</div><small>' + (baru ? '<span>FUELCENTER</span><span>TAHUN</span>' : '<span>JAM</span><span>MENIT</span><span>DETIK</span>') + '</small></div>' +
      '<p class="ny-ucap"><b>' + (baru ? 'Selamat Tahun Baru!' : 'Menuju Tahun Baru 2027') + '</b><span>2027 Fuel Terintegrasi</span></p><button type="button">Lewati</button>';
    document.body.appendChild(b); b.api = kembang(b.querySelector('canvas'), { x: .08, w: .84, y: .08, h: .45, jeda: .35 });
    b.onclick = tutup; document.addEventListener('keydown', tutup, true);
    var ucap = b.querySelector('.ny-ucap'), beres = function (ms) { ucap.classList.add('ada'); setTimeout(function () { if (m === putaran) tutup(); }, ms); };
    if (!baru) { requestAnimationFrame(function () { beres(5000); }); return; }
    roda = b.querySelectorAll('.ny-roda>div');
    var A = [12, 10, 12, 16], set = function (i, n) { roda[i].style.transform = 'translateY(' + (-n / 21 * 100) + '%)'; };
    if (diam) { A[3] = 17; A.forEach(function (n, i) { set(i, n); }); beres(3600); return; }
    t0 = performance.now();
    (function f(t) {
      if (m !== putaran) return; var s = Math.max(0, (t - t0) / 1000), k = Math.min(1, Math.max(0, (s - 1.9) / .9));
      A.forEach(function (n, i) { set(i, n * (1 - Math.pow(1 - Math.min(1, s / (1 + i * .16)), 3))); });
      if (k > 0) set(3, 16 + (k < .5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2));
      if (s < 2.8) requestAnimationFrame(f); else { beres(3600); b.api.mulai(); }
    })(t0);
  }

  function pasangLampu() {
    var kecil = innerWidth < 640, W = kecil ? 390 : 1440, n = kecil ? 4 : 9, s = W / n, c = ['#ffcf5a', '#ff5a5f', '#7fa0ff', '#ffffff'], h = '', i, j, t;
    for (i = 0; i < n; i++) { h += '<g><path d="M' + i * s + ' -2Q' + (i + .5) * s + ' ' + (kecil ? 11 : 26) + ' ' + (i + 1) * s + ' -2" fill="none" stroke="#0b1336" stroke-width="1.5"/>';
      for (j = 1; j < 5; j++) { t = j / 5; h += '<circle cx="' + (i + t) * s + '" cy="' + (-2 * (1 - t) * (1 - t) + (kecil ? 22 : 52) * t * (1 - t) - 2 * t * t + (kecil ? 2 : 4)) + '" r="' + (kecil ? 2.6 : 4.2) + '" fill="' + c[(i + j) % 4] + '" stroke="#0b1336" stroke-opacity=".35"/>'; } h += '</g>'; }
    lampu.innerHTML = '<svg viewBox="0 0 ' + W + ' 40" style="display:block;width:100%" aria-hidden="true">' + h + '</svg>';
  }
  function nyala() {
    var st = el('style'); st.id = 'nyCss'; st.textContent = CSS; document.head.appendChild(st); root.classList.add('ny27');
    lampu = el('div', 'ny-lampu'); document.body.appendChild(lampu); pasangLampu(); window.addEventListener('resize', pasangLampu);
    langit = el('canvas', 'ny-langit'); document.body.appendChild(langit); langit.api = kembang(langit, { x: .04, w: innerWidth < 960 ? .92 : .54, y: .03, h: innerWidth < 960 ? .2 : .3, jeda: 1.5 });
    banner = el('div', 'nyb'); banner.id = 'nyb'; banner.hidden = true; var pg = document.getElementById('page'); pg.parentNode.insertBefore(banner, pg);
  }
  function mati() { tutup(); langit.api.henti(); [document.getElementById('nyCss'), lampu, langit, banner].forEach(function (e) { e.remove(); }); window.removeEventListener('resize', pasangLampu); root.classList.remove('ny27'); clearInterval(jam); }
  function angka(kotak, txt) { var b = kotak.children, i; for (i = 0; i < txt.length; i++) { var e = b[i].querySelector('b') || b[i]; if (e.textContent === txt[i]) continue;
    /* roda flowmeter: angka baru turun dari atas menggantikan yang lama */
    if (e !== b[i] && !diam && b[i].animate) { b[i].innerHTML = '<div><b>' + txt[i] + '</b><b>' + e.textContent + '</b></div>'; b[i].firstChild.animate([{ transform: 'translateY(-50%)' }, { transform: 'none' }], { duration: 420, easing: 'cubic-bezier(.3,.1,.2,1)' }); }
    else e.textContent = txt[i]; } }
  function isiBanner() {
    var baru = now === 'baru', txt = baru ? '2027' : sisa(Date.now());
    banner.innerHTML = '<div class="d" aria-hidden="true">' + txt.split('').map(function (c) { return '<i' + (c === ':' ? ' class="t"' : '') + '>' + c + '</i>'; }).join('') + '</div><div><b>' + (baru ? 'Selamat Tahun Baru 2027!' : 'Menuju Tahun Baru 2027') + '</b><small>' + (baru ? '2027 Fuel Terintegrasi' : 'Makasih buat kerja kerasnya di 2026') + '</small></div>';
  }
  function sibuk() { var a = document.activeElement; return !!document.querySelector('#modalRoot .modal') || (a && /^(INPUT|SELECT|TEXTAREA)$/.test(a.tagName) && a.id !== 'lu') || !!(document.getElementById('lp') || {}).value; }
  /* sekali per buka web dan per fase: refresh tidak mengulang */
  function cobaPembuka(awal) {
    var k = 'fc.ny27.' + now; try { if (sessionStorage.getItem(k)) return; } catch (e) { if (!awal) return; }
    if (lapangan() || document.hidden || (!awal && sibuk())) return;
    try { sessionStorage.setItem(k, '1'); } catch (e) {} pembuka();
  }
  function detak(awal) {
    var f = fase(Date.now()), ganti = f !== now;
    if (ganti && !f) { now = ''; mati(); return; }
    if (!f) return;
    if (ganti) { if (!now) nyala(); now = f; tutup(); isiBanner(); }
    var m = masuk(); banner.hidden = !m || !(lapangan() || S.page === 'dash');
    if (!m && now === 'baru' && !document.hidden && !buka) langit.api.mulai(); else langit.api.henti();
    if (now === 'menuju') { var t = sisa(Date.now()); angka(banner.firstChild, t); if (buka && buka.querySelector('.ny-mundur')) angka(buka.querySelector('.ny-kaca'), t); }
    if (awal || ganti || Date.now() % 5000 < 1000) cobaPembuka(awal === true);
  }
  var jam = setInterval(function () { try { detak(); } catch (e) { clearInterval(jam); if (window.console) console.error('tema 2027', e); } }, 1000);
  try { detak(true); } catch (e) { clearInterval(jam); if (window.console) console.error('tema 2027', e); }
})();
