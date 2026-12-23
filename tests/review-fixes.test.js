// טסטים לממצאי סקירת הקוד הסופית.
const test = require('node:test');
const assert = require('node:assert/strict');
const L = require('../server/Logic.gs');
const { boot, ok, JPEG_B64, photo } = require('./helpers');

function withProject(opts) {
  const s = boot(opts);
  s.project = ok(s.call('saveProject', { name: 'מעונות הבינתחומי', address: 'הרצליה', active: true }, s.adminToken));
  return s;
}

// --- Critical 1: גרש מוביל בתאי טקסט (בשני מצבי ההתנהגות האפשריים של Sheets) ---
for (const sheetsMode of ['strip-apostrophe', 'keep-apostrophe']) {
  test(`[${sheetsMode}] text starting with - + = @ round-trips exactly`, () => {
    const s = withProject({ sheetsMode });
    const texts = { description: '-פיגום בלי מעקה', location: '+2 מפלס', responsible: '@קבלן', category: '=חשמל' };
    const p = ok(s.call('createPost', { projectId: s.project.id, type: 'issue', photoIds: [photo(s, s.project.id)], ...texts }, s.adminToken));
    const got = ok(s.call('getPost', { id: p.id }, s.adminToken)).post;
    for (const [k, v] of Object.entries(texts)) assert.equal(got[k], v, k);
    const closed = ok(s.call('closePost', { postId: p.id, text: '-תוקן' }, s.adminToken));
    assert.equal(closed.post.description, texts.description, 'survives a row rewrite');
    assert.equal(closed.comment.text, '-תוקן');
  });

  test(`[${sheetsMode}] login works for every user, whatever their pin hash looks like`, () => {
    const s = boot({ sheetsMode });
    for (let i = 0; i < 40; i++) {
      const phone = '05' + String(20000000 + i);
      ok(s.call('saveUser', { name: 'u' + i, phone, role: 'member', active: true, pin: '4321' }, s.adminToken));
      ok(s.call('login', { phone, pin: '4321' }));
    }
  });
}

test('server-made values never start with a character Sheets treats specially, and ids never look like numbers', () => {
  const s = boot();
  for (let i = 0; i < 200; i++) {
    const id = s.ctx.newId_();
    assert.match(id, /^[a-z][a-z0-9]{11}$/);
    assert.match(s.ctx.pinHash_('salt' + i, '1234'), /^[A-Za-z]/);
  }
});

test('a timestamp cell that Sheets turned into a Date still returns the full time', () => {
  const s = withProject();
  const p = ok(s.call('createPost', { projectId: s.project.id, type: 'doc', description: 'x', photoIds: [] }, s.adminToken));
  const sh = s.sheet('Posts');
  const headers = sh.getDataRange().getValues()[0];
  sh._rows[1][headers.indexOf('created_at')] = new Date('2026-11-29T08:15:00Z');
  const got = ok(s.call('getPost', { id: p.id }, s.adminToken)).post;
  assert.equal(got.createdAt, '2026-11-29T08:15:00.000Z');
});

// --- Important 2: נעילת ניסיונות כניסה תחת מנעול ---
test('login checks and counts failures under the script lock', () => {
  const s = boot();
  const before = s.gas.state.lockWaits;
  s.call('login', { phone: '0500000000', pin: '0000' });
  assert.ok(s.gas.state.lockWaits > before);
});

// --- Important 3: איפוס קוד / השבתה מנתקים מכשירים אחרים ---
test('resetting a pin logs out the old token', () => {
  const s = boot();
  const m = ok(s.call('saveUser', { name: 'יאיר', phone: '0533333333', role: 'member', active: true, pin: '1111' }, s.adminToken));
  const old = ok(s.call('login', { phone: '0533333333', pin: '1111' })).token;
  ok(s.call('saveUser', { id: m.id, name: 'יאיר', phone: '0533333333', role: 'member', active: true, pin: '2222' }, s.adminToken));
  assert.equal(s.call('bootstrap', {}, old).code, 'AUTH');
  ok(s.call('bootstrap', {}, ok(s.call('login', { phone: '0533333333', pin: '2222' })).token));
});

