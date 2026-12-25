/* FuelCenter — layar Penerimaan di dalam fuel-web (fase 3, PLAN.md §3.5)
 * + history penerimaan di tab Data (fase 4, PLAN.md §3.6) + pemulihan T5 (§3.4).
 * Disuntik ke app.js oleh tools/patch_fuelweb.py (patch #14) tepat sebelum eC().
 * Semua nama top-level diawali "fc" supaya tidak bertabrakan dengan bundle minified.
 * Primitif bundle yang dipakai: Ee (React), E/P/Ne/Ye/Se/Nt/$n/ia/cn/Cr/Xn/Yn/U4/W4,
 * Al/Po/Sc/Ji, ge/Pe/ve, tC/sr/jp (style), Gn/_r/At/na, dn/ee, St/fn/mt, oa/eC/ir,
 * Ic, j4/V4, Ht/be, fe, O, Uo.
 * Aturan wire (PLAN.md §3.4): event receiving disimpan sebagai {eid,type,record,
 * photos:[id1,id2],createdAt}; saat kirim Ut() menambahkan photos base64 + fcJwt.
 * Record TIDAK boleh berisi "id" (saveReceiving field=true menolak rec.id) — lihat patch #12.
 */

/* ---------- auth FuelCenter (PLAN.md §3.1) ---------- */
var fcAuth = null;
function fcCanInput(u){ return !!u && u.role === "FUELMAN" && u.mode === "RECEIVING" && u.boleh_terima === true; }
function fcJwtExp(t){
  try{
    var p = String(t).split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
    while(p.length % 4) p += "=";
    var j = JSON.parse(atob(p));
    return j.exp || 0;
  }catch(e){ return 0; }
}
/* Tukar token SS6 (dari Ht) menjadi JWT FuelCenter. Satu panggilan berjalan dalam
 * satu waktu (fcExchange.p); gagal = throw, pemanggil yang menampilkan pesannya. */
async function fcExchange(){
  if(fcExchange.p) return fcExchange.p;
  fcExchange.p = (async function(){
    var tok = await Ht.getItem(be.token);
    var si = await Ht.getItem(be.siteId);
    var sn = fe[Number(si)] ? fe[Number(si)].name : "";
    if(!tok || !sn) throw new Error("Sesi SS6 tidak ditemukan, login ulang di fuel-web.");
    var r = await fetch("/fc-api/auth/exchange", {method: "POST",
      headers: {"Content-Type": "application/json"},
      body: JSON.stringify({ss6Token: tok, siteId: sn})});
    var j = null;
    try{ j = await r.json(); }catch(e){}
    if(!r.ok) throw new Error((j && j.error) || ("Gagal tukar token (" + r.status + ")"));
    fcAuth = {token: j.token, user: j.user};
    try{
      localStorage.setItem("fuel.fcToken", j.token);
      localStorage.setItem("fuel.fcUser", JSON.stringify(j.user));
    }catch(e){}
    return fcAuth;
  })();
  try{ return await fcExchange.p; }finally{ fcExchange.p = null; }
}
/* Login aplikasi lapangan dengan password FuelCenter (yang admin buat di PENGGUNA).
 * Dipakai hanya bila login SS6 ditolak: SS6 tidak tahu password FuelCenter.
 * Sukses -> JWT FuelCenter disimpan seperti hasil exchange, token SS6 lama dibuang
 * (supaya tidak tertukar), dan profil dikembalikan untuk sesi aplikasi tanpa token SS6.
 * Gagal / server tidak terjangkau -> null, pemanggil menampilkan penolakan SS6 seperti semula. */
async function fcFieldLogin(nrp, password, ft){
  try{
    var r = await fetch("/fc-api/auth/field-login", {method: "POST",
      headers: {"Content-Type": "application/json"},
      body: JSON.stringify({nrp: nrp, password: password, ft: ft})});
    var j = null;
    try{ j = await r.json(); }catch(e){}
    if(!r.ok || !j || !j.token || !j.profile) return null;
    fcAuth = {token: j.token, user: j.user};
    try{
      localStorage.setItem("fuel.fcToken", j.token);
      localStorage.setItem("fuel.fcUser", JSON.stringify(j.user));
    }catch(e){}
    try{ await Ht.removeItem(be.token); }catch(e){}
    return j;
  }catch(e){ return null; }
}
/* JWT yang masih berlaku (>=60 detik); tukar baru bila tidak ada / hampir habis. */
async function fcGetJwt(){
  if(fcAuth && fcAuth.token && fcJwtExp(fcAuth.token) * 1000 > Date.now() + 60000) return fcAuth.token;
  try{
    var t = localStorage.getItem("fuel.fcToken");
    if(t && fcJwtExp(t) * 1000 > Date.now() + 60000){
      fcAuth = fcAuth || {token: t, user: null};
      fcAuth.token = t;
      return t;
    }
  }catch(e){}
  return (await fcExchange()).token;
}
/* Panggilan ke /fc-api/* dengan Bearer JWT. Bila 401: tukar token sekali, ulangi sekali.
 * Lempar Error dengan .status dan .perlu (untuk ?cek=1 / validasi server). */
async function fcFetch(path, opt){
  opt = opt || {};
  var call = async function(tok){
    var r = await fetch("/fc-api" + path, {method: opt.method || "GET",
      headers: {"Content-Type": "application/json", "Authorization": "Bearer " + tok},
      body: opt.body ? JSON.stringify(opt.body) : void 0});
    var j = null;
    try{ j = await r.json(); }catch(e){}
    return {st: r.status, j: j};
  };
  var res = await call(await fcGetJwt());
  if(res.st === 401){
    fcAuth = null;
    try{ localStorage.removeItem("fuel.fcToken"); }catch(e){}
    res = await call((await fcExchange()).token);
  }
  if(res.st >= 400){
    var e = new Error((res.j && res.j.error) || ("FuelCenter " + res.st));
    e.status = res.st;
    e.perlu = res.j && res.j.perlu;
    throw e;
  }
  return res.j;
}
/* Role FuelCenter dari JWT yang tersimpan (fcAuth atau localStorage).
 * Dipakai sub-tab PENERIMAAN: FUELMAN memakai ?mine=1, SCM/GL/VIEWER melihat semua. */
function fcRole(){
  if(fcAuth && fcAuth.user && fcAuth.user.role) return fcAuth.user.role;
  try{
    var u = JSON.parse(localStorage.getItem("fuel.fcUser") || "null");
    return u && u.role;
  }catch(e){ return null; }
}

/* ---------- antrean receiving di Ut() (PLAN.md §3.4, T1/T1b/N-B2/N-M1) ---------- */
/* true bila event receiving ini TIDAK boleh dikirim sekarang: sudah GAGAL (menunggu
 * perbaikan user), atau ada event receiving lebih dulu untuk jalur yang sama yang GAGAL. */
function fcSkip(l){
  if(!l || l.type !== "receiving") return false;
  if(l.recvStatus === "GAGAL") return true;
  var j = String(l.record && l.record.jalur || "").trim().toUpperCase();
  if(!j) return false;
  var idx = O.sheetbox.indexOf(l);
  for(var k = 0; k < idx; k++){
    var x = O.sheetbox[k];
    if(x.type === "receiving" && x.recvStatus === "GAGAL" &&
       String(x.record && x.record.jalur || "").trim().toUpperCase() === j) return true;
  }
  return false;
}
/* Tandai event yang tertahan ("MENUNGGU PERBAIKAN") dan bersihkan tanda itu bila
 * penghalangnya sudah tidak ada. Dipanggil di awal tiap siklus Ut(). */
function fcMarkBlocked(){
  O.sheetbox.forEach(function(l){
    if(l.type !== "receiving") return;
    if((!l.photos || l.photos.length !== 2) && l.recvStatus !== "GAGAL"){
      l.recvStatus = "GAGAL";
      l.lastError = "Foto penerimaan tidak lengkap (harus 2 foto).";
      return;
    }
    if(l.recvStatus === "MENUNGGU PERBAIKAN" && !fcSkip(l)){
      delete l.recvStatus;
      delete l.lastError;
    }else if(l.recvStatus !== "GAGAL" && fcSkip(l)){
      l.recvStatus = "MENUNGGU PERBAIKAN";
      l.lastError = "Menunggu perbaikan penerimaan sebelumnya untuk jalur " + (l.record && l.record.jalur || "");
    }
  });
}
/* Kirim satu event receiving (2 foto base64) ke /sync. Hasil: "ok" | "gagal" | "tunda".
 * "gagal" = server menolak isi event (statuses ok===false, bukan masalah sesi).
 * "tunda" = jaringan/server tidak menjawab atau masalah sesi -> biarkan antre. */
