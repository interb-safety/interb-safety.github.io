/** הפנקס הכללי: השרת, הכללים, המועדים וההגדרה של הסעיפים. */
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { boot, ok, todayYmd, JPEG_B64 } = require('./helpers');
const L = require('../dev/load-server').loadServer().ctx;

const web = (f) => import(pathToFileURL(path.join(__dirname, '../web/js', f)).href);
const STROKES = [[[0.1, 0.1], [0.5, 0.3], [0.9, 0.1]]];
const today = todayYmd();

function setup() {
  const s = boot();
  s.project = ok(s.call('saveProject', { name: 'אתר', address: '', active: true }, s.adminToken));
  ok(s.call('saveUser', { name: 'דני', phone: '0501111111', pin: '4321', role: 'member', active: true }, s.adminToken));
  s.userToken = ok(s.call('login', { phone: '0501111111', pin: '4321' })).token;
  s.add = (extra = {}, token = s.userToken) => s.call('addRegisterEntry', {
    projectId: s.project.id, section: 'scaffold', date: today, subject: 'פיגום 1', status: 1, signer: 'דני', strokes: STROKES,
    data: { trigger: 'אחת ל־7 ימים', kind: 'זקפים' }, ...extra }, token);
  s.home = () => ok(s.call('registerHome', { projectId: s.project.id }, s.userToken));
  return s;
}

test('works on a live sheet that has no register tabs yet', () => {
  const s = setup();
  const ss = s.gas.state.spreadsheet;
  ['Register', 'RegisterSigns'].forEach((n) => { const sh = ss.getSheetByName(n); if (sh) ss.deleteSheet ? ss.deleteSheet(sh) : ss._sheets && ss._sheets.delete && ss._sheets.delete(n); });
  assert.deepEqual(s.home(), { counts: {}, latest: [] });
  assert.equal(ok(s.add()).serial, 1);
  assert.equal(s.home().counts.scaffold, 1);
});

test('an entry keeps the server time, the author, a serial and the signature', () => {
  const s = setup();
  const a = ok(s.add());
  const b = ok(s.add({ subject: 'פיגום 2' }));
  assert.deepEqual([a.serial, b.serial, a.authorName, a.signed], [1, 2, 'דני', true]);
  assert.ok(Math.abs(Date.parse(a.createdAt) - Date.now()) < 60000);
  assert.deepEqual(ok(s.call('getRegisterEntry', { id: a.id }, s.userToken)).strokes, STROKES);
  assert.equal(ok(s.call('listRegister', { projectId: s.project.id, section: 'scaffold' }, s.userToken)).entries[0].strokes, undefined);
});

test('missing signature, result, name, file, or a future date is refused', () => {
  const s = setup();
  const bad = (x, re) => { const r = s.add(x); assert.equal(r.ok, false, JSON.stringify(x)); assert.match(r.error, re); };
  bad({ strokes: [] }, /חתימה/);
  bad({ strokes: [[[5, 1]]] }, /חתימה/);
  bad({ signer: '' }, /שם החותם/);
  bad({ status: 0 }, /תוצאת/);
  bad({ subject: ' ' }, /חסר/);
  bad({ date: L.addDays(today, 1) }, /עתידי/);
  bad({ section: 'constructor' }, /סעיף/);
  bad({ section: 'attach', status: 0 }, /קובץ/);
  assert.deepEqual(s.home().counts, {});
});

test('a retry with the same clientId is saved once', () => {
  const s = setup();
  assert.equal(ok(s.add({ clientId: 'x' })).id, ok(s.add({ clientId: 'x' })).id);
  assert.equal(s.home().counts.scaffold, 1);
});

test('there is no edit or delete: a mistake is voided with a reason and stays in the book', () => {
  const s = setup();
  assert.deepEqual(Object.keys(s.ctx.ACTIONS).filter((k) => /register/i.test(k) && /save|update|delete|edit/i.test(k)), []);
  const old = ok(s.add({ date: L.addDays(today, -3) }));
  const wrong = ok(s.add());
  assert.equal(s.call('voidRegisterEntry', { id: wrong.id, reason: '' }, s.userToken).ok, false);
  const v = ok(s.call('voidRegisterEntry', { id: wrong.id, reason: 'פיגום לא נכון' }, s.userToken));
  assert.deepEqual([v.voidReason, v.voidedByName], ['פיגום לא נכון', 'דני']);
  assert.equal(s.home().latest[0].id, old.id, 'הבדיקה הקודמת חוזרת לקבוע את המועד');
  assert.equal(ok(s.call('listRegister', { projectId: s.project.id, section: 'scaffold' }, s.userToken)).total, 2);
  assert.equal(ok(s.call('exportRegister', { projectId: s.project.id }, s.userToken)).entries.length, 2);
});

test('only an admin voids another person\'s entry', () => {
  const s = setup();
  const e = ok(s.add({}, s.adminToken));
  assert.equal(s.call('voidRegisterEntry', { id: e.id, reason: 'x' }, s.userToken).code, 'FORBIDDEN');
  ok(s.call('voidRegisterEntry', { id: e.id, reason: 'x' }, s.adminToken));
});

