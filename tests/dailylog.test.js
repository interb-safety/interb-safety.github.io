/** יומן עבודה: ניקוי הנתונים, שמירה, חתימה, אישור, קובץ, ליקויים מאותו יום וסיכום. */
const test = require('node:test');
const assert = require('node:assert/strict');
const L = require('../server/Logic.gs');
const { boot, ok, todayYmd, JPEG_B64, photo } = require('./helpers');

function withProject() {
  const s = boot();
  s.project = ok(s.call('saveProject', { name: 'פרויקט בדיקה', address: 'רחוב הדוגמה 1', active: true }, s.adminToken));
  return s;
}

function member(s, phone = '0521112222') {
  ok(s.call('saveUser', { name: 'מנהל עבודה', phone, role: 'member', active: true, pin: '5678' }, s.adminToken));
  return ok(s.call('login', { phone, pin: '5678' })).token;
}

const sample = (extra = {}) => ({
  date: todayYmd(), workStart: '06:00', workEnd: '18:00', weather: 'בהיר',
  officials: { projectManager: ['דנה'], foreman: ['יוסי'], safetyAssistant: [], additional: [] },
  contractors: [
    { company: 'מעלון פיגומים', trade: 'פיגומים', workers: 6, description: 'פירוק פיגום בצד מערב' },
    { company: 'טפסנות בע"מ', trade: 'טפסנות', workers: '4', description: '' },
    { company: '', trade: '', workers: '', description: '' },
  ],
  tools: [{ name: 'מנוף צריח', company: 'הרמות', amount: 1, description: '' }],
  pourings: [{ element: 'תקרה', location: 'קומה 3', concrete: 'ב-30', quantity: '42.5', constructorArrived: true }],
  notes: [{ type: 'בטיחות', text: 'בוצע תדריך בוקר' }],
  ...extra,
});

// ---------- ניקוי ----------

test('normalizeDailyLog: שורות ריקות נזרקות, מספרים ושעות נבדקים, סכום עובדים', () => {
  const { value } = L.normalizeDailyLog(sample({ date: '2026-03-01' }));
  assert.equal(value.date, '2026-03-01');
  assert.equal(value.contractors.length, 2);
  assert.equal(value.contractors[1].workers, 4);
  assert.equal(value.totalWorkers, 10);
  assert.equal(value.pourings[0].quantity, 42.5);
  assert.equal(value.pourings[0].constructorArrived, true);
  assert.deepEqual(value.officials, { projectManager: ['דנה'], foreman: ['יוסי'], safetyAssistant: [], additional: [] });
  assert.match(L.normalizeDailyLog({}).error, /תאריך/);
  assert.match(L.normalizeDailyLog(sample({ workStart: '25:00' })).error, /שעת/);
  assert.match(L.normalizeDailyLog(sample({ contractors: [{ company: 'x', workers: -2 }] })).error, /מספר העובדים/);
  assert.match(L.normalizeDailyLog(sample({ notes: 'טקסט' })).error, /ההערות/);
  assert.match(L.normalizeDailyLog(sample({ tools: new Array(61).fill({ name: 'x' }) })).error, /יותר מדי/);
});

// ---------- שמירה ורשימה ----------

test('saveLog יוצר טיוטה עם מספר סידורי; listLogs מהחדש לישן; getLog מחזיר הכול', () => {
  const s = withProject();
  const first = ok(s.call('saveLog', { projectId: s.project.id, ...sample({ date: '2026-01-05' }) }, s.adminToken));
  const second = ok(s.call('saveLog', { projectId: s.project.id, ...sample() }, s.adminToken));
  assert.equal(first.serial, 1);
  assert.equal(second.serial, 2);
  assert.equal(second.status, 'draft');
  assert.equal(second.totalWorkers, 10);
  assert.equal(second.authorName, 'מנהל ראשי');

  const list = ok(s.call('listLogs', { projectId: s.project.id }, s.adminToken));
  assert.deepEqual(list.logs.map((l) => l.serial), [2, 1]);
  assert.equal(list.total, 2);
  assert.equal(list.hasToday, true);
  assert.deepEqual(list.logs[0].companies, ['מעלון פיגומים', 'טפסנות בע"מ']);
  assert.deepEqual(list.logs[0].counts, { contractors: 2, tools: 1, pourings: 1, notes: 1 });
  assert.equal(list.logs[0].contractors, undefined, 'ברשימה אין את הפירוט');

  const got = ok(s.call('getLog', { id: second.id }, s.adminToken));
  assert.equal(got.log.contractors[0].company, 'מעלון פיגומים');
  assert.equal(got.log.pourings[0].concrete, 'ב-30');
  assert.deepEqual(got.log.officials.projectManager, ['דנה']);
  assert.equal(got.olderId, first.id);
  assert.equal(got.newerId, '');
});

test('saveLog: יומן אחד לכל תאריך, בלי תאריכים עתידיים, ועריכה מעדכנת את אותה שורה', () => {
  const s = withProject();
  const log = ok(s.call('saveLog', { projectId: s.project.id, ...sample() }, s.adminToken));
  assert.match(s.call('saveLog', { projectId: s.project.id, ...sample() }, s.adminToken).error, /כבר יש יומן/);
  assert.match(s.call('saveLog', { projectId: s.project.id, ...sample({ date: '2999-01-01' }) }, s.adminToken).error, /עתידי/);
  const edited = ok(s.call('saveLog', { id: log.id, ...sample({ weather: 'גשום', contractors: [] }) }, s.adminToken));
  assert.equal(edited.weather, 'גשום');
  assert.equal(edited.totalWorkers, 0);
  assert.equal(edited.serial, 1);
  assert.equal(s.rows('DailyLogs').length, 2, 'כותרות ושורה אחת');
});

