/** ממיר הייצוא מ-Cemento. כל הנתונים כאן בדויים. */
const test = require('node:test');
const assert = require('node:assert/strict');
const { decodeTransit } = require('../tools/cemento/transit');
const { convertCache, toCsv, ymdUtc, dmy } = require('../tools/cemento/convert');

const PID = '-P_1'; // מזהי Cemento יכולים להכיל קו תחתון
const DAY = 86400000;
const utc = (ymd) => Date.parse(ymd + 'T00:00:00Z');

/** בונה קובץ מטמון מינימלי באותו מבנה שהדפדפן שומר. */
function fixture() {
  const coll = (name, items) => ({
    [`${PID}_${name}_0`]: { collectionName: name, projectId: PID, id: `${PID}_${name}_0`, page: 0, data: JSON.stringify(items) },
  });
  const tr = (obj) => ({ id: 'x', data: JSON.stringify(obj) });
  const props = {
    employeesInfo: {
      '-company': { type: 'SelectionList', values: [{ id: '-c1', title: { he: 'קבלן לדוגמה' } }] },
      '-professions': { type: 'SelectionList', values: [{ id: '2005', title: { he: 'עוזר מנהל עבודה' } }] },
      '-citizenship': { type: 'SelectionList', values: [{ id: '-il', title: { he: 'ישראלי' } }] },
      '-heightCertification': { type: 'Certification', title: { he: 'עבודה בגובה' } },
      '-siteTrainingCertificate': { type: 'Certification', title: { he: 'הדרכת אתר' } },
      '-stayAndWorkCertificateDate': { type: 'Date', title: { he: 'תוקף אישור עבודה ושהייה בתחומי הארץ' } },
      '-birth': { type: 'Date', title: { he: 'תאריך לידה' } },
    },
    equipmentInfo: {
      '-equipmentTypes': { type: 'SelectionList', values: [{ id: '-gen', title: { he: 'גנרטור' } }] },
      '-equipmentCheckSix': { type: 'Certification', title: { he: 'תסקיר - 6 חודשים' } },
    },
    postsInfo: {},
    formsInfo: {
      '-weather': { type: 'SelectionList', values: [{ id: '-w1', title: { he: 'בהיר' } }] },
      '-companyJobTrade': { type: 'SelectionList', values: [{ id: '1167', title: { he: 'טפסנות' } }] },
      '-toolsToolName': { type: 'SelectionList', values: [{ id: '-t1', title: { he: 'מחפרון' } }] },
      '-toolsToolCompany': { type: 'SelectionList', values: [] },
      '-pouringsPouringElement': { type: 'SelectionList', values: [{ id: '-e1', title: { he: 'תקרה' } }] },
      '-pouringsPouringBetonType': { type: 'SelectionList', values: [{ id: '-b30', title: { he: 'ב-30' } }] },
      '-commentsTypeOfComment': { type: 'SelectionList', values: [{ id: '-n1', title: { he: 'בטיחות' } }] },
    },
  };
  const members = ['~#iM', ['u|1', ['~#iR', ['^ ', 'n', 'member', 'v', ['^ ', 'id', 'u|1', 'displayName', 'דנה בודקת',
    'projects', ['^ ', PID, ['^ ', 'companyId', 'co1']]]]],
  'u|2', ['^1', ['^ ', 'n', 'member', 'v', ['^ ', 'id', 'u|2', 'displayName', 'יוסי מבצע', 'projects', ['^ ', PID, ['^ ', 'companyId', 'co1']]]]]]];
  const trades = ['~#iM', ['1038', ['~#iR', ['^ ', 'n', 'trade', 'v', ['^ ', 'id', '1038', 'title', ['^ ', 'he', 'בטיחות']]]]]];
  const subs = ['~#iM', ['1038', ['~#iM', ['10380009', ['~#iR', ['^ ', 'n', 'sub', 'v', ['^ ', 'id', '10380009', 'title', ['^ ', 'he', 'גידור מפני נפילה']]]]]]]];
  const buildings = ['~#iOM', ['-b1', ['~#iR', ['^ ', 'n', 'building', 'v', ['^ ', 'id', '-b1', 'title', 'בניין A']]]]];
  const floors = ['~#iOM', ['-b1', ['~#iOM', ['-fm1', ['~#iR', ['^ ', 'n', 'floor', 'v', ['^ ', 'id', '-fm1', 'num', -1, 'description', '-1']]], '-f3', ['~#iR', ['^ ', 'n', 'floor', 'v', ['^ ', 'id', '-f3', 'num', 3, 'description', 'קומה ג ']]]]]]];

  const employees = [
    {
      id: 'e1', isDeleted: false, dynamicData: {
        '-fullName': 'פלוני אלמוני', '-idNumber': '000000018', '-cellPhoneNumber': '0500000001',
        '-company': { '-c1': '-c1' }, '-professions': { 2005: '2005' }, '-citizenship': { '-il': '-il' },
        '-isActive': true, '-birth': utc('1990-10-17'),
        '-employeeImage': { uri: 'https://files.example/emp1.jpg' },
        '-heightCertification': [
          { certificationTTL: utc('2024-01-01') - 1, signatureTS: utc('2023-01-01') },
          { certificationTTL: utc('2026-06-30') + DAY - 1, signatureTS: utc('2025-06-30') },
        ],
        '-siteTrainingCertificate': [{ certificationTTL: utc('2027-01-23'), signatureTS: utc('2026-01-23') }],
        '-stayAndWorkCertificateDate': utc('2026-12-31'),
      },
    },
    { id: 'e2', isDeleted: false, dynamicData: { '-fullName': 'עובד לשעבר', '-isActive': false, '-isExpelled': true } },
    { id: 'e3', isDeleted: true, dynamicData: { '-fullName': 'נמחק', '-isActive': true } },
  ];
  const equipment = [{
    id: 'q1', isDeleted: false, dynamicData: {
      '-equipmentDetails': 'גנרטור 50 קילוואט', '-equipmentTypes': { '-gen': '-gen' }, '-equipmentCatalogNumber': 'G-77',
      '-ML8MKVI80GhmZ-83BMB': true, '-equipmentCheckSix': [{ certificationTTL: utc('2027-02-01') }],
      '-MJ82RFKm8UdSpVOAg5C': [{ uri: 'https://files.example/gen.jpg' }],
    },
  }];
  const posts = [
    {
      id: 'p1', projectId: PID, title: 'חסר מעקה בקומה 3', createdAt: Date.parse('2025-04-16T07:30:00Z'), owner: { id: 'u|1' },
      trade: { id: '1038' }, subCategory: { id: '10380009' }, isIssue: true, issueState: 100, severity: 2,
      dueDate: Date.parse('2025-04-19T07:30:00Z'), assignTo: { id: 'u|2' },
      location: { building: { id: '-b1' }, floor: { id: '-f3', num: 3 } },
      images: { a: { uri: 'https://files.example/p1a.jpg' }, b: { uri: 'https://files.example/p1b.jpg' } },
      dynamicData: { groups: { safety_task: 'safety_task' } },
    },
    {
      id: 'p2', projectId: PID, title: 'תיעוד הדרכה', createdAt: Date.parse('2025-05-01T06:00:00Z'), owner: { id: 'u|2' },
      trade: { id: '1038' }, location: { building: { id: '-b1' }, floor: { id: '-fm1', num: -1 } }, dynamicData: { groups: { safety_record: 'safety_record' } },
    },
    { id: 'p3', projectId: PID, title: 'נמחק', isDeleted: true, createdAt: 1, owner: { id: 'u|1' }, dynamicData: { groups: { safety_task: 'x' } } },
  ];
  const comments = [
    { id: 'c1', parentId: 'p1', owner: { id: 'u|2' }, createdAt: Date.parse('2025-04-17T08:00:00Z'), content: 'הותקן מעקה', images: [{ uri: 'https://files.example/c1.jpg' }], isDeleted: false },
    { id: 'c0', parentId: 'p1', owner: { id: 'u|2' }, createdAt: Date.parse('2025-04-17T07:00:00Z'), type: 'status', action: 'update', data: { status: 200 }, changes: { issueState: { after: 200 } }, isDeleted: false },
    { id: 'c2', parentId: 'p1', owner: { id: 'u|1' }, createdAt: Date.parse('2025-04-18T09:00:00Z'), type: 'status', action: 'update', data: { status: 100 }, isDeleted: false },
    { id: 'c3', parentId: 'p1', owner: { id: 'u|1' }, createdAt: Date.parse('2025-04-18T10:00:00Z'), type: 'status', action: 'update', data: { status: 300 }, changes: { issueState: { before: 100, after: 300 } }, isDeleted: false },
    { id: 'c4', parentId: 'p1', owner: { id: 'u|1' }, createdAt: Date.parse('2025-04-18T11:00:00Z'), type: 'status', action: 'update', data: { status: 100 }, isDeleted: false },
  ];
  const forms = [
    { id: 'f1', type: 'safety', formTemplateId: '-T1', reportDate: utc('2026-06-01'), uri: 'https://files.example/r1.pdf', generator: { id: 'u|1' }, status: 100 },
    { id: 'f2', type: 'safety', formTemplateId: '-T1', reportDate: utc('2026-06-02'), generator: { id: 'u|1' }, status: 50 },
    {
      id: 'd1', type: 'dailyReport', formTemplateId: '-dailyReportForm', reportDate: utc('2026-06-03'), status: 100,
      uri: 'https://files.example/daily1.pdf', generator: { id: 'u|2' }, createdTS: Date.parse('2026-06-03T15:00:00Z'),
      signatures: { s1: { id: 's1', uri: 'https://files.example/sig1.png', user: { id: 'u|2', displayName: 'יוסי מבצע' } } },
      dynamicData: {
        '-formSerialNumber': 12,
        '-siteWorkingHours': { startTS: Date.parse('2021-10-04T03:00:00Z'), endTS: Date.parse('2021-10-04T15:00:00Z') },
        '-weather': { '-w1': '-w1' },
        '-officialsProjectManager': { 'u|1': 'u|1' },
        '-officialsSignedForman': { 'u|2': 'u|2' },
        '-arrayOfArrayOfCompanyJobComplex': {
          k2: { id: 'k2', ordinalNo: 2, title: { co1: 'co1' }, data: {} },
          k1: { id: 'k1', ordinalNo: 1, title: { co1: 'co1' }, data: {
            j1: { id: 'j1', ordinalNo: 1, data: { '-companyJobTrade': { 1167: '1167' }, '-companyJobNumberOfWorkers': '6', '-companyJobDescription': 'טפסנות  תקרה', '-companyJobLocation': { '-f3': '-f3' } } },
            j2: { id: 'j2', ordinalNo: 2, data: { '-companyJobTrade': { 1038: '1038' }, '-companyJobNumberOfWorkers': '2' } },
          } },
        },
        '-toolsArrayOfToolsComplex': { t1: { id: 't1', ordinalNo: 1, data: { '-toolsToolName': { '-t1': '-t1' }, '-toolsToolCompany': { co1: 'co1' }, '-toolsToolAmount': '1', '-toolsToolJobDescription': 'חפירה' } } },
        '-pouringsArrayOfPouringComplex': { p1: { id: 'p1', ordinalNo: 1, data: { '-pouringsPouringElement': { '-e1': '-e1' }, '-pouringsPouringBetonType': { '-b30': '-b30' }, '-pouringsPouringQuantity': '42.5', '-pouringsPouringConstructorArrived': true, '-pouringsPouringLocation': { '-b1': '-b1' } } } },
        '-commentsArrayOfCommentsComplex': { n1: { id: 'n1', ordinalNo: 1, data: { '-commentsTypeOfComment': { '-n1': '-n1' }, '-commentsJobDescription': 'נבדק גידור' } }, n2: { id: 'n2', ordinalNo: 2, data: {} } },
        groups: { dailyReport: 'dailyReport' },
      },
    },
  ];
  const projects = [{ id: PID, title: 'פרויקט לדוגמה', dynamicData: { '-siteCity': 'עיר', '-siteStreetPO': 'רחוב 1' } }];
  return {
    exportedAt: '2026-12-22T00:00:00Z',
    stores: {
      dexieCementoPersistance: {
        ...coll('projects', projects), ...coll('employees', employees), ...coll('equipment', equipment),
        ...coll('posts', posts), ...coll('comments', comments), ...coll('forms', forms),
        global_companies_0: { data: JSON.stringify([{ id: 'co1', name: 'חברת ביצוע בע"מ' }]) },
      },
      MyDatabase: {
        [`@propertiesTypes_projectProperties:${PID}`]: { data: props },
        '@members_map:global': tr(members),
        '@trades_map:global': tr(trades),
        '@quasiStatics_subCategoriesMap:global': tr(subs),
        [`@buildings_map:${PID}`]: tr(buildings),
        [`@floors_map:${PID}`]: tr(floors),
      },
    },
  };
}

