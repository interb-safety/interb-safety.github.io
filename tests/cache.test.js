// העותק המוכן של הטבלאות: מהיר בקריאה, ואף פעם לא מציג נתון ישן אחרי כתיבה.
const test = require('node:test');
const assert = require('node:assert/strict');
const { boot, ok } = require('./helpers');

const add = (s, pid, name) => ok(s.call('saveRecord', { kind: 'workers', projectId: pid, values: { name, birth_date: '1990-01-01' }, expiries: {} }, s.adminToken));
const names = (s, pid) => ok(s.call('listRecords', { kind: 'workers', projectId: pid }, s.adminToken)).records.map((r) => r.values.name);
function withProject() {
  const s = boot();
  s.pid = ok(s.call('saveProject', { name: 'פ', address: '', active: true }, s.adminToken)).id;
  return s;
}

test('a repeated read does not open the spreadsheet at all', () => {
  const s = withProject();
  add(s, s.pid, 'א');
  const first = ok(s.call('listRecords', { kind: 'workers', projectId: s.pid }, s.adminToken));
  ok(s.call('dashboard', {}, s.adminToken));
  ok(s.call('bootstrap', {}, s.adminToken));
  ok(s.call('listLogs', { projectId: s.pid }, s.adminToken));
  const before = s.gas.state.sheetOpens;
  const again = ok(s.call('listRecords', { kind: 'workers', projectId: s.pid }, s.adminToken));
  ok(s.call('dashboard', {}, s.adminToken));
  ok(s.call('bootstrap', {}, s.adminToken));
  ok(s.call('listLogs', { projectId: s.pid }, s.adminToken));
  assert.deepEqual(again, first);
  assert.equal(s.gas.state.sheetOpens, before);
});

test('every write is visible on the very next read', () => {
  const s = withProject();
  assert.deepEqual(names(s, s.pid), []);
  const a = add(s, s.pid, 'א');
  assert.deepEqual(names(s, s.pid), ['א']);
  const b = add(s, s.pid, 'ב');
  assert.deepEqual(names(s, s.pid), ['א', 'ב']);
  ok(s.call('deleteRecord', { kind: 'workers', id: a.id }, s.adminToken));
  assert.deepEqual(names(s, s.pid), ['ב']);
  ok(s.call('saveRecord', { kind: 'workers', projectId: s.pid, id: b.id, values: { name: 'ג' }, expiries: {} }, s.adminToken));
  assert.deepEqual(names(s, s.pid), ['ג']);
  assert.equal(ok(s.call('dashboard', {}, s.adminToken)).projects[0].workers.green, 1);
});

test('a write uses real row numbers even if the cached copy is out of date', () => {
  const s = withProject();
  add(s, s.pid, 'א');
  const b = add(s, s.pid, 'ב');
  names(s, s.pid); // עותק מוכן
  s.gas.state.spreadsheet.getSheetByName('Workers').deleteRow(2); // מחיקת שורה בגיליון, בלי onEdit
  ok(s.call('saveRecord', { kind: 'workers', projectId: s.pid, id: b.id, values: { name: 'ב2' }, expiries: {} }, s.adminToken));
  assert.deepEqual(names(s, s.pid), ['ב2']);
  assert.equal(s.rows('Workers').length, 2);
});

test('a manual edit shows at once, and anything else expires within 10 minutes', () => {
  let now = Date.now();
  const s = withProject();
  add(s, s.pid, 'א');
  names(s, s.pid);
  s.sheet('Workers').getRange(2, 3).setValue('ידני');
  assert.deepEqual(names(s, s.pid), ['ידני']);
  s.gas.state.spreadsheet.getSheetByName('Workers').deleteRow(2);
  assert.deepEqual(names(s, s.pid), ['ידני']);
  s.gas.state.clock = () => now + 601000;
  assert.deepEqual(names(s, s.pid), []);
});

test('a copy that a slow reader stores after a write is never served', () => {
  const s = withProject();
  add(s, s.pid, 'א');
  const { ctx } = s;
  const real = ctx.storeCachedTable_;
  ctx.storeCachedTable_ = (name, version, t) => { // באמצע הקריאה מישהו אחר שומר
    ctx.storeCachedTable_ = real;
    ctx.bumpTables_(['Workers']);
    real(name, version, name === 'Workers' ? { headers: t.headers, rows: [] } : t);
  };
  ok(s.call('listRecords', { kind: 'workers', projectId: s.pid }, s.adminToken));
  assert.deepEqual(names(s, s.pid), ['א']);
});

test('a big table is split into chunks and comes back whole', () => {
  const s = withProject();
  const { ctx } = s;
  const rows = Array.from({ length: 1500 }, (_, i) => ({ _row: i + 2, id: 'x' + i, notes: require('node:crypto').randomBytes(200).toString('hex') + ' עברית' }));
  ctx.MEMO_ = {};
  const v = ctx.tableVersion_('DailyLogs');
  ctx.storeCachedTable_('DailyLogs', v, { headers: ['id', 'notes'], rows });
  assert.ok(s.gas.state.cache.has('t:DailyLogs:' + v + ':1'));
  assert.equal(JSON.stringify(ctx.readCachedTable_('DailyLogs').rows), JSON.stringify(rows));
  s.gas.state.cache.delete('t:DailyLogs:' + v + ':1');
  assert.equal(ctx.readCachedTable_('DailyLogs'), null, 'חסר חלק: קוראים מהגיליון');
});

test('a deactivated user is locked out right away', () => {
  const s = withProject();
  const u = ok(s.call('saveUser', { name: 'ב', phone: '0521112222', role: 'member', active: true, pin: '5678' }, s.adminToken));
  const token = ok(s.call('login', { phone: '0521112222', pin: '5678' })).token;
  ok(s.call('bootstrap', {}, token));
  ok(s.call('saveUser', { id: u.id, name: 'ב', phone: '0521112222', role: 'member', active: false }, s.adminToken));
  assert.equal(s.call('bootstrap', {}, token).code, 'AUTH');
});
