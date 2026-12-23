const test = require('node:test');
const assert = require('node:assert/strict');
const { loadServer } = require('../dev/load-server');

const { boot, ok, ADMIN } = require('./helpers');

// ---------- Task 2: setup + auth ----------

test('setup creates every sheet with its headers and one admin', () => {
  const s = boot();
  for (const name of ['Users', 'Projects', 'Reports', 'Categories', 'Posts', 'Comments', 'Workers', 'Equipment', 'Settings']) {
    assert.ok(s.sheet(name), 'missing sheet ' + name);
  }
  assert.deepEqual(s.rows('Users')[0], ['id', 'name', 'phone', 'pin_hash', 'pin_salt', 'role', 'active', 'created_at', 'token_ver']);
  assert.ok(s.rows('Workers')[0].includes('תוקף הדרכת בטיחות'));
  assert.ok(s.rows('Equipment')[0].includes('תוקף בדיקת בודק מוסמך'));
  assert.equal(s.rows('Users').length, 2);
  assert.equal(s.gas.state.spreadsheet.getSpreadsheetTimeZone(), 'Asia/Jerusalem');
});

test('setup is idempotent: running it twice adds no duplicate rows', () => {
  const s = boot();
  const counts = ['Users', 'Categories', 'Settings'].map((n) => s.rows(n).length);
  s.ctx.setup();
  assert.deepEqual(['Users', 'Categories', 'Settings'].map((n) => s.rows(n).length), counts);
});

test('setup refuses to run without admin phone and pin when there are no users', () => {
  const s = loadServer();
  s.ctx.SETUP_ADMIN = { name: 'x', phone: '', pin: '' };
  assert.throws(() => s.ctx.setup(), /SETUP_ADMIN/);
});

test('login works with a formatted phone and never returns the pin hash', () => {
  const s = boot();
  const d = ok(s.call('login', { phone: '+972 50-000-0000', pin: '1234' }));
  assert.equal(typeof d.token, 'string');
  assert.equal(d.user.role, 'admin');
  assert.equal(d.user.name, ADMIN.name);
  assert.equal(d.user.pin_hash, undefined);
  assert.equal(d.user.pinHash, undefined);
});

test('wrong pin returns AUTH', () => {
  const s = boot();
  const r = s.call('login', { phone: ADMIN.phone, pin: '9999' });
  assert.equal(r.ok, false);
  assert.equal(r.code, 'AUTH');
});

test('five failed logins lock the phone, even for the right pin', () => {
  const s = boot();
  for (let i = 0; i < 5; i++) assert.equal(s.call('login', { phone: ADMIN.phone, pin: '0000' }).code, 'AUTH');
  const r = s.call('login', { phone: ADMIN.phone, pin: ADMIN.pin });
  assert.equal(r.code, 'LOCKED');
});

test('actions without a token return AUTH; unknown actions return BAD_REQUEST', () => {
  const s = boot();
  assert.equal(s.call('bootstrap', {}).code, 'AUTH');
  assert.equal(s.call('bootstrap', {}, 'bad.token').code, 'AUTH');
  assert.equal(s.call('noSuchThing', {}, s.adminToken).code, 'BAD_REQUEST');
});

test('bootstrap returns user, settings, categories and the active team', () => {
  const s = boot();
  const d = ok(s.call('bootstrap', {}, s.adminToken));
  assert.equal(d.user.name, ADMIN.name);
  assert.equal(d.settings.app_name, 'שטח בטוח Inter B');
  assert.equal(d.settings.warn_days, 30);
  assert.equal(d.settings.default_due_days, 7);
  assert.ok(d.categories.includes('גידור פתחים וחללים'));
  assert.deepEqual(d.users.map((u) => u.name), [ADMIN.name]);
});

test('admin creates a member; member can log in but cannot call admin actions', () => {
  const s = boot();
  const m = ok(s.call('saveUser', { name: 'גאסן', phone: '052-111-2222', role: 'member', active: true, pin: '5678' }, s.adminToken));
  assert.equal(m.phone, '0521112222');
  const login = ok(s.call('login', { phone: '0521112222', pin: '5678' }));
  assert.equal(login.user.role, 'member');
  const r = s.call('listUsers', {}, login.token);
  assert.equal(r.code, 'FORBIDDEN');
  assert.equal(ok(s.call('listUsers', {}, s.adminToken)).length, 2);
});

test('saveUser validates input and rejects a duplicate phone', () => {
  const s = boot();
  assert.equal(s.call('saveUser', { name: '', phone: '0521112222', role: 'member', active: true, pin: '5678' }, s.adminToken).code, 'BAD_REQUEST');
  assert.equal(s.call('saveUser', { name: 'א', phone: '0521112222', role: 'member', active: true, pin: '12' }, s.adminToken).code, 'BAD_REQUEST');
  assert.equal(s.call('saveUser', { name: 'א', phone: ADMIN.phone, role: 'member', active: true, pin: '5678' }, s.adminToken).code, 'BAD_REQUEST');
});

test('admin cannot deactivate or demote themselves', () => {
  const s = boot();
  const me = ok(s.call('bootstrap', {}, s.adminToken)).user;
  assert.equal(s.call('saveUser', { id: me.id, name: me.name, phone: me.phone, role: 'member', active: true }, s.adminToken).code, 'BAD_REQUEST');
  assert.equal(s.call('saveUser', { id: me.id, name: me.name, phone: me.phone, role: 'admin', active: false }, s.adminToken).code, 'BAD_REQUEST');
});

test('a deactivated user with a still-valid token is rejected on the next call', () => {
  const s = boot();
  const m = ok(s.call('saveUser', { name: 'יאיר', phone: '0533333333', role: 'member', active: true, pin: '1111' }, s.adminToken));
  const t = ok(s.call('login', { phone: '0533333333', pin: '1111' })).token;
  ok(s.call('bootstrap', {}, t));
  ok(s.call('saveUser', { id: m.id, name: 'יאיר', phone: '0533333333', role: 'member', active: false }, s.adminToken));
  assert.equal(s.call('bootstrap', {}, t).code, 'AUTH');
  assert.equal(s.call('login', { phone: '0533333333', pin: '1111' }).code, 'AUTH');
});

test('a phone typed into the sheet as a number (lost leading zero) still logs in', () => {
  const s = boot();
  ok(s.call('saveUser', { name: 'יאיר', phone: '0533333333', role: 'member', active: true, pin: '1111' }, s.adminToken));
  const users = s.sheet('Users');
  const headers = s.rows('Users')[0];
  users._rows[2][headers.indexOf('phone')] = 533333333;
  ok(s.call('login', { phone: '053-333-3333', pin: '1111' }));
});

test('changing a pin through saveUser replaces the old pin', () => {
  const s = boot();
  const m = ok(s.call('saveUser', { name: 'יאיר', phone: '0533333333', role: 'member', active: true, pin: '1111' }, s.adminToken));
  ok(s.call('saveUser', { id: m.id, name: 'יאיר', phone: '0533333333', role: 'member', active: true, pin: '2222' }, s.adminToken));
  assert.equal(s.call('login', { phone: '0533333333', pin: '1111' }).code, 'AUTH');
  ok(s.call('login', { phone: '0533333333', pin: '2222' }));
});

