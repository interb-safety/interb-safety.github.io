/** התראות למנהלים: מה נחשב חריגה, מי רואה, ומתי נשלח מייל. */
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { boot, ok, todayYmd } = require('./helpers');
const L = require('../server/Logic.gs');
const web = (f) => import(pathToFileURL(path.join(__dirname, '../web/js', f)).href);
const today = todayYmd();
const day = (n) => L.addDays(today, n);
const STROKES = [[[0.1, 0.1], [0.5, 0.3], [0.9, 0.1]]];

function setup() {
  const s = boot();
  s.project = ok(s.call('saveProject', { name: 'אתר', address: '', active: true }, s.adminToken));
  const me = ok(s.call('listUsers', {}, s.adminToken))[0];
  s.me = ok(s.call('saveUser', { ...me, email: 'Boss@Example.com ' }, s.adminToken));
  s.worker = (name, induction, extra = {}) => ok(s.call('saveRecord', { kind: 'workers', projectId: s.project.id, values: { name, id_number: '1', birth_date: '1990-01-01', ...extra }, expiries: { 'תוקף הדרכת בטיחות': induction } }, s.adminToken));
  s.alerts = () => ok(s.call('alerts', {}, s.adminToken)).items;
  s.of = (kind) => s.alerts().filter((i) => i.kind === kind);
  s.mails = s.gas.state.mails;
  s.reg = (section, data = {}, x = {}) => ok(s.call('addRegisterEntry', { projectId: s.project.id, section, date: today, subject: 'פריט', status: 1, signer: 'דני', strokes: STROKES, data, ...x }, s.adminToken));
  return s;
}

test('every expiry stage raises an alert, and a valid certificate does not', () => {
  const s = setup();
  s.worker('פג', day(-1)); s.worker('היום', today); s.worker('שבוע', day(7)); s.worker('חודש', day(30)); s.worker('תקין', day(31));
  const got = Object.fromEntries(s.of('worker').map((i) => [i.title, [i.stage, i.level]]));
  assert.deepEqual(got, { פג: ['expired', 'red'], היום: ['week', 'yellow'], שבוע: ['week', 'yellow'], חודש: ['soon', 'yellow'] });
});

test('only admins see alerts, and an archived project has none', () => {
  const s = setup();
  s.worker('פג', day(-1));
  ok(s.call('saveUser', { name: 'חבר', phone: '0501111111', pin: '4321', role: 'member', active: true }, s.adminToken));
  const t = ok(s.call('login', { phone: '0501111111', pin: '4321' })).token;
  assert.equal(s.call('alerts', {}, t).code, 'FORBIDDEN');
  assert.equal(s.call('alerts', {}).code, 'AUTH');
  ok(s.call('saveProject', { id: s.project.id, name: 'אתר', address: '', active: false }, s.adminToken));
  assert.deepEqual(s.alerts(), []);
});

test('late issues, failed register checks and missing register records are included', () => {
  const s = setup();
  assert.equal(s.of('register').length, 6);
  s.reg('scaffold', {}, { status: 3 });
  s.reg('scaffold', {}, { subject: 'ישן', date: day(-8) });
  s.reg('scaffold', {}, { subject: 'תקין' });
  s.reg('roles', { role: 'מנהל עבודה' }, { status: 0 });
  const r = s.of('register');
  assert.deepEqual(r.filter((i) => i.key.includes(':scaffold:')).map((i) => i.stage).sort(), ['expired', 'unfit']);
  assert.equal(r.filter((i) => i.stage === 'missing').length, 5);
});

test('two sites with the same problem get two alerts, and the list shows one row per worker', () => {
  const s = setup();
  ok(s.call('saveProject', { name: 'אתר ב', address: '', active: true }, s.adminToken));
  s.worker('פג', day(-1));
  const items = s.alerts();
  assert.equal(new Set(items.map((i) => i.key)).size, items.length);
  const src = require('node:fs').readFileSync(path.join(__dirname, '../web/js/views/alerts.js'), 'utf8');
  const fn = src.slice(src.indexOf('export function groupAlerts'), src.indexOf('export default')).replace('export ', '');
  const rows = new Function(fn + '; return groupAlerts;')()(items);
  assert.equal(rows.filter((r) => r.kind === 'register').length, 2);
  assert.equal(rows.filter((r) => r.kind === 'worker').length, 1);
});

test('a store that holds only equipment is not asked for a site register', () => {
  const s = setup();
  ok(s.call('saveRecord', { kind: 'equipment', projectId: s.project.id, values: { name: 'רתמה' }, expiries: { 'תוקף בדיקת בודק מוסמך': day(-1) } }, s.adminToken));
  assert.deepEqual(s.alerts().map((i) => i.kind), ['equipment']);
});

