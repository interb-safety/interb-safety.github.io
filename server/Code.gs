/**
 * שטח בטוח — שרת (Google Apps Script Web App).
 *
 * הקמה: ממלאים את SETUP_ADMIN למטה, מריצים פעם אחת את setup(),
 * ומפרסמים כ-Web app (Execute as: Me, Who has access: Anyone). פרטים ב-SETUP.md.
 *
 * כל קריאה: POST עם גוף JSON {action, token, payload}; תשובה {ok, data} או {ok:false, code, error}.
 */

// ===== למלא לפני הרצת setup() בפעם הראשונה =====
var SETUP_ADMIN = {
  name: 'מנהל', // השם שיופיע באפליקציה
  phone: '', // למשל '0501234567'
  pin: '', // קוד כניסה: 4–6 ספרות
};

// מזהה הגיליון, רק כשהסקריפט הוא פרויקט עצמאי ולא נפתח מתוך הגיליון (תוספים ← Apps Script)
var SETUP_SHEET_ID = '';

var TZ = 'Asia/Jerusalem';
var TOKEN_TTL_DAYS = 180;
var MAX_LOGIN_FAILS = 5;
var LOGIN_LOCK_SECONDS = 15 * 60;
var MAX_PHOTOS = 5;
var MAX_WORKER_DOCS = 10; // קבצים מכל סוג לעובד
var DASH_CACHE_KEY = 'dashboard_v3';
var CACHE_SECONDS = 600; // כמה זמן לשמור עותק מוכן של טבלאות ושל הסיכום

var SCHEMA = {
  Users: ['id', 'name', 'phone', 'pin_hash', 'pin_salt', 'role', 'active', 'created_at', 'token_ver'],
  Projects: ['id', 'name', 'address', 'cover_file_id', 'folder_id', 'active', 'created_at'],
  Reports: ['id', 'project_id', 'report_date', 'file_id', 'uploaded_by', 'uploaded_at'],
  Categories: ['name', 'active'],
  Posts: ['id', 'project_id', 'type', 'category', 'location', 'description', 'photo_ids', 'author_id', 'created_at',
    'assignee_id', 'responsible', 'due_date', 'status', 'closed_by', 'closed_at'],
  Comments: ['id', 'post_id', 'author_id', 'created_at', 'kind', 'text', 'photo_ids'],
  Workers: ['id', 'project_id', 'name', 'id_number', 'employer', 'phone', 'notes'],
  Equipment: ['id', 'project_id', 'name', 'type', 'serial', 'notes'],
  DailyLogs: ['id', 'project_id', 'log_date', 'serial', 'status', 'work_start', 'work_end', 'weather', 'weather_note',
    'total_workers', 'officials', 'contractors', 'tools', 'pourings', 'notes', 'file_id',
    'author_id', 'created_at', 'updated_at', 'signed_by', 'signed_at', 'approved_by', 'approved_at'],
  Settings: ['key', 'value'],
  Register: ['id', 'project_id', 'serial', 'section', 'entry_date', 'subject', 'status', 'data', 'signer', 'signed', 'file_ids', 'ended_on',
    'author_id', 'created_at', 'client_id', 'voided_at', 'voided_by', 'void_reason'],
  RegisterSigns: ['id', 'strokes'],
  AlertLog: ['key', 'stage', 'sent_at'],
};
var DEFAULT_EXPIRY_COLUMNS = {
  Workers: ['תוקף הדרכת בטיחות', 'תוקף עבודה בגובה'],
  Equipment: ['תוקף בדיקת בודק מוסמך'],
};
var DEFAULT_SETTINGS = [['app_name', 'שטח בטוח Inter B'], ['warn_days', '30'], ['default_due_days', '7']];
var DEFAULT_CATEGORIES = ['גידור פתחים וחללים', 'סולמות', 'פיגומים', 'עבודה בגובה', 'חשמל', 'ציוד מגן אישי',
  'הרמה ומנופים', 'חפירות', 'סדר וניקיון', 'אחר'];

// ===================== הקמה =====================

/** יוצר לשוניות, הגדרות, תיקיית קבצים, סוד ומנהל ראשון. בטוח להריץ שוב. */
function setup() {
  var ss = SETUP_SHEET_ID ? SpreadsheetApp.openById(SETUP_SHEET_ID) : SpreadsheetApp.getActiveSpreadsheet();
  ss.setSpreadsheetTimeZone(TZ);
  try {
    ss.setSpreadsheetLocale('iw_IL'); // תאריכים שמוקלדים ידנית: יום/חודש/שנה
  } catch (e) {
    Logger.log('לא הצלחנו לקבוע אזור ישראל לגיליון. קבעו ידנית: File ← Settings ← Locale ← Israel');
  }
  var props = PropertiesService.getScriptProperties();
  props.setProperty('SHEET_ID', ss.getId());
  if (!props.getProperty('SECRET')) props.setProperty('SECRET', Utilities.getUuid() + Utilities.getUuid());
  MEMO_ = { ss: ss, fresh: true };

  Object.keys(SCHEMA).forEach(function (name) {
    ensureSheet_(ss, name);
  });

  var existingKeys = readRows_('Settings').map(function (r) { return String(r.key); });
  DEFAULT_SETTINGS.forEach(function (kv) {
    if (existingKeys.indexOf(kv[0]) < 0) insertRow_('Settings', { key: kv[0], value: kv[1] });
  });
  if (readRows_('Categories').length === 0) {
    DEFAULT_CATEGORIES.forEach(function (c) { insertRow_('Categories', { name: c, active: 'TRUE' }); });
  }
  if (!props.getProperty('ROOT_FOLDER_ID')) {
    props.setProperty('ROOT_FOLDER_ID', DriveApp.createFolder('שטח בטוח Inter B — קבצים').getId());
  }

  if (readRows_('Users').length === 0) {
    var phone = normalizePhone(SETUP_ADMIN.phone);
    var pin = String(SETUP_ADMIN.pin || '').trim();
    if (phone.length < 9 || !/^\d{4,6}$/.test(pin) || !String(SETUP_ADMIN.name || '').trim()) {
      throw new Error('יש למלא SETUP_ADMIN (שם, טלפון וקוד של 4–6 ספרות) בראש הקובץ ולהריץ שוב את setup().');
    }
    var salt = Utilities.getUuid();
    insertRow_('Users', {
      id: newId_(), name: String(SETUP_ADMIN.name).trim(), phone: phone, pin_hash: pinHash_(salt, pin),
      pin_salt: salt, role: 'admin', active: 'TRUE', created_at: nowIso_(), token_ver: newId_(),
    });
  }

  var blank = ss.getSheetByName('Sheet1') || ss.getSheetByName('גיליון1');
  if (blank && blank.getLastRow() === 0 && ss.getSheets().length > 1) ss.deleteSheet(blank);
  bumpTables_(Object.keys(SCHEMA));
  Logger.log('ההקמה הסתיימה. עכשיו: Deploy → New deployment → Web app.');
}

function ensureSheet_(ss, name) {
  var sh = ss.getSheetByName(name);
  var wanted = SCHEMA[name].concat(DEFAULT_EXPIRY_COLUMNS[name] || []);
  if (!sh) sh = ss.insertSheet(name);
  if (sh.getLastRow() === 0) {
    sh.getRange(1, 1, 1, wanted.length).setValues([wanted]).setFontWeight('bold');
    sh.setFrozenRows(1);
    sh.setRightToLeft(true);
    var fixed = SCHEMA[name].length;
    if (DEFAULT_EXPIRY_COLUMNS[name]) {
      sh.getRange('A:' + colLetter_(fixed)).setNumberFormat('@');
      sh.getRange(colLetter_(fixed + 1) + ':' + colLetter_(wanted.length)).setNumberFormat('dd/mm/yyyy');
    } else {
      sh.getRange('A:' + colLetter_(wanted.length)).setNumberFormat('@');
    }
    return sh;
  }
  // לשונית קיימת: מוסיפים בסוף עמודות חובה שחסרות (שדרוג גרסה)
  var headers = sh.getRange(1, 1, 1, Math.max(sh.getLastColumn(), 1)).getValues()[0].map(function (h) { return String(h).trim(); });
  var missing = SCHEMA[name].filter(function (h) { return headers.indexOf(h) < 0; });
  if (missing.length) {
    var start = sh.getLastColumn() + 1;
    sh.getRange(1, start, 1, missing.length).setValues([missing]);
    sh.getRange(colLetter_(start) + ':' + colLetter_(start + missing.length - 1)).setNumberFormat('@');
  }
  return sh;
}

function colLetter_(n) {
  var s = '';
  while (n > 0) {
    var m = (n - 1) % 26;
    s = String.fromCharCode(65 + m) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}

// ===================== HTTP =====================

function doGet() {
  return ContentService.createTextOutput('שטח בטוח Inter B — השרת פעיל.');
}

function doPost(e) {
  MEMO_ = {};
  var out;
  try {
    var req;
    try {
      req = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    } catch (parseErr) {
      fail_('BAD_REQUEST', 'בקשה לא תקינה');
    }
    out = { ok: true, data: dispatch_(req) };
  } catch (err) {
    out = err && err.code
      ? { ok: false, code: err.code, error: err.message }
      : { ok: false, code: 'ERROR', error: 'שגיאה בשרת: ' + (err && err.message ? err.message : err) };
  }
  return ContentService.createTextOutput(JSON.stringify(out)).setMimeType(ContentService.MimeType.JSON);
}

var ACTIONS = {
  login: { auth: 'none', fn: actLogin_ },
  bootstrap: { auth: 'user', fn: actBootstrap_ },
  listUsers: { auth: 'admin', fn: actListUsers_ },
  saveUser: { auth: 'admin', write: true, fn: actSaveUser_ },
  sendCode: { auth: 'admin', write: true, fn: actSendCode_ },
  listProjects: { auth: 'admin', fn: actListProjects_ },
  saveProject: { auth: 'admin', write: true, fn: actSaveProject_ },
  getProject: { auth: 'user', fn: actGetProject_ },
  dashboard: { auth: 'user', fn: actDashboard_ },
  alerts: { auth: 'admin', fn: actAlerts_ },
  uploadPhoto: { auth: 'user', fn: actUploadPhoto_ },
  getPhotoData: { auth: 'user', fn: actGetPhotoData_ },
  listPosts: { auth: 'user', fn: actListPosts_ },
  getPost: { auth: 'user', fn: actGetPost_ },
  createPost: { auth: 'user', write: true, fn: actCreatePost_ },
  addComment: { auth: 'user', write: true, fn: actAddComment_ },
  closePost: { auth: 'user', write: true, fn: actClosePost_ },
  reopenPost: { auth: 'user', write: true, fn: actReopenPost_ },
  listRecords: { auth: 'user', fn: actListRecords_ },
  saveRecord: { auth: 'user', write: true, fn: actSaveRecord_ },
  deleteRecord: { auth: 'user', write: true, fn: actDeleteRecord_ },
  addWorkerDoc: { auth: 'user', write: true, fn: actAddWorkerDoc_ },
  getWorkerDoc: { auth: 'user', fn: actGetWorkerDoc_ },
  removeWorkerDoc: { auth: 'user', write: true, fn: actRemoveWorkerDoc_ },
  setWorkerDocLabel: { auth: 'user', write: true, fn: actSetWorkerDocLabel_ },
  signInduction: { auth: 'user', write: true, fn: actSignInduction_ },
  listReports: { auth: 'user', fn: actListReports_ },
  addReport: { auth: 'user', write: true, fn: actAddReport_ },
  listLogs: { auth: 'user', fn: actListLogs_ },
  getLog: { auth: 'user', fn: actGetLog_ },
  saveLog: { auth: 'user', write: true, fn: actSaveLog_ },
  signLog: { auth: 'user', write: true, fn: actSignLog_ },
  approveLog: { auth: 'admin', write: true, fn: actApproveLog_ },
  reopenLog: { auth: 'admin', write: true, fn: actReopenLog_ },
  attachLogFile: { auth: 'user', write: true, fn: actAttachLogFile_ },
  deleteLog: { auth: 'user', write: true, fn: actDeleteLog_ },
  registerHome: { auth: 'user', fn: actRegisterHome_ },
  listRegister: { auth: 'user', fn: actListRegister_ },
  getRegisterEntry: { auth: 'user', fn: actGetRegisterEntry_ },
  exportRegister: { auth: 'user', fn: actExportRegister_ },
  addRegisterEntry: { auth: 'user', write: true, fn: actAddRegisterEntry_ },
  addRegisterFile: { auth: 'user', write: true, fn: actAddRegisterFile_ },
  getRegisterFile: { auth: 'user', fn: actGetRegisterFile_ },
  endRegisterEntry: { auth: 'user', write: true, fn: actEndRegisterEntry_ },
  voidRegisterEntry: { auth: 'user', write: true, fn: actVoidRegisterEntry_ },
};

function dispatch_(req) {
  var def = req && Object.prototype.hasOwnProperty.call(ACTIONS, req.action) ? ACTIONS[req.action] : null;
  if (!def) fail_('BAD_REQUEST', 'פעולה לא מוכרת');
  var ctx = { payload: req.payload || {} };
  if (def.auth !== 'none') {
    ctx.user = requireUser_(req.token);
    if (def.auth === 'admin' && ctx.user.role !== 'admin') fail_('FORBIDDEN', 'הפעולה הזו מיועדת למנהלים בלבד');
  }
  if (!def.write) return def.fn(ctx);
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    MEMO_ = { ss: MEMO_.ss, fresh: true }; // קוראים מחדש מהגיליון עצמו אחרי שקיבלנו את המנעול
    return def.fn(ctx);
  } finally {
    commitWrites_();
    lock.releaseLock();
    if (ctx.after) ctx.after(); // אחרי שהרישום נשמר והמנעול שוחרר
  }
}