test('transit: מפה, מטמון מפתחות ורשומות Immutable', () => {
  const out = decodeTransit(['~#iM', ['a', ['~#iR', ['^ ', 'n', 'r', 'v', ['^ ', 'title', 'x', 'count', 1]]],
    'b', ['^1', ['^ ', 'n', 'r', 'v', ['^ ', '^2', 'y', '^3', 2]]]]]);
  assert.deepEqual(out, { a: { title: 'x', count: 1 }, b: { title: 'y', count: 2 } });
});

test('transit: מחרוזות עם בריחה', () => {
  assert.deepEqual(decodeTransit(['^ ', 'a', '~~tilde', 'b', '~^caret', 'c', '~:kw']), { a: '~tilde', b: '^caret', c: 'kw' });
});

test('תאריכים: UTC ופורמט יום/חודש/שנה', () => {
  assert.equal(ymdUtc(utc('2026-06-30') + DAY - 1), '2026-06-30');
  assert.equal(dmy('2026-06-30'), '30/06/2026');
  assert.equal(dmy(''), '');
});

test('עובדים: שם, מעסיק, מקצוע, פעיל, ותוקף אחרון לכל אישור', () => {
  const out = convertCache(fixture());
  assert.equal(out.projects.length, 1);
  assert.equal(out.projects[0].name, 'פרויקט לדוגמה');
  assert.equal(out.projects[0].address, 'רחוב 1, עיר');
  assert.equal(out.workers.length, 2, 'עובד שנמחק לא נכלל');
  const w = out.workers.find((x) => x.cementoId === 'e1');
  assert.equal(w.projectName, 'פרויקט לדוגמה');
  assert.equal(w.name, 'פלוני אלמוני');
  assert.equal(w.employer, 'קבלן לדוגמה');
  assert.equal(w.profession, 'עוזר מנהל עבודה');
  assert.equal(w.citizenship, 'ישראלי');
  assert.equal(w.birthDate, '1990-10-17');
  assert.equal(w.active, true);
  assert.equal(w.photoUri, 'https://files.example/emp1.jpg');
  assert.deepEqual(w.expiries, {
    'תוקף עבודה בגובה': '2026-06-30',
    'תוקף הדרכת אתר': '2027-01-23',
    'תוקף אישור עבודה ושהייה בתחומי הארץ': '2026-12-31',
  });
  const gone = out.workers.find((x) => x.cementoId === 'e2');
  assert.equal(gone.active, false);
  assert.equal(gone.expelled, true);
});