test('the daily mail reports each stage once, again when the stage changes, and again if a fixed problem returns', () => {
  const s = setup();
  const w = s.worker('יוסי <b>', day(20));
  s.ctx.dailyAlerts();
  assert.equal(s.mails.length, 1);
  assert.equal(s.mails[0].bcc, 'boss@example.com');
  assert.match(s.mails[0].htmlBody, /יוסי &lt;b&gt;/);
  const sunday = new Date(today + 'T00:00:00Z').getUTCDay() === 0;
  s.ctx.dailyAlerts();
  assert.equal(s.mails.length, sunday ? 2 : 1, 'אין חדש, אין מייל (חוץ מסיכום ביום ראשון)');
  const n = s.mails.length;
  const set = (d) => ok(s.call('saveRecord', { kind: 'workers', projectId: s.project.id, id: w.id, values: w.values, expiries: { 'תוקף הדרכת בטיחות': d } }, s.adminToken));
  set(day(3)); s.ctx.dailyAlerts();
  assert.equal(s.mails.length, n + 1);
  assert.match(s.mails[n].subject, /1 התראות חדשות/);
  set(day(200)); s.ctx.dailyAlerts();
  const m = s.mails.length;
  set(day(3)); s.ctx.dailyAlerts();
  assert.match(s.mails[m].subject, /1 התראות חדשות/);
});

test('a failed mail is tried again the next day', () => {
  const s = setup();
  s.worker('פג', day(-1));
  s.gas.state.mailQuota = 0;
  assert.throws(() => s.ctx.dailyAlerts(), /מכסת/);
  s.gas.state.mailQuota = 100;
  s.ctx.dailyAlerts();
  assert.match(s.mails[0].subject, /7 התראות חדשות/);
});

test('an accident mails at once, without the name of the injured person, and never blocks saving', () => {
  const s = setup();
  s.reg('accident', { idNumber: '123456789', notes: 'נסיבות', injury: 'שבר' }, { subject: 'נפגע סודי', status: 0 });
  assert.equal(s.mails.length, 1);
  assert.match(s.mails[0].subject, /תאונת עבודה/);
  assert.doesNotMatch(JSON.stringify(s.mails[0]), /נפגע סודי|123456789|שבר/);
  s.reg('scaffold');
  assert.equal(s.mails.length, 1);
  s.gas.state.mailQuota = 0;
  s.reg('danger', {}, { status: 0 });
  assert.equal(s.mails.length, 1);
});

test('an old app that does not send an email keeps the saved one; a bad address is refused', () => {
  const s = setup();
  assert.equal(s.me.email, 'boss@example.com');
  const { email, ...old } = s.me;
  assert.equal(ok(s.call('saveUser', old, s.adminToken)).email, 'boss@example.com');
  assert.equal(s.call('saveUser', { ...s.me, email: 'x@y' }, s.adminToken).ok, false);
  assert.equal(ok(s.call('saveUser', { ...s.me, email: '' }, s.adminToken)).email, '');
  s.ctx.dailyAlerts();
  assert.equal(s.mails.length, 0);
});

test('installing twice leaves one daily trigger', () => {
  const s = setup();
  s.ctx.installAlerts(); s.ctx.installAlerts();
  assert.equal(s.gas.state.triggers.length, 1);
  s.ctx.stopAlerts();
  assert.equal(s.gas.state.triggers.length, 0);
});

test('the server and the app agree on every register check date', async () => {
  const D = await web('register-def.js');
  assert.deepEqual(JSON.parse(JSON.stringify(L.REGISTER_EVERY)), Object.fromEntries(D.SECTIONS.filter((x) => x.every).map((x) => [x.key, x.every])));
  for (const x of D.SECTIONS) for (const status of [0, 1, 2, 3]) for (const ago of [0, 1, 6, 7, 8, 29, 31, 170, 200, 400, 900]) for (const data of [{}, { next: day(5) }, { expires: day(-1) }, { expires: day(20) }]) {
    const e = { section: x.key, date: day(-ago), subject: 'א', status, data };
    const a = D.entryState(e, today);
    const b = L.registerAlert(e, today);
    assert.deepEqual(b && [b.level, b.text], a && a.color !== 'green' ? [a.color, a.text] : null, JSON.stringify(e));
  }
  for (const list of [[], [{ section: 'identity', data: { area: '15000' } }, { section: 'attach', data: { docType: D.DOC_TYPES[0] } }]]) {
    assert.deepEqual(L.registerMissing(list).map((m) => m.text), D.missingItems(list).map((m) => m.text));
  }
});
