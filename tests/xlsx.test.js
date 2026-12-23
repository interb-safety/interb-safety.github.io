const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const zlib = require('node:zlib');
const { pathToFileURL } = require('node:url');
const load = () => import(pathToFileURL(path.join(__dirname, '../web/js/xlsx.js')).href);

function zip(files) {
  const parts = []; const dir = []; let at = 0;
  for (const [name, body] of Object.entries(files)) {
    const data = zlib.deflateRawSync(Buffer.from(body)); const n = Buffer.from(name);
    const l = Buffer.alloc(30); l.writeUInt32LE(0x04034b50, 0); l.writeUInt16LE(8, 8); l.writeUInt32LE(data.length, 18); l.writeUInt16LE(n.length, 26);
    const c = Buffer.alloc(46); c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(8, 10); c.writeUInt32LE(data.length, 20); c.writeUInt16LE(n.length, 28); c.writeUInt32LE(at, 42);
    parts.push(l, n, data); dir.push(c, n); at += 30 + n.length + data.length;
  }
  const d = Buffer.concat(dir); const e = Buffer.alloc(22); e.writeUInt32LE(0x06054b50, 0); e.writeUInt16LE(dir.length / 2, 10); e.writeUInt32LE(at, 16);
  const b = Buffer.concat([...parts, d, e]);
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.length);
}

test('reads the first sheet: shared and inline strings, numbers, gaps and entities', async () => {
  const { readFirstSheet, peopleFromRows } = await load();
  const rows = await readFirstSheet(zip({
    'xl/workbook.xml': '<workbook><sheets><sheet name="א" sheetId="1" r:id="rId7"/><sheet name="ב" sheetId="2" r:id="rId1"/></sheets></workbook>',
    'xl/_rels/workbook.xml.rels': '<R><Relationship Id="rId1" Target="worksheets/sheet1.xml"/><Relationship Target="/xl/worksheets/sheet2.xml" Id="rId7"/></R>',
    'xl/sharedStrings.xml': '<sst><si><t>שם</t></si><si><r><t>נ</t></r><r><t>ייד</t></r></si></sst>',
    'xl/worksheets/sheet2.xml': '<sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>כותרת</t></is></c></row><row r="2"><c r="A2" t="s"><v>0</v></c><c r="B2" s="1"/><c r="C2" t="s"><v>1</v></c></row>'
      + '<row r="3"><c r="A3" t="inlineStr"><is><t xml:space="preserve">מג&apos;ד </t></is></c><c r="C3"><v>521234567</v></c></row>'
      + '<row r="4"><c r="A4" t="inlineStr"><is><t>בלי</t></is></c></row><row r="5"><c r="A5" t="inlineStr"><is><t>כפול</t></is></c><c r="C5" t="inlineStr"><is><t>052-1234567</t></is></c></row></sheetData>',
  }));
  assert.deepEqual(rows[1], ['שם', '', 'נייד']);
  assert.deepEqual(peopleFromRows(rows).map((p) => [p.name, p.phone, p.problem]), [["מג'ד", '0521234567', ''], ['בלי', '', 'חסר מספר נייד'], ['כפול', '0521234567', 'המספר מופיע פעמיים']]);
  assert.throws(() => peopleFromRows([['x']]), /כותרות/);
  await assert.rejects(readFirstSheet(new ArrayBuffer(40)), /Excel/);
});

test('codes are 4 digits, unique and not easy to guess', async () => {
  const { newPin } = await load();
  const used = new Set();
  for (let i = 0; i < 500; i++) assert.match(newPin(used), /^\d{4}$/);
  assert.equal(used.size, 500);
  used.forEach((p) => assert.ok(new Set(p).size >= 3));
});

test('a person who exists without a phone is matched by name, only when it is unambiguous', async () => {
  const { oldUserFor } = await load();
  const users = [{ id: 'a', name: "ג״ון לדוגמה", phone: '' }, { id: 'b', name: 'דן כהן', phone: '' }, { id: 'c', name: 'סרגי לדוגמה', phone: '' }, { id: 'd', name: 'דור', phone: '0501234567' }, { id: 'e', name: 'שי', phone: '' }, { id: 'f', name: 'שי', phone: '' }];
  const id = (n) => (oldUserFor(n, users) || {}).id;
  assert.deepEqual(["ג'ון לדוגמה", 'דן כהן (דניאל)', 'סרגיי לדוגמה', 'דור', 'שי', 'אחר'].map(id), ['a', 'b', 'c', undefined, undefined, undefined]);
});

test('the code mail has one recipient, and an address cannot add more', () => {
  const src = require('node:fs').readFileSync(require('node:path').join(__dirname, '../web/js/views/sendcodes.js'), 'utf8');
  const code = src.slice(src.indexOf('export const mailLink'), src.indexOf('export function sendCodes')).replace('export const mailLink =', 'return ');
  const link = new Function(code)();
  const u = new URL(link('a@example.com?bcc=b@example.com', 'שורה\nקוד & 1234'));
  assert.equal(decodeURIComponent(u.pathname), 'a@example.com?bcc=b@example.com');
  assert.deepEqual([...u.searchParams.keys()], ['subject', 'body']);
  assert.equal(u.searchParams.get('body'), 'שורה\r\nקוד & 1234');
});
