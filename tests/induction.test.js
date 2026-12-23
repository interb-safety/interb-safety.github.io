/** הדרכת בטיחות וחתימה: השרת, הנוסחים ובניית ה-PDF. */
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { boot, ok, todayYmd } = require('./helpers');
const L = require('../dev/load-server').loadServer().ctx;

const web = (f) => import(pathToFileURL(path.join(__dirname, '../web/js', f)).href);
const PDF = Buffer.from('%PDF-1.4 fake').toString('base64');
const COL = 'תוקף הדרכת בטיחות';

function setup(values = { id_number: '123456789' }) {
  const s = boot();
  s.project = ok(s.call('saveProject', { name: 'אתר', address: '', active: true }, s.adminToken));
  s.worker = ok(s.call('saveRecord', { kind: 'workers', projectId: s.project.id, values: { name: 'אחמד', birth_date: '1990-05-01', ...values }, expiries: {} }, s.adminToken));
  s.sign = (extra = {}, token = s.adminToken) => s.call('signInduction', { workerId: s.worker.id, lang: 'ar', base64: PDF, ...extra }, token);
  return s;
}

test('signInduction: a private PDF named "הדרכת בטיחות", valid for a year', () => {
  const s = setup();
  const w = ok(s.sign());
  assert.equal(w.certIds.length, 1);
  assert.equal(w.docLabels[w.certIds[0]], 'הדרכת בטיחות');
  assert.equal(w.expiries[COL], L.addDays(todayYmd(), 365));
  const f = s.gas.state.files.get(w.certIds[0]);
  assert.equal(f._sharing, 'PRIVATE');
  assert.equal(f.getMimeType(), 'application/pdf');
  assert.match(f._description, /מנהל ראשי.*ערבית/);
});

test('signing again keeps the old form under another name, and a retry is not saved twice', () => {
  const s = setup();
  const first = ok(s.sign({ clientId: 'c-1' })).certIds[0];
  assert.equal(ok(s.sign({ clientId: 'c-1' })).certIds.length, 1);
  const w = ok(s.sign({ clientId: 'c-2' }));
  assert.equal(w.certIds.length, 2);
  assert.equal(w.docLabels[first], 'הדרכת בטיחות קודמת');
  assert.equal(w.docLabels[w.certIds[1]], 'הדרכת בטיחות');
  assert.ok(!s.gas.state.files.get(first)._trashed);
});

test('signInduction refuses: no login, no ID number, unknown language, unknown worker', () => {
  const s = setup();
  assert.equal(s.sign({}, '').code, 'AUTH');
  assert.equal(s.sign({ lang: 'constructor' }).code, 'BAD_REQUEST');
  assert.equal(s.sign({ workerId: 'nope' }).code, 'NOT_FOUND');
  assert.equal(setup({}).sign().code, 'BAD_REQUEST');
});

test('all languages have every section, and the server accepts each of them', async () => {
  const { INDUCTION, inductionBlocks } = await web('induction-text.js');
  assert.deepEqual(Object.keys(INDUCTION).sort(), Object.keys(L.INDUCTION_LANGS_).sort());
  const he = INDUCTION.he;
  for (const [code, t] of Object.entries(INDUCTION)) {
    assert.deepEqual(Object.keys(t), Object.keys(he), code);
    assert.deepEqual(Object.keys(t.ui), Object.keys(he.ui), code);
    assert.deepEqual(t.declaration.map((x) => x.split(' ')[0]), he.declaration.map((x) => x.split(' ')[0]), code);
    assert.equal(t.values.length, 4, code);
    // ברוסית אין בטופס הרשמי הוראה על "כמעט ונפגע"
    assert.deepEqual([t.do.length, t.dont.length, t.road.length], [code === 'ru' ? 12 : 13, 11, 3], code);
    assert.ok(inductionBlocks(code).every((b) => b.text && !/undefined/.test(b.text)), code);
  }
});

test('the PDF structure is valid: every xref offset points at its object', async () => {
  const { jpegsToPdf } = await web('formpdf.js');
  const out = Buffer.from(jpegsToPdf([1, 2].map((n) => ({ bytes: new Uint8Array([255, 216, n, 255, 217]), width: 10, height: 20 }))));
  const text = out.toString('latin1');
  const xref = Number(text.match(/startxref\n(\d+)/)[1]);
  assert.equal(text.slice(xref, xref + 4), 'xref');
  const offsets = [...text.slice(xref).matchAll(/^(\d{10}) 00000 n /gm)].map((m) => Number(m[1]));
  assert.equal(offsets.length, 8);
  offsets.forEach((o, i) => assert.ok(text.slice(o).startsWith(`${i + 1} 0 obj`)));
});

test('wrapText keeps every word and splits a word longer than the line', async () => {
  const { wrapText } = await web('formpdf.js');
  const m = (t) => t.length;
  assert.deepEqual(wrapText('aa bb cc', 5, m), ['aa bb', 'cc']);
  assert.deepEqual(wrapText('abcdefg hi', 3, m), ['abc', 'def', 'g', 'hi']);
});
