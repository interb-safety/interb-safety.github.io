const assert = require('node:assert/strict');
const { loadServer } = require('../dev/load-server');

const ADMIN = { name: 'מנהל ראשי', phone: '050-000-0000', pin: '1234' };

function boot(opts = {}) {
  const s = loadServer(opts);
  s.ctx.SETUP_ADMIN = { ...ADMIN };
  s.ctx.setup();
  const r = s.call('login', { phone: ADMIN.phone, pin: ADMIN.pin });
  assert.equal(r.ok, true, JSON.stringify(r));
  s.adminToken = r.data.token;
  const edited = new Set();
  s.sheet = (name) => {
    edited.add(name);
    return s.gas.state.spreadsheet.getSheetByName(name);
  };
  const call = s.call;
  s.call = (...args) => { // עריכה ידנית בגיליון מפעילה בגוגל את onEdit
    edited.forEach((name) => s.ctx.onEdit({ range: { getSheet: () => ({ getName: () => name }) } }));
    edited.clear();
    return call(...args);
  };
  s.rows = (name) => s.gas.state.spreadsheet.getSheetByName(name).getDataRange().getValues();
  return s;
}

function ok(r) {
  assert.equal(r.ok, true, JSON.stringify(r));
  return r.data;
}

function todayYmd() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem' }).format(new Date());
}

const JPEG_B64 = Buffer.from('fake-jpeg-bytes').toString('base64');

function photo(s, projectId) {
  return ok(s.call('uploadPhoto', { projectId, base64: JPEG_B64, mime: 'image/jpeg' }, s.adminToken)).fileId;
}

module.exports = { boot, ok, ADMIN, todayYmd, JPEG_B64, photo };
