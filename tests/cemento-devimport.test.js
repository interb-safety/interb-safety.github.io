/** טעינת ייצוא Cemento לשרת הפיתוח. נתונים בדויים בלבד. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { loadServer } = require('../dev/load-server');
const { importCemento } = require('../dev/import-cemento');

const JPG = 'https://files.example/a.jpg?s=1';
const PDF = 'https://files.example/r.pdf?s=1';

function exportDir() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cemento-'));
  fs.mkdirSync(path.join(dir, 'csv'));
  fs.mkdirSync(path.join(dir, 'files', 'photos'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'files', 'reports'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'files', 'photos', 'a.jpg'), Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]));
  fs.writeFileSync(path.join(dir, 'files', 'reports', 'r.pdf'), Buffer.from('%PDF-1.4 fake'));
  fs.writeFileSync(path.join(dir, 'files', 'manifest.json'), JSON.stringify({ [JPG]: 'photos/a.jpg', [PDF]: 'reports/r.pdf' }));
  const P = 'פרויקט בדוי';
  const data = {
    projects: [{ cementoId: '-p', name: P, address: 'רחוב 1, עיר', coverUri: '' }],
    workers: [
      { projectName: P, name: 'עובד פעיל', idNumber: '1', employer: 'קבלן', phone: '050', profession: 'טפסן', citizenship: 'ישראלי', active: true, expelled: false, photoUri: '', expiries: { 'תוקף עבודה בגובה': '2030-01-01', 'תוקף הדרכת אתר': '2020-01-01' } },
      { projectName: P, name: 'עובד לא פעיל', active: false, expelled: false, expiries: {} },
    ],
    equipment: [{ projectName: P, name: 'גנרטור', type: 'גנרטור', serial: 'G1', active: true, photoUris: [], expiries: { 'תוקף תסקיר - 6 חודשים': '2030-02-01' } }],
    posts: [
      { projectName: P, cementoId: 'i1', type: 'issue', group: 'safety_task', category: 'סולמות', location: 'קומה 1', description: 'סולם שבור', author: 'דנה', createdAt: '2025-01-02T08:00:00.000Z', assignee: 'יוסי', responsible: 'קבלן', severity: 'סיכון בינוני', dueDate: '2025-01-05', status: 'closed', closedBy: 'דנה', closedAt: '2025-01-04T08:00:00.000Z', photoUris: [JPG] },
      { projectName: P, cementoId: 'd1', type: 'doc', group: 'safety_record', category: 'בטיחות', location: '', description: 'תיעוד', author: 'יוסי', createdAt: '2025-01-03T08:00:00.000Z', status: '', photoUris: [JPG] },
      { projectName: P, cementoId: 'g1', type: 'doc', group: 'record', category: 'כללי', description: 'תיעוד כללי שלא קשור לבטיחות', author: 'יוסי', createdAt: '2025-01-03T08:00:00.000Z', status: '', photoUris: [] },
    ],
    comments: [
      { projectName: P, postCementoId: 'i1', kind: 'comment', author: 'יוסי', createdAt: '2025-01-03T09:00:00.000Z', text: 'בטיפול', photoUris: [] },
      { projectName: P, postCementoId: 'i1', kind: 'closed', author: 'דנה', createdAt: '2025-01-04T08:00:00.000Z', text: '', photoUris: [JPG] },
    ],
    reports: [{ projectName: P, reportDate: '2025-01-10', uri: PDF, author: 'דנה' }],
    dailyLogs: [
      {
        projectName: P, cementoId: 'L1', date: '2025-01-02', serial: 41, status: 'approved', workStart: '06:00', workEnd: '18:00',
        weather: 'בהיר', weatherNote: '', officials: { projectManager: ['דנה'], signedForeman: ['יוסי'], foreman: ['יוסי'], safetyAssistant: [], additional: [] },
        contractors: [{ company: 'קבלן', trade: 'טפסנות', workers: 6, description: 'תקרה', location: 'קומה 1' }], totalWorkers: 6,
        tools: [], pourings: [{ element: 'תקרה', location: '', concrete: 'ב-30', quantity: 40, pump: '', labTest: '', constructorArrived: true, description: '', approvalUris: ['x'] }],
        notes: [{ type: 'בטיחות', text: 'תדריך' }], author: 'יוסי', createdAt: '2025-01-02T15:00:00.000Z', signedBy: ['יוסי', 'דנה'], pdfUri: PDF,
      },
      {
        projectName: P, cementoId: 'L2', date: '2025-01-03', serial: 42, status: 'draft', workStart: '', workEnd: '', weather: '', weatherNote: '',
        officials: { projectManager: [], signedForeman: [], foreman: [], safetyAssistant: [], additional: [] },
        contractors: [], totalWorkers: 0, tools: [], pourings: [], notes: [], author: 'יוסי', createdAt: '2025-01-03T15:00:00.000Z', signedBy: [], pdfUri: '',
      },
    ],
  };
  fs.writeFileSync(path.join(dir, 'csv', 'normalized.json'), JSON.stringify(data));
  return dir;
}

test('טעינה לשרת הפיתוח: פרויקט, עובדים פעילים, ציוד, פוסטי בטיחות, תגובות ודוח', () => {
  const s = loadServer();
  const { admin } = importCemento(s, { dir: exportDir() });
  const login = s.call('login', { phone: admin.phone, pin: admin.pin });
  assert.equal(login.ok, true);
  const token = login.data.token;
  const call = (a, p) => {
    const r = s.call(a, p, token);
    assert.equal(r.ok, true, JSON.stringify(r));
    return r.data;
  };

  const dash = call('dashboard');
  assert.equal(dash.projects.length, 1);
  const pid = dash.projects[0].id;

  const workers = call('listRecords', { kind: 'workers', projectId: pid });
  assert.equal(workers.records.length, 1, 'רק עובדים פעילים');
  assert.ok(workers.expiryColumns.includes('תוקף עבודה בגובה'));
  assert.ok(workers.expiryColumns.includes('תוקף הדרכת אתר'));
  assert.equal(workers.records[0].color, 'red', 'הדרכת אתר פגה');
  assert.match(workers.records[0].values.notes, /טפסן/);

  const eq = call('listRecords', { kind: 'equipment', projectId: pid });
  assert.equal(eq.records[0].expiries['תוקף תסקיר - 6 חודשים'], '2030-02-01');

  const { posts } = call('listPosts', { projectId: pid });
  assert.equal(posts.length, 2, 'רק פוסטים של בטיחות');
  const issue = posts.find((p) => p.type === 'issue');
  assert.equal(issue.status, 'closed');
  assert.equal(issue.authorName, 'דנה');
  assert.equal(issue.closedByName, 'דנה');
  assert.equal(issue.createdAt, '2025-01-02T08:00:00.000Z');
  assert.equal(issue.photoIds.length, 1);
  assert.equal(issue.commentCount, 2);

  const logs = call('listLogs', { projectId: pid });
  assert.deepEqual(logs.logs.map((l) => [l.date, l.serial, l.status]), [['2025-01-03', 42, 'draft'], ['2025-01-02', 41, 'approved']]);
  const full = call('getLog', { id: logs.logs[1].id }).log;
  assert.equal(full.signedByName, 'יוסי');
  assert.equal(full.approvedByName, 'דנה');
  assert.deepEqual(full.officials.foreman, ['יוסי'], 'מנהל עבודה חתום ומנהל עבודה מתאחדים');
  assert.equal(full.contractors[0].workers, 6);
  assert.equal(full.pourings[0].approvalUris, undefined, 'קישורים חתומים לא נשמרים');
  assert.ok(full.fileId, 'ה-PDF צורף');
  assert.equal(call('getLog', { id: full.id }).posts.length, 1, 'הליקוי מאותו יום');
  assert.deepEqual(dash.projects[0].lastLog, { date: '2025-01-03', status: 'draft' });

  const detail = call('getPost', { id: issue.id });
  assert.deepEqual(detail.comments.map((c) => c.kind).sort(), ['closed', 'comment']);

  const reports = call('listReports', { projectId: pid });
  const list = reports.reports || reports;
  assert.equal(list.length, 1);
});