async function fcSendRecv(l, b1, b2){
  var tok;
  try{ tok = await fcGetJwt(); }catch(e){ return "tunda"; }
  var send = async function(t){
    var r = await cr({events: [{...f3(l), createdAt: l.createdAt, photos: [b1, b2], fcJwt: t}]}, 9e4);
    return r;
  };
  var once = async function(t){
    var r;
    try{ r = await send(t); }catch(e){ return "tunda"; }
    var st = (r && r.statuses) || {};
    if(st[l.eid] && st[l.eid].ok === true) return "ok";
    if(st[l.eid] && st[l.eid].ok === false){
      if(/Sesi FuelCenter/.test(st[l.eid].error || "")) return "sesi";
      l.lastError = st[l.eid].error || "Ditolak server";
      return "gagal";
    }
    if(r && (r.done || []).indexOf(l.eid) > -1) return "ok";
    return "tunda";
  };
  var R = await once(tok);
  if(R === "sesi"){
    try{
      fcAuth = null;
      var t2 = (await fcExchange()).token;
      R = await once(t2);
      if(R === "sesi") return "tunda";
    }catch(e){ return "tunda"; }
  }
  return R;
}
function fcWitaToday(){ return new Date(Date.now() + 8 * 3600e3).toISOString().slice(0, 10); }
/* Perkiraan sisa localStorage (kuota ~5 MB di Safari iOS; dihitung UTF-16 x2). */
function fcStorageFree(){
  var used = 0;
  try{
    for(var k = 0; k < localStorage.length; k++){
      var key = localStorage.key(k);
      used += (key ? key.length : 0) + ((localStorage.getItem(key) || "").length);
    }
    used *= 2;
  }catch(e){ return 0; }
  return Math.max(0, 5 * 1024 * 1024 - used);
}

