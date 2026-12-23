/**
 * ייבוא חד-פעמי מ-Safeguard. מדביקים כקובץ נוסף בעורך של Apps Script, מריצים, ומוחקים בסוף.
 * לפני: setup() רץ, והתיקייה "Safeguard-import" נמצאת ב-Drive של אותו חשבון.
 * סדר: sg1_projects → sg2_files (שוב ושוב, אפשר בכמה טאבים, עד ש-left הוא 0) → sg3_import → sg4_check
 * בטוח להריץ שוב כל שלב: קובץ או שורה שכבר קיימים לא נוצרים שוב.
 */
var SG_FOLDER_ = 'Safeguard-import';
var SG_SUB_ = 'קבצים מ-Safeguard';
var SG_SHARDS_ = 5;
var SG_BUDGET_MS_ = 270000;

function sgSource_() {
  var it = DriveApp.getFoldersByName(SG_FOLDER_);
  if (!it.hasNext()) throw new Error('לא נמצאה ב-Drive תיקייה בשם ' + SG_FOLDER_);
  return it.next();
}
function sgCsv_(name) {
  var it = sgSource_().getFilesByName(name + '.csv');
  if (!it.hasNext()) throw new Error('חסר ' + name + '.csv');
  var rows = Utilities.parseCsv(it.next().getBlob().getDataAsString('UTF-8').replace(/^\uFEFF/, ''));
  var head = rows.shift();
  return rows.map(function (r) {
    var o = {};
    head.forEach(function (h, i) { o[h] = r[i]; });
    return o;
  });
}
/** מפת שם פרויקט → שורה, ותת-תיקייה לכל פרויקט לפי הסדר ב-Projects.csv. */
function sgFolders_() {
  var byName = {};
  readRows_('Projects').forEach(function (p) { byName[str_(p.name)] = p; });
  return sgCsv_('Projects').map(function (r) {
    var p = byName[r.name];
    if (!p) throw new Error('הפרויקט חסר, קודם מריצים sg1_projects: ' + r.name);
    var parent = projectFolder_(p), it = parent.getFoldersByName(SG_SUB_);
    return it.hasNext() ? it.next() : parent.createFolder(SG_SUB_);
  });
}
function sgIndex_(folders) {
  var map = {};
  folders.forEach(function (f) {
    var it = f.getFiles();
    while (it.hasNext()) { var x = it.next(); map[x.getName()] = x.getId(); }
  });
  return map;
}

function sg1_projects() {
  MEMO_ = { fresh: true };
  var have = {};
  readRows_('Projects').forEach(function (p) { have[str_(p.name)] = true; });
  sgCsv_('Projects').forEach(function (r) {
    if (!have[r.name]) insertRow_('Projects', { id: newId_(), name: r.name, address: '', active: 'TRUE', created_at: nowIso_() });
  });
  sgFolders_();
  bumpTables_(['Projects']);
  Logger.log(JSON.stringify({ projects: readRows_('Projects').length }));
}