test('ציוד: סוג, מזהה, פעיל ותוקף תסקיר', () => {
  const [q] = convertCache(fixture()).equipment;
  assert.equal(q.name, 'גנרטור 50 קילוואט');
  assert.equal(q.type, 'גנרטור');
  assert.equal(q.serial, 'G-77');
  assert.equal(q.active, true);
  assert.deepEqual(q.photoUris, ['https://files.example/gen.jpg']);
  assert.deepEqual(q.expiries, { 'תוקף תסקיר - 6 חודשים': '2027-02-01' });
});

test('ליקוי סגור: קטגוריה, מיקום, אחראי, תמונות וסגירה מתוך התגובות', () => {
  const out = convertCache(fixture());
  assert.equal(out.posts.length, 2, 'פוסט שנמחק לא נכלל');
  const p = out.posts.find((x) => x.cementoId === 'p1');
  assert.equal(p.type, 'issue');
  assert.equal(p.group, 'safety_task');
  assert.equal(p.category, 'גידור מפני נפילה');
  assert.equal(p.location, 'בניין A / קומה ג');
  assert.equal(p.description, 'חסר מעקה בקומה 3');
  assert.equal(p.author, 'דנה בודקת');
  assert.equal(p.assignee, 'יוסי מבצע');
  assert.equal(p.responsible, 'חברת ביצוע בע"מ');
  assert.equal(p.severity, 'סיכון בינוני');
  assert.equal(p.status, 'closed');
  assert.equal(p.createdAt, '2025-04-16T07:30:00.000Z');
  assert.equal(p.dueDate, '2025-04-19');
  assert.equal(p.closedBy, 'דנה בודקת');
  assert.equal(p.closedAt, '2025-04-18T11:00:00.000Z', 'הסגירה האחרונה');
  assert.deepEqual(p.photoUris, ['https://files.example/p1a.jpg', 'https://files.example/p1b.jpg']);
  const doc = out.posts.find((x) => x.cementoId === 'p2');
  assert.equal(doc.type, 'doc');
  assert.equal(doc.status, '');
  assert.equal(doc.category, 'בטיחות');
  assert.equal(doc.location, 'בניין A / קומה -1', 'קומה שתיאורה רק מספר');
});

