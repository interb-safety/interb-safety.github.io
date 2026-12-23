/**
 * Fakes בזיכרון לשירותי Google Apps Script — לטסטים ולשרת הפיתוח המקומי.
 * מחקים את ההתנהגויות שחשובות לנו: המרת תאריכים/מספרים בגיליון, נוסחאות,
 * עיצוב טקסט ('@'), פורמט Byte[] חתום, ומגבלת 100KB ל-Cache.
 */
const crypto = require('node:crypto');
const zlib = require('node:zlib');

function toSigned(buf) {
  return Array.from(buf, (b) => (b > 127 ? b - 256 : b));
}
function toBuffer(data) {
  if (Buffer.isBuffer(data)) return data;
  if (Array.isArray(data)) return Buffer.from(data.map((b) => b & 255));
  return Buffer.from(String(data), 'utf8');
}

const TZ_FORMATS = {}; // יצירת DateTimeFormat איטית מאוד, אז שומרים אחד לכל אזור
function tzParts(ms, tz) {
  const dtf = (TZ_FORMATS[tz] = TZ_FORMATS[tz] || new Intl.DateTimeFormat('en-US', {
    timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit',
  }));
  return Object.fromEntries(dtf.formatToParts(new Date(ms)).map((p) => [p.type, p.value]));
}
function tzOffsetMs(utcMs, tz) {
  const p = tzParts(utcMs, tz);
  return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second) - utcMs;
}
function midnightIn(y, m, d, tz) {
  const guess = Date.UTC(y, m - 1, d);
  return new Date(guess - tzOffsetMs(guess, tz));
}
function formatDate(date, tz, fmt) {
  const p = tzParts(date.getTime(), tz);
  return fmt
    .replace(/'T'/g, 'T')
    .replace('yyyy', p.year).replace('MM', p.month).replace('dd', p.day)
    .replace('HH', p.hour).replace('mm', p.minute).replace('ss', p.second);
}

function colIndex(letters) {
  let n = 0;
  for (const ch of letters.toUpperCase()) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n;
}