/* ---------- layar Penerimaan (PLAN.md §3.5) ---------- */
function fcTerima(props){
  var session = props.session, visible = props.visible, fc = props.fc, onFc = props.onFc,
    editEvent = props.editEvent, onEditDone = props.onEditDone;
  var th = ge().C, tx = Pe(), st = ve(tC), fd = ve(sr), sy = At(), gp = na(visible), sc = Gn(), kb = _r();
  var nrp = session.profile.nrp;
  var today = fcWitaToday();
  var yesterday = new Date(Date.now() + 8 * 3600e3 - 86400000).toISOString().slice(0, 10);
  var _use = Ee.useState;
  var _t = _use(""), tgl = _t[0], setTgl = _t[1];
  var _sh = _use(1), shift = _sh[0], setShift = _sh[1];
  var _tr = _use(""), transportir = _tr[0], setTransportir = _tr[1];
  var _kap = _use(""), kapasitas = _kap[0], setKapasitas = _kap[1];
  var _doc = _use(""), noDok = _doc[0], setNoDok = _doc[1];
  var _po = _use(""), noPO = _po[0], setNoPO = _po[1];
  var _np = _use(""), nopol = _np[0], setNopol = _np[1];
  var _drv = _use(""), driver = _drv[0], setDriver = _drv[1];
  var _td = _use(""), teraD = _td[0], setTeraD = _td[1];
  var _tb = _use(""), teraB = _tb[0], setTeraB = _tb[1];
  var _vis = _use("BERSIH"), visual = _vis[0], setVisual = _vis[1];
  var _den = _use(""), density = _den[0], setDensity = _den[1];
  var _tmp = _use(""), temp = _tmp[0], setTemp = _tmp[1];
  var _jl = _use(""), jalur = _jl[0], setJalur = _jl[1];
  var _st = _use(""), tandon = _st[0], setTandon = _st[1];
  var _fa = _use(""), flowA = _fa[0], setFlowA = _fa[1];
  var _fk = _use(""), flowK = _fk[0], setFlowK = _fk[1];
  var _j1 = _use(""), jam1 = _j1[0], setJam1 = _j1[1];
  var _j2 = _use(""), jam2 = _j2[0], setJam2 = _j2[1];
  var _ket = _use(""), ket = _ket[0], setKet = _ket[1];
  var _ga = _use(""), glAppr = _ga[0], setGlAppr = _ga[1];
  var _gn = _use(""), glNote = _gn[0], setGlNote = _gn[1];
  var _ra = _use(""), revAlasan = _ra[0], setRevAlasan = _ra[1];
  var _rg = _use(""), revGL = _rg[0], setRevGL = _rg[1];
  var _p1 = _use(null), ph1 = _p1[0], setPh1 = _p1[1];
  var _p2 = _use(null), ph2 = _p2[0], setPh2 = _p2[1];
  var _c1 = _use(!1), cam1 = _c1[0], setCam1 = _c1[1];
  var _c2 = _use(!1), cam2 = _c2[0], setCam2 = _c2[1];
  var _ld = _use(!1), loading = _ld[0], setLoading = _ld[1];
  var _ck = _use(!1), checking = _ck[0], setChecking = _ck[1];
  var _bn = _use(null), banner = _bn[0], setBanner = _bn[1];
  var _tr2 = _use(!1), tried = _tr2[0], setTried = _tr2[1];
  var _cr = _use(null), cekRes = _cr[0], setCekRes = _cr[1];
  var _cf = _use(""), cekFor = _cf[0], setCekFor = _cf[1];
  var _fp = _use(null), flowPrev = _fp[0], setFlowPrev = _fp[1];
  var _un = _use([]), units = _un[0], setUnits = _un[1];
  var _jll = _use([]), jalurList = _jll[0], setJalurList = _jll[1];
  var _tdl = _use([]), tandonList = _tdl[0], setTandonList = _tdl[1];
  var _gll = _use([]), glList = _gll[0], setGlList = _gll[1];
  var _mat = _use(null), masterAt = _mat[0], setMasterAt = _mat[1];
  var _ms = _use(""), masterSrc = _ms[0], setMasterSrc = _ms[1];
  var _dm = _use(!1), draftMsg = _dm[0], setDraftMsg = _dm[1];
  var _o1 = _use(!1), openNP = _o1[0], setOpenNP = _o1[1];
  var _o2 = _use(!1), openJL = _o2[0], setOpenJL = _o2[1];
  var _o3 = _use(!1), openST = _o3[0], setOpenST = _o3[1];
  var _o4 = _use(!1), openGL = _o4[0], setOpenGL = _o4[1];
  var _o5 = _use(!1), openRG = _o5[0], setOpenRG = _o5[1];
  var _in = _use(!1), inited = _in[0], setInited = _in[1];
  var _ed = _use(null), editEid = _ed[0], setEditEid = _ed[1];
  var _oe = _use(null), oldPh = _oe[0], setOldPh = _oe[1];
  var flowARef = Ee.useRef("");
  flowARef.current = flowA;
  var draftTimer = Ee.useRef(null);
  var canInput = !(fc && fc.user && !fcCanInput(fc.user));

  var syncFc = function(){ if(fcAuth && onFc) onFc(fcAuth); };
  var formKey = function(){
    return [tgl, shift, transportir, kapasitas, noDok, noPO, nopol, driver, teraD, teraB,
      visual, density, temp, jalur, tandon, flowA, flowK, jam1, jam2, ket,
      glAppr, glNote, revAlasan, revGL].join("|");
  };
  var buildRecord = function(){
    var A = oa();
    return {tanggal: tgl, shift: shift, transportir: transportir.trim() || null,
      driver: driver.trim() || null, nopol: nopol, kapasitas: dn(kapasitas),
      no_dokumen: noDok.trim(), no_po: noPO.trim() || null,
      tera_depan: dn(teraD), tera_belakang: dn(teraB), visual: visual,
      density: dn(density), temp: dn(temp), jalur: jalur, storage: tandon,
      jam_start: jam1.trim() || null, jam_stop: jam2.trim() || null,
      flow_awal: dn(flowA), flow_akhir: dn(flowK), keterangan: ket.trim() || null,
      approval_gl: glAppr || null, catatan_approval: glNote.trim() || null,
      rev_alasan: revAlasan.trim() || null, rev_gl: revGL || null,
      lat: A ? A.lat : "", lon: A ? A.lon : "", akurasi: A ? A.acc : ""};
  };
  var firstErr = function(){
    if(!tgl) return "Isi tanggal.";
    if(tgl < yesterday || tgl > today) return "Tanggal penerimaan harus hari ini atau kemarin (WITA).";
    if(!kapasitas || dn(kapasitas) === null || dn(kapasitas) <= 0) return "Isi kapasitas / Qty DO.";
    if(!noDok.trim()) return "Isi no dokumen.";
    if(!nopol) return "Pilih no polisi.";
    if(!jalur) return "Pilih jalur bongkar.";
    if(!tandon) return "Pilih tandon.";
    if(flowA === "" || dn(flowA) === null) return "Isi flowmeter awal.";
    if(flowK === "" || dn(flowK) === null) return "Isi flowmeter akhir.";
    if(dn(flowK) < dn(flowA)) return "Flowmeter akhir lebih kecil dari awal.";
    if(jam1 && !/^([01]\d|2[0-3]):[0-5]\d$/.test(jam1)) return "Jam start tidak valid (HH:MM).";
    if(jam2 && !/^([01]\d|2[0-3]):[0-5]\d$/.test(jam2)) return "Jam stop tidak valid (HH:MM).";
    return "";
  };

  /* Nilai awal + draft (sekali, saat tab pertama dibuka). */
  Ee.useEffect(function(){
    if(!visible || inited) return;
    setInited(true);
    var h = new Date(Date.now() + 8 * 3600e3).getUTCHours();
    var dTgl = h < 5 ? yesterday : today;
    var dShift = (h >= 5 && h < 17) ? 1 : 2;
    var last = {};
    try{ last = JSON.parse(localStorage.getItem("fcrecv_last:" + nrp) || "{}") || {}; }catch(e){}
    var d = null;
    try{ d = JSON.parse(localStorage.getItem("fcrecv_draft:" + nrp) || "null"); }catch(e){}
    if(d && !editEvent && (d.noDok || d.nopol || d.kapasitas || d.flowK)){
      setTgl(d.tgl || dTgl); setShift(d.shift || dShift);
      setTransportir(d.transportir || ""); setKapasitas(d.kapasitas || "");
      setNoDok(d.noDok || ""); setNoPO(d.noPO || ""); setNopol(d.nopol || "");
      setDriver(d.driver || ""); setTeraD(d.teraD || ""); setTeraB(d.teraB || "");
      setVisual(d.visual || "BERSIH"); setDensity(d.density || ""); setTemp(d.temp || "");
      setJalur(d.jalur || ""); setTandon(d.tandon || "");
      setFlowA(d.flowA || ""); setFlowK(d.flowK || "");
      setJam1(d.jam1 || ""); setJam2(d.jam2 || "");
      setKet(d.ket || ""); setGlAppr(d.glAppr || ""); setGlNote(d.glNote || "");
      setRevAlasan(d.revAlasan || ""); setRevGL(d.revGL || "");
      setDraftMsg(true);
    }else{
      setTgl(dTgl); setShift(dShift);
      if(last.jalur) setJalur(last.jalur);
      if(last.storage) setTandon(last.storage);
    }
  }, [visible]);

  /* Perbaiki antrean GAGAL (T5, PLAN.md §3.4): isi form dari event lama, simpan
   * dengan eid yang sama. Foto yang filenya sudah hilang di HP dianggap belum
   * diambil, supaya user mengambil ulang (N-B2). */
  Ee.useEffect(function(){
    if(!editEvent) return;
    var ev = editEvent, rec = ev.record || {};
    var num = function(v){ return v === null || v === undefined || v === "" ? "" : String(v); };
    var photoOk = function(id){
      if(!id) return false;
      try{ return !!localStorage.getItem("fuel.photo." + String(id).replace(/^web:/, "")); }catch(e){ return false; }
    };
    setEditEid(ev.eid);
    setOldPh(ev.photos || []);
    setTgl(rec.tanggal || today); setShift(rec.shift || 1);
    setTransportir(rec.transportir || ""); setKapasitas(num(rec.kapasitas));
    setNoDok(rec.no_dokumen || ""); setNoPO(rec.no_po || "");
    setNopol(rec.nopol || ""); setDriver(rec.driver || "");
    setTeraD(num(rec.tera_depan)); setTeraB(num(rec.tera_belakang));
    setVisual(rec.visual || "BERSIH"); setDensity(num(rec.density)); setTemp(num(rec.temp));
    setJalur(rec.jalur || ""); setTandon(rec.storage || "");
    setFlowA(num(rec.flow_awal)); setFlowK(num(rec.flow_akhir));
    setJam1(rec.jam_start || ""); setJam2(rec.jam_stop || "");
    setKet(rec.keterangan || ""); setGlAppr(rec.approval_gl || ""); setGlNote(rec.catatan_approval || "");
    setRevAlasan(rec.rev_alasan || ""); setRevGL(rec.rev_gl || "");
    setPh1(photoOk(ev.photos && ev.photos[0]) ? {path: ev.photos[0]} : null);
    setPh2(photoOk(ev.photos && ev.photos[1]) ? {path: ev.photos[1]} : null);
    setCekRes(null); setCekFor(""); setTried(false); setDraftMsg(false);
    setBanner({kind: "info", title: "Perbaiki penerimaan",
      text: "Isian lama dari " + (rec.no_dokumen || "antrean") + " — simpan untuk kirim ulang."});
  }, [editEvent]);

  /* Simpan draft tiap perubahan (debounce 500 ms); form kosong = hapus draft. */
  Ee.useEffect(function(){
    if(!inited || editEid) return;
    if(draftTimer.current) clearTimeout(draftTimer.current);
    draftTimer.current = setTimeout(function(){
      var o = {tgl: tgl, shift: shift, transportir: transportir, kapasitas: kapasitas,
        noDok: noDok, noPO: noPO, nopol: nopol, driver: driver, teraD: teraD, teraB: teraB,
        visual: visual, density: density, temp: temp, jalur: jalur, tandon: tandon,
        flowA: flowA, flowK: flowK, jam1: jam1, jam2: jam2, ket: ket,
        glAppr: glAppr, glNote: glNote, revAlasan: revAlasan, revGL: revGL, _at: Date.now()};
      var any = [noDok, nopol, kapasitas, teraD, teraB, flowK, driver, ket, density]
        .some(function(v){ return v && String(v).trim() !== ""; });
      try{
        if(any) localStorage.setItem("fcrecv_draft:" + nrp, JSON.stringify(o));
        else localStorage.removeItem("fcrecv_draft:" + nrp);
      }catch(e){ setBanner({kind: "bad", text: "Penyimpanan HP penuh — draft tidak tersimpan."}); }
    }, 500);
    return function(){ if(draftTimer.current) clearTimeout(draftTimer.current); };
  }, [tgl, shift, transportir, kapasitas, noDok, noPO, nopol, driver, teraD, teraB,
    visual, density, temp, jalur, tandon, flowA, flowK, jam1, jam2, ket,
    glAppr, glNote, revAlasan, revGL, inited, editEid]);

  /* Data master: server bila online, cache localStorage bila offline. */
  var loadMaster = async function(){
    try{
      var init = await fcFetch("/fuel/init");
      var un = await fcFetch("/units");
      var gl = await fcFetch("/gl");
      var jl = (init.jalur || []).filter(function(j){ return j.bongkar && j.aktif; });
      var jlCodes = jl.map(function(j){ return j.kode; });
      var glNames = (gl.rows || []).map(function(g){ return g.nama; });
      setJalurList(jlCodes); setTandonList(init.maintank || []);
      setUnits(un.rows || []); setGlList(glNames);
      setMasterAt(new Date().toISOString()); setMasterSrc("server");
      try{
        localStorage.setItem("fuel.fcMaster", JSON.stringify({at: Date.now(),
          jalur: jlCodes, tandon: init.maintank || [], units: un.rows || [], gl: glNames}));
      }catch(e){}
      syncFc();
    }catch(er){
      var c = null;
      try{ c = JSON.parse(localStorage.getItem("fuel.fcMaster") || "null"); }catch(e){}
      if(c){
        setJalurList(c.jalur || []); setTandonList(c.tandon || []);
        setUnits(c.units || []); setGlList(c.gl || []);
        setMasterAt(new Date(c.at).toISOString()); setMasterSrc("cache");
      }else if(!units.length && !jalurList.length){
        setBanner({kind: "warn", text: "Data master belum termuat (" + (er.message || "offline") + "). Hubungkan internet sekali untuk memuat daftar unit, jalur, dan tandon."});
      }
    }
  };
  Ee.useEffect(function(){
    if(visible && canInput) loadMaster();
  }, [visible]);

  /* Flow-chain: saat jalur/tanggal/shift berubah, ambil flow akhir terakhir. */
  Ee.useEffect(function(){
    if(!visible || !jalur) return;
    var alive = true;
    fcFetch("/fuel/jalur-last?jalur=" + encodeURIComponent(jalur) +
      "&tanggal=" + tgl + "&shift=" + shift).then(function(j){
      if(!alive) return;
      if(j && j.end !== null && j.end !== undefined){
        setFlowPrev(j);
        if(flowARef.current === "") setFlowA(String(j.end));
      }else setFlowPrev(null);
    }).catch(function(){ if(alive) setFlowPrev(null); });
    return function(){ alive = false; };
  }, [visible, jalur, tgl, shift]);

  /* "Cek hasil": hitung di server (?cek=1), jangan duplikasi rumus di client. */
  var runCek = async function(){
    var j = await fcFetch("/fuel/PENERIMAAN?cek=1", {method: "POST", body: buildRecord()});
    var sv = (j.saved && j.saved[0]) || null;
    setCekRes(sv);
    setCekFor(formKey());
    return sv;
  };
  var doCek = async function(){
    ir.dismiss();
    var err = firstErr();
    if(err){ setTried(true); setBanner({kind: "bad", text: err}); return; }
    setChecking(true);
    try{
      var sv = await runCek();
      syncFc();
      setBanner({kind: (sv && sv.analisa && sv.analisa.merah) ? "warn" : "ok",
        title: "Hasil hitung server",
        text: sv ? ("Vol tera " + (sv.vol_tera === null ? "—" : ee(sv.vol_tera) + " L") +
          " · Qty flow " + (sv.qty_flow === null ? "—" : ee(sv.qty_flow) + " L") +
          ((sv.perlu && sv.perlu.length) ? " · Perlu: " + sv.perlu.map(function(p){ return p.pesan; }).join(" ") : " · Siap disimpan."))
          : "Tidak ada hasil."});
    }catch(er){ setBanner({kind: "bad", text: er.message || "Cek gagal."}); }
    setChecking(false);
  };

  var resetForm = function(){
    var h = new Date(Date.now() + 8 * 3600e3).getUTCHours();
    setTgl(h < 5 ? yesterday : today); setShift((h >= 5 && h < 17) ? 1 : 2);
    setTransportir(""); setKapasitas(""); setNoDok(""); setNoPO(""); setNopol("");
    setDriver(""); setTeraD(""); setTeraB(""); setVisual("BERSIH");
    setDensity(""); setTemp(""); setFlowA(""); setFlowK("");
    setJam1(""); setJam2(""); setKet(""); setGlAppr(""); setGlNote("");
    setRevAlasan(""); setRevGL(""); setPh1(null); setPh2(null);
    setCekRes(null); setCekFor(""); setTried(false); setDraftMsg(false);
  };
  var dropDraft = function(){
    try{ localStorage.removeItem("fcrecv_draft:" + nrp); }catch(e){}
  };
  /* Batalkan perbaikan: keluar dari mode edit, form kembali kosong (draft user
   * tidak tersentuh — selama edit, draft tidak pernah ditulis). */
  var cancelEdit = function(){
    setEditEid(null);
    if(onEditDone) onEditDone();
    resetForm();
    setBanner(null);
  };

  /* Simpan: semua simpan lewat event /sync tipe receiving (§3.4 B2). */
  var doSave = async function(){
    ir.dismiss();
    if(!ph1 || !ph2){
      setBanner({kind: "bad", text: "Foto wajib — ambil 2 foto: flowmeter akhir dan sample."});
      return;
    }
    var err = firstErr();
    if(err){ setTried(true); setBanner({kind: "bad", text: err}); return; }
    var qn = sy.sheetbox.filter(function(x){ return x.type === "receiving"; }).length;
    if(!editEid && qn >= 3){
      setBanner({kind: "bad", text: "Antrean penerimaan penuh (3). Kirim dulu yang sudah ada saat online, atau hapus salah satu antrean."});
      return;
    }
    if(fcStorageFree() < 800 * 1024){
      setBanner({kind: "bad", text: "Penyimpanan HP hampir penuh. Kirim dulu data yang tertunda saat online, atau hapus foto lama."});
      return;
    }
    setLoading(true);
    try{
      /* Cek dulu (bila form berubah sejak cek terakhir): approval/revisi harus
       * terpenuhi sebelum antre. Offline (tanpa .status) = lanjut antre saja. */
      var sv = null;
      try{ sv = await runCek(); }
      catch(er){ if(er.status){ setBanner({kind: "bad", text: er.message || "Cek gagal."}); setLoading(false); return; } }
      if(sv && sv.perlu && sv.perlu.length){
        var needRev = sv.perlu.some(function(p){ return p.jenis === "revisi_flow"; });
        var needGl = sv.perlu.some(function(p){ return p.jenis === "approval_gl"; });
        if(needRev && (!revAlasan.trim() || !revGL)){
          setBanner({kind: "bad", text: "Isi alasan revisi dan GL yang mengetahui (lihat hasil cek)."});
          setLoading(false); return;
        }
        if(needGl && !glAppr){
          setBanner({kind: "bad", text: "Pilih GL yang approve (analisa merah)."});
          setLoading(false); return;
        }
      }
      /* Perbaiki (T5): timpa event lama dengan eid yang sama — bukan event baru.
       * Draft user tidak disentuh; foto lama yang diganti dihapus dari HP. */
      if(editEid){
        var ev2 = null;
        O.sheetbox.forEach(function(x){ if(x.eid === editEid) ev2 = x; });
        if(!ev2){
          setBanner({kind: "bad", text: "Antrean itu sudah tidak ada (mungkin sudah terkirim)."});
          setLoading(false); return;
        }
        var rec2 = buildRecord();
        ev2.record = rec2;
        ev2.photos = [ph1.path, ph2.path];
        delete ev2.recvStatus; delete ev2.lastError;
        await it();
        var olds = oldPh || [];
        olds.forEach(function(id){ if(id && ev2.photos.indexOf(id) < 0) V4(id); });
        try{ localStorage.setItem("fcrecv_last:" + nrp, JSON.stringify({jalur: jalur, storage: tandon})); }catch(e){}
        var keepJl = jalur, keepSt = tandon;
        setEditEid(null);
        if(onEditDone) onEditDone();
        resetForm();
        setJalur(keepJl); setTandon(keepSt);
        syncFc();
        setBanner({kind: "ok", title: "Penerimaan diperbaiki",
          text: "Dikirim ulang ke server saat ada internet. Status antrean ada di tab Data."});
        Ut();
        setLoading(false);
        return;
      }
      var rec = buildRecord();
      await Ic("receiving", rec, [ph1.path, ph2.path]);
      try{
        localStorage.setItem("fcrecv_last:" + nrp, JSON.stringify({jalur: jalur, storage: tandon}));
      }catch(e){}
      dropDraft();
      var keepJl = jalur, keepSt = tandon;
      resetForm();
      setJalur(keepJl); setTandon(keepSt);
      syncFc();
      setBanner({kind: "ok", title: "Penerimaan tersimpan",
        text: "Dikirim ke server saat ada internet. Status antrean ada di tab Data."});
    }catch(er){ setBanner({kind: "bad", text: er.message || "Gagal menyimpan."}); }
    setLoading(false);
  };
  var openCam1 = async function(){
    ir.dismiss();
    if(fcStorageFree() < 800 * 1024){
      setBanner({kind: "bad", text: "Penyimpanan HP hampir penuh — foto tidak bisa diambil."});
      return;
    }
    if(await eC()) setCam1(!0);
    else setBanner({kind: "bad", text: "Izin kamera ditolak. Izinkan kamera di pengaturan HP."});
  };
  var openCam2 = async function(){
    ir.dismiss();
    if(fcStorageFree() < 800 * 1024){
      setBanner({kind: "bad", text: "Penyimpanan HP hampir penuh — foto tidak bisa diambil."});
      return;
    }
    if(await eC()) setCam2(!0);
    else setBanner({kind: "bad", text: "Izin kamera ditolak. Izinkan kamera di pengaturan HP."});
  };

  /* Turunan tampilan (bukan rumus server). */
  var unit = nopol ? units.filter(function(u){ return u.nopol === nopol; })[0] || null : null;
  var selD = (dn(teraD) !== null && unit && unit.t2_depan != null) ? (dn(teraD) - unit.t2_depan) : null;
  var selB = (dn(teraB) !== null && unit && unit.t2_belakang != null) ? (dn(teraB) - unit.t2_belakang) : null;
  var flowChanged = flowPrev && dn(flowA) !== null && Number(flowA) !== Number(flowPrev.end);
  var needRev = (cekRes && cekRes.perlu && cekRes.perlu.some(function(p){ return p.jenis === "revisi_flow"; })) || flowChanged;
  var needGl = (cekRes && cekRes.perlu && cekRes.perlu.some(function(p){ return p.jenis === "approval_gl"; })) ||
    !!(cekRes && cekRes.analisa && cekRes.analisa.merah);
  var qRecv = sy.sheetbox.filter(function(x){ return x.type === "receiving"; }).length;
  var qFail = sy.sheetbox.filter(function(x){ return x.type === "receiving" && x.recvStatus === "GAGAL"; }).length;
  var staleCek = cekRes && cekFor !== "" && cekFor !== formKey();
  var row = function(l, v){
    return Ee.default.createElement(E, {style: {flexDirection: "row", justifyContent: "space-between", paddingVertical: 2}},
      Ee.default.createElement(P, {style: tx.body}, l),
      Ee.default.createElement(P, {style: [tx.body, {fontWeight: "bold"}]}, v));
  };
  var dateInput = function(){
    return Ee.default.createElement(E, {style: fd.field},
      Ee.default.createElement(E, {style: [fd.fieldIcon, {backgroundColor: th.iconBg}]},
        Ee.default.createElement(ye, {name: "calendar-blank", size: 22, color: th.muted})),
      Ee.default.createElement(E, {style: {flex: 1}},
        Ee.default.createElement(P, {style: tx.label}, "Tanggal"),
        Ee.default.createElement("input", {type: "date", value: tgl, min: yesterday, max: today,
          onChange: function(ev){ setTgl(ev.target.value); },
          style: {fontSize: 16, color: th.inputInk, backgroundColor: "transparent", border: "none", outline: "none", width: "100%", padding: 0}})),
      tried && !tgl ? Ee.default.createElement(P, {style: fd.err}, "Isi tanggal") : null);
  };

  /* Bukan fuelman dicentang: layar pesan, bukan form (server tetap yang memutuskan). */
  if(!canInput){
    return Ee.default.createElement(E, {style: {flex: 1, padding: 24, alignItems: "center", justifyContent: "center"}},
      Ee.default.createElement(ye, {name: "tanker-truck", size: 48, color: th.muted}),
      Ee.default.createElement(P, {style: [tx.body, {textAlign: "center", marginTop: 16}]},
        "Input penerimaan hanya untuk tim lapangan. Review dan edit lewat aplikasi utama."));
  }

  return Ee.default.createElement(E, {style: {flex: 1}},
    Ee.default.createElement(Ye, {ref: sc.ref, keyboardShouldPersistTaps: "handled",
      contentContainerStyle: {padding: 16, paddingBottom: kb ? kb + 320 : 110}},
      Ee.default.createElement($n, {ft: session.profile.ft, sub: "Penerimaan BBM dari lapangan"}),
      Ee.default.createElement(ia, {gps: gp}),
      Ee.default.createElement(Nt, {banner: banner, onClose: function(){ setBanner(null); }}),
      qRecv ? Ee.default.createElement(Nt, {banner: {kind: "warn",
        text: qRecv + " penerimaan menunggu terkirim ke server." +
          (qFail ? " " + qFail + " gagal validasi." : "")}}) : null,
      draftMsg ? Ee.default.createElement(Nt, {banner: {kind: "info",
        text: "Isian yang belum tersimpan dipulihkan dari draft."},
        onClose: function(){ setDraftMsg(false); }}) : null,
      masterSrc === "cache" && masterAt ? Ee.default.createElement(P, {style: [tx.small, {marginBottom: 10}]},
        "Data master dari HP (terakhir " + new Date(masterAt).toLocaleString("id-ID") + ").") : null,
      Ee.default.createElement(E, {onLayout: sc.onLayout("tgl")}),
      dateInput(),
      Ee.default.createElement(P, {style: [tx.label, {marginBottom: 6, marginLeft: 4}]}, "Shift"),
      Ee.default.createElement(Xn, {options: [[1, "SHIFT 1"], [2, "SHIFT 2"]], value: shift, onChange: setShift}),
      Ee.default.createElement(Cr, {label: "Transportir", icon: "gas-station", value: transportir, onChange: setTransportir, autoCapitalize: "characters", placeholder: "Nama transportir", onFocus: function(){ sc.scrollTo("tgl", 120); }}),
      Ee.default.createElement(Cr, {label: "No. dokumen", icon: "file-document-outline", value: noDok, onChange: setNoDok, autoCapitalize: "characters", placeholder: "No. dokumen DO", onFocus: function(){ sc.scrollTo("tgl", 120); }}),
      Ee.default.createElement(Cr, {label: "No. PO", icon: "clipboard-text-outline", value: noPO, onChange: setNoPO, autoCapitalize: "characters", placeholder: "No. PO (opsional)"}),
      Ee.default.createElement(cn, {label: "Kapasitas / Qty DO (L)", unit: "L", icon: "counter", value: kapasitas, onChange: setKapasitas,
        error: tried && (!kapasitas || dn(kapasitas) === null || dn(kapasitas) <= 0) ? "Isi kapasitas / Qty DO" : ""}),
      Ee.default.createElement(E, {onLayout: sc.onLayout("np")}),
      Ee.default.createElement(Yn, {label: "No. polisi", icon: "tanker-truck", value: nopol,
        placeholder: units.length ? "Pilih no polisi" : "Belum ada daftar unit",
        items: units.map(function(u){ return u.nopol; }),
        loading: false, error: tried && !nopol ? "Pilih no polisi" : "",
        onRetry: loadMaster, open: openNP, onOpen: function(){ setOpenNP(true); sc.scrollTo("np", 8); },
        onClose: function(){ setOpenNP(false); },
        onPick: function(v){ setNopol(v); setOpenNP(false); },
        hint: unit ? ("No lambung " + (unit.no_lambung || "-")) : ""}),
      unit ? Ee.default.createElement(E, {style: {backgroundColor: th.iconBg, borderRadius: 10, padding: 10, marginBottom: 10}},
        Ee.default.createElement(P, {style: tx.small},
          "T2 depan " + (unit.t2_depan == null ? "-" : unit.t2_depan) + " cm · T2 belakang " +
          (unit.t2_belakang == null ? "-" : unit.t2_belakang) + " cm · Kepekaan " +
          (unit.kepekaan_depan == null ? "-" : unit.kepekaan_depan) + " / " +
          (unit.kepekaan_belakang == null ? "-" : unit.kepekaan_belakang)),
        Ee.default.createElement(P, {style: [tx.small, {color: unit.status === "EXPIRED" ? th.bad : th.ok, fontWeight: "bold"}]},
          "Kalibrasi: " + (unit.masa_valid || "-") + " (" + (unit.sisa == null ? "?" : unit.sisa + " hari") + ") · " + (unit.status || "")),
        (unit.t2_depan == null || unit.kepekaan_depan == null) ?
          Ee.default.createElement(P, {style: [tx.small, {color: th.warn, fontWeight: "bold"}]},
            "Tera unit belum lengkap — hubungi admin.") : null) : null,
      Ee.default.createElement(Cr, {label: "Nama driver", icon: "account-circle-outline", value: driver, onChange: setDriver, autoCapitalize: "words", placeholder: "Nama driver (opsional)"}),
      Ee.default.createElement(E, {onLayout: sc.onLayout("tera")}),
      Ee.default.createElement(cn, {label: "Tera depan (cm)", unit: "cm", icon: "ruler", value: teraD, onChange: setTeraD,
        hint: selD !== null ? ("Selisih depan " + ee(selD, 1) + " cm") : "", onFocus: function(){ sc.scrollTo("tera", 120); }}),
      Ee.default.createElement(cn, {label: "Tera belakang (cm)", unit: "cm", icon: "ruler", value: teraB, onChange: setTeraB,
        hint: selB !== null ? ("Selisih belakang " + ee(selB, 1) + " cm") : "", onFocus: function(){ sc.scrollTo("tera", 120); }}),
      Ee.default.createElement(P, {style: [tx.label, {marginBottom: 6, marginLeft: 4}]}, "Visual"),
      Ee.default.createElement(Xn, {options: [["BERSIH", "BERSIH"], ["KERUH", "KERUH"], ["BERAIR", "BERAIR"], ["LAINNYA", "LAINNYA"]], value: visual, onChange: setVisual}),
      Ee.default.createElement(cn, {label: "Density (kg/m³)", unit: "kg/m³", icon: "flask-outline", value: density, onChange: setDensity}),
      Ee.default.createElement(cn, {label: "Temperatur (°C)", unit: "°C", icon: "beaker-outline", value: temp, onChange: setTemp}),
      Ee.default.createElement(E, {onLayout: sc.onLayout("jalur")}),
      Ee.default.createElement(Yn, {label: "Jalur bongkar", icon: "pipe", value: jalur,
        placeholder: jalurList.length ? "Pilih jalur bongkar" : "Belum ada jalur bongkar",
        items: jalurList, loading: false, error: tried && !jalur ? "Pilih jalur bongkar" : "",
        onRetry: loadMaster, open: openJL, onOpen: function(){ setOpenJL(true); sc.scrollTo("jalur", 8); },
        onClose: function(){ setOpenJL(false); },
        onPick: function(v){ setJalur(v); setOpenJL(false); },
        hint: flowPrev ? ("Flow akhir terakhir: " + ee(flowPrev.end) + " L (" + (flowPrev.ref || "") + ")") : ""}),
      Ee.default.createElement(Yn, {label: "Tandon", icon: "fuel", value: tandon,
        placeholder: tandonList.length ? "Pilih tandon" : "Belum ada tandon aktif",
        items: tandonList, loading: false, error: tried && !tandon ? "Pilih tandon" : "",
        onRetry: loadMaster, open: openST, onOpen: function(){ setOpenST(true); },
        onClose: function(){ setOpenST(false); },
        onPick: function(v){ setTandon(v); setOpenST(false); }}),
      Ee.default.createElement(E, {onLayout: sc.onLayout("fm")}),
      Ee.default.createElement(cn, {label: "Flowmeter awal", unit: "L", icon: "counter", value: flowA, onChange: setFlowA, maxLength: 10,
        error: tried && (flowA === "" || dn(flowA) === null) ? "Isi flowmeter awal" : "",
        hint: flowPrev ? ("Dari " + (flowPrev.ref || "flow akhir terakhir")) : "",
        onFocus: function(){ sc.scrollTo("fm", 120); }}),
      Ee.default.createElement(cn, {label: "Flowmeter akhir", unit: "L", icon: "counter", value: flowK, onChange: setFlowK, maxLength: 10,
        error: tried && (flowK === "" || dn(flowK) === null || dn(flowK) < dn(flowA)) ? "Isi flowmeter akhir (≥ awal)" : "",
        onFocus: function(){ sc.scrollTo("fm", 120); }}),
      Ee.default.createElement(Cr, {label: "Jam start (HH:MM)", icon: "clock-outline", value: jam1, onChange: setJam1, placeholder: "08:00"}),
      Ee.default.createElement(Cr, {label: "Jam stop (HH:MM)", icon: "clock-outline", value: jam2, onChange: setJam2, placeholder: "08:40"}),
      Ee.default.createElement(Cr, {label: "Keterangan", icon: "note-text-outline", value: ket, onChange: setKet, autoCapitalize: "sentences", multiline: !0, placeholder: "Keterangan (opsional)"}),
      Ee.default.createElement(Se, {title: "CEK HASIL", icon: "check-circle", kind: "dark", onPress: doCek, loading: checking, style: {marginBottom: 10}}),
      cekRes ? Ee.default.createElement(E, {style: {backgroundColor: th.card, borderRadius: 12, borderWidth: 1, borderColor: th.line, padding: 12, marginBottom: 10}},
        Ee.default.createElement(P, {style: tx.label}, "HASIL HITUNG SERVER"),
        row("Volume tera", cekRes.vol_tera === null || cekRes.vol_tera === undefined ? "—" : ee(cekRes.vol_tera) + " L"),
        row("Qty flow", cekRes.qty_flow === null || cekRes.qty_flow === undefined ? "—" : ee(cekRes.qty_flow) + " L"),
        row("Deviasi actual", cekRes.dev_actual === null || cekRes.dev_actual === undefined ? "—" : ee(cekRes.dev_actual) + " L (" + ee((cekRes.lost_pct || 0) * 100, 2) + "%)"),
        row("Deviasi DO", cekRes.dev_do === null || cekRes.dev_do === undefined ? "—" : ee(cekRes.dev_do) + " L (" + ee((cekRes.dev_do_pct || 0) * 100, 2) + "%)"),
        (cekRes.analisa && cekRes.analisa.blend !== null && cekRes.analisa.blend !== undefined) ?
          row("Blend", "B" + cekRes.analisa.blend + " (" + cekRes.analisa.blend_status + ")") : null,
        (cekRes.analisa && cekRes.analisa.merah) ?
          Ee.default.createElement(P, {style: [tx.small, {color: th.bad, fontWeight: "bold"}]},
            "Analisa merah: " + cekRes.analisa.alasan.join("; ")) : null,
        (cekRes.perlu || []).map(function(p){
          return Ee.default.createElement(P, {key: p.jenis, style: [tx.small, {color: th.warn, fontWeight: "bold"}]}, p.pesan);
        }),
        staleCek ? Ee.default.createElement(P, {style: tx.small}, "Form berubah sejak cek — tekan CEK HASIL lagi.") : null) : null,
      needRev ? Ee.default.createElement(E, null,
        Ee.default.createElement(Cr, {label: "Alasan revisi flow", icon: "note-text-outline", value: revAlasan, onChange: setRevAlasan, autoCapitalize: "sentences", multiline: !0, placeholder: "Kenapa flow awal beda dengan flow akhir sebelumnya"}),
        Ee.default.createElement(Yn, {label: "GL yang mengetahui", icon: "account-tie", value: revGL,
          placeholder: "Pilih GL", items: glList, open: openRG,
          onOpen: function(){ setOpenRG(true); }, onClose: function(){ setOpenRG(false); },
          onPick: function(v){ setRevGL(v); setOpenRG(false); }})) : null,
      needGl ? Ee.default.createElement(E, null,
        Ee.default.createElement(Yn, {label: "GL yang approve", icon: "account-tie", value: glAppr,
          placeholder: "Pilih GL yang approve", items: glList, open: openGL,
          onOpen: function(){ setOpenGL(true); }, onClose: function(){ setOpenGL(false); },
          onPick: function(v){ setGlAppr(v); setOpenGL(false); }}),
        Ee.default.createElement(Cr, {label: "Catatan approval", icon: "note-text-outline", value: glNote, onChange: setGlNote, autoCapitalize: "sentences", multiline: !0, placeholder: "Catatan approval (opsional)"})) : null,
      Ee.default.createElement(P, {style: [tx.label, {marginBottom: 6, marginLeft: 4}]}, "Foto wajib — 2 foto"),
      ph1 ? Ee.default.createElement(W4, {path: ph1.path, onRetake: openCam1}) :
        Ee.default.createElement(Ne, {onPress: openCam1, style: [st.photoBtn, tried && !ph1 && {borderColor: th.bad}]},
          Ee.default.createElement(ye, {name: "camera-plus-outline", size: 42, color: th.primary}),
          Ee.default.createElement(P, {style: st.photoText}, "Ambil foto flowmeter AKHIR"),
          Ee.default.createElement(P, {style: tx.small}, "Wajib · foto dikecilkan otomatis agar hemat kuota")),
      ph2 ? Ee.default.createElement(W4, {path: ph2.path, onRetake: openCam2}) :
        Ee.default.createElement(Ne, {onPress: openCam2, style: [st.photoBtn, tried && !ph2 && {borderColor: th.bad}]},
          Ee.default.createElement(ye, {name: "camera-plus-outline", size: 42, color: th.primary}),
          Ee.default.createElement(P, {style: st.photoText}, "Ambil foto sample"),
          Ee.default.createElement(P, {style: tx.small}, "Wajib · foto dikecilkan otomatis agar hemat kuota")),
      (!ph1 || !ph2) ? Ee.default.createElement(P, {style: [tx.small, {color: th.bad, marginBottom: 10}]},
        "Foto wajib — ambil 2 foto: flowmeter akhir dan sample.") : null
    ),
    Ee.default.createElement(E, {style: [st.footer, {backgroundColor: th.bg}, kb ? {display: "none"} : null]},
      Ee.default.createElement(Se, {title: editEid ? "SIMPAN PERBAIKAN" : (needGl ? "SIMPAN DENGAN APPROVAL" : "SIMPAN PENERIMAAN"),
        icon: "content-save", onPress: doSave, loading: loading, disabled: !ph1 || !ph2}),
      editEid ? Ee.default.createElement(Se, {title: "BATALKAN PERBAIKAN", icon: "close",
        kind: "ghost", onPress: cancelEdit, style: {marginTop: 8}}) : null),
    Ee.default.createElement(U4, {visible: cam1, title: "Foto flowmeter akhir " + session.profile.ft,
      onClose: function(){ setCam1(!1); }, onDone: function(A){ setCam1(!1); setPh1(A); }}),
    Ee.default.createElement(U4, {visible: cam2, title: "Foto sample " + session.profile.ft,
      sub: "Tekan tombol, kamera iPhone terbuka. Ambil foto sampel BBM yang jelas.",
      onClose: function(){ setCam2(!1); }, onDone: function(A){ setCam2(!1); setPh2(A); }})
  );
}