test('תגובות: טקסט ותמונות, ושינוי סטטוס הופך לסגירה', () => {
  const { comments } = convertCache(fixture());
  assert.deepEqual(comments.map((c) => [c.postCementoId, c.kind, c.author, c.text]), [
    ['p1', 'comment', 'יוסי מבצע', 'סומן כטופל, ממתין לאישור'],
    ['p1', 'comment', 'יוסי מבצע', 'הותקן מעקה'],
    ['p1', 'closed', 'דנה בודקת', ''],
    ['p1', 'reopened', 'דנה בודקת', ''],
    ['p1', 'closed', 'דנה בודקת', ''],
  ]);
  assert.deepEqual(comments[1].photoUris, ['https://files.example/c1.jpg']);
});

test('דוחות: רק טפסים עם קובץ PDF', () => {
  const { reports } = convertCache(fixture());
  assert.deepEqual(reports.map((r) => [r.projectName, r.reportDate, r.uri, r.author]), [
    ['פרויקט לדוגמה', '2026-06-01', 'https://files.example/r1.pdf', 'דנה בודקת'],
  ]);
});

test('יומן עבודה: שעות, מזג אוויר, בעלי תפקידים, קבלנים, כלים, יציקות והערות', () => {
  const { dailyLogs } = convertCache(fixture());
  assert.equal(dailyLogs.length, 1);
  const l = dailyLogs[0];
  assert.equal(l.projectName, 'פרויקט לדוגמה');
  assert.equal(l.date, '2026-06-03');
  assert.equal(l.serial, 12);
  assert.equal(l.status, 'approved');
  assert.equal(l.workStart, '06:00');
  assert.equal(l.workEnd, '18:00');
  assert.equal(l.weather, 'בהיר');
  assert.deepEqual(l.officials.projectManager, ['דנה בודקת']);
  assert.deepEqual(l.officials.signedForeman, ['יוסי מבצע']);
  assert.deepEqual(l.contractors, [
    { company: 'חברת ביצוע בע"מ', trade: 'טפסנות', workers: 6, description: 'טפסנות תקרה', location: 'בניין A / קומה ג' },
    { company: 'חברת ביצוע בע"מ', trade: 'בטיחות', workers: 2, description: '', location: '' },
  ], 'חברה בלי שורת עבודה לא נכללת');
  assert.equal(l.totalWorkers, 8);
  assert.deepEqual(l.tools, [{ name: 'מחפרון', company: 'חברת ביצוע בע"מ', amount: 1, description: 'חפירה' }]);
  assert.equal(l.pourings[0].element, 'תקרה');
  assert.equal(l.pourings[0].concrete, 'ב-30');
  assert.equal(l.pourings[0].quantity, 42.5);
  assert.equal(l.pourings[0].constructorArrived, true);
  assert.equal(l.pourings[0].location, 'בניין A');
  assert.deepEqual(l.notes, [{ type: 'בטיחות', text: 'נבדק גידור' }]);
  assert.equal(l.author, 'יוסי מבצע');
  assert.deepEqual(l.signedBy, ['יוסי מבצע']);
  assert.equal(l.pdfUri, 'https://files.example/daily1.pdf');
});

