#!/usr/bin/env python3
"""Patch FUEL APK 9.8 -> 9.9 (satu aplikasi):
- FM Akhir: tombol BUAT FORM, sounding closing akhir (liter otomatis dari tabel tera),
  nama operator + fuelman pendamping opsional; record fm membawa buatForm/soundingClosing/
  operator/fuelmanPendamping ke FuelCenter (form refueling dibuat server, admin cek + pilih GL).
- Transfer: FM awal terkunci dari flow akhir sebelumnya tapi bisa diedit (ketik ulang = update).
- Spreadsheet tetap jalan di belakang, kotak Spreadsheet di tab Data disembunyikan
  (download dari web FuelCenter). Receiving tetap tidak ada di APK.
Usage: FUEL_APK_VERSION=9.9 patch_fuelapk99.py <in-9.8.apk> <out-unsigned.apk>
       patch_fuelapk99.py --bundle <in.bundle> <out.bundle>
Every replacement must match exactly once. Sign with the 9.8 key so phones update in place.
"""
import sys, os, zipfile, importlib.util

_spec = importlib.util.spec_from_file_location("pf", os.path.join(os.path.dirname(os.path.abspath(__file__)), "patch_fuelapk.py"))
pf = importlib.util.module_from_spec(_spec); _spec.loader.exec_module(pf)

def patch_bundle(s, VER):
    def rep(old, new):
        nonlocal s
        assert s.count(old) == 1, f"patch does not match exactly once ({s.count(old)}): {old[:90]}"
        s = s.replace(old, new, 1)
    rep("e.APP_VERSION='9.8'", "e.APP_VERSION='" + VER + "'")
    rep("V='9.8'", "V='" + VER + "'")
    # Spreadsheet sembunyi di APK (tetap jalan di belakang, download dari web)
    rep("l.default.createElement(r.View,{style:o.sheetBox},l.default.createElement(_r(d[8]).Icon,{name:\"google-spreadsheet\"",
        "l.default.createElement(r.View,{style:[o.sheetBox,{display:'none'}]},l.default.createElement(_r(d[8]).Icon,{name:\"google-spreadsheet\"")
    # Transfer: FM awal bisa diedit. State baru + he mengikuti ketikan bila diisi.
    rep("ie=(0,a.useState)('tandon'),oe=(0,l.default)(ie,2),fe=oe[0],de=oe[1],",
        "ie=(0,a.useState)('tandon'),oe=(0,l.default)(ie,2),fe=oe[0],de=oe[1],"
        "FAX0=(0,a.useState)(''),FAX1=(0,l.default)(FAX0,2),FAX=FAX1[0],setFAX=FAX1[1],")
    rep("he=ce?Math.max(Number(ce.fmAwal)||0,ge):null,",
        "he=''!==FAX&&null!==(0,_r(d[10]).toNumber)(FAX)?(0,_r(d[10]).toNumber)(FAX):ce?Math.max(Number(ce.fmAwal)||0,ge):null,")
    rep('a.default.createElement(n.Text,{style:h.infoVal},(0,_r(d[10]).fmtNum)(he)))):null,',
        'a.default.createElement(n.Text,{style:h.infoVal},(0,_r(d[10]).fmtNum)(he)))):null,'
        'ce?a.default.createElement(_r(d[9]).NumField,{label:"FM awal (terkunci, bisa diedit bila selisih)",unit:"L",icon:"counter",'
        'value:FAX,onChange:setFAX,placeholder:String(he==null?"":he),hint:"Kosong = flow akhir sebelumnya. Ketik ulang bila salah, langsung update."}):null,')
    # FM Akhir: state sounding closing + operator + pendamping
    rep("SA0=(0,a.useState)(!1),SA1=(0,n.default)(SA0,2),SA=SA1[0],setSA=SA1[1],",
        "SA0=(0,a.useState)(!1),SA1=(0,n.default)(SA0,2),SA=SA1[0],setSA=SA1[1],"
        "SC0=(0,a.useState)(''),SC1=(0,n.default)(SC0,2),SC=SC1[0],setSC=SC1[1],"
        "OP0=(0,a.useState)(''),OP1=(0,n.default)(OP0,2),OP=OP1[0],setOP=OP1[1],"
        "PD0=(0,a.useState)(''),PD1=(0,n.default)(PD0,2),PD=PD1[0],setPD=PD1[1],")
    # field baru sebelum Keterangan; liter closing otomatis dari tabel tera FT
    rep('a.default.createElement(r.View,{onLayout:h.onLayout(\'note\')}),a.default.createElement(_r(d[8]).TextField,{label:"Keterangan (opsional)"',
        'a.default.createElement(_r(d[8]).NumField,{label:"Sounding closing akhir (cm)",unit:"cm",icon:"ruler",value:SC,onChange:setSC,'
        'hint:(function(){var q=(0,_r(d[9]).toNumber)(SC);if(null===q)return"Liter closing otomatis dari tabel tera";'
        'var L=null;try{L=(0,_r(428).teraToLiter)(u.profile.ft,q)}catch(e){}return null===L||void 0===L?"Tabel tera belum ada \\u2014 liter dihitung server":"= "+(0,_r(d[9]).fmtNum)(L)+" L"})()}),'
        'a.default.createElement(_r(d[8]).TextField,{label:"Nama operator (opsional)",icon:"account-outline",value:OP,onChange:setOP,autoCapitalize:"words"}),'
        'a.default.createElement(_r(d[8]).TextField,{label:"Fuelman pendamping (opsional)",icon:"account-multiple-outline",value:PD,onChange:setPD,autoCapitalize:"words"}),'
        'a.default.createElement(r.View,{onLayout:h.onLayout(\'note\')}),a.default.createElement(_r(d[8]).TextField,{label:"Keterangan (opsional)"')
    # tombol + record fm membawa buatForm dll
    rep('title:"SIMPAN FM AKHIR"', 'title:"BUAT FORM"')
    rep("fmAkhir:J,keterangan:v.trim(),",
        "fmAkhir:J,buatForm:!0,soundingClosing:(0,_r(d[9]).toNumber)(SC),"
        "soundingClosingL:(function(){var q=(0,_r(d[9]).toNumber)(SC);if(null===q)return null;try{return(0,_r(428).teraToLiter)(u.profile.ft,q)}catch(e){return null}})(),"
        "operator:OP.trim(),fuelmanPendamping:PD.trim(),keterangan:v.trim(),")
    rep("W({kind:'ok',title:'FM awal & akhir tersimpan'",
        "W({kind:'ok',title:'Form dibuat'")
    rep("'. Kedua foto & data dikirim ke spreadsheet saat ada internet.'}),w(''),F(''),M(null),setFA(''),setPA(null),q(!1);",
        "'. Form masuk FuelCenter: admin cek + pilih GL, lalu GL approve. Form yang sudah approve bisa di-download.'}),w(''),F(''),M(null),setFA(''),setPA(null),setSC(''),setOP(''),setPD(''),q(!1);")
    return s