// ---------- חתימה, אישור ופתיחה מחדש ----------

test('חתימה נועלת את היומן; רק מנהל מאשר ומחזיר לטיוטה', () => {
  const s = withProject();
  const foreman = member(s);
  const log = ok(s.call('saveLog', { projectId: s.project.id, ...sample() }, foreman));
  assert.equal(s.call('approveLog', { id: log.id }, s.adminToken).code, 'BAD_REQUEST', 'אי אפשר לאשר טיוטה');

  const signed = ok(s.call('signLog', { id: log.id }, foreman));
  assert.equal(signed.status, 'signed');
  assert.equal(signed.signedByName, 'מנהל עבודה');
  assert.ok(signed.signedAt);
  assert.match(s.call('saveLog', { id: log.id, ...sample() }, foreman).error, /נחתם/);
  assert.match(s.call('signLog', { id: log.id }, foreman).error, /כבר נחתם/);

  assert.equal(s.call('approveLog', { id: log.id }, foreman).code, 'FORBIDDEN');
  const approved = ok(s.call('approveLog', { id: log.id }, s.adminToken));
  assert.equal(approved.status, 'approved');
  assert.equal(approved.approvedByName, 'מנהל ראשי');

  assert.equal(s.call('reopenLog', { id: log.id }, foreman).code, 'FORBIDDEN');
  const reopened = ok(s.call('reopenLog', { id: log.id }, s.adminToken));
  assert.equal(reopened.status, 'draft');
  assert.equal(reopened.signedByName, '');
  assert.equal(reopened.approvedAt, '');
  ok(s.call('saveLog', { id: log.id, ...sample({ weather: 'רוח' }) }, foreman));
});

test('מחיקה: משתמש רגיל מוחק רק טיוטה שלו; מנהל מוחק הכול', () => {
  const s = withProject();
  const foreman = member(s);
  const mine = ok(s.call('saveLog', { projectId: s.project.id, ...sample() }, foreman));
  const other = ok(s.call('saveLog', { projectId: s.project.id, ...sample({ date: '2026-01-01' }) }, s.adminToken));
  assert.equal(s.call('deleteLog', { id: other.id }, foreman).code, 'FORBIDDEN');
  ok(s.call('signLog', { id: mine.id }, foreman));
  assert.equal(s.call('deleteLog', { id: mine.id }, foreman).code, 'FORBIDDEN', 'אחרי חתימה רק מנהל');
  ok(s.call('deleteLog', { id: mine.id }, s.adminToken));
  ok(s.call('deleteLog', { id: other.id }, s.adminToken));
  assert.equal(ok(s.call('listLogs', { projectId: s.project.id }, s.adminToken)).total, 0);
});

// ---------- קובץ, ליקויים מאותו יום וסיכום ----------

test('attachLogFile שומר קובץ משותף בקישור; getLog מחזיר את הפוסטים של אותו יום', () => {
  const s = withProject();
  const log = ok(s.call('saveLog', { projectId: s.project.id, ...sample() }, s.adminToken));
  const withFile = ok(s.call('attachLogFile', { id: log.id, base64: Buffer.from('%PDF-1.4').toString('base64'), mime: 'application/pdf' }, s.adminToken));
  assert.ok(withFile.fileId);
  assert.equal(s.gas.state.files.get(withFile.fileId)._sharing, 'ANYONE_WITH_LINK');
  assert.equal(s.call('attachLogFile', { id: log.id, base64: JPEG_B64, mime: 'text/plain' }, s.adminToken).code, 'BAD_REQUEST');

  ok(s.call('createPost', {
    projectId: s.project.id, type: 'issue', category: 'פיגומים', location: 'מערב', description: 'חסר מעקה בפיגום',
    photoIds: [photo(s, s.project.id)],
  }, s.adminToken));
  const got = ok(s.call('getLog', { id: log.id }, s.adminToken));
  assert.equal(got.posts.length, 1);
  assert.equal(got.posts[0].description, 'חסר מעקה בפיגום');

  const old = ok(s.call('saveLog', { projectId: s.project.id, ...sample({ date: '2026-01-01' }) }, s.adminToken));
  assert.equal(ok(s.call('getLog', { id: old.id }, s.adminToken)).posts.length, 0);
});

test('dashboard מציג את היומן האחרון, ועובד גם בגיליון ישן בלי לשונית יומנים', () => {
  const s = withProject();
  assert.equal(ok(s.call('dashboard', {}, s.adminToken)).projects[0].lastLog, null);
  ok(s.call('saveLog', { projectId: s.project.id, ...sample({ date: '2026-01-01' }) }, s.adminToken));
  const today = ok(s.call('saveLog', { projectId: s.project.id, ...sample() }, s.adminToken));
  ok(s.call('signLog', { id: today.id }, s.adminToken));
  assert.deepEqual(ok(s.call('dashboard', {}, s.adminToken)).projects[0].lastLog, { date: todayYmd(), status: 'signed' });

  const ss = s.gas.state.spreadsheet;
  ss.deleteSheet(ss.getSheetByName('DailyLogs'));
  s.ctx.bumpTables_(['DailyLogs']);
  const dash = ok(s.call('dashboard', {}, s.adminToken));
  assert.equal(dash.projects[0].lastLog, null);
});