test('יומן עבודה: קובץ יומנים נפרד מתווסף בלי כפילויות', () => {
  const { mergeExtraForms } = require('../tools/cemento/convert');
  const cache = fixture();
  const forms = JSON.parse(cache.stores.dexieCementoPersistance[`${PID}_forms_0`].data);
  const daily = forms.find((f) => f.id === 'd1');
  const d2 = { ...daily, id: 'd2', reportDate: utc('2026-06-04'), status: 300, uri: undefined, signatures: {} };
  mergeExtraForms(cache, { projectId: PID, dailyReports: [daily, d2] });
  const { dailyLogs, reports } = convertCache(cache);
  assert.deepEqual(dailyLogs.map((l) => [l.date, l.status]), [['2026-06-03', 'approved'], ['2026-06-04', 'draft']]);
  assert.equal(reports.length, 1, 'יומן עם PDF הוא לא דוח ממונה');
  assert.throws(() => mergeExtraForms(cache, { dailyReports: [] }));
});

test('CSV: מירכאות, פסיקים ושורות חדשות', () => {
  const csv = toCsv([{ a: 'x,y', b: 'he said "hi"', c: 'line1\nline2' }, { a: 1, b: null }], ['a', 'b', 'c']);
  assert.equal(csv, '\uFEFFa,b,c\r\n"x,y","he said ""hi""","line1\nline2"\r\n1,,\r\n');
});

