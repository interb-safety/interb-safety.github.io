import { CONFIG } from '../config.js';

export class ApiError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

const TOKEN_KEY = 'sib.token';
const SESSION_KEY = 'sib.session';

function store(key, value) {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch {
    /* מצב פרטי / אחסון חסום — ממשיכים בלי לשמור */
  }
}
function load(key) {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

let memoryToken = null;
export function getToken() {
  return memoryToken || load(TOKEN_KEY);
}
export function setToken(t) {
  memoryToken = t;
  store(TOKEN_KEY, t);
}
export function clearToken() {
  memoryToken = null;
  store(TOKEN_KEY, null);
  store(SESSION_KEY, null);
  forget();
}
export function saveCachedSession(s) {
  store(SESSION_KEY, JSON.stringify(s));
}
export function loadCachedSession() {
  try {
    return JSON.parse(load(SESSION_KEY) || 'null');
  } catch {
    return null;
  }
}

export function isConfigured() {
  return /^https?:\/\//.test(CONFIG.apiUrl) || CONFIG.apiUrl.startsWith('/');
}

let authLost = () => {};
export function onAuthLost(fn) {
  authLost = fn;
}

const FILE_ACTIONS = ['uploadPhoto', 'addReport', 'getPhotoData', 'saveProject', 'attachLogFile', 'addWorkerDoc', 'getWorkerDoc', 'signInduction', 'addRegisterEntry', 'addRegisterFile', 'getRegisterFile', 'exportRegister'];

// ---- עותק של תשובות קודמות, כדי להציג מסך מיד (ראו live.js) ----
// פרטי עובדים (ת"ז, טלפונים) נשמרים רק בזיכרון ונמחקים כשסוגרים את האפליקציה. השאר נשמר במכשיר עד יציאה.
const CACHE_PREFIX = 'sib.c.';
const READS = new Set(['dashboard', 'getProject', 'listPosts', 'getPost', 'listLogs', 'getLog', 'listRecords', 'listReports', 'registerHome', 'listRegister', 'alerts']);
const onDevice = (action, p) => (['dashboard', 'getProject', 'listReports'].includes(action)
  || (['listPosts', 'listLogs'].includes(action) && !p.offset) || (action === 'listRecords' && p.kind === 'equipment'));
const POSTS = ['listPosts', 'getPost', 'getLog', 'dashboard'];
const LOGS = ['listLogs', 'getLog', 'dashboard'];
const REGISTER = ['registerHome', 'listRegister'];
const RECORDS = ['listRecords', 'dashboard'];
/** אילו עותקים מתבטלים אחרי כל פעולת שמירה. */
const WRITES = {
  createPost: POSTS, addComment: POSTS, closePost: POSTS, reopenPost: POSTS,
  saveRecord: RECORDS, deleteRecord: RECORDS, addWorkerDoc: RECORDS, removeWorkerDoc: RECORDS, setWorkerDocLabel: RECORDS, signInduction: RECORDS,
  addReport: ['listReports', 'dashboard'],
  saveLog: LOGS, signLog: LOGS, approveLog: LOGS, reopenLog: LOGS, attachLogFile: LOGS, deleteLog: LOGS,
  addRegisterEntry: REGISTER, addRegisterFile: REGISTER, endRegisterEntry: REGISTER, voidRegisterEntry: REGISTER,
  saveProject: ['getProject', 'dashboard'], saveUser: [...READS], sendCode: [],
};
const answers = new Map(); // מפתח → { json, at }
let writes = 0;
export const writeCount = () => writes;
const cacheKey = (action, payload) => `${action}:${JSON.stringify(payload)}`;

function deviceKeys() {
  try {
    return Object.keys(localStorage).filter((k) => k.startsWith(CACHE_PREFIX));
  } catch {
    return [];
  }
}
/** מוחק עותקים של הפעולות האלה (או את כולם). */
function forget(actions = null) {
  // הסיכום נשאר להצגה מיידית, אבל מסומן ישן כדי שייבדק מול השרת
  const dash = actions && actions.includes('dashboard') && answers.get(cacheKey('dashboard', {}));
  if (dash) dash.at = 0;
  const hit = (key) => !actions || key.startsWith('alerts:') || // כל שמירה יכולה לסגור התראה
     (actions.includes(key.slice(0, key.indexOf(':'))) && !key.startsWith('dashboard:'));
  [...answers.keys()].filter(hit).forEach((k) => answers.delete(k));
  deviceKeys().filter((k) => hit(k.slice(CACHE_PREFIX.length))).forEach((k) => store(k, null));
}
function remember(action, payload, data) {
  const key = cacheKey(action, payload);
  const json = JSON.stringify(data);
  answers.set(key, { json, at: Date.now() });
  if (!onDevice(action, payload)) return;
  try {
    localStorage.setItem(CACHE_PREFIX + key, json);
  } catch {
    deviceKeys().forEach((k) => store(k, null)); // האחסון מלא: מתחילים מחדש
  }
}
/** העותק השמור, או null. */
export function peek(action, payload = {}) {
  const key = cacheKey(action, payload);
  const hit = answers.get(key);
  const json = hit ? hit.json : load(CACHE_PREFIX + key);
  if (!json) return null;
  try {
    return { data: JSON.parse(json), json, at: hit ? hit.at : 0 };
  } catch {
    return null;
  }
}
/** עותק חלקי שהורכב מנתונים שכבר על המסך; תמיד ייבדק מול השרת. */
export function seed(action, payload, data) {
  const key = cacheKey(action, payload);
  if (!answers.has(key)) answers.set(key, { json: JSON.stringify(data), at: 0 });
}

/** קריאה לשרת, ששומרת עותק של קריאות ומבטלת עותקים אחרי שמירה. */
export async function api(action, payload = {}) {
  if (WRITES[action]) {
    writes++;
    try {
      return await request(action, payload);
    } finally { // גם בכישלון: אולי השרת שמר והתשובה אבדה בדרך
      writes++;
      forget(WRITES[action]);
    }
  }
  const before = writes;
  const token = getToken();
  const data = await request(action, payload);
  if (READS.has(action) && before === writes && token === getToken()) remember(action, payload, data);
  return data;
}

/** זורק ApiError עם code: NETWORK / AUTH / BAD_REQUEST / FORBIDDEN / NOT_FOUND / LOCKED / ERROR / CONFIG */
async function request(action, payload) {
  if (!isConfigured()) throw new ApiError('CONFIG', 'האפליקציה עוד לא חוברה לשרת. צריך להדביק את כתובת השרת בקובץ config.js.');
  // בקליטה חלשה fetch יכול להיתקע בלי להיכשל — לכן מגבלת זמן
  const ms = FILE_ACTIONS.includes(action) ? CONFIG.uploadTimeoutMs || 120000 : CONFIG.timeoutMs || 45000;
  const ctrl = typeof AbortController === 'function' ? new AbortController() : null;
  const timer = ctrl ? setTimeout(() => ctrl.abort(), ms) : null;
  let data;
  try {
    let res;
    try {
      res = await fetch(CONFIG.apiUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify({ action, payload, token: getToken() }),
        redirect: 'follow',
        signal: ctrl ? ctrl.signal : undefined,
      });
    } catch {
      throw new ApiError('NETWORK', ctrl && ctrl.signal.aborted ? 'השרת לא ענה בזמן. בדקו קליטה ונסו שוב.' : 'אין חיבור לשרת. בדקו קליטה ונסו שוב.');
    }
    try {
      data = await res.json();
    } catch {
      throw new ApiError('NETWORK', 'השרת לא ענה כמו שצריך. נסו שוב בעוד רגע.');
    }
  } finally {
    clearTimeout(timer);
  }
  if (!data.ok) {
    if (data.code === 'AUTH' && action !== 'login') {
      clearToken();
      authLost();
    }
    throw new ApiError(data.code || 'ERROR', data.error || 'שגיאה לא ידועה');
  }
  return data.data;
}

export const photoUrl = (id, w) => CONFIG.photoUrl(id, w);
export const photoFallbackUrl = (id, w) => (CONFIG.photoFallbackUrl ? CONFIG.photoFallbackUrl(id, w) : null);
export const fileUrl = (id) => CONFIG.fileUrl(id);