test('files are private, and are served only through their own entry', () => {
  const s = setup();
  const e = ok(s.add({ section: 'attach', subject: 'תוכנית', strokes: [], signer: '', files: [{ base64: JPEG_B64, mime: 'image/jpeg' }] }));
  assert.equal(s.gas.state.files.get(e.fileIds[0])._sharing, 'PRIVATE');
  const more = ok(s.call('addRegisterFile', { id: e.id, base64: JPEG_B64, mime: 'image/jpeg' }, s.userToken));
  assert.equal(more.fileIds.length, 2);
  assert.equal(ok(s.call('getRegisterFile', { id: e.id, fileId: e.fileIds[0] }, s.userToken)).base64, JPEG_B64);
  assert.equal(s.call('getRegisterFile', { id: ok(s.add()).id, fileId: e.fileIds[0] }, s.userToken).code, 'NOT_FOUND');
});

test('ending an item, and every action needs a login', () => {
  const s = setup();
  const e = ok(s.add());
  assert.equal(s.call('endRegisterEntry', { id: e.id, date: L.addDays(today, -1) }, s.userToken).ok, false);
  assert.equal(ok(s.call('endRegisterEntry', { id: e.id, date: today }, s.userToken)).endedOn, today);
  for (const a of ['registerHome', 'listRegister', 'getRegisterEntry', 'exportRegister', 'addRegisterEntry', 'addRegisterFile', 'getRegisterFile', 'endRegisterEntry', 'voidRegisterEntry']) {
    assert.equal(s.call(a, { projectId: s.project.id, id: e.id }).code, 'AUTH', a);
  }
});

test('projects are kept apart, and an archived project is read-only', () => {
  const s = setup();
  ok(s.add());
  const other = ok(s.call('saveProject', { name: 'אחר', address: '', active: true }, s.adminToken));
  assert.deepEqual(ok(s.call('registerHome', { projectId: other.id }, s.userToken)).counts, {});
  assert.equal(ok(s.add({ projectId: other.id })).serial, 1);
  ok(s.call('saveProject', { id: other.id, name: 'אחר', address: '', active: false }, s.adminToken));
  assert.equal(s.add({ projectId: other.id }).ok, false);
});

test('the date range filters checks but never the identity, roles and attachments', () => {
  const s = setup();
  ok(s.add({ date: L.addDays(today, -40) }));
  ok(s.add());
  ok(s.add({ section: 'roles', subject: 'משה', date: L.addDays(today, -40), data: { role: 'מנהל עבודה' } }));
  const got = ok(s.call('exportRegister', { projectId: s.project.id, from: L.addDays(today, -5) }, s.userToken)).entries;
  assert.deepEqual(got.map((e) => e.section).sort(), ['roles', 'scaffold']);
});

test('the sections in the app match the rules in the server', async () => {
  const { SECTIONS, needs } = await web('register-def.js');
  assert.deepEqual(SECTIONS.map((x) => x.key).sort(), Object.keys(L.REGISTER_RULES).sort());
  for (const x of SECTIONS) {
    const r = L.REGISTER_RULES[x.key];
    const n = needs(x.key);
    assert.deepEqual([!!r.sign, !!r.status, !!r.file, !!r.subject], [n.sign, n.status, n.file, !!x.subject], x.key);
    assert.equal(n.signShown, !!x.signAs, x.key);
    assert.equal(new Set(x.fields.map((f) => f.k)).size, x.fields.length, x.key);
    x.fields.forEach((f) => assert.match(f.k, /^[a-zA-Z]{1,30}$/));
  }
});

test('check dates follow the regulations', async () => {
  const { nextCheck, entryState, dueItems, missingItems, addMonths } = await web('register-def.js');
  const e = (section, date, x = {}) => ({ section, date, data: {}, status: 1, subject: 'א', ...x });
  assert.equal(addMonths('2026-08-31', 6), '2027-02-28');
  assert.equal(nextCheck(e('scaffold', '2026-12-01')), '2026-12-08');
  assert.equal(nextCheck(e('equip6', '2026-06-15')), '2026-12-15');
  assert.equal(nextCheck(e('equip14', '2026-01-10')), '2027-03-10');
  assert.equal(nextCheck(e('equip6', '2026-06-15', { data: { next: '2027-06-15' } })), '2026-12-15', 'מועד מאוחר מהתקנות לא מאריך');
  assert.equal(nextCheck(e('equip6', '2026-06-15', { data: { next: '2026-09-15' } })), '2026-09-15');
  const st = (x, d) => entryState(x, d).color;
  assert.equal(st(e('scaffold', '2026-12-01'), '2026-12-08'), 'yellow');
  assert.equal(st(e('scaffold', '2026-12-01'), '2026-12-09'), 'red');
  assert.equal(st(e('scaffold', '2026-12-01', { status: 3 }), '2026-12-01'), 'red');
  assert.equal(st(e('excavation', '2026-12-01'), '2026-12-01'), 'green');
  assert.equal(st(e('excavation', '2026-12-01'), '2026-12-02'), 'yellow');
  assert.deepEqual(dueItems([e('scaffold', '2026-01-01', { endedOn: '2026-02-01' }), e('scaffold', '2026-01-01')], '2026-12-09').length, 1);
  assert.ok(missingItems([]).length >= 6);
  assert.ok(missingItems([e('identity', '2026-01-01', { data: { area: '20000' } })]).some((m) => /מנהל אתר/.test(m.text)));
  assert.ok(!missingItems([e('roles', '2026-01-01', { data: { role: 'מנהל עבודה' } })]).some((m) => m.text.endsWith('מנהל עבודה')));
});
