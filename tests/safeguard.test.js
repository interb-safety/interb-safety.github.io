/** ייבוא מ-Safeguard: המרה, חבילת העלאה, וסקריפט הייבוא מול שרת הדמה. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const { loadServer } = require('../dev/load-server');
const { convert, ymd } = require('../tools/safeguard/convert');
const { toSheet, OUT } = require('../tools/safeguard/to-sheet');

const cell = (key, data) => ({ data: { headerKey: key, display: { data } } });
const U = 'https://x.test/Image?id=';
const JPG = Buffer.from([0xff, 0xd8, 1, 2]);

function raw() {
  const worker = (wlid, over = {}) => ({
    wid: 1, wlid, site: 'אתר א',
    row: [['workerId', { data: { content: '0123' } }], ['contractor', { data: { content: 'קבלן' } }], ['activityStatus', { data: { list: [{ langCode: over.off ? 'notActive' : 'active' }] } }]],
    p: { firstName: 'Li', lastName: 'Wei', dateOfBirth: '1990-01-02', citizenship: 'China', passportPhoto: U + 'pass' + wlid, workerPhoto: U + 'face' + wlid },
    docs: [
      { label: 'VISA', recs: [
        { f: [['DateCertMigrantExp', 'Expiration Date', '2025-01-01T21:59:59.999Z'], ['file', '', [{ id: 1, url: U + 'old' }]]] },
        { f: [['DateCertMigrantExp', 'Expiration Date', '2026-12-29T22:00:00.000Z'], ['file', '', [{ id: 2, url: U + 'visa' + wlid }]]] }] },
      { label: 'Safety Induction Training', grp: 'required', status: 'valid', recs: [{ rec: { guidanceDate: '2026-01-01T00:00:00.000Z', guidanceExpiredDate: '2027-01-01T00:00:00.000Z' }, f: [] }] },
      { label: 'Work at Height Certificate', grp: 'required', status: 'missing', recs: [] },
    ],
  });
  const lists = {
    issueDataList: { rows: [{ id: 5, rowData: [cell('date', { content: '2026-03-26T08:51:33z' }), cell('site', { content: 'אתר א' }), cell('reporter', { content: 'דנה' }),
      cell('status', { langCode: 'Findings_Tour.status.2' }), cell('riskCategory', { content: 'סולמות' }), cell('description', { content: '=פתח' }),
      cell('deadLine', { content: '2026-03-27T18:00:00z' }), cell('DateTimeRepair', { content: '2026-03-28T10:00:00z' }), null] }] },
    inspectionDataList: { rows: ['pending', '2'].map((s, i) => ({ id: 70 + i, rowData: [cell('recordDate', { content: '2026-01-01T08:00:00z' }), cell('site', { content: 'אתר א' }), cell('inspectionType', { content: 'מבדק' }), cell('status', { langCode: 'x.status.' + s })] })) },
  };
  const issues = { 5: { formFields: [null, { key: 'photos', initialValue: [{ url: U + 'before' }] }],
    activityLog: [{ type: 'treated', createdAt: 2e12, actorName: 'יוסי', comments: 'טופל', imageUrls: [U + 'after'] }, { type: 'opened', createdAt: 1e12, actorName: 'דנה' }] } };
  const equipment = { 9: { id: 9, site: '', row: [], eq: { name: 'מנוף', isActive: true, isShutdown: false }, docs: [{ kind: 'cert', name: { text: 'ביטוח' }, exp: '2026-05-05T00:00:00.000Z', documents: [] }] } };
  return { workers: { 1: worker(1), 2: worker(2, { off: true }) }, modules: { lists, issues, incidents: {}, inspections: {}, equipment } };
}

test('המרה: תוקף אחרון, יום לפי ישראל, עובד זר, אישורים ובדיקות שלא בוצעו', () => {
  assert.equal(ymd('2026-12-29T22:00:00.000Z'), '2026-12-30');
  const d = convert(raw());
  const w = d.workers[0];
  assert.deepEqual(w.expiries, { 'תוקף אשרת עבודה': '2026-12-30', 'תוקף הדרכת בטיחות': '2027-01-01', 'תוקף עבודה בגובה': 'חסר' });
  assert.equal(w.foreign, true);
  assert.deepEqual(w.documents.filter((x) => x.current).map((x) => x.kind), ['cert', 'permit']);
  assert.deepEqual(d.workers.map((x) => x.active), [true, false]);
  assert.equal(d.equipment[0].projectName, 'ציוד ללא אתר');
  assert.equal(d.posts.length, 2);
  assert.deepEqual([d.posts[1].status, d.posts[1].closedBy, d.comments[0].kind], ['closed', 'יוסי', 'closed']);
});

test('חבילה וייבוא: הכול נכנס פעם אחת, ומסמכי עובדים נשארים פרטיים', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sg-'));
  fs.mkdirSync(path.join(dir, 'csv'));
  fs.mkdirSync(path.join(dir, 'files'));
  fs.writeFileSync(path.join(dir, 'csv', 'normalized.json'), JSON.stringify(convert(raw())));
  const manifest = {};
  ['pass1', 'visa1', 'before', 'after'].forEach((n) => { manifest[U + n] = n + '.jpg'; fs.writeFileSync(path.join(dir, 'files', n + '.jpg'), JPG); });
  fs.writeFileSync(path.join(dir, 'files', 'manifest.json'), JSON.stringify(manifest));
  const r = toSheet(dir);
  assert.deepEqual([r.files, r.missing, r.counts.Workers], [4, 0, 1]);

  const { ctx, call, gas } = loadServer();
  const logs = [];
  ctx.Logger = { log: (x) => logs.push(String(x)) };
  ctx.SpreadsheetApp.flush = ctx.SpreadsheetApp.flush || (() => {});
  ctx.SETUP_ADMIN = { name: 'מנהל', phone: '0500000000', pin: '1234' };
  ctx.setup();
  // fakes: תיקיית המקור ב-Drive, קריאת CSV ופתיחת ZIP
  const src = ctx.DriveApp.createFolder(OUT);
  const FolderProto = Object.getPrototypeOf(src);
  FolderProto.getFilesByName = FolderProto.getFilesByName || function (name) {
    const it = this.getFiles();
    const found = [];
    while (it.hasNext()) { const f = it.next(); if (f.getName() === name) found.push(f); }
    return { hasNext: () => found.length > 0, next: () => found.shift() };
  };
  FolderProto.getFoldersByName = FolderProto.getFoldersByName || function (name) {
    const found = [...gas.state.folders.values()].filter((d) => d._parentId === this._id && d._name === name);
    return { hasNext: () => found.length > 0, next: () => found.shift() };
  };
  const FileProto = Object.getPrototypeOf(src.createFile(ctx.Utilities.newBlob([1], 'x', 'x')));
  FileProto.getSharingAccess = FileProto.getSharingAccess || function () { return this._sharing || 'PRIVATE'; };
  ctx.DriveApp.Access.PRIVATE = ctx.DriveApp.Access.PRIVATE || 'PRIVATE';
  for (const f of fs.readdirSync(r.out)) src.createFile(ctx.Utilities.newBlob([...fs.readFileSync(path.join(r.out, f))], 'application/octet-stream', f));
  const BlobProto = Object.getPrototypeOf(ctx.Utilities.newBlob([1], 'x', 'x'));
  BlobProto.getDataAsString = function () { return Buffer.from(this.getBytes()).toString('utf8'); };
  BlobProto.setContentType = BlobProto.setContentType || function (m) { this._type = m; return this; };
  ctx.Utilities.parseCsv = (t) => t.split('\r\n').map((l) => l.slice(1, -1).split('","').map((c) => c.replace(/""/g, '"')));
  ctx.Utilities.unzip = (b) => {
    const z = Buffer.from(b.getBytes());
    const out = [];
    for (let i = 0; z.readUInt32LE(i) === 0x04034b50;) {
      const size = z.readUInt32LE(i + 18);
      const n = z.readUInt16LE(i + 26);
      out.push(ctx.Utilities.newBlob([...z.subarray(i + 30 + n, i + 30 + n + size)], 'x', z.subarray(i + 30, i + 30 + n).toString()));
      i += 30 + n + size;
    }
    return out;
  };
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../tools/safeguard/import.gs'), 'utf8'), ctx);
  ctx.sg1_projects();
  assert.throws(() => ctx.sg3_import(), /חסרים 4/);
  for (let i = 0; i < 10; i++) ctx.sg2_files();
  ctx.sg3_import();
  ctx.sg3_import(); // הרצה חוזרת לא מכפילה
  const last = JSON.parse(logs[logs.length - 1]);
  assert.deepEqual([last.counts.Workers, last.counts.Equipment, last.counts.Posts, last.counts.Comments, last.workerFiles, last.sampleNotPrivate], [1, 1, 2, 1, 2, 0]);

  // שמות לתעודות שכבר יובאו
  fs.mkdirSync(path.join(dir, 'deploy'));
  // תחיליות של 8 תווים: בנתונים האמיתיים השמות ארוכים, וכאן "pass1.jpg" ו-"visa1.jpg"
  const { code, count } = require('../tools/safeguard/labels').build(dir);
  assert.equal(count, 2);
  vm.runInContext(code, ctx);
  ctx.sgl_labels();
  assert.deepEqual(JSON.parse(logs[logs.length - 1]), { files: 2, workers: 1, labeled: 2, unnamed: 0, changed: 1 });
  ctx.sgl_labels();
  assert.equal(JSON.parse(logs[logs.length - 1]).changed, 0, 'הרצה חוזרת לא משנה כלום');
  const adminToken = call('login', { phone: '0500000000', pin: '1234' }).data.token;
  const projectId = ctx.readRows_('Projects').find((p) => p.name === 'אתר א').id;
  const w = call('listRecords', { kind: 'workers', projectId }, adminToken).data.records[0];
  assert.deepEqual([w.docLabels[w.certIds[0]], w.docLabels[w.permitIds[0]]], ['תעודה מזהה', 'אשרת עבודה']);

  assert.equal(ctx.readRows_('Categories').filter((c) => c.name === 'מבדק בטיחות').length, 1);
  const token = call('login', { phone: '0500000000', pin: '1234' }).data.token;
  const project = ctx.readRows_('Projects').find((p) => p.name === 'אתר א');
  const list = call('listRecords', { kind: 'workers', projectId: project.id }, token).data.records;
  assert.equal(list[0].values.id_number, '0123');
  assert.equal(list[0].values.birth_date, '1990-01-02');
  assert.equal(list[0].expiries['תוקף אשרת עבודה'], '2026-12-30');
  assert.equal(list[0].color, 'red'); // אישור חובה חסר לא נראה תקין
  assert.equal(call('getWorkerDoc', { workerId: list[0].id, fileId: list[0].permitIds[0] }, token).data.mime, 'image/jpeg');
  const issue = ctx.readRows_('Posts').find((p) => p.type === 'issue');
  assert.equal(gas.state.files.get(issue.photo_ids)._sharing, 'ANYONE_WITH_LINK');
});
