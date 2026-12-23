const test = require('node:test');
const assert = require('node:assert/strict');
const { boot, ok, JPEG_B64, todayYmd } = require('./helpers');

const L = require('../dev/load-server').loadServer().ctx;

function setupWorker() {
  const s = boot();
  s.project = ok(s.call('saveProject', { name: 'מעונות', address: '', active: true }, s.adminToken));
  s.add = (name) => ok(s.call('saveRecord', { kind: 'workers', projectId: s.project.id, values: { name, birth_date: '1990-05-01' }, expiries: {} }, s.adminToken));
  s.cert = (id, extra = {}) => s.call('addWorkerDoc', { doc: 'cert', workerId: id, base64: JPEG_B64, mime: 'image/jpeg', ...extra }, s.adminToken);
  s.list = () => ok(s.call('listRecords', { kind: 'workers', projectId: s.project.id }, s.adminToken)).records;
  s.worker = s.add('מוחמד');
  return s;
}

test('addWorkerDoc: a private file in the project folder, listed on the worker', () => {
  const s = setupWorker();
  assert.deepEqual(s.worker.certIds, []);
  const w = ok(s.cert(s.worker.id));
  assert.equal(w.certIds.length, 1);
  const f = s.gas.state.files.get(w.certIds[0]);
  assert.equal(f._sharing, 'PRIVATE', 'תעודה כוללת ת"ז: לא משותפת בקישור');
  assert.match(f.getName(), /^תעודה מוחמד /);
  ok(s.cert(s.worker.id, { mime: 'application/pdf' }));
  assert.equal(s.list()[0].certIds.length, 2);
});

test('the column is added once, at the end, and the expiry columns stay where they were', () => {
  const s = setupWorker();
  const before = s.rows('Workers')[0];
  ok(s.cert(s.worker.id));
  ok(s.cert(s.worker.id));
  assert.deepEqual(s.rows('Workers')[0], [...before, 'cert_file_ids']);
  assert.deepEqual(ok(s.call('listRecords', { kind: 'workers', projectId: s.project.id }, s.adminToken)).expiryColumns, ['תוקף הדרכת בטיחות', 'תוקף עבודה בגובה']);
});

test('editing a worker keeps the certificates', () => {
  const s = setupWorker();
  ok(s.cert(s.worker.id));
  const w = ok(s.call('saveRecord', { kind: 'workers', projectId: s.project.id, id: s.worker.id, values: { phone: '050' }, expiries: {} }, s.adminToken));
  assert.equal(w.certIds.length, 1);
});

test('getWorkerDoc: only for logged-in users, and only files listed on that worker', () => {
  const s = setupWorker();
  const other = s.add('יוסי');
  const fileId = ok(s.cert(s.worker.id)).certIds[0];
  assert.deepEqual(ok(s.call('getWorkerDoc', { workerId: s.worker.id, fileId }, s.adminToken)), { mime: 'image/jpeg', base64: JPEG_B64 });
  assert.equal(s.call('getWorkerDoc', { workerId: s.worker.id, fileId }).code, 'AUTH');
  assert.equal(s.call('getWorkerDoc', { workerId: other.id, fileId }, s.adminToken).code, 'NOT_FOUND');
  assert.equal(s.call('getPhotoData', { fileId }, s.adminToken).code, 'NOT_FOUND');
});

test('a retried upload with the same clientId does not add the certificate twice', () => {
  const s = setupWorker();
  ok(s.cert(s.worker.id, { clientId: 'c12345678901' }));
  assert.equal(ok(s.cert(s.worker.id, { clientId: 'c12345678901' })).certIds.length, 1);
  assert.equal(s.gas.state.files.size, 1);
});

test('removeWorkerDoc and deleting the worker move the files to the trash', () => {
  const s = setupWorker();
  const a = ok(s.cert(s.worker.id)).certIds[0];
  const b = ok(s.cert(s.worker.id)).certIds[1];
  const w = ok(s.call('removeWorkerDoc', { workerId: s.worker.id, fileId: a }, s.adminToken));
  assert.deepEqual(w.certIds, [b]);
  assert.equal(s.gas.state.files.get(a)._trashed, true);
  assert.equal(s.gas.state.files.get(b)._trashed, false);
  ok(s.call('deleteRecord', { kind: 'workers', id: s.worker.id }, s.adminToken));
  assert.equal(s.gas.state.files.get(b)._trashed, true);
});

test('a file that another worker row still uses is not trashed', () => {
  const s = setupWorker();
  const id = ok(s.cert(s.worker.id)).certIds[0];
  const copy = s.rows('Workers')[1].slice();
  copy[0] = 'rcopy';
  s.sheet('Workers').appendRow(copy);
  ok(s.call('deleteRecord', { kind: 'workers', id: 'rcopy' }, s.adminToken));
  assert.equal(s.gas.state.files.get(id)._trashed, false);
});

test('bad type, unknown worker and too many certificates are rejected', () => {
  const s = setupWorker();
  assert.equal(s.cert(s.worker.id, { mime: 'text/html' }).code, 'BAD_REQUEST');
  assert.equal(s.cert('nope').code, 'NOT_FOUND');
  for (let i = 0; i < 10; i++) ok(s.cert(s.worker.id));
  assert.equal(s.cert(s.worker.id).code, 'BAD_REQUEST');
  assert.equal(s.gas.state.files.size, 10);
});

// ---------- עובד זר ----------