def main():
    VER = os.environ.get("FUEL_APK_VERSION", "")
    if not pf.VER_RE.match(VER): raise SystemExit("set FUEL_APK_VERSION (e.g. 9.9), got " + repr(VER))
    if sys.argv[1] == "--bundle":
        open(sys.argv[3], "w", encoding="utf8").write(patch_bundle(open(sys.argv[2], encoding="utf8").read(), VER)); print("patched bundle ->", sys.argv[3]); return
    src, out = sys.argv[1], sys.argv[2]
    zin = zipfile.ZipFile(src)
    s = patch_bundle(zin.read("assets/index.android.bundle").decode("utf8"), VER)
    man = pf.patch_manifest(zin.read("AndroidManifest.xml"), VER, pf.version_code(VER))
    with zipfile.ZipFile(out, "w") as zout:
        for info in zin.infolist():
            if info.filename.startswith("META-INF/") and info.filename.upper().endswith((".SF", ".RSA", ".DSA", ".EC", "MANIFEST.MF")):
                continue
            data = (s.encode("utf8") if info.filename == "assets/index.android.bundle"
                    else man if info.filename == "AndroidManifest.xml" else zin.read(info.filename))
            zi = zipfile.ZipInfo(info.filename, date_time=info.date_time); zi.compress_type = info.compress_type; zi.external_attr = info.external_attr
            zout.writestr(zi, data)
    print("patched ->", out, "version", VER, "versionCode", pf.version_code(VER))

if __name__ == "__main__":
    main()