const { localName, collectUris } = require('../tools/cemento/download');

test('הורדה: שם קובץ יציב שלא תלוי בחתימה בקישור', () => {
  const a = localName('https://api.example/v2/file/posts/a%20b.jpeg?k=1&s=AAA');
  const b = localName('https://api.example/v2/file/posts/a%20b.jpeg?k=1&s=BBB');
  assert.equal(a, b);
  assert.match(a, /^[0-9a-f]{16}\.jpg$/);
  assert.match(localName('https://api.example/forms/report_-_Jun_02_2026.pdf?s=1'), /\.pdf$/);
  assert.match(localName('https://api.example/file/comp1'), /^[0-9a-f]{16}$/);
});

test('הורדה: רק עובדים וציוד פעילים, בלי כפילויות', () => {
  const data = convertCache(fixture());
  const jobs = collectUris(data);
  const dirs = jobs.reduce((m, j) => ((m[j.dir] = (m[j.dir] || 0) + 1), m), {});
  assert.deepEqual(dirs, { photos: 3, workers: 1, equipment: 1, reports: 1, dailylogs: 1 });
  assert.equal(collectUris(data, 'reports').length, 1);
  assert.deepEqual(collectUris(data, 'dailylogs').map((j) => j.uri), ['https://files.example/daily1.pdf']);
});
