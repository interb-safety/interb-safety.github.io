const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const L = require('../server/Logic.gs');

const hmac = (s) => crypto.createHmac('sha256', 'secret').update(s).digest('base64url');

test('normalizePhone accepts dashes, +972 and numbers that lost the leading zero', () => {
  assert.equal(L.normalizePhone('050-123-4567'), '0501234567');
  assert.equal(L.normalizePhone('+972-50-123-4567'), '0501234567');
  assert.equal(L.normalizePhone('972501234567'), '0501234567');
  assert.equal(L.normalizePhone(501234567), '0501234567');
  assert.equal(L.normalizePhone(''), '');
  assert.equal(L.normalizePhone(null), '');
});

test('parseDateValue handles ISO, Israeli formats and garbage', () => {
  assert.equal(L.parseDateValue('2026-12-31'), '2026-12-31');
  assert.equal(L.parseDateValue('31/12/2026'), '2026-12-31');
  assert.equal(L.parseDateValue('1/2/2027'), '2027-02-01');
  assert.equal(L.parseDateValue('5.3.2026'), '2026-03-05');
  assert.equal(L.parseDateValue('05-03-2026'), '2026-03-05');
  assert.equal(L.parseDateValue('2026-11-29T10:00:00.000Z'), '2026-11-29');
  assert.equal(L.parseDateValue(' 31/12/26 '), '2026-12-31');
  assert.equal(L.parseDateValue(''), '');
  assert.equal(L.parseDateValue(null), '');
  assert.equal(L.parseDateValue('לא תאריך'), '');
  assert.equal(L.parseDateValue('31/02/2026'), '');
  assert.equal(L.parseDateValue('2026-13-01'), '');
});

test('addDays and daysBetween work across months and years', () => {
  assert.equal(L.addDays('2026-11-29', 7), '2026-12-06');
  assert.equal(L.addDays('2026-12-30', 3), '2027-01-02');
  assert.equal(L.daysBetween('2026-11-29', '2026-12-29'), 30);
  assert.equal(L.daysBetween('2026-12-01', '2026-11-30'), -1);
});

test('expiryColor: expired is red, within warn days is yellow, otherwise green', () => {
  const today = '2026-11-29';
  assert.equal(L.expiryColor(['2026-11-28'], today, 30), 'red');
  assert.equal(L.expiryColor(['2026-11-29'], today, 30), 'yellow');
  assert.equal(L.expiryColor(['2026-12-29'], today, 30), 'yellow');
  assert.equal(L.expiryColor(['2026-12-30'], today, 30), 'green');
  assert.equal(L.expiryColor(['2027-06-01', '2026-11-01'], today, 30), 'red');
  assert.equal(L.expiryColor(['2027-06-01', '2026-12-10'], today, 30), 'yellow');
  assert.equal(L.expiryColor([], today, 30), 'green');
  assert.equal(L.expiryColor(['', 'שטויות', null], today, 30), 'green');
});

test('issueColor: closed green, open past due red, open otherwise yellow', () => {
  const today = '2026-11-29';
  assert.equal(L.issueColor({ status: 'closed', due_date: '2020-01-01' }, today), 'green');
  assert.equal(L.issueColor({ status: 'open', due_date: '2026-11-28' }, today), 'red');
  assert.equal(L.issueColor({ status: 'open', due_date: '2026-11-29' }, today), 'yellow');
  assert.equal(L.issueColor({ status: 'open', due_date: '' }, today), 'yellow');
});

test('countColors tallies colors', () => {
  assert.deepEqual(L.countColors(['red', 'green', 'green', 'yellow']), { red: 1, yellow: 1, green: 2 });
  assert.deepEqual(L.countColors([]), { red: 0, yellow: 0, green: 0 });
});

test('projectScore is floor(100 * nonRed / total), 100 when empty', () => {
  assert.equal(L.projectScore([{ red: 0, yellow: 0, green: 0 }]), 100);
  assert.equal(L.projectScore([]), 100);
  assert.equal(
    L.projectScore([
      { red: 701, yellow: 0, green: 0 },
      { red: 29, yellow: 0, green: 1 },
      { red: 0, yellow: 0, green: 31 },
    ]),
    4
  );
  assert.equal(L.projectScore([{ red: 0, yellow: 39, green: 250 }, { red: 0, yellow: 2, green: 31 }]), 100);
  assert.equal(L.projectScore([{ red: 1, yellow: 0, green: 2 }]), 66);
});

test('scoreColor thresholds: >=90 green, 60-89 yellow, <60 red', () => {
  assert.equal(L.scoreColor(100), 'green');
  assert.equal(L.scoreColor(90), 'green');
  assert.equal(L.scoreColor(89), 'yellow');
  assert.equal(L.scoreColor(60), 'yellow');
  assert.equal(L.scoreColor(59), 'red');
  assert.equal(L.scoreColor(0), 'red');
});

test('expiryColumns picks headers that start with "תוקף "', () => {
  assert.deepEqual(
    L.expiryColumns(['id', 'name', 'תוקף הדרכת בטיחות', 'notes', 'תוקף עבודה בגובה', 'תוקפן']),
    ['תוקף הדרכת בטיחות', 'תוקף עבודה בגובה']
  );
});

test('tokens: valid token returns user id; tampered, expired or garbage return null', () => {
  const now = 1_800_000_000;
  const t = L.makeToken('u1', now + 100, hmac, 'v7');
  assert.deepEqual(L.readToken(t, now, hmac), { u: 'u1', v: 'v7' });
  assert.equal(L.readToken(t, now + 101, hmac), null);
  const [p, s] = t.split('.');
  const forged = Buffer.from(JSON.stringify({ u: 'admin', e: now + 100, v: 'v7' })).toString('base64url') + '.' + s;
  assert.equal(L.readToken(forged, now, hmac), null);
  assert.equal(L.readToken(p + '.x' + s, now, hmac), null);
  assert.equal(L.readToken('garbage', now, hmac), null);
  assert.equal(L.readToken('', now, hmac), null);
  assert.equal(L.readToken(null, now, hmac), null);
});

test('sheetSafe prefixes text that Sheets would treat as a formula', () => {
  assert.equal(L.sheetSafe('=IMPORTXML(1)'), "'=IMPORTXML(1)");
  assert.equal(L.sheetSafe('+972'), "'+972");
  assert.equal(L.sheetSafe('-פיגום'), "'-פיגום");
  assert.equal(L.sheetSafe('@me'), "'@me");
  assert.equal(L.sheetSafe('רגיל'), 'רגיל');
  assert.equal(L.sheetSafe(5), 5);
  assert.equal(L.sheetSafe(''), '');
});

test('fromSheet strips the protective apostrophe only before a special character', () => {
  assert.equal(L.fromSheet("'-פיגום"), '-פיגום');
  assert.equal(L.fromSheet("'=1+1"), '=1+1');
  assert.equal(L.fromSheet("'+972"), '+972');
  assert.equal(L.fromSheet("'@x"), '@x');
  assert.equal(L.fromSheet("'שלום"), "'שלום");
  assert.equal(L.fromSheet('רגיל'), 'רגיל');
  assert.equal(L.fromSheet(5), 5);
  assert.equal(L.fromSheet(L.sheetSafe('-x')), '-x');
});