/* ---------- history penerimaan di tab Data (PLAN.md §3.6, fase 4) ---------- */
var fcRanges = [["Hari ini", 0, 0], ["Kemarin", -1, -1], ["7 hari", -6, 0], ["30 hari", -29, 0]];
/* Sub-tab keempat di zp: riwayat penerimaan dari server + antrean sheetbox.
 * FUELMAN memakai ?mine=1 (wajib, N-M3); SCM/GL/VIEWER melihat semua baris.
 * Baris antrean dicocokkan ke baris server via client_id = eid. */
function fcRecvHist(props){
  var th = ge().C, tx = Pe(), jp2 = ve(jp), sy = At();
  var _use = Ee.useState;
  var _rg = _use(2), range = _rg[0], setRange = _rg[1];
  var _rw = _use([]), rows = _rw[0], setRows = _rw[1];
  var _ld = _use(!1), loading = _ld[0], setLoading = _ld[1];
  var _er = _use(""), err = _er[0], setErr = _er[1];
  var _xp = _use(null), expanded = _xp[0], setExpanded = _xp[1];
  var load = async function(){
    var rg = fcRanges[range] || fcRanges[2];
    var from = St(fn(new Date(), rg[1])), to = St(fn(new Date(), rg[2]));
    var mine = fcRole() === "FUELMAN" ? "&mine=1" : "";
    setLoading(true);
    try{
      var j = await fcFetch("/fuel/PENERIMAAN?from=" + from + "&to=" + to + mine);
      setRows((j && j.rows) || []);
      setErr("");
    }catch(e){ setErr(e.message || "Gagal memuat riwayat."); }
    setLoading(false);
  };
  Ee.useEffect(function(){ load(); }, [range, sy.sheetbox.length]);

  var sentIds = {};
  rows.forEach(function(r){ if(r.client_id) sentIds[r.client_id] = true; });
  var queued = sy.sheetbox.filter(function(x){
    return x.type === "receiving" && !sentIds[x.eid];
  }).slice().reverse().map(function(x){
    var rec = x.record || {};
    var fa = rec.flow_awal, fk = rec.flow_akhir;
    return {key: x.eid, queued: true, status: x.recvStatus || "MENUNGGU",
      lastError: x.lastError || "",
      tanggal: rec.tanggal, shift: rec.shift, nopol: rec.nopol,
      no_dokumen: rec.no_dokumen, transportir: rec.transportir,
      jalur: rec.jalur, storage: rec.storage, kapasitas: rec.kapasitas,
      qty_flow: (fa !== null && fa !== undefined && fk !== null && fk !== undefined) ? (fk - fa) : null,
      vol_tera: null, dev_actual: null, lost_pct: null,
      foto_ada: !!(x.photos && x.photos.length === 2),
      foto_hilang: !!(x.photos && x.photos.length !== 2), row: null};
  });
  var items = queued.concat(rows.map(function(r){
    return {key: "srv:" + r.id, queued: false, status: "TERKIRIM",
      tanggal: r.tanggal, shift: r.shift, nopol: r.nopol,
      no_dokumen: r.no_dokumen, transportir: r.transportir,
      jalur: r.jalur, storage: r.storage, kapasitas: r.kapasitas,
      qty_flow: r.qty_flow, vol_tera: r.vol_tera, dev_actual: r.dev_actual,
      lost_pct: r.lost_pct, dev_do_pct: r.dev_do_pct,
      foto_ada: !!r.foto_ada, foto_hilang: false, row: r};
  }));
  var totalQty = 0;
  items.forEach(function(it){ if(it.qty_flow !== null && it.qty_flow !== undefined) totalQty += it.qty_flow; });
  var chipFor = function(status){
    if(status === "TERKIRIM") return {t: "TERKIRIM", c: th.ok, b: th.okSoft || th.iconBg};
    if(status === "GAGAL") return {t: "GAGAL", c: th.bad, b: th.badSoft};
    return {t: status, c: th.warn, b: th.warnSoft};
  };
  var drow = function(l, v){
    return Ee.default.createElement(E, {style: {flexDirection: "row", justifyContent: "space-between", paddingVertical: 2}},
      Ee.default.createElement(P, {style: tx.small}, l),
      Ee.default.createElement(P, {style: [tx.small, {fontWeight: "bold", textAlign: "right", flexShrink: 1}]}, String(v)));
  };
  var devText = function(it){
    if(it.dev_actual === null || it.dev_actual === undefined) return "—";
    return ee(it.dev_actual) + " L (" + ee((it.lost_pct || 0) * 100, 2) + "%)";
  };
  var renderRow = function(it){
    var open = expanded === it.key;
    var chip = chipFor(it.status);
    var r = it.row;
    return Ee.default.createElement(Ne, {key: it.key, onPress: function(){ setExpanded(open ? null : it.key); }},
      Ee.default.createElement(E, {style: [tx.card, jp2.item]},
        Ee.default.createElement(E, {style: {flexDirection: "row", justifyContent: "space-between", alignItems: "center"}},
          Ee.default.createElement(P, {style: jp2.unit}, it.nopol || "—"),
          Ee.default.createElement(Sc, {text: chip.t, color: chip.c, bg: chip.b})),
        Ee.default.createElement(P, {style: tx.small},
          (it.tanggal || "") + " · SHIFT " + (it.shift || "") + " · " + (it.no_dokumen || "")),
        Ee.default.createElement(P, {style: tx.body}, it.transportir || "—"),
        Ee.default.createElement(P, {style: jp2.nums},
          (it.qty_flow === null || it.qty_flow === undefined ? "—" : ee(it.qty_flow) + " L") +
          " · " + (it.jalur || "") + " → " + (it.storage || "")),
        Ee.default.createElement(P, {style: tx.small},
          "Vol tera " + (it.vol_tera === null || it.vol_tera === undefined ? "—" : ee(it.vol_tera) + " L") +
          " · Deviasi " + devText(it)),
        Ee.default.createElement(P, {style: [tx.small, {color: it.foto_hilang ? th.bad : th.muted}]},
          it.foto_ada ? "Foto 2/2" : (it.foto_hilang ? "Foto hilang di HP" : "Tanpa foto")),
        it.lastError ? Ee.default.createElement(P, {style: [tx.small, {color: th.bad, fontWeight: "bold", marginTop: 4}]}, it.lastError) : null,
        open && r ? Ee.default.createElement(E, {style: {marginTop: 8, borderTopWidth: 1, borderTopColor: th.line, paddingTop: 8}},
          drow("No. PO", r.no_po || "—"),
          drow("Driver", r.driver || "—"),
          drow("Kapasitas / Qty DO", (r.kapasitas === null || r.kapasitas === undefined ? "—" : ee(r.kapasitas) + " L")),
          drow("Tera depan / belakang", (r.tera_depan === null || r.tera_depan === undefined ? "—" : r.tera_depan) + " / " + (r.tera_belakang === null || r.tera_belakang === undefined ? "—" : r.tera_belakang) + " cm"),
          drow("Visual", r.visual || "—"),
          drow("Density / temp", (r.density === null || r.density === undefined ? "—" : r.density) + " kg/m³ / " + (r.temp === null || r.temp === undefined ? "—" : r.temp) + " °C"),
          drow("Jam start / stop", (r.jam_start || "—") + " / " + (r.jam_stop || "—")),
          drow("Deviasi DO", (r.dev_do === null || r.dev_do === undefined ? "—" : ee(r.dev_do) + " L (" + ee((r.dev_do_pct || 0) * 100, 2) + "%)")),
          r.analisa ? drow("Blend", r.analisa.blend === null || r.analisa.blend === undefined ? "—" : "B" + r.analisa.blend + " (" + r.analisa.blend_status + ")") : null,
          (r.analisa && r.analisa.merah) ? Ee.default.createElement(P, {style: [tx.small, {color: th.bad, fontWeight: "bold"}]},
            "Analisa merah: " + r.analisa.alasan.join("; ")) : null,
          drow("Diinput oleh", r.created_by_name || "—"),
          drow("Keterangan", r.keterangan || "—"),
          r.approval_gl ? drow("Approval GL", r.approval_gl + (r.catatan_approval ? " — " + r.catatan_approval : "")) : null,
          (r.rev_alasan || r.rev_gl) ? drow("Revisi flow", (r.rev_alasan || "") + (r.rev_gl ? " (GL: " + r.rev_gl + ")" : "")) : null) : null,
        open && it.queued ? Ee.default.createElement(E, {style: {marginTop: 8, borderTopWidth: 1, borderTopColor: th.line, paddingTop: 8}},
          drow("Status", it.status + " — belum terkirim ke server."),
          drow("Kapasitas / Qty DO", (it.kapasitas === null || it.kapasitas === undefined ? "—" : ee(it.kapasitas) + " L"))) : null));
  };
  var header = Ee.default.createElement(E, null,
    Ee.default.createElement(Xn, {value: range, onChange: setRange,
      options: [[0, "Hari ini"], [1, "Kemarin"], [2, "7 hari"], [3, "30 hari"]]}),
    Ee.default.createElement(P, {style: [tx.small, {marginTop: 4, marginBottom: 10}]},
      items.length + " penerimaan · total " + ee(totalQty) + " L" +
      (fcRole() === "FUELMAN" ? " · hanya milik saya" : " · semua fuelman")),
    err ? Ee.default.createElement(P, {style: [tx.small, {color: th.bad, marginBottom: 10}]},
      err + " — tarik ke bawah untuk muat ulang.") : null);
  return Ee.default.createElement(Al, {
    data: items,
    keyExtractor: function(it){ return String(it.key); },
    renderItem: function(o){ return renderRow(o.item); },
    ListHeaderComponent: header,
    ListEmptyComponent: Ee.default.createElement(P, {style: [tx.body, {textAlign: "center", marginTop: 24}]},
      loading ? "Memuat…" : "Belum ada penerimaan pada rentang ini."),
    refreshControl: Ee.default.createElement(Po, {refreshing: loading, onRefresh: load, colors: [th.primary]}),
    contentContainerStyle: {padding: 16, paddingBottom: 40},
    showsVerticalScrollIndicator: false});
}

