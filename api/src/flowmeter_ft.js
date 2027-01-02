// Flowmeter FT foto: fuelman input flow awal+akhir FT per tanggal/shift, foto wajib dua-duanya.
// Data tampil di web ADMIN/SCM/GL dibandingkan Rekap Daily (ft_reports) dan SS6 (ss6_transactions).
import { Router } from "express";
import crypto from "node:crypto";
import path from "node:path";
import { Bad, isDate, makassarToday } from "./util.js";
import { photoStore } from "./filestore.js";
const store = photoStore();
export function validasiFlow(d){
  const ft=String(d.ft||"").trim().toUpperCase().slice(0,30);
  if(!ft) throw new Bad("Pilih FT dulu.");
  if(!isDate(d.tanggal)) throw new Bad("Tanggal tidak valid.");
  const shift=Number(d.shift); if(![1,2].includes(shift)) throw new Bad("Shift harus 1 atau 2.");
  const awal=Number(d.flow_awal), akhir=Number(d.flow_akhir);
  if(!Number.isFinite(awal)||awal<0) throw new Bad("Flow awal harus angka >= 0.");
  if(!Number.isFinite(akhir)||akhir<0) throw new Bad("Flow akhir harus angka >= 0.");
  if(akhir<awal) throw new Bad("Flow akhir tidak boleh lebih kecil dari flow awal.");
  const cid=String(d.client_id||"").trim().slice(0,80);
  if(!cid) throw new Bad("client_id wajib (antre offline).");
  return {ft,tanggal:d.tanggal,shift,awal,akhir,qty:akhir-awal,cid};
}
export function validasiInputWeb(d){
  const ft=String(d.ft||"").trim().toUpperCase().slice(0,30);
  if(!ft) throw new Bad("FT wajib.");
  if(!isDate(d.tanggal)) throw new Bad("Tanggal tidak valid.");
  const shift=Number(d.shift); if(![1,2].includes(shift)) throw new Bad("Shift harus 1 atau 2.");
  return {ft,tanggal:d.tanggal,shift};
}
export function validasiFlowRekap(awal,akhir,pengurang=0){
  if(awal==null||akhir==null) throw new Bad("Flow Awal/Akhir Rekap Fuel Transaksi belum ada.");
  const a=Number(awal),k=Number(akhir);
  if(!Number.isFinite(a)||a<0) throw new Bad("Flow Awal Rekap Fuel Transaksi tidak valid.");
  if(!Number.isFinite(k)||k<0) throw new Bad("Flow Akhir Rekap Fuel Transaksi tidak valid.");
  if(k<a) throw new Bad("Flow Akhir Rekap Fuel Transaksi lebih kecil dari Flow Awal.");
  const p=Number(pengurang)||0;
  if(p<0||p>k-a) throw new Bad("Pengurang flow (flushing/transfer tercatat) tidak valid.");
  return {awal:a,akhir:k,qty:k-a-p,pengurang:p};
}
export function validasiEdit(d){
  const awal=Number(d.flow_awal), akhir=Number(d.flow_akhir);
  if(!Number.isFinite(awal)||awal<0) throw new Bad("Flow awal harus angka >= 0.");
  if(!Number.isFinite(akhir)||akhir<0) throw new Bad("Flow akhir harus angka >= 0.");
  if(akhir<awal) throw new Bad("Flow akhir tidak boleh lebih kecil dari flow awal.");
  return {awal,akhir,qty:akhir-awal};
}
function fotoBuf(v,nama){
  const buf=Buffer.from(String(v||"").replace(/^data:image\/\w+;base64,/,""),"base64");
  if(buf.length<100) throw new Bad(`Foto ${nama} wajib.`);
  if(buf.length>6*1024*1024) throw new Bad(`Foto ${nama} terlalu besar (maks 6 MB).`);
  if(!(buf[0]===0xff&&buf[1]===0xd8)) throw new Bad(`Foto ${nama} harus JPEG.`);
  return buf;
}
export function flowmeterFtRouter({pool,auth,wrap}){
  const r=Router(); const bad=(res,m,c=400)=>res.status(c).json({error:m});
  let siap=false;
  async function ensure(){ if(siap)return;
    await pool.query(`CREATE TABLE IF NOT EXISTS flowmeter_ft (id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      ft text NOT NULL, tanggal date NOT NULL, shift smallint NOT NULL CHECK (shift IN (1,2)),
      flow_awal numeric(14,2) NOT NULL, flow_akhir numeric(14,2) NOT NULL, qty numeric(14,2) NOT NULL,
      foto_awal text NOT NULL, foto_akhir text NOT NULL, input_by text, user_id uuid,
      client_id text NOT NULL UNIQUE, created_at timestamptz NOT NULL DEFAULT now())`);
    await pool.query("CREATE INDEX IF NOT EXISTS flowmeter_ft_tgl ON flowmeter_ft (tanggal, ft, shift)");
    await pool.query("ALTER TABLE flowmeter_ft ADD COLUMN IF NOT EXISTS foto_sounding_depan text");
    await pool.query("ALTER TABLE flowmeter_ft ADD COLUMN IF NOT EXISTS foto_sounding_belakang text");
    await pool.query("ALTER TABLE flowmeter_ft ALTER COLUMN foto_awal DROP NOT NULL").catch(()=>{});
    siap=true; }
  const w=(fn)=>wrap(async(req,res)=>{ try{await ensure();await fn(req,res);}catch(e){ if(e instanceof Bad) return bad(res,e.message,e.kode||400); throw e; }});
  const staf=(req,res,next)=> (["ADMIN","SCM","GL"].includes(req.user.role)&&req.user.mode==="GENERAL")?next():bad(res,"Menu Flowmeter FT hanya ADMIN/SCM/GL Mode General.",403);
  async function flowRekap(ft,tanggal,shift){
    const r=(await pool.query(`SELECT
      (SELECT min(flow_awal)::float FROM ft_reports WHERE deleted_at IS NULL AND tanggal=$2 AND shift=$3
         AND upper(replace(ft,' ','')) IN (upper(replace($1,' ','')),'FT'||upper(replace($1,' ','')))
         AND flow_awal IS NOT NULL) awal,
      (SELECT max(flow_akhir)::float FROM ft_reports WHERE deleted_at IS NULL AND tanggal=$2 AND shift=$3
         AND upper(replace(ft,' ','')) IN (upper(replace($1,' ','')),'FT'||upper(replace($1,' ','')))
         AND flow_akhir IS NOT NULL) akhir,
      (SELECT coalesce(sum(coalesce(groundtest,0)),0)::float FROM ft_reports WHERE deleted_at IS NULL AND tanggal=$2 AND shift=$3
         AND upper(replace(ft,' ','')) IN (upper(replace($1,' ','')),'FT'||upper(replace($1,' ','')))) +
      (SELECT coalesce(sum(qty),0)::float FROM non_po_movements WHERE deleted_at IS NULL AND tanggal=$2 AND shift=$3
         AND keterangan ILIKE 'Keluar '||$1||' sudah tercatat di flowmeter%') pengurang`,[ft,tanggal,shift])).rows[0];
    return r||{awal:null,akhir:null,pengurang:0};
  }

  r.get("/init",auth(),w(async(req,res)=>{
    const ft=(await pool.query("SELECT kode FROM storages WHERE aktif AND jenis='FT' ORDER BY kode")).rows.map(x=>x.kode);
    res.json({ft,tanggal:makassarToday()});
  }));
  // Fuelman input (FUELMAN/GL/ADMIN/SCM), foto wajib awal+akhir, client_id idempotent untuk antre offline.
  r.post("/simpan",auth(),w(async(req,res)=>{
    if(!["FUELMAN","GL","ADMIN","SCM"].includes(req.user.role)) return bad(res,"Akun ini tidak bisa input flowmeter.",403);
    const d=validasiFlow(req.body||{});
    const ada=(await pool.query("SELECT id,qty::float qty FROM flowmeter_ft WHERE client_id=$1",[d.cid])).rows[0];
    if(ada) return res.json({ok:true,id:ada.id,qty:ada.qty,duplikat:true});
    const ba=fotoBuf(req.body.foto_awal,"flow awal"), bk=fotoBuf(req.body.foto_akhir,"flow akhir");
    const id=crypto.randomUUID();
    const relA=path.posix.join("flowmeter-ft",d.tanggal.slice(0,4),d.tanggal.slice(5,7),`${id}-awal.jpg`);
    const relK=path.posix.join("flowmeter-ft",d.tanggal.slice(0,4),d.tanggal.slice(5,7),`${id}-akhir.jpg`);
    await store.put(relA,ba,{contentType:"image/jpeg"}); await store.put(relK,bk,{contentType:"image/jpeg"});
    const ins=await pool.query(`INSERT INTO flowmeter_ft (id,ft,tanggal,shift,flow_awal,flow_akhir,qty,foto_awal,foto_akhir,input_by,user_id,client_id)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) ON CONFLICT (client_id) DO NOTHING RETURNING id`,
      [id,d.ft,d.tanggal,d.shift,d.awal,d.akhir,d.qty,relA,relK,req.user.nama||req.user.nrp,req.user.id,d.cid]);
    if(!ins.rows[0]){ const a=(await pool.query("SELECT id FROM flowmeter_ft WHERE client_id=$1",[d.cid])).rows[0];
      return res.json({ok:true,id:a.id,qty:d.qty,duplikat:true}); }
    await pool.query("INSERT INTO audit_log (user_id,aksi,tabel,record_id,data) VALUES ($1,'simpan','flowmeter_ft',$2,$3)",
      [req.user.id,id,{ft:d.ft,tanggal:d.tanggal,shift:d.shift,qty:d.qty}]).catch(()=>{});
    res.json({ok:true,id,qty:d.qty});
  }));
  // Web report per FT: semua FT aktif tampil per tanggal/shift, belum input = Belum Input.
  r.get("/list",auth(),staf,w(async(req,res)=>{
    const dari=isDate(req.query.dari)?req.query.dari:makassarToday();
    let sampai=isDate(req.query.sampai)?req.query.sampai:dari;
    if(sampai<dari) sampai=dari;
    const shiftP=[1,2].includes(Number(req.query.shift))?Number(req.query.shift):0;
    const hari=Math.min(31,Math.round((Date.parse(sampai)-Date.parse(dari))/864e5)+1);
    const tglAkhir=new Date(Date.parse(dari)+(hari-1)*864e5).toISOString().slice(0,10);
    const rows=(await pool.query(`WITH ft AS (SELECT kode FROM storages WHERE aktif AND jenis='FT'),
      tgl AS (SELECT generate_series($1::date,$2::date,'1 day')::date d),
      sh AS (SELECT unnest(CASE WHEN $3=0 THEN ARRAY[1,2] ELSE ARRAY[$3] END) s),
      dasar AS (SELECT ft.kode ft,tgl.d tanggal,sh.s shift FROM ft CROSS JOIN tgl CROSS JOIN sh),
      fm AS (SELECT DISTINCT ON (ft,tanggal,shift) id,ft,tanggal,shift,flow_awal,flow_akhir,qty,input_by,foto_sounding_depan,foto_sounding_belakang
             FROM flowmeter_ft WHERE tanggal BETWEEN $1 AND $2 ORDER BY ft,tanggal,shift,created_at DESC)
      SELECT b.ft,to_char(b.tanggal,'YYYY-MM-DD') tanggal,b.shift,f.id,
        f.flow_awal::float awal,f.flow_akhir::float akhir,f.qty::float qty,f.input_by,(f.foto_sounding_depan IS NOT NULL) sounding_depan,(f.foto_sounding_belakang IS NOT NULL) sounding_belakang,
        (SELECT coalesce(sum(volume),0)::float FROM ss6_transactions s WHERE s.transaction_id LIKE 'DA03%' AND s.tanggal=b.tanggal AND s.shift=b.shift
           AND upper(replace(s.gas_station,' ','')) IN (upper(replace(b.ft,' ','')), 'FT'||upper(replace(b.ft,' ','')))) ss6,
        (SELECT coalesce(sum(flow_akhir-flow_awal-coalesce(groundtest,0)),0)::float FROM ft_reports t WHERE t.tanggal=b.tanggal AND t.shift=b.shift
           AND t.deleted_at IS NULL AND upper(replace(t.ft,' ','')) IN (upper(replace(b.ft,' ','')), 'FT'||upper(replace(b.ft,' ','')))) rekap,
        (SELECT min(t.flow_awal)::float FROM ft_reports t WHERE t.tanggal=b.tanggal AND t.shift=b.shift
           AND t.deleted_at IS NULL AND t.flow_awal IS NOT NULL
           AND upper(replace(t.ft,' ','')) IN (upper(replace(b.ft,' ','')), 'FT'||upper(replace(b.ft,' ','')))
            ) "rekapAwal",
        (SELECT max(t.flow_akhir)::float FROM ft_reports t WHERE t.tanggal=b.tanggal AND t.shift=b.shift
           AND t.deleted_at IS NULL AND t.flow_akhir IS NOT NULL
           AND upper(replace(t.ft,' ','')) IN (upper(replace(b.ft,' ','')), 'FT'||upper(replace(b.ft,' ','')))
            ) "rekapAkhir",
        (SELECT coalesce(sum(coalesce(t.groundtest,0)),0)::float FROM ft_reports t WHERE t.tanggal=b.tanggal AND t.shift=b.shift
           AND t.deleted_at IS NULL AND upper(replace(t.ft,' ','')) IN (upper(replace(b.ft,' ','')), 'FT'||upper(replace(b.ft,' ',''))))
        + (SELECT coalesce(sum(n.qty),0)::float FROM non_po_movements n WHERE n.deleted_at IS NULL AND n.tanggal=b.tanggal AND n.shift=b.shift
           AND n.keterangan ILIKE 'Keluar '||b.ft||' sudah tercatat di flowmeter%') pengurang
      FROM dasar b LEFT JOIN fm f ON f.ft=b.ft AND f.tanggal=b.tanggal AND f.shift=b.shift
      ORDER BY b.tanggal DESC,b.ft,b.shift`,[dari,tglAkhir,shiftP])).rows;
    for(const x of rows){ delete x.rekap;
      // Qty Flow presisi = flow akhir-awal dikurangi flushing/groundtest dan transfer keluar
      // yang sudah tercatat di flowmeter (portal: Flushing/Transfer, bukan deviasi refueling).
      x.rekapQty=(x.rekapAwal==null||x.rekapAkhir==null)?null:x.rekapAkhir-x.rekapAwal-(x.pengurang||0);
      x.rekapDaily=x.rekapQty;
      if(x.id==null){ x.status="Belum Input"; x.selisihSs6=x.rekapQty==null?null:x.rekapQty-x.ss6; }
      else if(x.rekapQty==null){ x.selisihSs6=null; x.status="Sudah Input"; }
      else { x.selisihSs6=x.rekapQty-x.ss6; x.status=Math.abs(x.selisihSs6)<0.5?"Cocok":"Selisih"; } }
    // Bacaan flowmeter portal/Excel per pengisian, bukan batas shift: selisih shift yang
    // total harinya cocok = geser shift, bukan selisih data. Tandai, jangan ubah angka.
    const perHari=new Map();
    for(const x of rows){ if(x.selisihSs6==null) continue; const k=x.ft+"|"+x.tanggal;
      const g=perHari.get(k)||{n:0,total:0,rows:[]}; g.n++; g.total+=x.selisihSs6; g.rows.push(x); perHari.set(k,g); }
    for(const g of perHari.values()) if(g.n===2&&Math.abs(g.total)<0.5)
      for(const x of g.rows){ x.geserShift=Math.abs(x.selisihSs6)>=0.5; if(x.geserShift&&x.status==="Selisih") x.status="Cocok (geser shift)"; }
    const ringkas={totalFt:rows.length,sudah:rows.filter(x=>x.id!=null).length,
      belum:rows.filter(x=>x.id==null).length,
      cocok:rows.filter(x=>x.status==="Cocok"||x.status==="Cocok (geser shift)"||(x.id==null&&x.selisihSs6!=null&&Math.abs(x.selisihSs6)<0.5)||x.geserShift).length,
      selisih:rows.filter(x=>x.selisihSs6!=null&&Math.abs(x.selisihSs6)>=0.5&&!x.geserShift).length,
      qtyFlow:rows.reduce((a,x)=>a+(x.rekapQty||0),0),ss6:rows.reduce((a,x)=>a+(x.ss6||0),0)};
    res.json({rows,ringkas,dari,sampai:tglAkhir,shift:shiftP});
  }));
  // Edit Monitoring Presisi: ADMIN/SCM/GL General saja. FT/tanggal/shift terkunci (tidak diubah),
  // flow awal/akhir + foto awal/akhir boleh diganti (foto kosong = foto lama tetap), qty otomatis, audit lama->baru.
  r.post("/edit/:id",auth(),staf,w(async(req,res)=>{
    const lama=(await pool.query(`SELECT id,ft,to_char(tanggal,'YYYY-MM-DD') tanggal,shift,
      flow_awal::float awal,flow_akhir::float akhir,qty::float qty,foto_awal,foto_akhir,foto_sounding_depan,foto_sounding_belakang,input_by
      FROM flowmeter_ft WHERE id=$1`,[req.params.id])).rows[0];
    if(!lama) return bad(res,"Data tidak ditemukan.",404);
    const fr=await flowRekap(lama.ft,lama.tanggal,lama.shift);
    const d=(fr.awal==null||fr.akhir==null)?{awal:lama.awal,akhir:lama.akhir,qty:lama.qty}:validasiFlowRekap(fr.awal,fr.akhir,fr.pengurang);
    let relA=lama.foto_awal, relK=lama.foto_akhir, relSD=lama.foto_sounding_depan, relSB=lama.foto_sounding_belakang;
    const cap=Date.now();
    if(req.body.foto_awal){ const ba=fotoBuf(req.body.foto_awal,"flow awal");
      relA=path.posix.join("flowmeter-ft",lama.tanggal.slice(0,4),lama.tanggal.slice(5,7),`${lama.id}-awal-edit-${cap}.jpg`);
      await store.put(relA,ba,{contentType:"image/jpeg"}); }
    if(req.body.foto_akhir){ const bk=fotoBuf(req.body.foto_akhir,"flow akhir");
      relK=path.posix.join("flowmeter-ft",lama.tanggal.slice(0,4),lama.tanggal.slice(5,7),`${lama.id}-akhir-edit-${cap}.jpg`);
      await store.put(relK,bk,{contentType:"image/jpeg"}); }
    if(req.body.foto_sounding_depan){ const b=fotoBuf(req.body.foto_sounding_depan,"sounding depan");
      relSD=path.posix.join("flowmeter-ft",lama.tanggal.slice(0,4),lama.tanggal.slice(5,7),`${lama.id}-sounding-depan-edit-${cap}.jpg`);
      await store.put(relSD,b,{contentType:"image/jpeg"}); }
    if(req.body.foto_sounding_belakang){ const b=fotoBuf(req.body.foto_sounding_belakang,"sounding belakang");
      relSB=path.posix.join("flowmeter-ft",lama.tanggal.slice(0,4),lama.tanggal.slice(5,7),`${lama.id}-sounding-belakang-edit-${cap}.jpg`);
      await store.put(relSB,b,{contentType:"image/jpeg"}); }
    await pool.query(`UPDATE flowmeter_ft SET flow_awal=$2,flow_akhir=$3,qty=$4,foto_awal=$5,foto_akhir=$6,foto_sounding_depan=$7,foto_sounding_belakang=$8 WHERE id=$1`,
      [lama.id,d.awal,d.akhir,d.qty,relA,relK,relSD,relSB]);
    await pool.query("INSERT INTO audit_log (user_id,aksi,tabel,record_id,data) VALUES ($1,'flowmeter_ft_edit','flowmeter_ft',$2,$3)",
      [req.user.id,lama.id,{ft:lama.ft,tanggal:lama.tanggal,shift:lama.shift,oleh:req.user.nama||req.user.nrp,role:req.user.role,
        lama:{awal:lama.awal,akhir:lama.akhir,qty:lama.qty,foto_awal:lama.foto_awal,foto_akhir:lama.foto_akhir,foto_sounding_depan:lama.foto_sounding_depan,foto_sounding_belakang:lama.foto_sounding_belakang},
        baru:{awal:d.awal,akhir:d.akhir,qty:d.qty,foto_awal:relA,foto_akhir:relK,foto_sounding_depan:relSD,foto_sounding_belakang:relSB}}]).catch(()=>{});
    const ss6=(await pool.query(`SELECT coalesce(sum(volume),0)::float ss6 FROM ss6_transactions
      WHERE transaction_id LIKE 'DA03%' AND tanggal=$1 AND shift=$2 AND upper(replace(gas_station,' ','')) IN (upper(replace($3,' ','')),'FT'||upper(replace($3,' ','')))`,
      [lama.tanggal,lama.shift,lama.ft])).rows[0].ss6;
    const selisihSs6=d.qty-ss6;
    res.json({ok:true,id:lama.id,ft:lama.ft,tanggal:lama.tanggal,shift:lama.shift,awal:d.awal,akhir:d.akhir,qty:d.qty,
      ss6,selisihSs6,status:Math.abs(selisihSs6)<0.5?"Cocok":"Selisih",sudahInput:true});
  }));
  // Input web Monitoring Presisi: ADMIN/SCM/GL General klik baris Belum Input, upload 3 foto wajib
  // (flow awal, flow akhir, sounding). Sudah ada data FT/tanggal/shift yang sama = tolak, tidak dobel.
  r.post("/input-web",auth(),staf,w(async(req,res)=>{
    const d=validasiInputWeb(req.body||{});
    const aktif=(await pool.query("SELECT 1 FROM storages WHERE aktif AND jenis='FT' AND kode=$1",[d.ft])).rows[0];
    if(!aktif) return bad(res,"FT tidak aktif / tidak ditemukan.",404);
    const fr=await flowRekap(d.ft,d.tanggal,d.shift);
    const flow=validasiFlowRekap(fr.awal,fr.akhir,fr.pengurang);
    const bk=fotoBuf(req.body.foto_akhir,"flowmeter akhir"),
          bsd=fotoBuf(req.body.foto_sounding_depan,"sounding depan"),
          bsb=fotoBuf(req.body.foto_sounding_belakang,"sounding belakang");
    const id=crypto.randomUUID();
    const relK=path.posix.join("flowmeter-ft",d.tanggal.slice(0,4),d.tanggal.slice(5,7),`${id}-akhir.jpg`);
    const relSD=path.posix.join("flowmeter-ft",d.tanggal.slice(0,4),d.tanggal.slice(5,7),`${id}-sounding-depan.jpg`);
    const relSB=path.posix.join("flowmeter-ft",d.tanggal.slice(0,4),d.tanggal.slice(5,7),`${id}-sounding-belakang.jpg`);
    const client=await pool.connect();
    try{
      await client.query("BEGIN");
      await client.query("SELECT pg_advisory_xact_lock(hashtext($1))",[`flowmeter_ft:${d.ft}:${d.tanggal}:${d.shift}`]);
      const ada=(await client.query("SELECT id FROM flowmeter_ft WHERE ft=$1 AND tanggal=$2 AND shift=$3 LIMIT 1",[d.ft,d.tanggal,d.shift])).rows[0];
      if(ada){ await client.query("ROLLBACK"); return bad(res,"Sudah Input. Klik barisnya untuk edit, data tidak didobel.",409); }
      await store.put(relK,bk,{contentType:"image/jpeg"});
      await store.put(relSD,bsd,{contentType:"image/jpeg"});
      await store.put(relSB,bsb,{contentType:"image/jpeg"});
      await client.query(`INSERT INTO flowmeter_ft (id,ft,tanggal,shift,flow_awal,flow_akhir,qty,foto_awal,foto_akhir,foto_sounding_depan,foto_sounding_belakang,input_by,user_id,client_id)
        VALUES ($1,$2,$3,$4,$5,$6,$7,NULL,$8,$9,$10,$11,$12,$13)`,
        [id,d.ft,d.tanggal,d.shift,flow.awal,flow.akhir,flow.qty,relK,relSD,relSB,req.user.nama||req.user.nrp,req.user.id,`web-${id}`]);
      await client.query("INSERT INTO audit_log (user_id,aksi,tabel,record_id,data) VALUES ($1,'flowmeter_ft_input_web','flowmeter_ft',$2,$3)",
        [req.user.id,id,{ft:d.ft,tanggal:d.tanggal,shift:d.shift,awal:flow.awal,akhir:flow.akhir,qty:flow.qty,sumber:"Rekap Fuel Transaksi",oleh:req.user.nama||req.user.nrp,role:req.user.role}]).catch(()=>{});
      await client.query("COMMIT");
    }catch(e){ await client.query("ROLLBACK").catch(()=>{}); throw e; }
    finally{ client.release(); }
    const ss6=(await pool.query(`SELECT coalesce(sum(volume),0)::float ss6 FROM ss6_transactions
      WHERE transaction_id LIKE 'DA03%' AND tanggal=$1 AND shift=$2 AND upper(replace(gas_station,' ','')) IN (upper(replace($3,' ','')),'FT'||upper(replace($3,' ','')))`,
      [d.tanggal,d.shift,d.ft])).rows[0].ss6;
    const selisihSs6=flow.qty-ss6;
    res.json({ok:true,id,ft:d.ft,tanggal:d.tanggal,shift:d.shift,awal:flow.awal,akhir:flow.akhir,qty:flow.qty,
      ss6,selisihSs6,status:Math.abs(selisihSs6)<0.5?"Cocok":"Selisih",sudahInput:true});
  }));
  r.get("/foto/:id/:slot",auth(),w(async(req,res,next)=>{
    const col={awal:"foto_awal",akhir:"foto_akhir","sounding-depan":"foto_sounding_depan","sounding-belakang":"foto_sounding_belakang"}[req.params.slot];
    if(!col) return bad(res,"Slot tidak valid.");
    const row=(await pool.query(`SELECT ${col} f,user_id FROM flowmeter_ft WHERE id=$1`,[req.params.id])).rows[0];
    if(!row||!row.f) return bad(res,"Data tidak ditemukan.",404);
    if(!(["ADMIN","SCM","GL"].includes(req.user.role)&&req.user.mode==="GENERAL")&&row.user_id!==req.user.id)
      return bad(res,"Tidak boleh lihat foto ini.",403);
    res.set("Cache-Control","private, max-age=300").type("image/jpeg");
    store.send(res,row.f,()=>bad(res,"File foto tidak ada.",404),next);
  }));
  return r;
}