test('a foreign worker keeps the flag, and the work permit is stored apart from the certificates', () => {
  const s = setupWorker();
  assert.equal(s.worker.values.foreign_worker, '');
  const w = ok(s.call('saveRecord', { kind: 'workers', projectId: s.project.id, values: { name: 'סומצ׳אי', birth_date: '1990-05-01', foreign_worker: 'TRUE' }, expiries: {} }, s.adminToken));
  assert.equal(w.values.foreign_worker, 'TRUE');
  const p = ok(s.cert(w.id, { doc: 'permit' }));
  assert.equal(p.permitIds.length, 1);
  assert.equal(p.certIds.length, 0);
  const f = s.gas.state.files.get(p.permitIds[0]);
  assert.equal(f._sharing, 'PRIVATE');
  assert.match(f.getName(), /^אישור עבודה /);
  assert.equal(ok(s.call('getWorkerDoc', { workerId: w.id, fileId: p.permitIds[0] }, s.adminToken)).mime, 'image/jpeg');
  assert.deepEqual(ok(s.call('removeWorkerDoc', { workerId: w.id, fileId: p.permitIds[0] }, s.adminToken)).permitIds, []);
  assert.equal(f._trashed, true);
  assert.equal(s.cert(w.id, { doc: 'other' }).code, 'BAD_REQUEST');
});

// ---------- גיל 18 ----------

test('a new worker must be 18 or older, counting the birthday itself', () => {
  const s = setupWorker();
  const today = todayYmd();
  const turns18 = (+today.slice(0, 4) - 18) + today.slice(4);
  const add = (birth_date) => s.call('saveRecord', { kind: 'workers', projectId: s.project.id, values: { name: 'צעיר', birth_date }, expiries: {} }, s.adminToken);
  assert.equal(add('').code, 'BAD_REQUEST');
  assert.equal(add(undefined).code, 'BAD_REQUEST');
  assert.equal(add('לא תאריך').code, 'BAD_REQUEST');
  assert.equal(add(L.addDays(today, 30)).code, 'BAD_REQUEST');
  const young = add(L.addDays(turns18, 1));
  assert.equal(young.code, 'BAD_REQUEST');
  assert.match(young.error, /מתחת לגיל 18/);
  assert.equal(s.list().length, 1, 'שום עובד לא נוצר');
  assert.equal(ok(add(turns18)).values.birth_date, turns18);
});

test('editing cannot bypass the age rule, and old workers without a birth date can still be edited', () => {
  const s = setupWorker();
  const edit = (id, values) => s.call('saveRecord', { kind: 'workers', projectId: s.project.id, id, values, expiries: {} }, s.adminToken);
  assert.equal(edit(s.worker.id, { birth_date: '2020-01-01' }).code, 'BAD_REQUEST');
  assert.equal(edit(s.worker.id, { birth_date: '' }).code, 'BAD_REQUEST');
  assert.equal(s.list()[0].values.birth_date, '1990-05-01');
  const row = s.rows('Workers')[0].map(() => '');
  row[0] = 'rold'; row[1] = s.project.id; row[2] = 'ותיק';
  s.sheet('Workers').appendRow(row);
  assert.equal(ok(edit('rold', { phone: '050' })).values.birth_date, '');
  assert.equal(ok(edit('rold', { birth_date: '', phone: '051' })).values.phone, '051');
  assert.equal(ok(edit('rold', { birth_date: '1980-02-03' })).values.birth_date, '1980-02-03');
});

test('a minor pasted straight into the sheet is flagged', () => {
  const s = setupWorker();
  const row = s.rows('Workers')[0].map((h) => (h === 'birth_date' ? '2020-01-01' : ''));
  row[0] = 'rkid'; row[1] = s.project.id; row[2] = 'קטין';
  s.sheet('Workers').appendRow(row);
  assert.equal(s.list().find((r) => r.id === 'rkid').underage, true);
  assert.equal(s.list().find((r) => r.id === s.worker.id).underage, false);
});

// ---------- שם לכל תעודה ----------

test('a certificate keeps its name, can be renamed, and the name goes when the file is removed', () => {
  const s = setupWorker();
  const a = ok(s.cert(s.worker.id, { label: '  הדרכת   בטיחות ' }));
  const id = a.certIds[0];
  assert.deepEqual(a.docLabels, { [id]: 'הדרכת בטיחות' });
  assert.match(s.gas.state.files.get(id).getName(), /^הדרכת בטיחות מוחמד /);
  const b = ok(s.cert(s.worker.id));
  assert.deepEqual(b.docLabels, { [id]: 'הדרכת בטיחות' }, 'קובץ בלי שם לא משנה את האחרים');
  const set = (fileId, label, token = s.adminToken) => s.call('setWorkerDocLabel', { workerId: s.worker.id, fileId, label }, token);
  assert.deepEqual(ok(set(b.certIds[1], 'עבודה בגובה')).docLabels, { [id]: 'הדרכת בטיחות', [b.certIds[1]]: 'עבודה בגובה' });
  assert.equal(set('nope', 'x').code, 'NOT_FOUND');
  assert.equal(set(id, 'x', '').code, 'AUTH');
  assert.deepEqual(ok(s.call('removeWorkerDoc', { workerId: s.worker.id, fileId: id }, s.adminToken)).docLabels, { [b.certIds[1]]: 'עבודה בגובה' });
  assert.deepEqual(ok(set(b.certIds[1], '')).docLabels, {});
  assert.deepEqual(s.list()[0].docLabels, {});
});

test('broken text in the names column does not hide the files', () => {
  const s = setupWorker();
  ok(s.cert(s.worker.id, { label: 'רתך' }));
  const sh = s.sheet('Workers');
  sh.getRange(2, s.rows('Workers')[0].indexOf('doc_labels') + 1).setValue('{שבור');
  const w = ok(s.call('saveRecord', { kind: 'workers', projectId: s.project.id, id: s.worker.id, values: { phone: '1' }, expiries: {} }, s.adminToken));
  assert.equal(w.certIds.length, 1);
  assert.deepEqual(w.docLabels, {});
});
