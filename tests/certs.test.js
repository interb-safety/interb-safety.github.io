/** השורות במסך "הצגת תעודות": שם, תוקף, סדר ומה חסר. */
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const load = () => {
  globalThis.localStorage ??= { getItem: () => null, setItem() {}, removeItem() {} };
  globalThis.location ??= { origin: 'http://localhost', hash: '' };
  return import(pathToFileURL(path.join(__dirname, '../web/js/views/certs.js')).href);
};
const COLS = ['תוקף הדרכת בטיחות', 'תוקף עבודה בגובה', 'תוקף אשרת עבודה'];
const worker = (over) => ({ certIds: [], permitIds: [], docLabels: {}, expiries: {}, unreadable: {}, ...over });

test('certRows: named files first, in column order, with the expiry of their column', async () => {
  const { certRows } = await load();
  const { files, missing } = certRows(worker({
    certIds: ['id', 'h', 's'], permitIds: ['v1', 'v2'],
    docLabels: { id: 'תעודה מזהה', h: 'עבודה בגובה', s: 'הדרכת בטיחות', v1: 'אשרת עבודה', v2: 'אשרת עבודה' },
    expiries: { [COLS[0]]: '2027-01-01', [COLS[1]]: '2027-02-02', [COLS[2]]: '2027-03-03' },
  }), COLS);
  assert.deepEqual(files.map((f) => [f.title, f.ymd]), [
    ['הדרכת בטיחות', '2027-01-01'], ['עבודה בגובה', '2027-02-02'], ['אשרת עבודה', '2027-03-03'], ['אשרת עבודה (2)', '2027-03-03'], ['תעודה מזהה', '']]);
  assert.deepEqual(missing, []);
});

test('certRows: missing, a date without a file, and no false claim when some files have no name', async () => {
  const { certRows } = await load();
  const base = { certIds: ['id'], expiries: { [COLS[0]]: '2099-01-01' }, unreadable: { [COLS[1]]: 'חסר' } };
  const named = certRows(worker({ ...base, docLabels: { id: 'תעודה מזהה' } }), COLS);
  assert.deepEqual(named.missing, [{ label: 'הדרכת בטיחות', text: 'בתוקף עד 01.01.2099, לא צורף קובץ' }, { label: 'עבודה בגובה', text: 'חסר' }]);
  const unnamed = certRows(worker(base), COLS);
  assert.equal(unnamed.files[0].title, 'תעודה 1');
  assert.deepEqual(unnamed.missing.map((m) => m.label), ['עבודה בגובה']);
  assert.deepEqual(certRows({ certIds: ['a'], expiries: {} }, COLS).files.map((f) => f.title), ['תעודה 1'], 'שרת ישן בלי שמות');
});
