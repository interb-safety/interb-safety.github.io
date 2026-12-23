/** העברת יומנים מ-Cemento לגיליון האמיתי: CSV + תיקיית PDF → הדבקה בגיליון → השלמת מזהים, שמות החותמים וחיבור הקבצים. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { boot, ok } = require('./helpers');
const { toSheet, FILES_FOLDER } = require('../tools/cemento/to-sheet');

const PROJECT = 'פרויקט בדיקה';

const log = (extra) => ({
  projectName: PROJECT, cementoId: 'c1', date: '2025-10-29', serial: 844, status: 'approved',
  workStart: '06:00', workEnd: '18:00', weather: 'שמשי', weatherNote: '',
  officials: { projectManager: ['דנה'], safetyAssistant: [], signedForeman: ['יוסי'], foreman: ['יוסי', 'רון'], additional: [] },
  contractors: [{ company: 'פיגומים בע"מ', trade: 'פיגומים', workers: 6, description: 'פירוק, צד מערב', location: '' }],
  totalWorkers: 6, tools: [], pourings: [{ element: 'תקרה', concrete: 'ב-30', quantity: 8, approvalUris: ['https://x/approval'] }],
  notes: [{ type: 'כללי', text: '=SUM(A1) "ציטוט"' }],
  author: 'יוסי', createdAt: '2025-10-29T16:00:00.000Z', signedBy: ['יוסי', 'דנה'], signatureUris: [], pdfUri: 'https://x/log.pdf',
  ...extra,
});

/** תיקיית ייצוא מדומה: normalized.json, manifest.json וקובץ PDF אחד. */
function exportDir() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tosheet-'));
  fs.mkdirSync(path.join(dir, 'csv'));
  fs.mkdirSync(path.join(dir, 'files', 'dailylogs'), { recursive: true });
  const logs = [log(), log({ cementoId: 'c2', date: '2025-10-30', serial: 845, status: 'draft', signedBy: [], pdfUri: '' })];
  fs.writeFileSync(path.join(dir, 'csv', 'normalized.json'), JSON.stringify({ dailyLogs: logs }));
  fs.writeFileSync(path.join(dir, 'files', 'dailylogs', 'a.pdf'), '%PDF-1.4 test');
  fs.writeFileSync(path.join(dir, 'files', 'manifest.json'), JSON.stringify({ 'https://x/log.pdf': 'dailylogs/a.pdf' }));
  return dir;
}

/** קורא CSV פשוט (כמו שגוגל שיטס קורא אותו בייבוא). */
function parseCsv(text) {
  const rows = [];
  let row = [];
  let cell = '';
  let q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) {
      if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++; } else if (ch === '"') q = false; else cell += ch;
    } else if (ch === '"') q = true;
    else if (ch === ',') { row.push(cell); cell = ''; } else if (ch === '\n') { row.push(cell.replace(/\r$/, '')); rows.push(row); row = []; cell = ''; } else cell += ch;
  }
  return rows;
}

test('to-sheet: CSV בעמודות DailyLogs, שם פרויקט ושמות חותמים, PDF בשם שהשרת מזהה', () => {
  const dir = exportDir();
  const { counts } = toSheet(dir);
  assert.deepEqual(counts, [{ project: PROJECT, logs: 2, pdf: 1 }]);
  const [header, first, second] = parseCsv(fs.readFileSync(path.join(dir, 'sheet', 'DailyLogs.csv'), 'utf8').replace(/^\uFEFF/, ''));
  const row = Object.fromEntries(header.map((h, i) => [h, first[i]]));
  assert.equal(row.id, '');
  assert.equal(row.project_id, PROJECT);
  assert.equal(row.log_date, '2025-10-29');
  assert.equal(row.signed_by, 'יוסי');
  assert.equal(row.approved_by, 'דנה');
  assert.deepEqual(JSON.parse(row.officials).foreman, ['יוסי', 'רון']);
  assert.equal(JSON.parse(row.pourings)[0].approvalUris, undefined);
  assert.equal(second[header.indexOf('status')], 'draft');
  assert.equal(second[header.indexOf('signed_by')], '');
  assert.ok(fs.existsSync(path.join(dir, 'sheet', FILES_FOLDER, PROJECT, '2025-10-29 #844.pdf')));
});

test('גיליון: שורות שהודבקו מקבלות מזהה ופרויקט, החותמים מוצגים בשמם, linkLogFiles מחבר את ה-PDF', () => {
  const dir = exportDir();
  toSheet(dir);
  const [header, ...rows] = parseCsv(fs.readFileSync(path.join(dir, 'sheet', 'DailyLogs.csv'), 'utf8').replace(/^\uFEFF/, ''));

  const s = boot();
  const project = ok(s.call('saveProject', { name: PROJECT, address: '', active: true }, s.adminToken));
  const sheet = s.sheet('DailyLogs');
  assert.deepEqual(header, sheet.getRange(1, 1, 1, header.length).getValues()[0]);
  rows.forEach((r) => sheet.appendRow(r));

  const list = ok(s.call('listLogs', { projectId: project.id }, s.adminToken));
  assert.equal(list.total, 2);
  const approved = list.logs.find((l) => l.serial === 844);
  assert.match(approved.id, /^r[0-9a-f]{11}$/);
  assert.equal(approved.status, 'approved');
  assert.equal(approved.signedByName, 'יוסי');
  assert.equal(approved.approvedByName, 'דנה');
  assert.equal(approved.fileId, '');

  const full = ok(s.call('getLog', { id: approved.id }, s.adminToken)).log;
  assert.equal(full.notes[0].text, '=SUM(A1) "ציטוט"');
  assert.equal(full.contractors[0].description, 'פירוק, צד מערב');

  const dash = ok(s.call('dashboard', {}, s.adminToken));
  assert.equal(dash.projects.find((p) => p.id === project.id).lastLog.date, '2025-10-30');

  // התיקייה שנגררה ל-Drive
  const { DriveApp, Utilities } = s.gas.globals;
  const folder = DriveApp.createFolder(FILES_FOLDER).createFolder(PROJECT);
  const pdf = folder.createFile(Utilities.newBlob([37, 80, 68, 70], 'application/pdf', '2025-10-29 #844.pdf'));
  folder.createFile(Utilities.newBlob([1], 'application/pdf', 'קובץ אחר.pdf'));
  const first = s.ctx.linkLogFiles();
  assert.equal(first.linked, 1);
  assert.equal(first.unmatched, 1);
  assert.equal(first.timedOut, false);
  assert.equal(ok(s.call('getLog', { id: approved.id }, s.adminToken)).log.fileId, pdf.getId());
  assert.equal(pdf._sharing, 'ANYONE_WITH_LINK');

  // הרצה חוזרת לא משנה יומן שכבר יש לו קובץ
  assert.equal(s.ctx.linkLogFiles().linked, 0);
});

test('linkLogFiles: הודעה ברורה כשאין תיקייה ב-Drive', () => {
  const s = boot();
  assert.throws(() => s.ctx.linkLogFiles(), /לא נמצאה ב-Drive תיקייה/);
});