test('deactivating then reactivating a user does not revive the old token', () => {
  const s = boot();
  const m = ok(s.call('saveUser', { name: 'יאיר', phone: '0533333333', role: 'member', active: true, pin: '1111' }, s.adminToken));
  const old = ok(s.call('login', { phone: '0533333333', pin: '1111' })).token;
  ok(s.call('saveUser', { id: m.id, name: 'יאיר', phone: '0533333333', role: 'member', active: false }, s.adminToken));
  ok(s.call('saveUser', { id: m.id, name: 'יאיר', phone: '0533333333', role: 'member', active: true }, s.adminToken));
  assert.equal(s.call('bootstrap', {}, old).code, 'AUTH');
});

test('editing a name or role keeps the user logged in', () => {
  const s = boot();
  const m = ok(s.call('saveUser', { name: 'יאיר', phone: '0533333333', role: 'member', active: true, pin: '1111' }, s.adminToken));
  const t = ok(s.call('login', { phone: '0533333333', pin: '1111' })).token;
  ok(s.call('saveUser', { id: m.id, name: 'יאיר איתן', phone: '0533333333', role: 'admin', active: true }, s.adminToken));
  ok(s.call('bootstrap', {}, t));
});

// --- Important 5: עריכת רשומה לא מוחקת ערכים שהוקלדו ידנית ---
test('editing a worker keeps an unreadable hand-typed expiry and untouched long notes', () => {
  const s = withProject();
  const sh = s.sheet('Workers');
  const longNote = 'א'.repeat(400);
  sh.appendRow(['w1', s.project.id, 'יוסי', '', '', '', longNote, 'ממתין לבדיקה', '']);
  const r = ok(s.call('listRecords', { kind: 'workers', projectId: s.project.id }, s.adminToken)).records[0];
  assert.equal(r.unreadable['תוקף הדרכת בטיחות'], 'ממתין לבדיקה');
  ok(s.call('saveRecord', { kind: 'workers', projectId: s.project.id, id: 'w1', values: { phone: '0501112222' }, expiries: { 'תוקף הדרכת בטיחות': '' } }, s.adminToken));
  const row = s.sheet('Workers').getDataRange().getValues()[1];
  assert.equal(row[7], 'ממתין לבדיקה');
  assert.equal(row[6], longNote);
  assert.equal(row[5], '0501112222');
  assert.equal(row[2], 'יוסי', 'name kept when not sent');
});

// --- Important 6: אזור (locale) ישראלי כדי שתאריכים יוקלדו כיום/חודש ---
test('setup sets the spreadsheet locale to Israel', () => {
  const s = boot();
  assert.equal(s.gas.state.spreadsheet.getSpreadsheetLocale(), 'iw_IL');
});

// --- (מינור שהועלה) הדבקה של מאות שורות: תיקון בכתיבה מרוכזת ---
test('healing hundreds of pasted rows uses a handful of writes and keeps hand-typed cells', () => {
  const s = withProject();
  const sh = s.sheet('Workers');
  for (let i = 0; i < 300; i++) sh.appendRow(['', 'מעונות הבינתחומי', 'עובד ' + i, '', '', '', '', '31/12/2099', '']);
  const before = s.gas.state.rangeWrites;
  const list = ok(s.call('listRecords', { kind: 'workers', projectId: s.project.id }, s.adminToken));
  assert.equal(list.records.length, 300);
  assert.ok(s.gas.state.rangeWrites - before <= 4, `writes: ${s.gas.state.rangeWrites - before}`);
  const rows = s.sheet('Workers').getDataRange().getValues().slice(1);
  assert.ok(rows.every((r) => /^[a-z]/.test(r[0]) && r[1] === s.project.id));
  assert.equal(new Set(rows.map((r) => r[0])).size, 300);
});