/* ---------- jalur pemulihan T5 di sub-tab ANTREAN (PLAN.md §3.4, fase 4) ----------
 * Seksi "Penerimaan belum terkirim" di footer rC: baris receiving dengan
 * l.recvStatus GAGAL / MENUNGGU PERBAIKAN + l.lastError + tombol PERBAIKI/HAPUS.
 * PERBAIKI membuka fcTerima dengan event lama (eid sama); HAPUS menghapus antrean
 * + kedua foto dari HP setelah konfirmasi. */
function fcRecvQueue(props){
  var th = ge().C, tx = Pe(), jp2 = ve(jp), sy = At();
  var evs = sy.sheetbox.filter(function(x){
    return x.type === "receiving" && (x.recvStatus === "GAGAL" || x.recvStatus === "MENUNGGU PERBAIKAN");
  });
  if(!evs.length) return null;
  var delEv = function(ev){
    Ji.alert("Hapus antrean ini?",
      (ev.record.no_dokumen || "") + " · " + (ev.record.nopol || "") +
      "\nHapus hanya bila salah input / sudah diinput manual.",
      [{text: "Batal", style: "cancel"},
       {text: "Hapus", style: "destructive", onPress: function(){
         O.sheetbox = O.sheetbox.filter(function(x){ return x.eid !== ev.eid; });
         (ev.photos || []).forEach(function(id){ V4(id); });
         it();
       }}]);
  };
  return Ee.default.createElement(E, {style: {marginTop: 4}},
    Ee.default.createElement(P, {style: [tx.label, {marginBottom: 8}]},
      "Penerimaan belum terkirim (" + evs.length + ")"),
    evs.map(function(ev){
      var rec = ev.record || {};
      var gagal = ev.recvStatus === "GAGAL";
      var fa = rec.flow_awal, fk = rec.flow_akhir;
      var qty = (fa !== null && fa !== undefined && fk !== null && fk !== undefined) ? (fk - fa) : null;
      var fotoOk = !!(ev.photos && ev.photos.length === 2);
      return Ee.default.createElement(E, {key: ev.eid, style: [tx.card, jp2.item]},
        Ee.default.createElement(E, {style: {flexDirection: "row", justifyContent: "space-between", alignItems: "center"}},
          Ee.default.createElement(P, {style: jp2.unit}, rec.nopol || "—"),
          Ee.default.createElement(Sc, {text: ev.recvStatus, color: gagal ? th.bad : th.warn,
            bg: gagal ? th.badSoft : th.warnSoft})),
        Ee.default.createElement(P, {style: tx.small},
          (rec.tanggal || "") + " · SHIFT " + (rec.shift || "") + " · " + (rec.no_dokumen || "")),
        Ee.default.createElement(P, {style: jp2.nums},
          (qty === null ? "—" : ee(qty) + " L") + " · " + (rec.jalur || "") + " → " + (rec.storage || "")),
        Ee.default.createElement(P, {style: [tx.small, {color: fotoOk ? th.muted : th.bad}]},
          fotoOk ? "Foto 2/2" : "Foto hilang di HP"),
        ev.lastError ? Ee.default.createElement(P, {style: [tx.small, {color: th.bad, fontWeight: "bold", marginTop: 4}]}, ev.lastError) : null,
        Ee.default.createElement(E, {style: {flexDirection: "row", marginTop: 10}},
          Ee.default.createElement(Se, {small: true, title: "PERBAIKI", icon: "pencil-outline",
            kind: "ghost", onPress: function(){ props.onRecvEdit && props.onRecvEdit(ev); },
            style: {flex: 1, marginRight: 8}}),
          Ee.default.createElement(Se, {small: true, title: "HAPUS", icon: "delete-outline",
            kind: "danger", onPress: function(){ delEv(ev); }, style: {flex: 1}})));
    }));
}