function createGas(opts = {}) {
  const state = {
    spreadsheet: null,
    folders: new Map(),
    files: new Map(),
    props: {},
    cache: new Map(),
    clock: opts.clock || (() => Date.now()),
    // 'strip-apostrophe': Sheets מוריד גרש מוביל ומפרש '=' כנוסחה גם בתא טקסט.
    // 'keep-apostrophe': בתא בפורמט טקסט ('@') הגרש נשאר תו רגיל ו-'=' נשאר טקסט.
    sheetsMode: opts.sheetsMode || 'strip-apostrophe',
    lockWaits: 0,
    mails: [],
    mailQuota: 100,
    triggers: [],
    rangeWrites: 0,
    flushes: 0,
    sheetOpens: 0,
  };
  let seq = 0;
  const newId = (prefix) => prefix + (++seq).toString(36) + crypto.randomBytes(6).toString('hex');

  class FakeRange {
    constructor(sheet, row, col, numRows, numCols) {
      Object.assign(this, { sheet, row, col, numRows, numCols });
    }
    getValues() {
      const out = [];
      for (let r = 0; r < this.numRows; r++) {
        const line = [];
        for (let c = 0; c < this.numCols; c++) line.push(this.sheet._read(this.row + r, this.col + c));
        out.push(line);
      }
      return out;
    }
    getValue() { return this.sheet._read(this.row, this.col); }
    setValues(values) {
      state.rangeWrites++;
      if (values.length !== this.numRows || values.some((l) => l.length !== this.numCols)) {
        throw new Error('The number of rows or columns in the data does not match the range.');
      }
      values.forEach((line, r) => line.forEach((v, c) => this.sheet._write(this.row + r, this.col + c, v)));
      return this;
    }
    setValue(v) { state.rangeWrites++; this.sheet._write(this.row, this.col, v); return this; }
    setNumberFormat(fmt) {
      for (let c = this.col; c < this.col + this.numCols; c++) {
        if (fmt === '@') this.sheet._textCols.add(c); else this.sheet._textCols.delete(c);
      }
      return this;
    }
    setFontWeight() { return this; }
    setBackground() { return this; }
  }

  class FakeSheet {
    constructor(ss, name) {
      this._ss = ss;
      this._name = name;
      this._rows = [];
      this._textCols = new Set();
    }
    getName() { return this._name; }
    _read(r, c) {
      const v = (this._rows[r - 1] || [])[c - 1];
      if (v === undefined || v === null) return '';
      if (v && typeof v === 'object' && v.formula) return '#ERROR!';
      if (v instanceof Date) return new Date(v.getTime());
      return v;
    }
    _write(r, c, v) {
      while (this._rows.length < r) this._rows.push([]);
      const line = this._rows[r - 1];
      line[c - 1] = this._convert(c, v);
    }
    _convert(c, v) {
      if (v === null || v === undefined) return '';
      if (typeof v !== 'string') return v;
      if (state.sheetsMode === 'keep-apostrophe' && this._textCols.has(c)) return v;
      if (v.startsWith("'")) return v.slice(1);
      if (v.startsWith('=')) return { formula: v };
      if (this._textCols.has(c)) return v;
      if (/^-?\d+(\.\d+)?$/.test(v)) return Number(v);
      let m = v.match(/^(\d{4})-(\d{2})-(\d{2})$/);
      if (m) return midnightIn(+m[1], +m[2], +m[3], this._ss._tz);
      m = v.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
      if (m) return midnightIn(+m[3], +m[2], +m[1], this._ss._tz);
      return v;
    }
    getLastRow() {
      for (let i = this._rows.length; i > 0; i--) {
        if ((this._rows[i - 1] || []).some((v) => v !== '' && v !== undefined && v !== null)) return i;
      }
      return 0;
    }
    getLastColumn() {
      let max = 0;
      this._rows.forEach((l) => l.forEach((v, i) => { if (v !== '' && v !== undefined && v !== null) max = Math.max(max, i + 1); }));
      return max;
    }
    getMaxRows() { return Math.max(1000, this._rows.length); }
    getDataRange() {
      const lr = this.getLastRow();
      const lc = this.getLastColumn();
      return new FakeRange(this, 1, 1, Math.max(lr, 1), Math.max(lc, 1));
    }
    getRange(a, b, c, d) {
      if (typeof a === 'string') {
        const m = a.match(/^([A-Z]+):([A-Z]+)$/i);
        if (!m) throw new Error('Unsupported A1 notation in fake: ' + a);
        const c1 = colIndex(m[1]);
        const c2 = colIndex(m[2]);
        return new FakeRange(this, 1, c1, this.getMaxRows(), c2 - c1 + 1);
      }
      return new FakeRange(this, a, b, c || 1, d || 1);
    }
    appendRow(values) {
      state.rangeWrites++;
      const r = this.getLastRow() + 1;
      values.forEach((v, i) => this._write(r, i + 1, v));
      return this;
    }
    deleteRow(r) { this._rows.splice(r - 1, 1); return this; }
    setFrozenRows() { return this; }
    setRightToLeft() { return this; }
    autoResizeColumns() { return this; }
  }

  class FakeSpreadsheet {
    constructor() {
      this._id = newId('ss');
      this._sheets = [new FakeSheet(this, 'Sheet1')];
      this._tz = 'America/New_York';
    }
    getId() { return this._id; }
    getUrl() { return 'https://docs.google.com/spreadsheets/d/' + this._id; }
    getSheetByName(n) { return this._sheets.find((s) => s.getName() === n) || null; }
    getSheets() { return this._sheets.slice(); }
    insertSheet(n) {
      if (this.getSheetByName(n)) throw new Error('A sheet with the name "' + n + '" already exists.');
      const s = new FakeSheet(this, n);
      this._sheets.push(s);
      return s;
    }
    deleteSheet(s) { this._sheets = this._sheets.filter((x) => x !== s); }
    getSpreadsheetTimeZone() { return this._tz; }
    setSpreadsheetTimeZone(tz) { this._tz = tz; }
    setSpreadsheetLocale(l) { this._locale = l; }
    getSpreadsheetLocale() { return this._locale || 'en_US'; }
  }
  state.spreadsheet = new FakeSpreadsheet();

  class FakeBlob {
    constructor(bytes, type, name) { Object.assign(this, { _bytes: toBuffer(bytes), _type: type || 'application/octet-stream', _name: name || 'blob' }); }
    getBytes() { return toSigned(this._bytes); }
    getContentType() { return this._type; }
    getName() { return this._name; }
    setName(n) { this._name = n; return this; }
    getDataAsString() { return this._bytes.toString('utf8'); }
  }

  class FakeFile {
    constructor(blob, parentId) {
      this._id = newId('f');
      this._blob = blob;
      this._parentId = parentId;
      this._sharing = 'PRIVATE';
      this._trashed = false;
    }
    getId() { return this._id; }
    getName() { return this._blob.getName(); }
    getMimeType() { return this._blob.getContentType(); }
    getBlob() { return this._blob; }
    getUrl() { return 'https://drive.google.com/file/d/' + this._id + '/view'; }
    setSharing(access) { this._sharing = access; return this; }
    setDescription(d) { this._description = d; return this; }
    setTrashed(t) { this._trashed = !!t; return this; }
    moveTo(folder) { this._parentId = folder.getId(); return this; }
  }

  /** איטרטור בסגנון Apps Script (hasNext/next). */
  const iter = (items) => { let i = 0; return { hasNext: () => i < items.length, next: () => items[i++] }; };

  class FakeFolder {
    constructor(name, parentId) {
      this._id = newId('d');
      this._name = name;
      this._parentId = parentId || null;
      state.folders.set(this._id, this);
    }
    getId() { return this._id; }
    getName() { return this._name; }
    getUrl() { return 'https://drive.google.com/drive/folders/' + this._id; }
    createFolder(name) { return new FakeFolder(name, this._id); }
    getFolders() { return iter([...state.folders.values()].filter((d) => d._parentId === this._id)); }
    getFiles() { return iter([...state.files.values()].filter((x) => x._parentId === this._id && !x._trashed)); }
    createFile(blob) {
      const f = new FakeFile(blob, this._id);
      state.files.set(f.getId(), f);
      return f;
    }
  }

  const globals = {
    SpreadsheetApp: {
      flush: () => { state.flushes++; },
      getActiveSpreadsheet: () => state.spreadsheet,
      getActive: () => state.spreadsheet,
      openById: (id) => {
        if (id !== state.spreadsheet.getId()) throw new Error('Spreadsheet not found: ' + id);
        state.sheetOpens++;
        return state.spreadsheet;
      },
    },
    DriveApp: {
      Access: { ANYONE_WITH_LINK: 'ANYONE_WITH_LINK', PRIVATE: 'PRIVATE' },
      Permission: { VIEW: 'VIEW', EDIT: 'EDIT' },
      createFolder: (name) => new FakeFolder(name, null),
      getFoldersByName: (name) => iter([...state.folders.values()].filter((d) => d._name === name)),
      getFolderById: (id) => {
        const f = state.folders.get(id);
        if (!f) throw new Error('No item with the given ID could be found: ' + id);
        return f;
      },
      getFileById: (id) => {
        const f = state.files.get(id);
        if (!f) throw new Error('No item with the given ID could be found: ' + id);
        return f;
      },
    },
    Utilities: {
      getUuid: () => crypto.randomUUID(),
      computeHmacSha256Signature: (value, key) =>
        toSigned(crypto.createHmac('sha256', toBuffer(key)).update(toBuffer(value)).digest()),
      base64Encode: (data) => toBuffer(data).toString('base64'),
      base64EncodeWebSafe: (data) => toBuffer(data).toString('base64').replace(/\+/g, '-').replace(/\//g, '_'),
      base64Decode: (s) => {
        if (/[^A-Za-z0-9+/=\s]/.test(s)) throw new Error('Could not decode string.');
        return toSigned(Buffer.from(s, 'base64'));
      },
      newBlob: (data, type, name) => new FakeBlob(data, type, name),
      formatDate: (date, tz, fmt) => formatDate(date, tz, fmt),
      gzip: (blob) => new FakeBlob(zlib.gzipSync(blob._bytes), 'application/x-gzip', 'archive.gz'),
      ungzip: (blob) => new FakeBlob(zlib.gunzipSync(blob._bytes), 'application/octet-stream', 'archive'),
      sleep: () => {},
    },
    ContentService: {
      MimeType: { JSON: 'JSON', TEXT: 'TEXT' },
      createTextOutput: (s) => {
        const out = { _s: String(s), getContent: () => out._s, setMimeType: () => out };
        return out;
      },
    },
    LockService: {
      getScriptLock: () => ({ waitLock: () => { state.lockWaits++; }, tryLock: () => true, releaseLock: () => {}, hasLock: () => true }),
    },
    CacheService: {
      getScriptCache: () => ({
        get: (k) => {
          const e = state.cache.get(k);
          if (!e || e.exp <= state.clock()) return null;
          return e.v;
        },
        put: (k, v, sec) => {
          if (String(v).length > 100 * 1024) throw new Error('Argument too large: value');
          state.cache.set(k, { v: String(v), exp: state.clock() + (sec || 600) * 1000 });
        },
        remove: (k) => state.cache.delete(k),
        getAll(keys) { return Object.fromEntries(keys.map((k) => [k, this.get(k)]).filter(([, v]) => v !== null)); },
        putAll(values, sec) { for (const [k, v] of Object.entries(values)) this.put(k, v, sec); },
      }),
    },
    PropertiesService: {
      getScriptProperties: () => ({
        getProperty: (k) => (k in state.props ? state.props[k] : null),
        setProperty: (k, v) => { state.props[k] = String(v); },
        deleteProperty: (k) => { delete state.props[k]; },
        getProperties: () => ({ ...state.props }),
      }),
    },
    Session: { getScriptTimeZone: () => 'Asia/Jerusalem', getEffectiveUser: () => ({ getEmail: () => 'owner@example.com' }) },
    MailApp: {
      getRemainingDailyQuota: () => state.mailQuota,
      sendEmail: (m) => { state.mails.push(m); },
    },
    ScriptApp: {
      getProjectTriggers: () => state.triggers.slice(),
      deleteTrigger: (t) => { state.triggers = state.triggers.filter((x) => x !== t); },
      newTrigger: (fn) => {
        const b = { timeBased: () => b, everyDays: () => b, atHour: () => b, inTimezone: () => b, create: () => { const t = { getHandlerFunction: () => fn }; state.triggers.push(t); return t; } };
        return b;
      },
    },
    Logger: { log: () => {} },
    MimeType: { JPEG: 'image/jpeg', PNG: 'image/png', PDF: 'application/pdf' },
  };

  return { globals, state };
}

module.exports = { createGas, midnightIn };