function fail_(code, message) {
  var err = new Error(message);
  err.code = code;
  throw err;
}

// ===================== טבלאות =====================

var MEMO_ = {};

function ss_() {
  if (!MEMO_.ss) {
    var id = PropertiesService.getScriptProperties().getProperty('SHEET_ID');
    MEMO_.ss = id ? SpreadsheetApp.openById(id) : SpreadsheetApp.getActiveSpreadsheet();
  }
  return MEMO_.ss;
}

function sheet_(name) {
  var sh = ss_().getSheetByName(name);
  if (!sh) fail_('ERROR', 'חסרה הלשונית "' + name + '" בגיליון. הריצו את setup().');
  return sh;
}

// ---- עותק מוכן של טבלאות (CacheService) ----
// פתיחת הגיליון וקריאת לשונית לוקחות מאות אלפיות שנייה, ולכן קריאות משתמשות בעותק דחוס של הלשונית.
// לכל לשונית יש גרסה. כל כתיבה (או עריכה ידנית בגיליון) מחליפה גרסה, והעותק הישן פשוט לא נקרא יותר.
// פעולות כתיבה קוראות תמיד מהגיליון עצמו (MEMO_.fresh), כי הן צריכות מספרי שורות מדויקים.

var CACHE_CHUNK_ = 90000; // ערך ב-CacheService מוגבל ל-100KB
var CACHE_MAX_CHUNKS_ = 40;

function tableVersion_(name) {
  var cache = CacheService.getScriptCache();
  if (!MEMO_.versions) MEMO_.versions = cache.getAll(Object.keys(SCHEMA).map(function (n) { return 'v:' + n; }));
  if (!MEMO_.versions['v:' + name]) {
    MEMO_.versions['v:' + name] = newId_();
    cache.put('v:' + name, MEMO_.versions['v:' + name], 21600);
  }
  return MEMO_.versions['v:' + name];
}

function readCachedTable_(name) {
  try {
    var cache = CacheService.getScriptCache();
    var base = 't:' + name + ':' + tableVersion_(name) + ':';
    var first = cache.get(base + '0');
    if (!first) return null;
    var cut = first.indexOf('|');
    var n = parseInt(first.slice(0, cut), 10);
    var parts = [first.slice(cut + 1)];
    if (n > 1) {
      var keys = [];
      for (var i = 1; i < n; i++) keys.push(base + i);
      var rest = cache.getAll(keys);
      for (var k = 0; k < keys.length; k++) {
        if (!rest[keys[k]]) return null;
        parts.push(rest[keys[k]]);
      }
    }
    var blob = Utilities.newBlob(Utilities.base64Decode(parts.join('')), 'application/x-gzip');
    var t = JSON.parse(Utilities.ungzip(blob).getDataAsString('UTF-8'));
    t.cached = true;
    return t;
  } catch (e) {
    return null; // עותק פגום: קוראים מהגיליון
  }
}

function storeCachedTable_(name, version, t) {
  try {
    var zipped = Utilities.base64Encode(Utilities.gzip(Utilities.newBlob(JSON.stringify(t), 'application/json')).getBytes());
    var n = Math.ceil(zipped.length / CACHE_CHUNK_);
    if (n > CACHE_MAX_CHUNKS_) return;
    var values = {};
    for (var i = 0; i < n; i++) {
      values['t:' + name + ':' + version + ':' + i] = (i ? '' : n + '|') + zipped.slice(i * CACHE_CHUNK_, (i + 1) * CACHE_CHUNK_);
    }
    CacheService.getScriptCache().putAll(values, CACHE_SECONDS);
  } catch (e) {
    // בלי עותק מוכן האפליקציה עובדת, רק לאט יותר
  }
}

function dashKey_() {
  return DASH_CACHE_KEY + ':' + todayYmd_();
}

/** מבטל את העותקים המוכנים של הלשוניות האלה ושל הסיכום. */
function bumpTables_(names) {
  var cache = CacheService.getScriptCache();
  var values = {};
  names.forEach(function (n) { values['v:' + n] = newId_(); });
  cache.putAll(values, 21600);
  cache.remove(dashKey_());
  delete MEMO_.versions;
}

/** לשונית שנכתבה: שוכחים אותה מהזיכרון, ובסוף הפעולה commitWrites_ מבטל גם את העותק המוכן. */
function touched_(name) {
  delete MEMO_['t:' + name];
  MEMO_.dirty = MEMO_.dirty || {};
  MEMO_.dirty[name] = true;
}

/** לפני שחרור המנעול: דוחף את הכתיבה לגיליון ורק אז מחליף גרסה, כדי שקורא אחר לא ישמור עותק ישן. */
function commitWrites_() {
  var names = Object.keys(MEMO_.dirty || {});
  if (!names.length) return;
  SpreadsheetApp.flush();
  bumpTables_(names);
  MEMO_.dirty = {};
}

/** מרגע זה הבקשה קוראת מהגיליון עצמו ולא מעותק מוכן. */
function useFresh_(name) {
  MEMO_.fresh = true;
  if (MEMO_['t:' + name] && MEMO_['t:' + name].cached) delete MEMO_['t:' + name];
}

/** טריגר מובנה: מישהו ערך ידנית בגיליון, והאפליקציה צריכה לראות את זה מיד. (מחיקת שורה שלמה תיראה תוך 10 דקות.) */
function onEdit(e) {
  var name = e && e.range ? e.range.getSheet().getName() : '';
  if (Object.prototype.hasOwnProperty.call(SCHEMA, name)) bumpTables_([name]);
}

function tableExists_(name) {
  if (MEMO_['t:' + name]) return true;
  if (!MEMO_.fresh) MEMO_['t:' + name] = readCachedTable_(name);
  return !!MEMO_['t:' + name] || !!ss_().getSheetByName(name);
}

/** קורא לשונית שלמה לאובייקטים לפי שורת הכותרות. תאריכים הופכים ל-'YYYY-MM-DD'. */
function table_(name) {
  var key = 't:' + name;
  if (MEMO_[key]) return MEMO_[key];
  var version = MEMO_.fresh ? '' : tableVersion_(name); // לפני הקריאה: אם כותבים באמצע, העותק יישמר תחת גרסה שכבר לא בשימוש
  if (version) {
    MEMO_[key] = readCachedTable_(name);
    if (MEMO_[key]) return MEMO_[key];
  }
  var values = sheet_(name).getDataRange().getValues();
  var headers = values[0].map(function (h) { return String(h).trim(); });
  var tz = ss_().getSpreadsheetTimeZone();
  var rows = [];
  for (var i = 1; i < values.length; i++) {
    var obj = { _row: i + 1 };
    var empty = true;
    for (var c = 0; c < headers.length; c++) {
      if (!headers[c]) continue;
      var v = values[i][c];
      if (Object.prototype.toString.call(v) === '[object Date]') {
        if (isNaN(v.getTime())) v = '';
        else if (/_at$/.test(headers[c])) v = v.toISOString(); // חותמת זמן מלאה
        else v = Utilities.formatDate(v, tz, 'yyyy-MM-dd');
      }
      if (v === null || v === undefined) v = '';
      v = fromSheet(v);
      if (v !== '') empty = false;
      obj[headers[c]] = v;
    }
    if (!empty) rows.push(obj);
  }
  MEMO_[key] = { headers: headers, rows: rows };
  if (version) storeCachedTable_(name, version, MEMO_[key]);
  return MEMO_[key];
}

function readRows_(name) {
  return table_(name).rows;
}

function findRow_(name, id) {
  var rows = readRows_(name);
  for (var i = 0; i < rows.length; i++) if (String(rows[i].id) === String(id)) return rows[i];
  return null;
}

function mustFind_(name, id, what) {
  var row = id ? findRow_(name, id) : null;
  if (!row) fail_('NOT_FOUND', (what || 'הפריט') + ' לא נמצא');
  return row;
}

function insertRow_(name, obj) {
  useFresh_(name);
  var t = table_(name);
  var line = t.headers.map(function (h) {
    return Object.prototype.hasOwnProperty.call(obj, h) && obj[h] !== undefined && obj[h] !== null ? sheetSafe(obj[h]) : '';
  });
  sheet_(name).appendRow(line);
  touched_(name);
}

function updateRow_(name, id, patch) {
  useFresh_(name);
  patchRowAt_(name, mustFind_(name, id)._row, patch);
}

/** מעדכן שורה לפי מספר השורה בגיליון (גם לשורות בלי id). */
function patchRowAt_(name, rowNumber, patch) {
  useFresh_(name);
  var t = table_(name);
  var range = sheet_(name).getRange(rowNumber, 1, 1, t.headers.length);
  var line = range.getValues()[0].map(function (v) { return sheetSafe(fromSheet(v)); });
  Object.keys(patch).forEach(function (k) {
    var idx = t.headers.indexOf(k);
    if (idx >= 0) line[idx] = patch[k] === null || patch[k] === undefined ? '' : sheetSafe(patch[k]);
  });
  range.setValues([line]);
  touched_(name);
}

function deleteRow_(name, id) {
  useFresh_(name);
  var row = mustFind_(name, id);
  sheet_(name).deleteRow(row._row);
  touched_(name);
}

// ===================== עזר =====================

function nowMs_() {
  return Date.now();
}
function nowIso_() {
  return new Date(nowMs_()).toISOString();
}
function todayYmd_() {
  return Utilities.formatDate(new Date(nowMs_()), TZ, 'yyyy-MM-dd');
}
/** מזהה שמתחיל באות — כדי שהגיליון לעולם לא יפרש אותו כמספר (למשל 1234e5678901). */
function newId_() {
  return 'r' + Utilities.getUuid().replace(/-/g, '').slice(0, 11);
}
function toBool_(v) {
  return v === true || String(v).trim().toUpperCase() === 'TRUE';
}
function str_(v) {
  return v === null || v === undefined ? '' : String(v).trim();
}
function splitIds_(v) {
  return str_(v) ? str_(v).split(',').map(function (s) { return s.trim(); }).filter(String) : [];
}

function getSettings_() {
  var map = {};
  readRows_('Settings').forEach(function (r) { map[str_(r.key)] = str_(r.value); });
  return {
    app_name: map.app_name || 'שטח בטוח Inter B',
    warn_days: parseInt(map.warn_days, 10) >= 0 ? parseInt(map.warn_days, 10) : 30,
    default_due_days: parseInt(map.default_due_days, 10) > 0 ? parseInt(map.default_due_days, 10) : 7,
  };
}

// ===================== התחברות =====================

function secret_() {
  var s = PropertiesService.getScriptProperties().getProperty('SECRET');
  if (!s) fail_('ERROR', 'השרת לא הוקם. הריצו את setup().');
  return s;
}

function hmac_(s) {
  return Utilities.base64EncodeWebSafe(Utilities.computeHmacSha256Signature(s, secret_())).replace(/=+$/, '');
}

function pinHash_(salt, pin) {
  return 'p' + hmac_('pin|' + salt + '|' + pin); // מתחיל באות: לא '-' או '=' שהגיליון עלול לשנות
}

function publicUser_(u) {
  return {
    id: str_(u.id),
    name: str_(u.name),
    phone: normalizePhone(u.phone),
    role: str_(u.role) === 'admin' ? 'admin' : 'member',
    active: toBool_(u.active),
    email: str_(u.email),
    codeSentAt: str_(u.code_sent_at),
    createdAt: str_(u.created_at),
  };
}

function requireUser_(token) {
  var t = readToken(token, Math.floor(nowMs_() / 1000), hmac_);
  var u = t ? findRow_('Users', t.u) : null;
  if (!u || !toBool_(u.active) || t.v !== str_(u.token_ver)) fail_('AUTH', 'צריך להתחבר מחדש');
  return publicUser_(u);
}

function actLogin_(ctx) {
  var phone = normalizePhone(ctx.payload.phone);
  var pin = str_(ctx.payload.pin);
  if (!phone || !pin) fail_('BAD_REQUEST', 'יש להזין טלפון וקוד');
  var cache = CacheService.getScriptCache();
  var failKey = 'fail:' + phone;
  // בדיקה וספירה תחת מנעול: אחרת ניסיונות במקביל עוקפים את מגבלת 5 הניסיונות
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  var user = null;
  try {
    var fails = parseInt(cache.get(failKey) || '0', 10);
    if (fails >= MAX_LOGIN_FAILS) fail_('LOCKED', 'יותר מדי ניסיונות. נסו שוב בעוד 15 דקות.');
    readRows_('Users').forEach(function (u) {
      if (!user && normalizePhone(u.phone) === phone && toBool_(u.active)) user = u;
    });
    if (!user || pinHash_(str_(user.pin_salt), pin) !== str_(user.pin_hash)) {
      cache.put(failKey, String(fails + 1), LOGIN_LOCK_SECONDS);
      fail_('AUTH', 'טלפון או קוד שגויים');
    }
    cache.remove(failKey);
  } finally {
    lock.releaseLock();
  }
  var exp = Math.floor(nowMs_() / 1000) + TOKEN_TTL_DAYS * 86400;
  return { token: makeToken(str_(user.id), exp, hmac_, str_(user.token_ver)), user: publicUser_(user) };
}

function actBootstrap_(ctx) {
  return {
    user: ctx.user,
    settings: getSettings_(),
    categories: readRows_('Categories')
      .filter(function (c) { return str_(c.name) && (str_(c.active) === '' || toBool_(c.active)); })
      .map(function (c) { return str_(c.name); }),
    users: readRows_('Users')
      .filter(function (u) { return toBool_(u.active); })
      .map(function (u) { return { id: str_(u.id), name: str_(u.name) }; }),
  };
}

// ===================== משתמשים (מנהל) =====================

function actListUsers_() {
  return readRows_('Users').map(publicUser_);
}

function actSaveUser_(ctx) {
  var p = ctx.payload;
  var name = str_(p.name);
  var phone = normalizePhone(p.phone);
  var role = str_(p.role);
  var active = p.active !== false;
  var pin = str_(p.pin);
  var email = cleanEmail(p.email);
  if (str_(p.email) && !email) fail_('BAD_REQUEST', 'כתובת הדוא״ל לא תקינה');
  if (!name) fail_('BAD_REQUEST', 'חסר שם');
  if (phone.length < 9 || phone.length > 10) fail_('BAD_REQUEST', 'מספר טלפון לא תקין');
  if (role !== 'admin' && role !== 'member') fail_('BAD_REQUEST', 'תפקיד לא תקין');
  if (pin && !/^\d{4,6}$/.test(pin)) fail_('BAD_REQUEST', 'הקוד צריך להיות 4–6 ספרות');
  var dup = readRows_('Users').some(function (u) { return normalizePhone(u.phone) === phone && str_(u.id) !== str_(p.id); });
  if (dup) fail_('BAD_REQUEST', 'כבר יש משתמש עם מספר הטלפון הזה');

  if (email) ensureColumn_('Users', 'email');
  var id = str_(p.id);
  if (id) {
    mustFind_('Users', id, 'המשתמש');
    if (id === ctx.user.id && (role !== 'admin' || !active)) fail_('BAD_REQUEST', 'אי אפשר להוריד לעצמך הרשאות או להשבית את עצמך');
    var patch = { name: name, phone: phone, role: role, active: active ? 'TRUE' : 'FALSE' };
    if (p.email !== undefined) patch.email = email; // אפליקציה ישנה לא שולחת דוא״ל, ואסור שתמחק אותו
    if (pin) {
      patch.pin_salt = Utilities.getUuid();
      patch.pin_hash = pinHash_(patch.pin_salt, pin);
    }
    // קוד חדש או השבתה: כל המכשירים שמחוברים עם הטוקן הישן מתנתקים
    if (pin || !active) patch.token_ver = newId_();
    updateRow_('Users', id, patch);
  } else {
    if (!pin) fail_('BAD_REQUEST', 'למשתמש חדש חובה להגדיר קוד');
    id = newId_();
    var salt = Utilities.getUuid();
    insertRow_('Users', {
      id: id, name: name, phone: phone, pin_hash: pinHash_(salt, pin), pin_salt: salt,
      role: role, active: active ? 'TRUE' : 'FALSE', created_at: nowIso_(), token_ver: newId_(), email: email,
    });
  }
  return publicUser_(findRow_('Users', id));
}

/** קוד אקראי של 4 ספרות, בלי רצפים וחזרות שקל לנחש. */
function newPin_() {
  for (;;) {
    var n = parseInt(Utilities.getUuid().slice(0, 8), 16);
    if (n >= 4294960000) continue; // בלי הטיה
    var pin = ('000' + (n % 10000)).slice(-4);
    var kinds = {};
    pin.split('').forEach(function (d) { kinds[d] = true; });
    if (Object.keys(kinds).length > 2 && '01234567890123456789'.indexOf(pin) < 0 && '98765432109876543210'.indexOf(pin) < 0) return pin;
  }
}

/** קוד חדש לעובד אחד, במייל שרק הוא נמען בו. הקוד לא חוזר לאפליקציה. */
function actSendCode_(ctx) {
  if (typeof sendCodeMail_ !== 'function') fail_('ERROR', 'שליחת המייל עוד לא הופעלה בשרת');
  var id = str_(ctx.payload.id);
  var u = mustFind_('Users', id, 'המשתמש');
  var email = cleanEmail(ctx.payload.email);
  if (!email) fail_('BAD_REQUEST', 'כתובת הדוא״ל לא תקינה');
  if (id === ctx.user.id) fail_('BAD_REQUEST', 'אי אפשר לשלוח קוד לעצמך, כי זה ינתק אותך');
  if (!toBool_(u.active)) fail_('BAD_REQUEST', 'המשתמש לא פעיל');
  if (normalizePhone(u.phone).length < 9) fail_('BAD_REQUEST', 'חסר מספר טלפון');
  ensureColumn_('Users', 'email');
  ensureColumn_('Users', 'code_sent_at');
  var pin = newPin_();
  var salt = Utilities.getUuid();
  sendCodeMail_(email, str_(u.name), normalizePhone(u.phone), pin); // קודם המייל: אם הוא נכשל, הקוד הישן נשאר בתוקף
  updateRow_('Users', id, { email: email, pin_salt: salt, pin_hash: pinHash_(salt, pin), token_ver: newId_(), code_sent_at: nowIso_() });
  return publicUser_(findRow_('Users', id));
}

// ===================== קבצים (Drive) =====================

var IMAGE_MIMES = ['image/jpeg', 'image/png', 'image/webp'];
var REPORT_MIMES = ['application/pdf', 'image/jpeg', 'image/png', 'image/webp'];
var MIME_EXT = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'application/pdf': 'pdf' };

function decodeFile_(base64, mime, allowed, maxBytes) {
  if (allowed.indexOf(mime) < 0) fail_('BAD_REQUEST', 'סוג הקובץ לא נתמך');
  var b64 = str_(base64).replace(/^data:[^,]*,/, '');
  if (!b64) fail_('BAD_REQUEST', 'הקובץ ריק');
  if (b64.length > Math.ceil(maxBytes / 3) * 4) fail_('BAD_REQUEST', 'הקובץ גדול מדי');
  var bytes = null;
  try {
    bytes = Utilities.base64Decode(b64);
  } catch (e) {
    bytes = null;
  }
  if (!bytes || !bytes.length) fail_('BAD_REQUEST', 'הקובץ פגום');
  return bytes;
}

function rootFolder_() {
  var props = PropertiesService.getScriptProperties();
  var id = props.getProperty('ROOT_FOLDER_ID');
  try {
    if (id) return DriveApp.getFolderById(id);
  } catch (e) {
    // התיקייה נמחקה — יוצרים חדשה
  }
  var f = DriveApp.createFolder('שטח בטוח Inter B — קבצים');
  props.setProperty('ROOT_FOLDER_ID', f.getId());
  return f;
}

/** תיקיית הפרויקט; אם נמחקה — יוצר חדשה ומעדכן את הגיליון (תחת מנעול). */
function projectFolder_(project) {
  try {
    if (str_(project.folder_id)) return DriveApp.getFolderById(str_(project.folder_id));
  } catch (e) {
    // נמחקה
  }
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    delete MEMO_['t:Projects'];
    useFresh_('Projects');
    var fresh = mustFind_('Projects', project.id, 'הפרויקט');
    try {
      if (str_(fresh.folder_id)) return DriveApp.getFolderById(str_(fresh.folder_id));
    } catch (e2) {
      // עדיין חסרה
    }
    var folder = rootFolder_().createFolder(str_(fresh.name) || str_(fresh.id));
    updateRow_('Projects', fresh.id, { folder_id: folder.getId() });
    return folder;
  } finally {
    commitWrites_();
    lock.releaseLock();
  }
}

function saveFile_(folder, bytes, mime, name) {
  var file = folder.createFile(Utilities.newBlob(bytes, mime, name));
  try {
    file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
  } catch (e) {
    fail_('ERROR', 'לא ניתן לשתף קבצים בקישור בחשבון הגוגל הזה. השתמשו בחשבון Gmail רגיל.');
  }
  return file.getId();
}

function fileStamp_() {
  return Utilities.formatDate(new Date(nowMs_()), TZ, 'yyyy-MM-dd_HH-mm-ss');
}

// ===================== פרויקטים =====================

function projectView_(p) {
  return {
    id: str_(p.id),
    name: str_(p.name),
    address: str_(p.address),
    coverId: str_(p.cover_file_id),
    active: str_(p.active) === '' ? true : toBool_(p.active),
    createdAt: str_(p.created_at),
  };
}

function activeProject_(id) {
  var p = mustFind_('Projects', id, 'הפרויקט');
  if (!projectView_(p).active) fail_('BAD_REQUEST', 'הפרויקט הועבר לארכיון');
  return p;
}

function actListProjects_(ctx) {
  return readRows_('Projects').map(projectView_).filter(function (p) {
    return ctx.payload.includeArchived || p.active;
  });
}

function actGetProject_(ctx) {
  return projectView_(mustFind_('Projects', ctx.payload.id, 'הפרויקט'));
}

function actSaveProject_(ctx) {
  var p = ctx.payload;
  var name = str_(p.name).slice(0, 120);
  if (!name) fail_('BAD_REQUEST', 'חסר שם פרויקט');
  var patch = { name: name, address: str_(p.address).slice(0, 200), active: p.active === false ? 'FALSE' : 'TRUE' };
  var id = str_(p.id);
  if (id) {
    mustFind_('Projects', id, 'הפרויקט');
    updateRow_('Projects', id, patch);
  } else {
    id = newId_();
    patch.id = id;
    patch.folder_id = rootFolder_().createFolder(name).getId();
    patch.created_at = nowIso_();
    insertRow_('Projects', patch);
  }
  if (p.coverBase64) {
    var mime = str_(p.coverMime) || 'image/jpeg';
    var bytes = decodeFile_(p.coverBase64, mime, IMAGE_MIMES, 8 * 1024 * 1024);
    var folder = projectFolder_(findRow_('Projects', id));
    var fileId = saveFile_(folder, bytes, mime, 'שער_' + fileStamp_() + '.' + MIME_EXT[mime]);
    updateRow_('Projects', id, { cover_file_id: fileId });
  }
  return projectView_(findRow_('Projects', id));
}

// ===================== תמונות =====================

function actUploadPhoto_(ctx) {
  var p = ctx.payload;
  var project = activeProject_(p.projectId);
  var mime = str_(p.mime) || 'image/jpeg';
  var bytes = decodeFile_(p.base64, mime, IMAGE_MIMES, 8 * 1024 * 1024);
  var folder = projectFolder_(project);
  return { fileId: saveFile_(folder, bytes, mime, fileStamp_() + '_' + newId_() + '.' + MIME_EXT[mime]) };
}

/** מחזיר את התמונה עצמה (לשיתוף בוואטסאפ) — רק תמונות שמצורפות לפוסט או לתגובה. */
function actGetPhotoData_(ctx) {
  var id = str_(ctx.payload.fileId);
  var used = id && readRows_('Posts').concat(readRows_('Comments')).some(function (r) {
    return splitIds_(r.photo_ids).indexOf(id) >= 0;
  });
  if (!used) fail_('NOT_FOUND', 'התמונה לא נמצאה');
  var blob = DriveApp.getFileById(id).getBlob();
  return { mime: blob.getContentType(), base64: Utilities.base64Encode(blob.getBytes()) };
}

function cleanPhotoIds_(ids) {
  if (ids === undefined || ids === null || ids === '') return [];
  if (!Array.isArray(ids)) fail_('BAD_REQUEST', 'רשימת תמונות לא תקינה');
  var out = ids.map(str_).filter(String);
  out.forEach(function (id) {
    if (!/^[A-Za-z0-9_-]{5,}$/.test(id)) fail_('BAD_REQUEST', 'מזהה תמונה לא תקין');
  });
  if (out.length > MAX_PHOTOS) fail_('BAD_REQUEST', 'אפשר לצרף עד ' + MAX_PHOTOS + ' תמונות');
  return out;
}

// ===================== פוסטים ותגובות =====================

function userNames_() {
  var map = {};
  readRows_('Users').forEach(function (u) { map[str_(u.id)] = str_(u.name); });
  return map;
}

function postView_(p, names, counts, today) {
  var isIssue = str_(p.type) === 'issue';
  var status = isIssue ? (str_(p.status) === 'closed' ? 'closed' : 'open') : '';
  var dueDate = parseDateValue(p.due_date);
  return {
    id: str_(p.id),
    projectId: str_(p.project_id),
    type: isIssue ? 'issue' : 'doc',
    category: str_(p.category),
    location: str_(p.location),
    description: str_(p.description),
    photoIds: splitIds_(p.photo_ids),
    authorId: str_(p.author_id),
    authorName: names[str_(p.author_id)] || '',
    createdAt: str_(p.created_at),
    assigneeId: str_(p.assignee_id),
    assigneeName: names[str_(p.assignee_id)] || '',
    responsible: str_(p.responsible),
    dueDate: isIssue ? dueDate : '',
    status: status,
    color: isIssue ? issueColor({ status: status, due_date: dueDate }, today) : null,
    closedBy: str_(p.closed_by),
    closedByName: names[str_(p.closed_by)] || '',
    closedAt: str_(p.closed_at),
    commentCount: counts[str_(p.id)] || 0,
  };
}

function commentView_(c, names) {
  return {
    id: str_(c.id),
    postId: str_(c.post_id),
    authorId: str_(c.author_id),
    authorName: names[str_(c.author_id)] || '',
    createdAt: str_(c.created_at),
    kind: ['closed', 'reopened'].indexOf(str_(c.kind)) >= 0 ? str_(c.kind) : 'comment',
    text: str_(c.text),
    photoIds: splitIds_(c.photo_ids),
  };
}

function commentCounts_() {
  var counts = {};
  readRows_('Comments').forEach(function (c) {
    var k = str_(c.post_id);
    counts[k] = (counts[k] || 0) + 1;
  });
  return counts;
}

function onePostView_(id) {
  return postView_(mustFind_('Posts', id, 'הפוסט'), userNames_(), commentCounts_(), todayYmd_());
}

function byNewest_(a, b) {
  var ca = str_(a.created_at);
  var cb = str_(b.created_at);
  if (ca !== cb) return ca < cb ? 1 : -1;
  return b._row - a._row;
}

function actListPosts_(ctx) {
  var p = ctx.payload;
  mustFind_('Projects', p.projectId, 'הפרויקט');
  var filter = str_(p.filter) || 'all';
  var category = str_(p.category);
  var offset = Math.max(0, parseInt(p.offset, 10) || 0);
  var limit = Math.min(50, Math.max(1, parseInt(p.limit, 10) || 20));
  var rows = readRows_('Posts').filter(function (r) {
    if (str_(r.project_id) !== str_(p.projectId)) return false;
    if (category && str_(r.category) !== category) return false;
    if (filter === 'open') return str_(r.type) === 'issue' && str_(r.status) !== 'closed';
    if (filter === 'closed') return str_(r.type) === 'issue' && str_(r.status) === 'closed';
    return true;
  });
  rows.sort(byNewest_);
  var names = userNames_();
  var counts = commentCounts_();
  var today = todayYmd_();
  return {
    posts: rows.slice(offset, offset + limit).map(function (r) { return postView_(r, names, counts, today); }),
    hasMore: offset + limit < rows.length,
  };
}

function actGetPost_(ctx) {
  var post = onePostView_(ctx.payload.id);
  var names = userNames_();
  var comments = readRows_('Comments')
    .filter(function (c) { return str_(c.post_id) === post.id; })
    .sort(function (a, b) { return -byNewest_(a, b); })
    .map(function (c) { return commentView_(c, names); });
  return { post: post, comments: comments };
}

function actCreatePost_(ctx) {
  var p = ctx.payload;
  activeProject_(p.projectId);
  // clientId: מזהה שהמכשיר יוצר מראש, כדי ששליחה חוזרת (אחרי ניתוק) לא תיצור כפילות
  var clientId = str_(p.clientId);
  if (clientId) {
    if (!/^[a-z0-9]{12}$/.test(clientId)) fail_('BAD_REQUEST', 'מזהה לא תקין');
    var existing = findRow_('Posts', clientId);
    if (existing) {
      if (str_(existing.author_id) !== ctx.user.id) fail_('BAD_REQUEST', 'מזהה תפוס');
      return onePostView_(clientId);
    }
  }
  var type = str_(p.type);
  if (type !== 'issue' && type !== 'doc') fail_('BAD_REQUEST', 'סוג פוסט לא תקין');
  var photoIds = cleanPhotoIds_(p.photoIds);
  var description = str_(p.description).slice(0, 2000);
  var row = {
    id: clientId || newId_(), project_id: str_(p.projectId), type: type,
    location: str_(p.location).slice(0, 200), description: description,
    photo_ids: photoIds.join(','), author_id: ctx.user.id, created_at: nowIso_(),
  };
  if (type === 'issue') {
    var category = str_(p.category).slice(0, 100);
    if (!photoIds.length) fail_('BAD_REQUEST', 'לליקוי צריך לצרף לפחות תמונה אחת');
    if (!category) fail_('BAD_REQUEST', 'יש לבחור קטגוריה');
    var due = '';
    if (str_(p.dueDate)) {
      due = parseDateValue(p.dueDate);
      if (!due) fail_('BAD_REQUEST', 'תאריך יעד לא תקין');
    } else {
      due = addDays(todayYmd_(), getSettings_().default_due_days);
    }
    var assignee = str_(p.assigneeId);
    if (assignee) mustFind_('Users', assignee, 'האחראי');
    row.category = category;
    row.assignee_id = assignee;
    row.responsible = str_(p.responsible).slice(0, 100);
    row.due_date = due;
    row.status = 'open';
  } else {
    if (!photoIds.length && !description) fail_('BAD_REQUEST', 'לתיעוד צריך תמונה או טקסט');
    row.category = str_(p.category).slice(0, 100);
  }
  insertRow_('Posts', row);
  return onePostView_(row.id);
}

function insertComment_(postId, userId, kind, text, photoIds) {
  var row = {
    id: newId_(), post_id: postId, author_id: userId, created_at: nowIso_(),
    kind: kind, text: str_(text).slice(0, 2000), photo_ids: photoIds.join(','),
  };
  insertRow_('Comments', row);
  return commentView_(findRow_('Comments', row.id), userNames_());
}

function actAddComment_(ctx) {
  var p = ctx.payload;
  var post = mustFind_('Posts', p.postId, 'הפוסט');
  var photoIds = cleanPhotoIds_(p.photoIds);
  if (!str_(p.text) && !photoIds.length) fail_('BAD_REQUEST', 'התגובה ריקה');
  return insertComment_(str_(post.id), ctx.user.id, 'comment', p.text, photoIds);
}

function actClosePost_(ctx) {
  var p = ctx.payload;
  var post = mustFind_('Posts', p.postId, 'הפוסט');
  if (str_(post.type) !== 'issue') fail_('BAD_REQUEST', 'רק ליקוי אפשר לסגור');
  if (str_(post.status) === 'closed') fail_('BAD_REQUEST', 'הליקוי כבר סגור');
  var photoIds = cleanPhotoIds_(p.photoIds);
  updateRow_('Posts', post.id, { status: 'closed', closed_by: ctx.user.id, closed_at: nowIso_() });
  var comment = insertComment_(str_(post.id), ctx.user.id, 'closed', p.text, photoIds);
  return { post: onePostView_(post.id), comment: comment };
}

function actReopenPost_(ctx) {
  var p = ctx.payload;
  var post = mustFind_('Posts', p.postId, 'הפוסט');
  if (str_(post.type) !== 'issue') fail_('BAD_REQUEST', 'רק ליקוי אפשר לפתוח מחדש');
  if (str_(post.status) !== 'closed') fail_('BAD_REQUEST', 'הליקוי כבר פתוח');
  updateRow_('Posts', post.id, {
    status: 'open', closed_by: '', closed_at: '',
    due_date: addDays(todayYmd_(), getSettings_().default_due_days),
  });
  var comment = insertComment_(str_(post.id), ctx.user.id, 'reopened', p.text, []);
  return { post: onePostView_(post.id), comment: comment };
}

// ===================== עובדים וציוד =====================

var RECORD_KINDS = {
  workers: { sheet: 'Workers', fields: ['name', 'id_number', 'birth_date', 'foreign_worker', 'employer', 'phone', 'notes'] },
  equipment: { sheet: 'Equipment', fields: ['name', 'type', 'serial', 'notes'] },
};

function recordKind_(kind) {
  if (!Object.prototype.hasOwnProperty.call(RECORD_KINDS, kind)) fail_('BAD_REQUEST', 'סוג רשימה לא תקין');
  return RECORD_KINDS[kind];
}

function recordView_(r, def, expCols, today, warnDays) {
  var values = {};
  def.fields.forEach(function (f) { values[f] = str_(r[f]); });
  if (def.sheet === 'Workers') {
    values.birth_date = parseDateValue(r.birth_date);
    values.foreign_worker = toBool_(r.foreign_worker) ? 'TRUE' : '';
  }
  var expiries = {};
  var unreadable = {};
  expCols.forEach(function (c) {
    expiries[c] = parseDateValue(r[c]);
    if (!expiries[c] && str_(r[c])) unreadable[c] = str_(r[c]); // טקסט שהוקלד בגיליון ואינו תאריך
  });
  return {
    id: str_(r.id),
    projectId: str_(r.project_id),
    values: values,
    expiries: expiries,
    unreadable: unreadable,
    certIds: splitIds_(r[WORKER_DOCS_.cert.col]),
    permitIds: splitIds_(r[WORKER_DOCS_.permit.col]),
    docLabels: docLabels_(r),
    underage: !!values.birth_date && !isAdult(values.birth_date, today),
    color: expiryColor(expCols.map(function (c) { return r[c]; }), today, warnDays),
  };
}

/** project_id בגיליון יכול להיות מזהה או שם הפרויקט (נוח כשמדביקים רשימות). מחזיר מזהה או ''. */
function projectResolver_() {
  var ids = {};
  var byName = {};
  readRows_('Projects').forEach(function (p) {
    ids[str_(p.id)] = true;
    byName[str_(p.name)] = str_(p.id);
  });
  return function (value) {
    var v = str_(value);
    if (ids[v]) return v;
    return byName[v] || '';
  };
}

/** שורות שהודבקו ידנית: משלים id חסר ומחליף שם פרויקט במזהה. כותב רק את שתי העמודות, בפעולה אחת לכל עמודה. */
function healRecordRows_(sheetName) {
  var resolve = projectResolver_();
  var needs = function (r) { return !str_(r.id) || (resolve(r.project_id) && resolve(r.project_id) !== str_(r.project_id)); };
  if (!readRows_(sheetName).some(needs)) return;
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    delete MEMO_['t:' + sheetName];
    useFresh_(sheetName);
    var t = table_(sheetName);
    var last = t.rows.length ? t.rows[t.rows.length - 1]._row : 1;
    if (last < 2) return;
    var sh = sheet_(sheetName);
    var idCol = t.headers.indexOf('id') + 1;
    var pCol = t.headers.indexOf('project_id') + 1;
    var ids = sh.getRange(2, idCol, last - 1, 1).getValues();
    var pids = sh.getRange(2, pCol, last - 1, 1).getValues();
    t.rows.filter(needs).forEach(function (r) {
      var i = r._row - 2;
      if (!str_(r.id)) ids[i][0] = newId_();
      pids[i][0] = resolve(r.project_id) || str_(r.project_id);
    });
    sh.getRange(2, idCol, last - 1, 1).setValues(ids.map(function (x) { return [sheetSafe(fromSheet(x[0]))]; }));
    sh.getRange(2, pCol, last - 1, 1).setValues(pids.map(function (x) { return [sheetSafe(fromSheet(x[0]))]; }));
    touched_(sheetName);
  } finally {
    commitWrites_();
    lock.releaseLock();
  }
}

var COLOR_ORDER_ = { red: 0, yellow: 1, green: 2 };

function actListRecords_(ctx) {
  var p = ctx.payload;
  var def = recordKind_(p.kind);
  mustFind_('Projects', p.projectId, 'הפרויקט');
  healRecordRows_(def.sheet);
  var t = table_(def.sheet);
  var expCols = expiryColumns(t.headers);
  var today = todayYmd_();
  var warn = getSettings_().warn_days;
  var records = t.rows
    .filter(function (r) { return str_(r.project_id) === str_(p.projectId); })
    .map(function (r) { return recordView_(r, def, expCols, today, warn); });
  records.sort(function (a, b) {
    return COLOR_ORDER_[a.color] - COLOR_ORDER_[b.color] || a.values.name.localeCompare(b.values.name, 'he');
  });
  return { fields: def.fields, expiryColumns: expCols, records: records };
}

var RECORD_MAX_LEN_ = { notes: 2000 };

/** שומר רשומה. בעריכה משנה רק שדות שנשלחו ושונו, ולא מוחק טקסט שהוקלד ידנית בעמודת תוקף. */
function actSaveRecord_(ctx) {
  var p = ctx.payload;
  var def = recordKind_(p.kind);
  var values = p.values || {};
  var expiries = p.expiries || {};
  var id = str_(p.id);
  var existing = id ? mustFind_(def.sheet, id, 'הרשומה') : null;
  var has = function (o, k) { return Object.prototype.hasOwnProperty.call(o, k); };
  if ((!existing || has(values, 'name')) && !str_(values.name)) fail_('BAD_REQUEST', 'חסר שם');
  if (def.sheet === 'Workers') ensureWorkerColumns_(['birth_date', 'foreign_worker']);
  var t = table_(def.sheet);
  var expCols = expiryColumns(t.headers);
  var patch = {};
  def.fields.forEach(function (f) {
    if (has(values, f)) patch[f] = str_(values[f]).slice(0, RECORD_MAX_LEN_[f] || 300);
  });
  if (def.sheet === 'Workers') {
    checkBirthDate_(existing, values, patch);
    if (has(patch, 'foreign_worker')) patch.foreign_worker = toBool_(patch.foreign_worker) ? 'TRUE' : '';
  }
  expCols.forEach(function (c) {
    if (!has(expiries, c)) return;
    var raw = str_(expiries[c]);
    var ymd = parseDateValue(raw);
    if (raw && !ymd) fail_('BAD_REQUEST', 'תאריך לא תקין: ' + c);
    // לא השתנה: מדלגים. כך גם טקסט ידני שאינו תאריך ("ממתין לבדיקה") לא נמחק כשהטופס שולח שדה ריק
    if (existing && ymd === parseDateValue(existing[c])) return;
    patch[c] = ymd;
  });
  if (existing) {
    if (Object.keys(patch).length) updateRow_(def.sheet, id, patch);
  } else {
    activeProject_(p.projectId);
    id = newId_();
    patch.id = id;
    patch.project_id = str_(p.projectId);
    insertRow_(def.sheet, patch);
  }
  return recordView_(findRow_(def.sheet, id), def, expCols, todayYmd_(), getSettings_().warn_days);
}

/** עובד חדש חייב תאריך לידה וגיל 18 ומעלה. בעובד קיים בודקים רק כשהתאריך משתנה, ואי אפשר למחוק תאריך שנשמר. */
function checkBirthDate_(existing, values, patch) {
  var before = existing ? parseDateValue(existing.birth_date) : '';
  var raw = str_(values.birth_date);
  var ymd = parseDateValue(raw);
  delete patch.birth_date;
  if (existing && (values.birth_date === undefined || ymd === before && (ymd || !raw))) return;
  if (raw && (!ymd || ymd < '1900-01-01')) fail_('BAD_REQUEST', 'תאריך הלידה לא תקין');
  if (!ymd) fail_('BAD_REQUEST', 'חסר תאריך לידה');
  if (!isAdult(ymd, todayYmd_())) fail_('BAD_REQUEST', 'העובד מתחת לגיל ' + MIN_WORKER_AGE + '. אי אפשר להקים אותו במערכת.');
  patch.birth_date = ymd;
}

function actDeleteRecord_(ctx) {
  var def = recordKind_(ctx.payload.kind);
  var row = mustFind_(def.sheet, ctx.payload.id);
  deleteRow_(def.sheet, row.id);
  if (def.sheet === 'Workers') trashWorkerDocs_(workerDocIds_(row));
  return { deleted: true };
}

// ===================== מסמכים של עובדים =====================
// צילומי תעודות ואישורי עבודה כוללים ת"ז או דרכון. לכן הקובץ נשאר פרטי ב-Drive (בלי קישור פתוח),
// ונפתח רק דרך השרת, למי שמחובר לאפליקציה.

var WORKER_DOCS_ = {
  cert: { col: 'cert_file_ids', name: 'תעודה' },
  permit: { col: 'permit_file_ids', name: 'אישור עבודה' },
};

/** מוסיף עמודות חסרות בסוף הלשונית בשימוש הראשון, בלי להריץ setup() מחדש. */
function ensureColumn_(table, name) {
  if (table_(table).headers.indexOf(name) >= 0) return;
  var sh = sheet_(table);
  var col = sh.getLastColumn() + 1;
  sh.getRange(1, col).setValue(name);
  sh.getRange(colLetter_(col) + ':' + colLetter_(col)).setNumberFormat('@');
  touched_(table);
}

function ensureWorkerColumns_(names) {
  var headers = table_('Workers').headers;
  var missing = names.filter(function (n) { return headers.indexOf(n) < 0; });
  if (!missing.length) return;
  var sh = sheet_('Workers');
  missing.forEach(function (n) {
    var col = sh.getLastColumn() + 1;
    sh.getRange(1, col).setValue(n);
    sh.getRange(colLetter_(col) + ':' + colLetter_(col)).setNumberFormat(n === 'birth_date' ? 'dd/mm/yyyy' : '@');
  });
  touched_('Workers');
}

function workerView_(id) {
  var expCols = expiryColumns(table_('Workers').headers);
  return recordView_(findRow_('Workers', id), RECORD_KINDS.workers, expCols, todayYmd_(), getSettings_().warn_days);
}

// שם לכל קובץ ("הדרכת בטיחות"), כ-JSON של {מזהה קובץ: שם}. התוקף מגיע מהעמודה "תוקף <שם>".
var DOC_LABELS_COL_ = 'doc_labels';

function docLabels_(row) {
  var out = {};
  var map;
  try {
    map = JSON.parse(str_(row[DOC_LABELS_COL_]) || '{}');
  } catch (e) {
    return out; // נערך ידנית בגיליון ונשבר: הקבצים עדיין מוצגים, בלי שם
  }
  workerDocIds_(row).forEach(function (id) {
    if (map && Object.prototype.hasOwnProperty.call(map, id) && str_(map[id])) out[id] = str_(map[id]);
  });
  return out;
}

function cleanDocLabel_(v) {
  return str_(v).replace(/\s+/g, ' ').slice(0, 60);
}

/** קורא את העובד מחדש, כי רשימת הקבצים שלו אולי השתנתה באותה בקשה. */
function saveDocLabel_(workerId, fileId, label) {
  ensureWorkerColumns_([DOC_LABELS_COL_]);
  var map = docLabels_(findRow_('Workers', workerId));
  if (label) map[fileId] = label;
  else delete map[fileId];
  var patch = {};
  patch[DOC_LABELS_COL_] = Object.keys(map).length ? JSON.stringify(map) : '';
  updateRow_('Workers', workerId, patch);
}

function actSetWorkerDocLabel_(ctx) {
  var worker = workerWithDoc_(ctx.payload);
  saveDocLabel_(worker.id, str_(ctx.payload.fileId), cleanDocLabel_(ctx.payload.label));
  return workerView_(worker.id);
}

function workerDocIds_(row) {
  return splitIds_(row[WORKER_DOCS_.cert.col]).concat(splitIds_(row[WORKER_DOCS_.permit.col]));
}

/** מעביר לאשפה קבצים שאף עובד כבר לא מצביע אליהם. */
function trashWorkerDocs_(ids) {
  if (!ids.length) return;
  var used = {};
  readRows_('Workers').forEach(function (r) { workerDocIds_(r).forEach(function (id) { used[id] = true; }); });
  ids.forEach(function (id) {
    if (used[id]) return;
    try {
      DriveApp.getFileById(id).setTrashed(true);
    } catch (e) {
      // כבר נמחק ידנית
    }
  });
}

function workerDocKind_(kind) {
  if (!Object.prototype.hasOwnProperty.call(WORKER_DOCS_, kind)) fail_('BAD_REQUEST', 'סוג מסמך לא תקין');
  return WORKER_DOCS_[kind];
}

function setWorkerDocs_(workerId, col, ids) {
  var patch = {};
  patch[col] = ids.join(',');
  updateRow_('Workers', workerId, patch);
}

// הדרכת בטיחות שנחתמה על המסך: טופס PDF בתעודות העובד, ותוקף לשנה
var INDUCTION_LABEL_ = 'הדרכת בטיחות';
var INDUCTION_OLD_LABEL_ = 'הדרכת בטיחות קודמת';
var INDUCTION_DAYS_ = 365;
var INDUCTION_LANGS_ = { he: 'עברית', ar: 'ערבית', ru: 'רוסית', hi: 'הינדי', uz: 'אוזבקית' };

function actSignInduction_(ctx) {
  var p = ctx.payload;
  var lang = str_(p.lang);
  if (!Object.prototype.hasOwnProperty.call(INDUCTION_LANGS_, lang)) fail_('BAD_REQUEST', 'שפה לא תקינה');
  var worker = mustFind_('Workers', p.workerId, 'העובד');
  if (!str_(worker.id_number)) fail_('BAD_REQUEST', 'חסר לעובד ת״ז או דרכון');
  var cache = CacheService.getScriptCache();
  var sentKey = str_(p.clientId) ? 'doc:' + str_(p.clientId).slice(0, 40) : '';
  if (sentKey && cache.get(sentKey)) return workerView_(worker.id);
  var project = activeProject_(worker.project_id);
  var ids = splitIds_(worker[WORKER_DOCS_.cert.col]);
  if (ids.length >= MAX_WORKER_DOCS) fail_('BAD_REQUEST', 'לעובד כבר יש ' + MAX_WORKER_DOCS + ' תעודות. צריך להסיר אחת לפני חתימה חדשה');
  var bytes = decodeFile_(p.base64, 'application/pdf', ['application/pdf'], 20 * 1024 * 1024);
  ensureWorkerColumns_([WORKER_DOCS_.cert.col, DOC_LABELS_COL_, 'תוקף ' + INDUCTION_LABEL_]);
  var file = projectFolder_(project).createFile(Utilities.newBlob(bytes, 'application/pdf', INDUCTION_LABEL_ + ' ' + str_(worker.name) + ' ' + fileStamp_() + '.pdf'));
  // השעה והמדריך לפי השרת, בלי תלות בשעון של הטלפון
  file.setDescription('נחתם על המסך ב-' + nowIso_() + '. מדריך: ' + ctx.user.name + '. שפה: ' + INDUCTION_LANGS_[lang]);
  // הטופס הקודם נשאר, בשם אחר, כדי שהתוקף החדש לא יוצג לידו
  var labels = docLabels_(worker);
  Object.keys(labels).forEach(function (id) { if (labels[id] === INDUCTION_LABEL_) labels[id] = INDUCTION_OLD_LABEL_; });
  labels[file.getId()] = INDUCTION_LABEL_;
  var patch = {};
  patch[WORKER_DOCS_.cert.col] = ids.concat(file.getId()).join(',');
  patch[DOC_LABELS_COL_] = JSON.stringify(labels);
  patch['תוקף ' + INDUCTION_LABEL_] = addDays(todayYmd_(), INDUCTION_DAYS_);
  updateRow_('Workers', worker.id, patch);
  if (sentKey) cache.put(sentKey, '1', 21600);
  return workerView_(worker.id);
}

function actAddWorkerDoc_(ctx) {
  var p = ctx.payload;
  var doc = workerDocKind_(p.doc);
  var worker = mustFind_('Workers', p.workerId, 'העובד');
  var cache = CacheService.getScriptCache();
  var sentKey = str_(p.clientId) ? 'doc:' + str_(p.clientId).slice(0, 40) : '';
  if (sentKey && cache.get(sentKey)) return workerView_(worker.id); // שליחה חוזרת אחרי ניתוק: הקובץ כבר נשמר
  var project = activeProject_(worker.project_id);
  var ids = splitIds_(worker[doc.col]);
  if (ids.length >= MAX_WORKER_DOCS) fail_('BAD_REQUEST', 'אפשר לצרף עד ' + MAX_WORKER_DOCS + ' קבצים מכל סוג לעובד');
  var mime = str_(p.mime);
  var bytes = decodeFile_(p.base64, mime, REPORT_MIMES, 20 * 1024 * 1024);
  ensureWorkerColumns_([doc.col]);
  var label = cleanDocLabel_(p.label);
  var name = (label || doc.name) + ' ' + str_(worker.name) + ' ' + fileStamp_() + '.' + MIME_EXT[mime];
  var file = projectFolder_(project).createFile(Utilities.newBlob(bytes, mime, name));
  setWorkerDocs_(worker.id, doc.col, ids.concat(file.getId()));
  if (label) saveDocLabel_(worker.id, file.getId(), label);
  if (sentKey) cache.put(sentKey, '1', 21600);
  return workerView_(worker.id);
}

function workerWithDoc_(p) {
  var worker = mustFind_('Workers', p.workerId, 'העובד');
  if (!str_(p.fileId) || workerDocIds_(worker).indexOf(str_(p.fileId)) < 0) fail_('NOT_FOUND', 'הקובץ לא נמצא');
  return worker;
}

function actGetWorkerDoc_(ctx) {
  workerWithDoc_(ctx.payload);
  var blob = DriveApp.getFileById(str_(ctx.payload.fileId)).getBlob();
  return { mime: blob.getContentType(), base64: Utilities.base64Encode(blob.getBytes()) };
}

function actRemoveWorkerDoc_(ctx) {
  var worker = workerWithDoc_(ctx.payload);
  var fileId = str_(ctx.payload.fileId);
  Object.keys(WORKER_DOCS_).forEach(function (k) {
    var col = WORKER_DOCS_[k].col;
    var ids = splitIds_(worker[col]);
    if (ids.indexOf(fileId) >= 0) setWorkerDocs_(worker.id, col, ids.filter(function (id) { return id !== fileId; }));
  });
  if (docLabels_(worker)[fileId]) saveDocLabel_(worker.id, fileId, '');
  trashWorkerDocs_([fileId]);
  return workerView_(worker.id);
}

// ===================== דוחות ממונה =====================

function reportView_(r, names) {
  return {
    id: str_(r.id),
    projectId: str_(r.project_id),
    reportDate: parseDateValue(r.report_date),
    fileId: str_(r.file_id),
    uploadedBy: str_(r.uploaded_by),
    uploadedByName: names[str_(r.uploaded_by)] || '',
    uploadedAt: str_(r.uploaded_at),
  };
}

function byReportDesc_(a, b) {
  if (a.reportDate !== b.reportDate) return a.reportDate < b.reportDate ? 1 : -1;
  return a.uploadedAt < b.uploadedAt ? 1 : a.uploadedAt > b.uploadedAt ? -1 : 0;
}

function actListReports_(ctx) {
  mustFind_('Projects', ctx.payload.projectId, 'הפרויקט');
  var names = userNames_();
  return readRows_('Reports')
    .filter(function (r) { return str_(r.project_id) === str_(ctx.payload.projectId); })
    .map(function (r) { return reportView_(r, names); })
    .sort(byReportDesc_);
}

function actAddReport_(ctx) {
  var p = ctx.payload;
  var project = activeProject_(p.projectId);
  var date = parseDateValue(p.reportDate);
  if (!date) fail_('BAD_REQUEST', 'חסר תאריך דוח');
  var mime = str_(p.mime);
  var bytes = decodeFile_(p.base64, mime, REPORT_MIMES, 20 * 1024 * 1024);
  var fileId = saveFile_(projectFolder_(project), bytes, mime, 'דוח ממונה בטיחות ' + date + '.' + MIME_EXT[mime]);
  var row = { id: newId_(), project_id: str_(project.id), report_date: date, file_id: fileId, uploaded_by: ctx.user.id, uploaded_at: nowIso_() };
  insertRow_('Reports', row);
  return reportView_(findRow_('Reports', row.id), userNames_());
}

// ===================== יומן עבודה =====================
// סטטוס: draft (טיוטה) → signed (נחתם על ידי מנהל העבודה) → approved (אושר על ידי מנהל).
// יומן שנחתם נעול לעריכה; מנהל יכול להחזיר אותו לטיוטה.

var LOG_STATUSES_ = ['draft', 'signed', 'approved'];
var LOG_JSON_MAX_ = 45000; // תא בגיליון מוגבל ל-50,000 תווים

function logJson_(v, fallback) {
  if (!str_(v)) return fallback;
  try {
    var out = JSON.parse(str_(v));
    return out && typeof out === 'object' ? out : fallback;
  } catch (e) {
    return fallback; // תא שנערך ידנית ואינו JSON
  }
}

/** שם של משתמש לפי מזהה. ביומנים שהועברו מ-Cemento כתוב בתא השם עצמו, כי החותמים אינם משתמשים באפליקציה. */
function personName_(names, v) {
  var s = str_(v);
  if (names[s]) return names[s];
  return /^r[0-9a-f]{11}$/.test(s) ? '' : s;
}

function logView_(r, names, full) {
  var contractors = logJson_(r.contractors, []);
  var pourings = logJson_(r.pourings, []);
  var tools = logJson_(r.tools, []);
  var notes = logJson_(r.notes, []);
  var status = LOG_STATUSES_.indexOf(str_(r.status)) >= 0 ? str_(r.status) : 'draft';
  var total = parseFloat(r.total_workers);
  var companies = [];
  contractors.forEach(function (c) {
    if (c && c.company && companies.indexOf(c.company) < 0) companies.push(c.company);
  });
  var view = {
    id: str_(r.id),
    projectId: str_(r.project_id),
    date: parseDateValue(r.log_date),
    serial: parseInt(r.serial, 10) || null,
    status: status,
    workStart: str_(r.work_start),
    workEnd: str_(r.work_end),
    weather: str_(r.weather),
    weatherNote: str_(r.weather_note),
    totalWorkers: isFinite(total) ? total : 0,
    companies: companies,
    counts: { contractors: contractors.length, tools: tools.length, pourings: pourings.length, notes: notes.length },
    fileId: str_(r.file_id),
    authorId: str_(r.author_id),
    authorName: personName_(names, r.author_id),
    createdAt: str_(r.created_at),
    updatedAt: str_(r.updated_at),
    signedByName: personName_(names, r.signed_by),
    signedAt: str_(r.signed_at),
    approvedByName: personName_(names, r.approved_by),
    approvedAt: str_(r.approved_at),
  };
  if (full) {
    var officials = logJson_(r.officials, {});
    view.officials = {};
    LOG_OFFICIAL_ROLES.forEach(function (role) {
      view.officials[role] = Array.isArray(officials[role]) ? officials[role].map(str_).filter(String) : [];
    });
    view.contractors = contractors;
    view.tools = tools;
    view.pourings = pourings;
    view.notes = notes;
  }
  return view;
}

function byLogDesc_(a, b) {
  var da = parseDateValue(a.log_date);
  var db = parseDateValue(b.log_date);
  if (da !== db) return da < db ? 1 : -1;
  return (parseInt(b.serial, 10) || 0) - (parseInt(a.serial, 10) || 0);
}

function projectLogs_(projectId) {
  return readRows_('DailyLogs').filter(function (r) { return str_(r.project_id) === str_(projectId); }).sort(byLogDesc_);
}

function actListLogs_(ctx) {
  var p = ctx.payload;
  mustFind_('Projects', p.projectId, 'הפרויקט');
  healRecordRows_('DailyLogs'); // שורות שהודבקו בגיליון: מזהה חסר ושם פרויקט במקום מזהה
  var offset = Math.max(0, parseInt(p.offset, 10) || 0);
  var limit = Math.min(100, Math.max(1, parseInt(p.limit, 10) || 40));
  var rows = projectLogs_(p.projectId);
  var names = userNames_();
  var today = todayYmd_();
  return {
    logs: rows.slice(offset, offset + limit).map(function (r) { return logView_(r, names, false); }),
    hasMore: offset + limit < rows.length,
    total: rows.length,
    hasToday: rows.some(function (r) { return parseDateValue(r.log_date) === today; }),
  };
}

/** היומן המלא, היומנים לפניו ואחריו, והליקויים והתיעודים שנפתחו באותו יום. */
function actGetLog_(ctx) {
  var row = mustFind_('DailyLogs', ctx.payload.id, 'היומן');
  var names = userNames_();
  var log = logView_(row, names, true);
  var rows = projectLogs_(log.projectId);
  var idx = -1;
  rows.forEach(function (r, i) { if (str_(r.id) === log.id) idx = i; });
  var counts = commentCounts_();
  var today = todayYmd_();
  var posts = readRows_('Posts').filter(function (r) {
    if (str_(r.project_id) !== log.projectId || !str_(r.created_at)) return false;
    var d = new Date(str_(r.created_at));
    return !isNaN(d.getTime()) && Utilities.formatDate(d, TZ, 'yyyy-MM-dd') === log.date;
  }).sort(byNewest_).slice(0, 30).map(function (r) { return postView_(r, names, counts, today); });
  return {
    log: log,
    newerId: idx > 0 ? str_(rows[idx - 1].id) : '',
    olderId: idx >= 0 && idx < rows.length - 1 ? str_(rows[idx + 1].id) : '',
    posts: posts,
  };
}

function logJsonCell_(v) {
  var s = JSON.stringify(v);
  if (s.length > LOG_JSON_MAX_) fail_('BAD_REQUEST', 'היומן ארוך מדי. קצרו את התיאורים.');
  return s;
}

function actSaveLog_(ctx) {
  var p = ctx.payload;
  var clean = normalizeDailyLog(p);
  if (clean.error) fail_('BAD_REQUEST', clean.error);
  var v = clean.value;
  if (v.date > todayYmd_()) fail_('BAD_REQUEST', 'אי אפשר לפתוח יומן לתאריך עתידי');
  var id = str_(p.id);
  var existing = id ? mustFind_('DailyLogs', id, 'היומן') : null;
  var projectId = existing ? str_(existing.project_id) : str_(p.projectId);
  activeProject_(projectId);
  if (existing && str_(existing.status) && str_(existing.status) !== 'draft') {
    fail_('BAD_REQUEST', 'היומן כבר נחתם ואי אפשר לערוך אותו. מנהל יכול להחזיר אותו לטיוטה.');
  }
  var taken = projectLogs_(projectId).some(function (r) {
    return parseDateValue(r.log_date) === v.date && str_(r.id) !== id;
  });
  if (taken) fail_('BAD_REQUEST', 'כבר יש יומן לתאריך הזה בפרויקט');
  var patch = {
    log_date: v.date, work_start: v.workStart, work_end: v.workEnd, weather: v.weather, weather_note: v.weatherNote,
    total_workers: v.totalWorkers, officials: logJsonCell_(v.officials), contractors: logJsonCell_(v.contractors),
    tools: logJsonCell_(v.tools), pourings: logJsonCell_(v.pourings), notes: logJsonCell_(v.notes), updated_at: nowIso_(),
  };
  if (existing) {
    updateRow_('DailyLogs', id, patch);
  } else {
    var serial = 0;
    projectLogs_(projectId).forEach(function (r) { serial = Math.max(serial, parseInt(r.serial, 10) || 0); });
    id = newId_();
    patch.id = id;
    patch.project_id = projectId;
    patch.serial = serial + 1;
    patch.status = 'draft';
    patch.author_id = ctx.user.id;
    patch.created_at = patch.updated_at;
    insertRow_('DailyLogs', patch);
  }
  return logView_(findRow_('DailyLogs', id), userNames_(), true);
}

function logStatusChange_(id, from, patch, message) {
  var row = mustFind_('DailyLogs', id, 'היומן');
  var status = str_(row.status) || 'draft';
  if (from.indexOf(status) < 0) fail_('BAD_REQUEST', message);
  updateRow_('DailyLogs', row.id, patch);
  return logView_(findRow_('DailyLogs', row.id), userNames_(), true);
}

function actSignLog_(ctx) {
  return logStatusChange_(ctx.payload.id, ['draft'], { status: 'signed', signed_by: ctx.user.id, signed_at: nowIso_() }, 'היומן כבר נחתם');
}

function actApproveLog_(ctx) {
  return logStatusChange_(ctx.payload.id, ['signed'], { status: 'approved', approved_by: ctx.user.id, approved_at: nowIso_() },
    'אפשר לאשר רק יומן שנחתם ועוד לא אושר');
}

function actReopenLog_(ctx) {
  return logStatusChange_(ctx.payload.id, ['signed', 'approved'],
    { status: 'draft', signed_by: '', signed_at: '', approved_by: '', approved_at: '', updated_at: nowIso_() }, 'היומן כבר בטיוטה');
}

/** מצרף ליומן קובץ (PDF או צילום של היומן החתום). מחליף קובץ קודם. */
function actAttachLogFile_(ctx) {
  var p = ctx.payload;
  var row = mustFind_('DailyLogs', p.id, 'היומן');
  var project = activeProject_(row.project_id);
  var mime = str_(p.mime);
  var bytes = decodeFile_(p.base64, mime, REPORT_MIMES, 20 * 1024 * 1024);
  var date = parseDateValue(row.log_date);
  var fileId = saveFile_(projectFolder_(project), bytes, mime, 'יומן עבודה ' + date + '.' + MIME_EXT[mime]);
  updateRow_('DailyLogs', row.id, { file_id: fileId, updated_at: nowIso_() });
  return logView_(findRow_('DailyLogs', row.id), userNames_(), true);
}

/** מחיקה: מנהל תמיד; משתמש רגיל רק טיוטה שהוא פתח. */
function actDeleteLog_(ctx) {
  var row = mustFind_('DailyLogs', ctx.payload.id, 'היומן');
  var own = str_(row.author_id) === ctx.user.id && (str_(row.status) || 'draft') === 'draft';
  if (ctx.user.role !== 'admin' && !own) fail_('FORBIDDEN', 'רק מנהל יכול למחוק יומן שנחתם או שפתח מישהו אחר');
  deleteRow_('DailyLogs', row.id);
  return { deleted: true };
}

var LOG_IMPORT_FOLDER_ = 'יומני עבודה מ-Cemento';
var LOG_IMPORT_FILE_ = /^(\d{4}-\d{2}-\d{2}) #(\d+)\.pdf$/i;

/**
 * הרצה ידנית מהעורך (Run → linkLogFiles), אחרי העברת יומנים מ-Cemento (ראו SETUP.md).
 * ב-Drive יש תיקייה "יומני עבודה מ-Cemento", ובה תיקייה לכל פרויקט (בשם הפרויקט) עם קבצים בשם "2025-10-29 #844.pdf".
 * כל קובץ מחובר ליומן עם אותו פרויקט, תאריך ומספר סידורי, עובר לתיקיית הפרויקט ומשותף בקישור.
 * אם נגמר הזמן, מריצים שוב: יומן שכבר יש לו קובץ מדולג.
 */
function linkLogFiles() {
  MEMO_ = { fresh: true };
  healRecordRows_('DailyLogs');
  var started = nowMs_();
  var roots = DriveApp.getFoldersByName(LOG_IMPORT_FOLDER_);
  if (!roots.hasNext()) throw new Error('לא נמצאה ב-Drive תיקייה בשם "' + LOG_IMPORT_FOLDER_ + '".');
  var root = roots.next();

  var projects = {};
  readRows_('Projects').forEach(function (p) { projects[str_(p.name)] = p; });
  var t = table_('DailyLogs');
  var byKey = {};
  t.rows.forEach(function (r) {
    if (str_(r.file_id)) return;
    byKey[str_(r.project_id) + '|' + parseDateValue(r.log_date) + '|' + (parseInt(r.serial, 10) || 0)] = r;
  });

  var linked = [];
  var unknownFolders = [];
  var unmatched = 0;
  var timedOut = false;
  var folders = root.getFolders();
  while (folders.hasNext() && !timedOut) {
    var folder = folders.next();
    var project = projects[str_(folder.getName())];
    if (!project) { unknownFolders.push(folder.getName()); continue; }
    var target = null;
    var files = folder.getFiles();
    while (files.hasNext()) {
      if (nowMs_() - started > 270000) { timedOut = true; break; } // מגבלת הרצה של 6 דקות
      var file = files.next();
      var m = LOG_IMPORT_FILE_.exec(file.getName());
      var row = m && byKey[project.id + '|' + m[1] + '|' + parseInt(m[2], 10)];
      if (!row) { unmatched += 1; continue; }
      target = target || projectFolder_(project);
      file.moveTo(target);
      file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
      linked.push({ row: row._row, fileId: file.getId() });
      delete byKey[project.id + '|' + m[1] + '|' + parseInt(m[2], 10)];
    }
  }

  if (linked.length) {
    var lock = LockService.getScriptLock();
    lock.waitLock(20000);
    try {
      var sh = sheet_('DailyLogs');
      var col = t.headers.indexOf('file_id') + 1;
      var range = sh.getRange(2, col, sh.getLastRow() - 1, 1);
      var values = range.getValues(); // כתיבה אחת לכל העמודה
      linked.forEach(function (x) { values[x.row - 2][0] = sheetSafe(x.fileId); });
      range.setValues(values);
      touched_('DailyLogs');
    } finally {
      commitWrites_();
      lock.releaseLock();
    }
  }
  var msg = 'חוברו ' + linked.length + ' קבצים.';
  if (unmatched) msg += ' ' + unmatched + ' קבצים לא התאימו ליומן בלי קובץ (נשארו בתיקייה).';
  if (unknownFolders.length) msg += ' תיקיות בלי פרויקט באותו שם: ' + unknownFolders.join(', ') + '.';
  if (timedOut) msg += ' נגמר הזמן: הריצו שוב את linkLogFiles כדי להמשיך.';
  Logger.log(msg);
  return { linked: linked.length, unmatched: unmatched, unknownFolders: unknownFolders, timedOut: timedOut };
}

// ===================== סיכום בטיחות =====================

function actDashboard_() {
  var cache = CacheService.getScriptCache();
  var hit = cache.get(dashKey_());
  if (hit) return JSON.parse(hit);

  var today = todayYmd_();
  var warn = getSettings_().warn_days;
  var groups = {};
  var projects = readRows_('Projects').map(projectView_).filter(function (p) { return p.active; });
  projects.forEach(function (p) { groups[p.id] = { workers: [], equipment: [], issues: [], lastReport: null, lastLog: null }; });

  var resolve = projectResolver_();
  ['Workers', 'Equipment'].forEach(function (sheetName) {
    var t = table_(sheetName);
    var cols = expiryColumns(t.headers);
    var key = sheetName === 'Workers' ? 'workers' : 'equipment';
    t.rows.forEach(function (r) {
      var g = groups[resolve(r.project_id)];
      if (g) g[key].push(expiryColor(cols.map(function (c) { return r[c]; }), today, warn));
    });
  });
  readRows_('Posts').forEach(function (r) {
    var g = groups[str_(r.project_id)];
    if (g && str_(r.type) === 'issue') g.issues.push(issueColor({ status: str_(r.status), due_date: r.due_date }, today));
  });
  var names = {};
  readRows_('Reports').forEach(function (r) {
    var g = groups[str_(r.project_id)];
    if (!g) return;
    var v = reportView_(r, names);
    if (v.reportDate && (!g.lastReport || byReportDesc_(v, g.lastReport) < 0)) g.lastReport = v;
  });

  // גיליון ישן שעוד לא הריצו בו setup() מחדש: אין לשונית יומנים, והסיכום עובד בלעדיה
  if (tableExists_('DailyLogs')) {
    readRows_('DailyLogs').forEach(function (r) {
      var g = groups[resolve(r.project_id)];
      var d = parseDateValue(r.log_date);
      if (g && d && (!g.lastLog || d > g.lastLog.date)) g.lastLog = { date: d, status: str_(r.status) || 'draft' };
    });
  }

  var result = {
    today: today,
    projects: projects.map(function (p) {
      var g = groups[p.id];
      var w = countColors(g.workers);
      var e = countColors(g.equipment);
      var i = countColors(g.issues);
      var score = projectScore([w, e, i]);
      return {
        id: p.id, name: p.name, address: p.address, coverId: p.coverId,
        score: score, scoreColor: scoreColor(score), workers: w, equipment: e, issues: i,
        lastReport: g.lastReport ? { date: g.lastReport.reportDate, fileId: g.lastReport.fileId } : null,
        lastLog: g.lastLog,
      };
    }).sort(function (a, b) { return a.score - b.score || a.name.localeCompare(b.name, 'he'); }),
  };
  var json = JSON.stringify(result);
  if (json.length < 90000) cache.put(dashKey_(), json, CACHE_SECONDS);
  return result;
}

// ===================== פנקס כללי =====================
// רישום שנשמר לא נערך ולא נמחק: טעות מבטלים עם סיבה, והיא נשארת גלויה (סעיפים 200, 236 ו-241 לפקודת הבטיחות בעבודה).
// החתימות בלשונית נפרדת, כדי שהרשימות ייטענו מהר.

var REGISTER_MAX_FILES_ = 8;

/** יוצר את לשוניות הפנקס בשימוש הראשון, בלי להריץ setup. רק בתוך פעולת כתיבה (תחת המנעול). */
function ensureRegister_() {
  ['Register', 'RegisterSigns'].forEach(function (n) {
    if (!ss_().getSheetByName(n)) ensureSheet_(ss_(), n);
  });
}

function registerRows_(projectId) {
  if (!tableExists_('Register')) return [];
  return readRows_('Register').filter(function (r) { return str_(r.project_id) === str_(projectId); });
}

function byRegisterDesc_(a, b) {
  var da = parseDateValue(a.entry_date);
  var db = parseDateValue(b.entry_date);
  if (da !== db) return da < db ? 1 : -1;
  return (parseInt(b.serial, 10) || 0) - (parseInt(a.serial, 10) || 0);
}

function registerView_(r, names) {
  return {
    id: str_(r.id),
    projectId: str_(r.project_id),
    serial: parseInt(r.serial, 10) || 0,
    section: str_(r.section),
    date: parseDateValue(r.entry_date),
    subject: str_(r.subject),
    status: parseInt(r.status, 10) || 0,
    data: logJson_(r.data, {}),
    signer: str_(r.signer),
    signed: toBool_(r.signed),
    fileIds: splitIds_(r.file_ids),
    endedOn: parseDateValue(r.ended_on) || '',
    authorId: str_(r.author_id),
    authorName: personName_(names, r.author_id),
    createdAt: str_(r.created_at),
    voidedAt: str_(r.voided_at),
    voidedByName: personName_(names, r.voided_by),
    voidReason: str_(r.void_reason),
  };
}

/** מסך הפנקס: כמה רישומים בכל סעיף, והרישום האחרון לכל פיגום, ציוד, אדם או מסמך. מהם האפליקציה מחשבת מה חסר ומה הגיע מועדו. */
function actRegisterHome_(ctx) {
  mustFind_('Projects', ctx.payload.projectId, 'הפרויקט');
  var names = userNames_();
  var counts = {};
  var seen = {};
  var latest = [];
  registerRows_(ctx.payload.projectId).sort(byRegisterDesc_).forEach(function (r) {
    if (str_(r.voided_at)) return;
    var section = str_(r.section);
    counts[section] = (counts[section] || 0) + 1;
    var data = section === 'roles' || section === 'attach' ? logJson_(r.data, {}) : {};
    var key = section + '|' + str_(r.subject) + '|' + str_(data.role || data.docType);
    if (seen[key]) return;
    seen[key] = true;
    latest.push(registerView_(r, names));
  });
  return { counts: counts, latest: latest };
}

function actListRegister_(ctx) {
  var p = ctx.payload;
  mustFind_('Projects', p.projectId, 'הפרויקט');
  var offset = Math.max(0, parseInt(p.offset, 10) || 0);
  var limit = Math.min(100, Math.max(1, parseInt(p.limit, 10) || 50));
  var names = userNames_();
  var rows = registerRows_(p.projectId).filter(function (r) { return str_(r.section) === str_(p.section); }).sort(byRegisterDesc_);
  return {
    entries: rows.slice(offset, offset + limit).map(function (r) { return registerView_(r, names); }),
    hasMore: offset + limit < rows.length,
    total: rows.length,
  };
}

function registerStrokes_() {
  var map = {};
  if (tableExists_('RegisterSigns')) readRows_('RegisterSigns').forEach(function (r) { map[str_(r.id)] = logJson_(r.strokes, []); });
  return map;
}

function registerEntry_(id) {
  if (!tableExists_('Register')) fail_('NOT_FOUND', 'הרישום לא נמצא');
  return mustFind_('Register', id, 'הרישום');
}

function actGetRegisterEntry_(ctx) {
  var view = registerView_(registerEntry_(ctx.payload.id), userNames_());
  view.strokes = view.signed ? registerStrokes_()[view.id] || [] : [];
  return view;
}

/** כל הפנקס להפקת PDF. טווח התאריכים חל רק על הבדיקות והאירועים; הזיהוי, בעלי התפקידים והנספחים תמיד מלאים. */
function actExportRegister_(ctx) {
  var p = ctx.payload;
  mustFind_('Projects', p.projectId, 'הפרויקט');
  var from = parseDateValue(p.from) || '';
  var to = parseDateValue(p.to) || '9999-12-31';
  var always = ['identity', 'subcontractors', 'roles', 'attach', 'heights'];
  var names = userNames_();
  var strokes = registerStrokes_();
  return {
    entries: registerRows_(p.projectId).filter(function (r) {
      var d = parseDateValue(r.entry_date);
      return always.indexOf(str_(r.section)) >= 0 || (d >= from && d <= to);
    }).sort(function (a, b) { return -byRegisterDesc_(a, b); }).map(function (r) {
      var v = registerView_(r, names);
      if (v.signed) v.strokes = strokes[v.id] || [];
      return v;
    }),
  };
}

function saveRegisterFile_(project, f, name) {
  var mime = str_(f && f.mime);
  var bytes = decodeFile_(f && f.base64, mime, REPORT_MIMES, 20 * 1024 * 1024);
  return projectFolder_(project).createFile(Utilities.newBlob(bytes, mime, 'פנקס כללי ' + name + ' ' + fileStamp_() + '.' + MIME_EXT[mime])).getId(); // קובץ פרטי
}

function actAddRegisterEntry_(ctx) {
  var p = ctx.payload;
  var project = activeProject_(p.projectId);
  var clean = normalizeRegisterEntry(p, todayYmd_());
  if (clean.error) fail_('BAD_REQUEST', clean.error);
  var v = clean.value;
  var files = Array.isArray(p.files) ? p.files : [];
  if (files.length > REGISTER_MAX_FILES_) fail_('BAD_REQUEST', 'אפשר לצרף עד ' + REGISTER_MAX_FILES_ + ' קבצים');
  if (v.needsFile && !files.length) fail_('BAD_REQUEST', 'חסר קובץ');
  ensureRegister_();
  useFresh_('Register');
  var clientId = str_(p.clientId).slice(0, 40);
  var rows = registerRows_(project.id);
  var sent = clientId ? rows.filter(function (r) { return str_(r.client_id) === clientId; })[0] : null;
  if (sent) return registerView_(sent, userNames_()); // שליחה חוזרת אחרי ניתוק: כבר נשמר
  var fileIds = files.map(function (f) { return saveRegisterFile_(project, f, v.subject || v.section); });
  var serial = 0;
  rows.forEach(function (r) { serial = Math.max(serial, parseInt(r.serial, 10) || 0); });
  var id = newId_();
  if (v.strokes) insertRow_('RegisterSigns', { id: id, strokes: JSON.stringify(v.strokes) });
  insertRow_('Register', {
    id: id, project_id: project.id, serial: serial + 1, section: v.section, entry_date: v.date, subject: v.subject,
    status: v.status || '', data: JSON.stringify(v.data), signer: v.signer, signed: v.strokes ? 'TRUE' : '', file_ids: fileIds.join(','),
    author_id: ctx.user.id, created_at: nowIso_(), client_id: clientId,
  });
  var view = registerView_(findRow_('Register', id), userNames_());
  ctx.after = function () { urgentAlert_(view, project); };
  return view;
}

/** צירוף קובץ לרישום קיים (למשל תסקיר שהגיע אחרי הבדיקה). הרישום עצמו לא משתנה. */
function actAddRegisterFile_(ctx) {
  var row = registerEntry_(ctx.payload.id);
  if (str_(row.voided_at)) fail_('BAD_REQUEST', 'הרישום בוטל');
  var project = activeProject_(row.project_id);
  var ids = splitIds_(row.file_ids);
  if (ids.length >= REGISTER_MAX_FILES_) fail_('BAD_REQUEST', 'אפשר לצרף עד ' + REGISTER_MAX_FILES_ + ' קבצים');
  var fileId = saveRegisterFile_(project, ctx.payload, str_(row.subject) || str_(row.section));
  updateRow_('Register', row.id, { file_ids: ids.concat(fileId).join(',') });
  return registerView_(findRow_('Register', row.id), userNames_());
}

function actGetRegisterFile_(ctx) {
  var row = registerEntry_(ctx.payload.id);
  var fileId = str_(ctx.payload.fileId);
  if (!fileId || splitIds_(row.file_ids).indexOf(fileId) < 0) fail_('NOT_FOUND', 'הקובץ לא נמצא');
  var blob = DriveApp.getFileById(fileId).getBlob();
  return { mime: blob.getContentType(), base64: Utilities.base64Encode(blob.getBytes()) };
}

/** סיום: פיגום שפורק, ציוד שיצא מהאתר, בעל תפקיד שסיים. מפסיק את התזכורות ולא משנה את הרישום. */
function actEndRegisterEntry_(ctx) {
  var row = registerEntry_(ctx.payload.id);
  activeProject_(row.project_id);
  if (str_(row.voided_at)) fail_('BAD_REQUEST', 'הרישום בוטל');
  if (str_(row.ended_on)) fail_('BAD_REQUEST', 'כבר נרשם סיום');
  var date = parseDateValue(ctx.payload.date);
  if (!date || date > todayYmd_()) fail_('BAD_REQUEST', 'תאריך הסיום לא תקין');
  if (date < parseDateValue(row.entry_date)) fail_('BAD_REQUEST', 'תאריך הסיום מוקדם מהרישום');
  updateRow_('Register', row.id, { ended_on: date });
  return registerView_(findRow_('Register', row.id), userNames_());
}

/** ביטול רישום שגוי: מי שרשם, ביום הרישום, או מנהל. הרישום נשאר בפנקס ומסומן כמבוטל. */
function actVoidRegisterEntry_(ctx) {
  var row = registerEntry_(ctx.payload.id);
  activeProject_(row.project_id);
  if (str_(row.voided_at)) fail_('BAD_REQUEST', 'הרישום כבר בוטל');
  var reason = logText_(ctx.payload.reason, 300);
  if (!reason) fail_('BAD_REQUEST', 'חסרה סיבת הביטול');
  var made = Utilities.formatDate(new Date(str_(row.created_at)), TZ, 'yyyy-MM-dd');
  if (ctx.user.role !== 'admin' && !(str_(row.author_id) === ctx.user.id && made === todayYmd_())) {
    fail_('FORBIDDEN', 'רק מנהל יכול לבטל רישום מיום קודם או של מישהו אחר');
  }
  updateRow_('Register', row.id, { voided_at: nowIso_(), voided_by: ctx.user.id, void_reason: reason });
  return registerView_(findRow_('Register', row.id), userNames_());
}

// ===================== התראות למנהלים =====================

/** כל מה שחורג עכשיו בכל הפרויקטים הפעילים. key + stage מזהים שלב, כדי שהמייל ידווח על כל שלב פעם אחת. */
function alertItems_(today) {
  var warn = getSettings_().warn_days;
  var projects = {};
  readRows_('Projects').map(projectView_).forEach(function (p) { if (p.active) projects[p.id] = p; });
  var resolve = projectResolver_();
  var out = [];
  function add(kind, projectId, id, stage, level, title, text, link) {
    var p = projects[projectId];
    if (p) out.push({ key: [kind, p.id, id].join(':'), stage: stage, level: level, kind: kind, projectId: p.id, projectName: p.name, title: title || 'ללא שם', text: text, link: link });
  }
  function base(id) { return '#/p/' + encodeURIComponent(id); }

  ['Workers', 'Equipment'].forEach(function (sheetName) {
    var t = table_(sheetName);
    var cols = expiryColumns(t.headers);
    var kind = sheetName === 'Workers' ? 'worker' : 'equipment';
    t.rows.forEach(function (r) {
      var pid = resolve(r.project_id);
      if (!projects[pid]) return;
      var id = str_(r.id);
      var name = str_(r.name);
      var link = base(pid) + (kind === 'worker' ? '/workers' : '/equipment');
      cols.forEach(function (c) {
        var label = c.slice(EXPIRY_PREFIX.length);
        if (str_(r[c]) === MISSING_DOC) return add(kind, pid, id + ':' + c, 'missing', 'red', name, 'חסר: ' + label, link);
        var d = parseDateValue(r[c]);
        var stage = expiryStage(d, today, warn);
        if (stage) add(kind, pid, id + ':' + c, stage, stage === 'expired' ? 'red' : 'yellow', name, (stage === 'expired' ? 'פג תוקף: ' : 'עומד לפוג: ') + label + ' (' + dmy_(d) + ')', link);
      });
      if (kind !== 'worker') return;
      var born = parseDateValue(r.birth_date);
      if (born && !isAdult(born, today)) add(kind, pid, id + ':age', 'underage', 'red', name, 'מתחת לגיל 18', link);
      if (toBool_(r.foreign_worker) && !splitIds_(r[WORKER_DOCS_.permit.col]).length) add(kind, pid, id + ':permit', 'missing', 'yellow', name, 'חסר צילום אישור עבודה', link);
    });
  });

  readRows_('Posts').forEach(function (r) {
    if (str_(r.type) !== 'issue' || str_(r.status) === 'closed') return;
    var due = parseDateValue(r.due_date);
    if (!due || daysBetween(today, due) > 1) return;
    var late = due < today;
    add('issue', str_(r.project_id), str_(r.id), late ? 'expired' : 'soon', late ? 'red' : 'yellow',
      [str_(r.category), str_(r.location)].filter(String).join(' · ') || 'ליקוי', late ? 'ליקוי באיחור, היה לטיפול עד ' + dmy_(due) : 'ליקוי לטיפול עד ' + dmy_(due), '#/post/' + encodeURIComponent(str_(r.id)));
  });

  var storageOnly = {};
  readRows_('Equipment').forEach(function (r) { storageOnly[resolve(r.project_id)] = true; });
  ['Workers', 'Posts'].concat(tableExists_('DailyLogs') ? ['DailyLogs'] : []).forEach(function (n) {
    readRows_(n).forEach(function (r) { delete storageOnly[resolve(r.project_id)]; });
  });

  var latest = {};
  var seen = {};
  if (tableExists_('Register')) {
    readRows_('Register').slice().sort(byRegisterDesc_).forEach(function (r) {
      if (str_(r.voided_at)) return;
      var e = registerView_(r, {});
      var key = [e.projectId, e.section, e.subject, e.section === 'roles' || e.section === 'attach' ? e.data.role || e.data.docType || '' : ''].join('|');
      if (seen[key]) return;
      seen[key] = true;
      (latest[e.projectId] = latest[e.projectId] || []).push(e);
    });
  }
  Object.keys(projects).forEach(function (pid) {
    var list = latest[pid] || [];
    list.forEach(function (e) {
      var a = registerAlert(e, today);
      if (a) add('register', pid, e.section + ':' + e.subject + ':' + (e.data.role || ''), a.stage, a.level, e.subject || REGISTER_TITLES[e.section], (e.subject ? (e.data.role || REGISTER_TITLES[e.section] || 'פנקס כללי') + ': ' : '') + a.text, base(pid) + '/register/' + e.section);
    });
    if (!list.length && storageOnly[pid]) return; // מחסן ציוד ולא אתר: אין לו פנקס
    registerMissing(list).forEach(function (m) {
      add('register', pid, 'must:' + m.text, 'missing', 'red', 'פנקס כללי', m.text, base(pid) + '/register');
    });
  });

  var logs = {};
  if (tableExists_('DailyLogs')) {
    readRows_('DailyLogs').forEach(function (r) {
      var pid = resolve(r.project_id);
      var d = parseDateValue(r.log_date);
      if (!d || !projects[pid]) return;
      if (!logs[pid] || d > logs[pid]) logs[pid] = d;
      if ((str_(r.status) || 'draft') === 'draft' && d < today) add('log', pid, str_(r.id), 'draft', 'yellow', 'יומן עבודה ' + dmy_(d), 'היומן עוד לא נחתם', '#/log/' + encodeURIComponent(str_(r.id)));
    });
  }
  Object.keys(logs).forEach(function (pid) {
    var age = daysBetween(logs[pid], today);
    if (age > 2) add('log', pid, 'last', 'late', 'yellow', 'יומן עבודה', 'לא נפתח יומן כבר ' + age + ' ימים', base(pid) + '/logs');
  });
  var reports = {};
  readRows_('Reports').forEach(function (r) {
    var d = parseDateValue(r.report_date);
    var pid = str_(r.project_id);
    if (d && (!reports[pid] || d > reports[pid])) reports[pid] = d;
  });
  Object.keys(reports).forEach(function (pid) {
    var age = daysBetween(reports[pid], today);
    if (age > 30) add('report', pid, 'last', 'late', 'yellow', 'דוח ממונה בטיחות', 'הדוח האחרון מלפני ' + age + ' ימים', base(pid) + '/reports');
  });

  return out.sort(function (a, b) {
    return (a.level === b.level ? 0 : a.level === 'red' ? -1 : 1) || a.projectName.localeCompare(b.projectName, 'he') || a.title.localeCompare(b.title, 'he');
  });
}

function actAlerts_() {
  var today = todayYmd_();
  return { today: today, items: alertItems_(today) };
}

/** תאונה, מקרה מסוכן, הערת מפקח או ציוד שנפסל: מייל מיד. קובץ Alerts.gs נפרד, ובלעדיו האפליקציה עובדת כרגיל. */
function urgentAlert_(entry, project) {
  if (typeof sendUrgentAlert_ !== 'function') return;
  try {
    sendUrgentAlert_(entry, project);
  } catch (e) {
    Logger.log('המייל המיידי לא נשלח: ' + e.message); // הרישום בפנקס כבר נשמר
  }
}
