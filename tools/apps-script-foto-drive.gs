// Foto penerimaan FuelCenter -> Google Drive. Deploy: Web app, execute as me, access anyone.
// Salin URL /exec ke FuelCenter Pengaturan > FOTO_DRIVE_URL (atau env FOTO_DRIVE_URL di server).
function doPost(e) {
  try {
    var data = JSON.parse(e.postData.contents || '{}');
    if (data.action !== 'fotoPenerimaan') return out({ ok: false, error: 'action tidak dikenal' });
    var props = PropertiesService.getScriptProperties();
    var id = props.getProperty('FOTO_PENERIMAAN_FOLDER');
    var folder;
    if (id) { try { folder = DriveApp.getFolderById(id); } catch (err) {} }
    if (!folder) { folder = DriveApp.createFolder('FUEL - Foto Penerimaan'); props.setProperty('FOTO_PENERIMAAN_FOLDER', folder.getId()); }
    var b64 = String(data.image || '').replace(/^data:image\/\w+;base64,/, '');
    var file = folder.createFile(Utilities.newBlob(Utilities.base64Decode(b64), 'image/jpeg', data.nama || 'foto.jpg'));
    return out({ ok: true, id: file.getId(), url: file.getUrl() });
  } catch (err) { return out({ ok: false, error: String(err) }); }
}
function out(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }
