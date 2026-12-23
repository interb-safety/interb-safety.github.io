/**
 * שטח בטוח — לוגיקה טהורה (בלי גישה לגוגל).
 * הקובץ הזה רץ גם ב-Apps Script וגם ב-Node (לטסטים).
 * תאריכים מיוצגים כמחרוזות 'YYYY-MM-DD'.
 */

var EXPIRY_PREFIX = 'תוקף ';

/** ספרות בלבד; 972… → 0…; 9 ספרות שמתחילות ב-5 → מוסיף 0 (מספר שאיבד את האפס בגיליון). */
function normalizePhone(v) {
  var s = String(v === null || v === undefined ? '' : v).replace(/\D/g, '');
  if (s.indexOf('972') === 0) s = '0' + s.slice(3);
  if (s.length === 9 && s.charAt(0) === '5') s = '0' + s;
  return s;
}

function pad2_(n) {
  return (n < 10 ? '0' : '') + n;
}

function ymdFromParts_(y, m, d) {
  if (m < 1 || m > 12 || d < 1 || d > 31) return '';
  var dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return '';
  return y + '-' + pad2_(m) + '-' + pad2_(d);
}

/** מחזיר 'YYYY-MM-DD' או '' אם אי אפשר להבין את הערך. */
function parseDateValue(v) {
  if (v === null || v === undefined || v === '') return '';
  if (Object.prototype.toString.call(v) === '[object Date]') {
    if (isNaN(v.getTime())) return '';
    return ymdFromParts_(v.getFullYear(), v.getMonth() + 1, v.getDate());
  }
  var s = String(v).trim();
  var m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T ].*)?$/);
  if (m) return ymdFromParts_(+m[1], +m[2], +m[3]);
  m = s.match(/^(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{2}|\d{4})$/);
  if (m) {
    var y = +m[3];
    if (m[3].length === 2) y += 2000;
    return ymdFromParts_(y, +m[2], +m[1]);
  }
  return '';
}

function ymdToUtc_(ymd) {
  var p = ymd.split('-');
  return Date.UTC(+p[0], +p[1] - 1, +p[2]);
}

function addDays(ymd, n) {
  var d = new Date(ymdToUtc_(ymd) + n * 86400000);
  return d.getUTCFullYear() + '-' + pad2_(d.getUTCMonth() + 1) + '-' + pad2_(d.getUTCDate());
}

function daysBetween(fromYmd, toYmd) {
  return Math.round((ymdToUtc_(toYmd) - ymdToUtc_(fromYmd)) / 86400000);
}

var MIN_WORKER_AGE = 18;

/** האם מי שנולד ב-birthYmd כבר בן 18 ביום todayYmd (כולל יום ההולדת עצמו). */
function isAdult(birthYmd, todayYmd) {
  if (!birthYmd) return false;
  return birthYmd <= (+todayYmd.slice(0, 4) - MIN_WORKER_AGE) + todayYmd.slice(4);
}

var MISSING_DOC = 'חסר'; // כתוב בעמודת תוקף כשאישור חובה לא קיים בכלל

/** אדום: תאריך שעבר, או "חסר". צהוב: פג בתוך warnDays (כולל היום). ירוק: כל השאר, כולל בלי תאריכים. */
function expiryColor(dates, todayYmd, warnDays) {
  var color = 'green';
  for (var i = 0; i < (dates || []).length; i++) {
    if (String(dates[i] === null || dates[i] === undefined ? '' : dates[i]).trim() === MISSING_DOC) return 'red';
    var d = parseDateValue(dates[i]);
    if (!d) continue;
    if (d < todayYmd) return 'red';
    if (daysBetween(todayYmd, d) <= warnDays) color = 'yellow';
  }
  return color;
}

/** ליקוי: סגור ירוק; פתוח ותאריך היעד עבר — אדום; אחרת צהוב. */
function issueColor(post, todayYmd) {
  if (post.status === 'closed') return 'green';
  var due = parseDateValue(post.due_date);
  if (due && due < todayYmd) return 'red';
  return 'yellow';
}

function countColors(colors) {
  var c = { red: 0, yellow: 0, green: 0 };
  for (var i = 0; i < colors.length; i++) c[colors[i]]++;
  return c;
}

/** floor(100 × לא-אדומים / סך הכול) על כל הקבוצות; 100 כשאין פריטים. */
function projectScore(countsList) {
  var total = 0;
  var ok = 0;
  for (var i = 0; i < countsList.length; i++) {
    var c = countsList[i];
    total += c.red + c.yellow + c.green;
    ok += c.yellow + c.green;
  }
  if (total === 0) return 100;
  return Math.floor((100 * ok) / total);
}

function scoreColor(score) {
  if (score >= 90) return 'green';
  if (score >= 60) return 'yellow';
  return 'red';
}

function expiryColumns(headers) {
  return headers.filter(function (h) {
    return String(h).indexOf(EXPIRY_PREFIX) === 0;
  });
}

// ---- token: base64url(JSON{u,e}) + '.' + hmac(payload) ----

var B64_ = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

function b64urlEncodeAscii_(s) {
  var out = '';
  for (var i = 0; i < s.length; i += 3) {
    var a = s.charCodeAt(i);
    var b = i + 1 < s.length ? s.charCodeAt(i + 1) : NaN;
    var c = i + 2 < s.length ? s.charCodeAt(i + 2) : NaN;
    out += B64_.charAt(a >> 2);
    out += B64_.charAt(((a & 3) << 4) | (isNaN(b) ? 0 : b >> 4));
    if (!isNaN(b)) out += B64_.charAt(((b & 15) << 2) | (isNaN(c) ? 0 : c >> 6));
    if (!isNaN(c)) out += B64_.charAt(c & 63);
  }
  return out;
}

function b64urlDecodeAscii_(s) {
  var out = '';
  var bits = 0;
  var acc = 0;
  for (var i = 0; i < s.length; i++) {
    var v = B64_.indexOf(s.charAt(i));
    if (v < 0) return null;
    acc = (acc << 6) | v;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      out += String.fromCharCode((acc >> bits) & 255);
    }
  }
  return out;
}

/** ver: גרסת התחברות של המשתמש — משתנה באיפוס קוד או השבתה, וכך טוקנים ישנים מפסיקים לעבוד. */
function makeToken(userId, expSec, hmacFn, ver) {
  var payload = b64urlEncodeAscii_(JSON.stringify({ u: String(userId), e: expSec, v: String(ver || '') }));
  return payload + '.' + hmacFn(payload);
}

/** מחזיר {u, v} (משתמש וגרסה), או null אם הטוקן פגום, מזויף או פג. */
function readToken(token, nowSec, hmacFn) {
  if (!token || typeof token !== 'string') return null;
  var parts = token.split('.');
  if (parts.length !== 2 || !parts[0] || !parts[1]) return null;
  var expected = hmacFn(parts[0]);
  if (expected.length !== parts[1].length) return null;
  var diff = 0;
  for (var i = 0; i < expected.length; i++) diff |= expected.charCodeAt(i) ^ parts[1].charCodeAt(i);
  if (diff !== 0) return null;
  var json = b64urlDecodeAscii_(parts[0]);
  if (!json) return null;
  try {
    var p = JSON.parse(json);
    if (!p || typeof p.u !== 'string' || typeof p.e !== 'number' || p.e <= nowSec) return null;
    return { u: p.u, v: typeof p.v === 'string' ? p.v : '' };
  } catch (e) {
    return null;
  }
}

/** טקסט שמתחיל ב- = + - @ יישמר בגיליון כטקסט ולא כנוסחה. */
function sheetSafe(v) {
  if (typeof v === 'string' && /^[=+\-@]/.test(v)) return "'" + v;
  return v;
}

/** הפעולה ההפוכה ל-sheetSafe: אם הגיליון השאיר את הגרש המגן (תא בפורמט טקסט) — מורידים אותו. */
function fromSheet(v) {
  if (typeof v === 'string' && v.charAt(0) === "'" && /^[=+\-@]/.test(v.charAt(1))) return v.slice(1);
  return v;
}

// ===================== יומן עבודה =====================

var LOG_OFFICIAL_ROLES = ['projectManager', 'foreman', 'safetyAssistant', 'additional'];
var LOG_LIST_MAX = 60;

function logText_(v, max) {
  if (v === null || v === undefined) return '';
  return String(v).replace(/[ \t]+/g, ' ').trim().slice(0, max || 200);
}

/** מספר אי-שלילי (עד שתי ספרות אחרי הנקודה), null כשריק, NaN כשלא תקין. */
function logNumber_(v) {
  if (v === null || v === undefined || String(v).trim() === '') return null;
  var n = Number(String(v).trim());
  return isFinite(n) && n >= 0 && n < 100000 ? Math.round(n * 100) / 100 : NaN;
}

/**
 * מנקה ומאמת יומן עבודה שהגיע מהמכשיר. מחזיר {value} או {error} (הודעה בעברית).
 * שורות ריקות לגמרי נזרקות; טקסטים מקוצרים; מספרים חייבים להיות אי-שליליים.
 */
function normalizeDailyLog(p) {
  p = p || {};
  var date = parseDateValue(p.date);
  if (!date) return { error: 'חסר תאריך ליומן' };
  var time = function (v) {
    var t = logText_(v, 5);
    return !t || /^([01]\d|2[0-3]):[0-5]\d$/.test(t) ? t : null;
  };
  var workStart = time(p.workStart);
  var workEnd = time(p.workEnd);
  if (workStart === null || workEnd === null) return { error: 'שעת עבודה לא תקינה' };

  var error = null;
  var list = function (arr, what, build) {
    if (arr === undefined || arr === null || arr === '') return [];
    if (!Array.isArray(arr)) {
      error = error || 'רשימת ' + what + ' לא תקינה';
      return [];
    }
    if (arr.length > LOG_LIST_MAX) error = error || 'יותר מדי שורות ב' + what;
    var out = [];
    arr.slice(0, LOG_LIST_MAX).forEach(function (raw) {
      var row = build(raw && typeof raw === 'object' ? raw : {});
      var filled = Object.keys(row).some(function (k) { return row[k] !== '' && row[k] !== null; });
      if (filled) out.push(row);
    });
    return out;
  };
  var number = function (v, what) {
    var n = logNumber_(v);
    if (n !== n) error = error || what + ' לא תקין';
    return n === n ? n : null;
  };

  var contractors = list(p.contractors, 'הקבלנים', function (c) {
    return {
      company: logText_(c.company, 120), trade: logText_(c.trade, 80),
      workers: number(c.workers, 'מספר העובדים'), description: logText_(c.description, 500), location: logText_(c.location, 120),
    };
  });
  var tools = list(p.tools, 'הכלים', function (t) {
    return { name: logText_(t.name, 80), company: logText_(t.company, 120), amount: number(t.amount, 'מספר הכלים'), description: logText_(t.description, 500) };
  });
  var pourings = list(p.pourings, 'היציקות', function (x) {
    return {
      element: logText_(x.element, 80), location: logText_(x.location, 120), concrete: logText_(x.concrete, 80),
      quantity: number(x.quantity, 'כמות הבטון'), pump: logText_(x.pump, 80), labTest: logText_(x.labTest, 80),
      constructorArrived: x.constructorArrived === true ? true : x.constructorArrived === false ? false : null,
      description: logText_(x.description, 500),
    };
  });
  var notes = list(p.notes, 'ההערות', function (n) {
    return { type: logText_(n.type, 60), text: logText_(n.text, 2000) };
  });
  var officials = {};
  var src = p.officials && typeof p.officials === 'object' ? p.officials : {};
  LOG_OFFICIAL_ROLES.forEach(function (role) {
    var names = Array.isArray(src[role]) ? src[role] : [];
    officials[role] = names.map(function (n) { return logText_(n, 80); }).filter(String).slice(0, 10);
  });
  if (error) return { error: error };

  var total = 0;
  contractors.forEach(function (c) { total += c.workers || 0; });
  return {
    value: {
      date: date, workStart: workStart, workEnd: workEnd,
      weather: logText_(p.weather, 60), weatherNote: logText_(p.weatherNote, 300),
      officials: officials, contractors: contractors, tools: tools, pourings: pourings, notes: notes,
      totalWorkers: Math.round(total * 100) / 100,
    },
  };
}

// ===================== התראות =====================

/** כל כמה זמן חוזרים על בדיקה בפנקס. חייב להתאים ל-every בקובץ web/js/register-def.js (יש על זה בדיקה). */
var REGISTER_EVERY = {
  equip6: { months: 6 }, equip14: { months: 14 }, equip26: { months: 26 }, rcdWeek: { days: 7 }, rcdQuarter: { months: 3 }, panelYear: { months: 12 },
  excavation: { days: 1 }, scaffold: { days: 7 }, hoistCheck: { days: 7 }, machineGuard: { days: 1 }, siteControl: { days: 30 },
};
var REGISTER_TITLES = {
  roles: 'מינוי', equip6: 'ציוד שנבדק כל 6 חודשים', equip14: 'מכונת הרמה', equip26: 'קולט אוויר', hoistTower: 'מגדל הרמה: בודק מוסמך',
  electricFirst: 'מתקן חשמל ארעי', rcdWeek: 'מפסק מגן: לחצן', rcdQuarter: 'מפסק מגן: מכשיר', panelYear: 'לוח חשמל', excavation: 'חפירה',
  scaffold: 'פיגום', hoistCheck: 'מגדל הרמה', liftDevice: 'התקן הרמה', machineGuard: 'גידור מכונה', siteControl: 'בקרת מנהל האתר', heights: 'הסמכה לעבודה בגובה',
};
var REGISTER_SAFETY_PLAN = 'תוכנית בטיחות מאושרת (תקנות 1א, 2)';

function addMonths(ymd, n) {
  var p = ymd.split('-').map(Number);
  var last = new Date(Date.UTC(p[0], p[1] + n, 0)).getUTCDate();
  return new Date(Date.UTC(p[0], p[1] - 1 + n, Math.min(p[2], last))).toISOString().slice(0, 10);
}
function dmy_(ymd) {
  return ymd.split('-').reverse().join('.');
}

/** שלב של תאריך תוקף: expired / week / soon, או '' כשהכול תקין. */
function expiryStage(ymd, today, warnDays) {
  if (!ymd) return '';
  if (ymd < today) return 'expired';
  var left = daysBetween(today, ymd);
  return left <= 7 ? 'week' : left <= warnDays ? 'soon' : '';
}

/** מצב של פריט בפנקס לפי הרישום האחרון שלו: { level, stage, text } או null. אותם כללים כמו entryState באפליקציה. */
function registerAlert(entry, today) {
  if (entry.endedOn || entry.voidedAt) return null;
  if (entry.section !== 'formwork' && entry.status === 3) return { level: 'red', stage: 'unfit', text: 'לא כשיר, אסור לשימוש' };
  if (entry.section !== 'formwork' && entry.status === 2) return { level: 'red', stage: 'repair', text: 'טעון תיקון' };
  var every = REGISTER_EVERY[entry.section];
  if (every) {
    if (every.days === 1) return entry.date < today ? { level: 'yellow', stage: 'daily', text: 'צריך לבדוק היום, לפני תחילת העבודה' } : null;
    var next = every.days ? addDays(entry.date, every.days) : addMonths(entry.date, every.months);
    var own = entry.data && entry.data.next;
    if (own && own < next) next = own;
    if (next < today) return { level: 'red', stage: 'expired', text: 'עבר מועד הבדיקה (' + dmy_(next) + ')' };
    if (next <= addDays(today, every.days ? 1 : 30)) return { level: 'yellow', stage: 'soon', text: 'צריך לבדוק עד ' + dmy_(next) };
    return null;
  }
  var exp = entry.data && entry.data.expires;
  if (!exp) return null;
  if (exp < today) return { level: 'red', stage: 'expired', text: 'פג תוקף ב־' + dmy_(exp) };
  return exp <= addDays(today, 30) ? { level: 'yellow', stage: 'soon', text: 'בתוקף עד ' + dmy_(exp) } : null;
}

/** רישומי חובה שעוד אין בפנקס של האתר. אותם כללים כמו missingItems באפליקציה. */
function registerMissing(latest) {
  var live = latest.filter(function (e) { return !e.endedOn; });
  var has = function (section, test) { return live.some(function (e) { return e.section === section && (!test || test(e)); }); };
  var role = function (r) { return { section: 'roles', text: 'חסר מינוי: ' + r, ok: has('roles', function (e) { return e.data.role === r; }) }; };
  var site = live.filter(function (e) { return e.section === 'identity'; })[0];
  var list = [{ section: 'identity', text: 'חסרים פרטי היזם, המבצע והאתר', ok: has('identity') }, role('מנהל עבודה')];
  if (site && Number(site.data.area) >= 15000) list.push(role('מנהל אתר'));
  return list.concat([
    role('בקר בטיחות'), role('ממונה על ארגז עזרה ראשונה'),
    { section: 'attach', text: 'חסרה תוכנית בטיחות מאושרת', ok: has('attach', function (e) { return e.data.docType === REGISTER_SAFETY_PLAN; }) },
    { section: 'siteControl', text: 'עוד לא נרשמה בקרה חודשית', ok: has('siteControl') },
  ]).filter(function (x) { return !x.ok; });
}

function cleanEmail(v) {
  var s = String(v === null || v === undefined ? '' : v).trim().toLowerCase();
  return s.length <= 120 && /^[a-z0-9._%+'-]+@[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(s) ? s : '';
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    normalizeDailyLog: normalizeDailyLog,
    REGISTER_EVERY: REGISTER_EVERY, expiryStage: expiryStage, registerAlert: registerAlert, registerMissing: registerMissing, cleanEmail: cleanEmail,
    normalizePhone: normalizePhone,
    parseDateValue: parseDateValue,
    addDays: addDays,
    daysBetween: daysBetween,
    expiryColor: expiryColor,
    issueColor: issueColor,
    countColors: countColors,
    projectScore: projectScore,
    scoreColor: scoreColor,
    expiryColumns: expiryColumns,
    makeToken: makeToken,
    readToken: readToken,
    sheetSafe: sheetSafe,
    fromSheet: fromSheet,
  };
}

// ===================== פנקס כללי =====================

/**
 * הסעיפים של הפנקס הכללי. השדות עצמם מוגדרים באפליקציה (web/js/register-def.js), והבדיקות מוודאות שהרשימות זהות.
 * sign: חובה חתימה. status: חובה קוד כשירות. file: חובה קובץ. subject: חובה שם (פיגום, אדם, ציוד).
 */
var REGISTER_RULES = {
  identity: { sign: true },
  subcontractors: { subject: true, sign: true },
  roles: { subject: true },
  equip6: { subject: true, status: true },
  equip14: { subject: true, status: true },
  equip26: { subject: true, status: true },
  hoistTower: { subject: true, status: true },
  electricFirst: { subject: true, status: true, sign: true },
  rcdWeek: { subject: true, status: true, sign: true },
  rcdQuarter: { subject: true, status: true, sign: true },
  panelYear: { subject: true, status: true, sign: true },
  excavation: { subject: true, status: true, sign: true },
  scaffold: { subject: true, status: true, sign: true },
  hoistCheck: { subject: true, status: true, sign: true },
  formwork: { subject: true, status: true, sign: true },
  liftDevice: { subject: true, status: true, sign: true },
  machineGuard: { subject: true, status: true, sign: true },
  scaffoldDefect: { subject: true, sign: true },
  siteControl: { sign: true },
  inspector: { subject: true },
  tester: { subject: true, sign: true },
  accident: { subject: true, sign: true },
  danger: { subject: true, sign: true },
  disease: { subject: true, sign: true },
  attach: { subject: true, file: true },
  training: { subject: true, sign: true },
  heights: { subject: true },
};
var REGISTER_SIGN_MAX_ = 30000;

/** חתימה: רשימת קווים, כל קו רשימת נקודות [x, y] ביחס לרוחב הלוח. מחזיר null אם אינה תקינה. */
function cleanStrokes_(v) {
  if (!Array.isArray(v) || !v.length || v.length > 200) return null;
  var out = [];
  for (var i = 0; i < v.length; i++) {
    if (!Array.isArray(v[i]) || !v[i].length) return null;
    var line = [];
    for (var k = 0; k < v[i].length; k++) {
      var p = v[i][k];
      if (!Array.isArray(p) || typeof p[0] !== 'number' || typeof p[1] !== 'number' || !(p[0] >= 0 && p[0] <= 1 && p[1] >= 0 && p[1] <= 1)) return null;
      line.push([Math.round(p[0] * 1000) / 1000, Math.round(p[1] * 1000) / 1000]);
    }
    out.push(line);
  }
  return out;
}

/** מנקה ומאמת רישום בפנקס הכללי. מחזיר {value} או {error} (הודעה בעברית). */
function normalizeRegisterEntry(p, today) {
  var section = String(p.section || '');
  if (!Object.prototype.hasOwnProperty.call(REGISTER_RULES, section)) return { error: 'סעיף לא מוכר בפנקס' };
  var rule = REGISTER_RULES[section];
  var date = parseDateValue(p.date);
  if (!date) return { error: 'חסר תאריך' };
  if (date > today) return { error: 'אי אפשר לרשום בפנקס תאריך עתידי' };
  var subject = logText_(p.subject, 160).replace(/\s+/g, ' ');
  if (rule.subject && !subject) return { error: 'חסר שם או תיאור' };
  var status = p.status ? parseInt(p.status, 10) : 0;
  if (rule.status && [1, 2, 3].indexOf(status) < 0) return { error: 'צריך לסמן את תוצאת הבדיקה' };
  var signer = logText_(p.signer, 120);
  var strokes = null;
  if (p.strokes && p.strokes.length) {
    strokes = cleanStrokes_(p.strokes);
    if (!strokes) return { error: 'החתימה לא תקינה' };
    if (JSON.stringify(strokes).length > REGISTER_SIGN_MAX_) return { error: 'החתימה ארוכה מדי. נקו וחתמו שוב.' };
  }
  if (rule.sign && !strokes) return { error: 'חסרה חתימה' };
  if (strokes && !signer) return { error: 'חסר שם החותם' };
  var data = {};
  var src = p.data && typeof p.data === 'object' ? p.data : {};
  Object.keys(src).slice(0, 40).forEach(function (k) {
    if (!/^[a-zA-Z]{1,30}$/.test(k)) return;
    var v = src[k];
    if (Array.isArray(v)) {
      v = v.slice(0, 20).map(function (x) { return logText_(x, 120); }).filter(String);
      if (v.length) data[k] = v;
    } else {
      v = logText_(v, 2000);
      if (v) data[k] = v;
    }
  });
  if (JSON.stringify(data).length > 20000) return { error: 'הרישום ארוך מדי. קצרו את התיאורים.' };
  return { value: { section: section, date: date, subject: subject, status: rule.status ? status : 0, signer: signer, strokes: strokes, data: data, needsFile: !!rule.file } };
}