/* ---------- Chat Fuel Center (icon logo TTD, panel satu kolom gaya WhatsApp: daftar
 * online full -> klik nama -> percakapan full, tombol kembali; bisa dikecilin/ditutup) ----------
 * Teman APK/fuel-web pilih admin; bongkaran (boleh terima) pilih admin/GL;
 * admin/GL bisa semua FT login + penerimaan. Polling = online + pesan baru. */
function fcChat(props){
  var session = props.session;
  var ft = (session && session.profile && session.profile.ft) || "";
  var _u = Ee.useState, _e = Ee.useEffect, _r2 = Ee.useRef;
  var oS = _u(false), open = oS[0], setOpen = oS[1];
  var mS = _u(false), mini = mS[0], setMini = mS[1];
  var cS = _u([]), contacts = cS[0], setContacts = cS[1];
  var sS = _u(null), sel = sS[0], setSel = sS[1];
  var gS = _u([]), msgs = gS[0], setMsgs = gS[1];
  var iS = _u(""), input = iS[0], setInput = iS[1];
  var eS = _u(""), err = eS[0], setErr = eS[1];
  var vS = _u("list"), view = vS[0], setView = vS[1];
  var selRef = _r2(null); selRef.current = sel;
  var viewRef = _r2("list"); viewRef.current = view;
  var busyRef = _r2(false);
  var lastRef = _r2("");
  var poll = function(){
    if(busyRef.current) return; busyRef.current = true;
    var q = "/chat/state?source=apk&ft=" + encodeURIComponent(ft) +
      (selRef.current && viewRef.current === "chat" ? "&with=" + encodeURIComponent(selRef.current) : "");
    fcFetch(q).then(function(j){
      if(err) setErr("");
      var sig = JSON.stringify([j.contacts || [], selRef.current && viewRef.current === "chat" ? (j.messages || []) : null, viewRef.current]);
      if(sig === lastRef.current) return; // data sama: jangan render ulang (layar gerak)
      lastRef.current = sig;
      setContacts(j.contacts || []);
      if(selRef.current && viewRef.current === "chat") setMsgs(j.messages || []);
    }).catch(function(e){ setErr((e && e.message) || "tidak bisa hubungi server"); })
      .then(function(){ busyRef.current = false; });
  };
  _e(function(){ poll(); var t = setInterval(poll, 4000); return function(){ clearInterval(t); }; }, []);
  var unread = contacts.reduce(function(a, c){ return a + (c.unread || 0); }, 0);
  var cur = contacts.filter(function(c){ return c.id === sel; })[0];
  var send = function(){
    var body = input.trim(); if(!sel || !body) return;
    setInput("");
    fcFetch("/chat/messages", {method: "POST", body: {to: sel, body: body, source: "apk", ft: ft}})
      .then(function(){ poll(); })
      .catch(function(e){ setInput(body); Ji.alert("Chat", e.message || "Gagal kirim"); });
  };
  var jam = function(at){ try{ return new Date(at).toLocaleTimeString("id-ID", {hour: "2-digit", minute: "2-digit"}); }catch(e){ return ""; } };
  var ce = Ee.default.createElement;
  return ce(E, {style: {position: "absolute", right: 14, bottom: 84, zIndex: 999, alignItems: "flex-end"}},
    open ? ce(E, {style: {width: 330, maxWidth: "92%", height: mini ? undefined : 470, backgroundColor: "#fff",
        borderRadius: 14, overflow: "hidden", marginBottom: 10, borderWidth: 1, borderColor: "#ddd",
        shadowColor: "#000", shadowOpacity: 0.3, shadowRadius: 16, elevation: 12}},
      ce(E, {style: {backgroundColor: "#13235B", flexDirection: "row", alignItems: "center", padding: 10}},
        view === "chat" && sel ? ce(Ne, {onPress: function(){ setView("list"); viewRef.current = "list"; lastRef.current = ""; poll(); },
            accessibilityLabel: "Kembali", style: {paddingHorizontal: 6}},
          ce(P, {style: {color: "#fff", fontSize: 20}}, "←")) : null,
        ce(A9, {source: {uri: "__FC_LOGO_URI__"}, style: {width: 30, height: 27, borderRadius: 15, backgroundColor: "#fff"}, resizeMode: "contain"}),
        ce(P, {style: {color: "#fff", fontWeight: "bold", fontSize: 15, flex: 1, marginLeft: 8}, numberOfLines: 1},
          view === "chat" && cur ? cur.nama : "Fuel Center"),
        ce(Ne, {onPress: function(){ setMini(!mini); }, style: {paddingHorizontal: 8}},
          ce(P, {style: {color: "#fff", fontSize: 20}}, "–")),
        ce(Ne, {onPress: function(){ setOpen(false); }, style: {paddingHorizontal: 8}},
          ce(P, {style: {color: "#fff", fontSize: 20}}, "×"))),
      mini ? null : view !== "chat" || !sel ? ce(Ye, {style: {flex: 1}},
          contacts.filter(function(c){ return c.online; }).length ? contacts.filter(function(c){ return c.online; }).map(function(c){
            return ce(Ne, {key: c.id, onPress: function(){ setSel(c.id); selRef.current = c.id; setView("chat"); viewRef.current = "chat"; lastRef.current = ""; poll(); },
                style: {flexDirection: "row", alignItems: "center", padding: 9,
                  backgroundColor: c.id === sel ? "rgba(227,20,27,0.08)" : "#fff"}},
              ce(E, {style: {width: 10, height: 10, borderRadius: 5, marginRight: 8,
                backgroundColor: c.online ? "#22c55e" : "#bbb"}}),
              ce(E, {style: {flex: 1}},
                ce(P, {style: {fontSize: 13, fontWeight: "bold", color: "#111"}, numberOfLines: 1},
                  c.nama + " · " + c.label + (c.online ? " · online" : " · offline")),
                ce(P, {style: {fontSize: 11, color: "#777"}, numberOfLines: 1}, c.last || "Belum ada pesan")),
              c.unread ? ce(E, {style: {backgroundColor: "#E3141B", borderRadius: 9, minWidth: 18, height: 18,
                  alignItems: "center", justifyContent: "center", paddingHorizontal: 5}},
                ce(P, {style: {color: "#fff", fontSize: 11, fontWeight: "bold"}}, String(c.unread))) : null);
          }) : ce(P, {style: {padding: 12, color: "#777", fontSize: 12, textAlign: "center"}},
            err ? "Chat belum jalan: " + err : "Belum ada yang online."))
      : ce(E, {style: {flex: 1}},
        ce(Ye, {style: {flex: 1, backgroundColor: "#f4f4f2", padding: 10}},
          msgs.length ? msgs.map(function(m){
                return ce(E, {key: m.id, style: {alignSelf: m.mine ? "flex-end" : "flex-start", maxWidth: "82%",
                    backgroundColor: m.mine ? "#E3141B" : "#fff", borderRadius: 12, padding: 8, marginBottom: 6,
                    borderWidth: m.mine ? 0 : 1, borderColor: "#ddd"}},
                  ce(P, {style: {color: m.mine ? "#fff" : "#111", fontSize: 13}}, m.body),
                  ce(P, {style: {color: m.mine ? "#ffd7d9" : "#999", fontSize: 10, textAlign: "right"}},
                    jam(m.at) + (m.mine && m.read ? " ✓✓" : "")));
              }) : ce(P, {style: {color: "#777", fontSize: 12, textAlign: "center", padding: 12}},
              "Belum ada pesan. Tulis di bawah.")),
        ce(E, {style: {flexDirection: "row", padding: 9, borderTopWidth: 1, borderTopColor: "#eee", alignItems: "center"}},
          ce(ql, {value: input, onChangeText: setInput, placeholder: "Tulis pesan…", maxLength: 1000,
            style: {flex: 1, borderWidth: 1, borderColor: "#ccc", borderRadius: 20, paddingHorizontal: 14,
              paddingVertical: 8, fontSize: 13, color: "#111", marginRight: 8}}),
          ce(Ne, {onPress: send, style: {backgroundColor: "#E3141B", borderRadius: 20, paddingHorizontal: 16, paddingVertical: 10}},
            ce(P, {style: {color: "#fff", fontWeight: "bold", fontSize: 13}}, "Kirim"))))) : null,
    ce(Ne, {onPress: function(){ setOpen(!open); setMini(false); if(!open) poll(); },
        accessibilityLabel: "Chat Fuel Center",
        style: {width: 56, height: 56, borderRadius: 28, backgroundColor: "#E3141B", alignItems: "center",
          justifyContent: "center", borderWidth: 2, borderColor: "#fff",
          shadowColor: "#000", shadowOpacity: 0.35, shadowRadius: 10, elevation: 10}},
      ce(A9, {source: {uri: "__FC_LOGO_URI__"}, style: {width: 38, height: 34, borderRadius: 19, backgroundColor: "#fff"}, resizeMode: "contain"}),
      unread ? ce(E, {style: {position: "absolute", top: -4, right: -4, backgroundColor: "#FFB300", borderRadius: 10,
          minWidth: 20, height: 20, alignItems: "center", justifyContent: "center", paddingHorizontal: 5}},
        ce(P, {style: {color: "#1A1414", fontSize: 11, fontWeight: "bold"}}, unread > 99 ? "99+" : String(unread))) : null));
}