function sg2_files() {
  MEMO_ = { fresh: true };
  var started = nowMs_(), props = PropertiesService.getScriptProperties(), lock = LockService.getScriptLock();
  lock.waitLock(20000);
  var shard = parseInt(props.getProperty('SG_SHARD') || '0', 10) % SG_SHARDS_;
  props.setProperty('SG_SHARD', String(shard + 1));
  lock.releaseLock();
  var folders = sgFolders_(), have = sgIndex_(folders), zips = [], it = sgSource_().getFiles();
  while (it.hasNext()) { var f = it.next(); if (/^files-\d+\.zip$/.test(f.getName())) zips.push(f); }
  zips.sort(function (a, b) { return a.getName() < b.getName() ? -1 : 1; });
  var made = 0, left = 0;
  zips.forEach(function (z, i) {
    if (i % SG_SHARDS_ !== shard) return; // כל הרצה מטפלת בקובצי ZIP אחרים, כדי שלא ייווצרו כפילויות
    if (nowMs_() - started > SG_BUDGET_MS_) { left += 1; return; }
    Utilities.unzip(z.getBlob().setContentType('application/zip')).forEach(function (b) {
      var name = b.getName();
      if (have[name]) return;
      if (nowMs_() - started > SG_BUDGET_MS_) { left += 1; return; }
      var ext = name.split('.').pop();
      var mime = { jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp', pdf: 'application/pdf',
        docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' }[ext];
      var file = folders[+name.split('_')[1]].createFile(b.setContentType(mime));
      // מסמכי עובדים (w) תמיד פרטיים. רק תמונות של ליקויים (p) ומסמכי פרויקט (r) נפתחים בקישור, כמו בהעלאה רגילה
      if (name.charAt(0) !== 'w') file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
      have[name] = file.getId();
      made += 1;
    });
  });
  Logger.log(JSON.stringify({ shard: shard, zips: zips.length, made: made, left: left, total: Object.keys(have).length }));
}

function sgAppend_(name, objs) {
  if (!objs.length) return;
  var sh = sheet_(name), headers = table_(name).headers, at = sh.getLastRow() + 1;
  if (sh.getMaxRows() < at + objs.length - 1) sh.insertRowsAfter(sh.getMaxRows(), at + objs.length - 1 - sh.getMaxRows());
  sh.getRange(at, 1, objs.length, headers.length).setNumberFormat('@').setValues(objs.map(function (o) {
    return headers.map(function (h) { return sheetSafe(o[h] === undefined ? '' : String(o[h])); });
  }));
  SpreadsheetApp.flush();
  touched_(name);
}
function sgColumns_(name, rows) {
  var sh = sheet_(name), headers = table_(name).headers;
  Object.keys(rows[0] || {}).filter(function (c) { return headers.indexOf(c) < 0; }).forEach(function (c) {
    sh.getRange(1, sh.getLastColumn() + 1).setValue(c);
  });
  touched_(name);
}

function sg3_import() {
  MEMO_ = { fresh: true };
  var files = sgIndex_(sgFolders_()), data = {}, missing = {};
  var cols = { Workers: ['cert_file_ids', 'permit_file_ids'], Equipment: [], Posts: ['photo_ids'], Comments: ['photo_ids'], Reports: ['file_id'] };
  Object.keys(cols).forEach(function (k) {
    data[k] = sgCsv_(k);
    data[k].forEach(function (r) {
      cols[k].forEach(function (c) {
        r[c] = splitIds_(r[c]).map(function (n) { if (!files[n]) missing[n] = 1; return files[n]; }).join(',');
      });
    });
  });
  if (Object.keys(missing).length) throw new Error('חסרים ' + Object.keys(missing).length + ' קבצים. מריצים שוב את sg2_files. לא שיניתי כלום.');
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var projects = {}, users = {}, newUsers = [];
    readRows_('Projects').forEach(function (p) { projects[str_(p.name)] = str_(p.id); });
    readRows_('Users').forEach(function (u) { users[str_(u.name)] = str_(u.id); });
    var person = function (n) {
      n = str_(n);
      if (!n) return '';
      if (!users[n]) {
        users[n] = newId_();
        // רק לשם בתיעוד: בלי טלפון, בלי קוד ולא פעיל, אז אי אפשר להיכנס איתו
        newUsers.push({ id: users[n], name: n, role: 'member', active: 'FALSE', created_at: nowIso_(), token_ver: '0' });
      }
      return users[n];
    };
    Object.keys(data).forEach(function (k) {
      data[k].forEach(function (r) {
        if (r.project_id !== undefined) {
          if (!projects[r.project_id]) throw new Error('פרויקט לא מוכר');
          r.project_id = projects[r.project_id];
        }
        ['author_id', 'closed_by'].forEach(function (c) { if (r[c]) r[c] = person(r[c]); });
      });
    });
    sgAppend_('Users', newUsers);
    Object.keys(data).forEach(function (k) {
      var have = {};
      readRows_(k).forEach(function (r) { have[str_(r.id)] = 1; });
      sgColumns_(k, data[k]);
      sgAppend_(k, data[k].filter(function (r) { return !have[r.id]; }));
    });
    var cats = {};
    readRows_('Categories').forEach(function (c) { cats[str_(c.name)] = true; });
    sgAppend_('Categories', data.Posts.map(function (p) { return str_(p.category); }).filter(function (c) {
      if (!c || cats[c]) return false;
      cats[c] = true;
      return true;
    }).map(function (c) { return { name: c, active: 'TRUE' }; }));
    CacheService.getScriptCache().remove(DASH_CACHE_KEY);
  } finally {
    commitWrites_();
    lock.releaseLock();
  }
  bumpTables_(Object.keys(SCHEMA));
  sg4_check();
}

function sg4_check() {
  MEMO_ = { fresh: true };
  var counts = {}, files = {}, open = 0;
  Object.keys(SCHEMA).forEach(function (n) { counts[n] = readRows_(n).length; });
  readRows_('Workers').forEach(function (w) { workerDocIds_(w).forEach(function (id) { files[id] = 1; }); });
  // דגימה: מסמכי עובדים חייבים להישאר פרטיים
  Object.keys(files).slice(0, 25).forEach(function (id) {
    if (DriveApp.getFileById(id).getSharingAccess() !== DriveApp.Access.PRIVATE) open += 1;
  });
  Logger.log(JSON.stringify({ counts: counts, workerFiles: Object.keys(files).length, sampleNotPrivate: open }));
}
