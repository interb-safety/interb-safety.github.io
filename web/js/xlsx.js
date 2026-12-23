/** קריאת הגיליון הראשון של קובץ xlsx במכשיר, בלי ספרייה ובלי לשלוח את הקובץ לשום מקום. */
const text = (s) => s.replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16))).replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
const runs = (xml) => [...xml.replace(/<rPh\b[\s\S]*?<\/rPh>/g, '').matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)].map((m) => text(m[1])).join('');
const attr = (tag, name) => { const m = tag.match(new RegExp(`(?:^|\\s)${name}="([^"]*)"`)); return m ? text(m[1]) : ''; };

async function unzip(buffer) {
  const v = new DataView(buffer);
  let end = buffer.byteLength - 22;
  while (end >= 0 && v.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0) throw new Error('הקובץ אינו קובץ Excel ‏(xlsx).');
  const files = {};
  let p = v.getUint32(end + 16, true);
  for (let i = v.getUint16(end + 10, true); i > 0; i--) {
    const nameLen = v.getUint16(p + 28, true);
    files[new TextDecoder().decode(new Uint8Array(buffer, p + 46, nameLen))] = { method: v.getUint16(p + 10, true), size: v.getUint32(p + 20, true), at: v.getUint32(p + 42, true) };
    p += 46 + nameLen + v.getUint16(p + 30, true) + v.getUint16(p + 32, true);
  }
  return async (name) => {
    const f = files[name];
    if (!f) return '';
    const start = f.at + 30 + v.getUint16(f.at + 26, true) + v.getUint16(f.at + 28, true);
    const raw = new Blob([new Uint8Array(buffer, start, f.size)]);
    return f.method === 0 ? raw.text() : new Response(raw.stream().pipeThrough(new DecompressionStream('deflate-raw'))).text();
  };
}

/** מחזיר מערך שורות, וכל שורה היא מערך טקסטים לפי העמודות. */
export async function readFirstSheet(buffer) {
  const read = await unzip(buffer);
  const first = (await read('xl/workbook.xml')).match(/<sheet\s[^>]*>/);
  const rel = first && [...(await read('xl/_rels/workbook.xml.rels')).matchAll(/<Relationship\s[^>]*>/g)].map((m) => m[0]).find((t) => attr(t, 'Id') === attr(first[0], 'r:id'));
  const target = rel ? attr(rel, 'Target') : 'worksheets/sheet1.xml';
  const xml = await read(target.startsWith('/') ? target.slice(1) : 'xl/' + target);
  if (!xml) throw new Error('לא הצלחתי לקרוא את הגיליון.');
  const shared = [...(await read('xl/sharedStrings.xml')).matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) => runs(m[1]));
  return [...xml.matchAll(/<row\b[^>]*?(?:\/>|>([\s\S]*?)<\/row>)/g)].map((r) => {
    const cells = [];
    for (const [, tag, body = ''] of (r[1] || '').matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const col = attr(tag, 'r').replace(/\d/g, '');
      const at = col ? [...col].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0) - 1 : cells.length;
      const type = attr(tag, 't');
      const val = (body.match(/<v>([\s\S]*?)<\/v>/) || [])[1] || '';
      cells[at] = (type === 's' ? shared[Number(val)] || '' : type === 'inlineStr' ? runs(body) : text(val)).trim();
    }
    return Array.from(cells, (c) => c || '');
  });
}

export function phoneDigits(v) {
  let s = String(v || '').replace(/\D/g, '');
  if (s.startsWith('972')) s = '0' + s.slice(3);
  return s.length === 9 && s[0] === '5' ? '0' + s : s;
}

/** שורות הגיליון לרשימת אנשים: מחפש את שורת הכותרת עם "שם" ו"נייד" או "טלפון". */
export function peopleFromRows(rows) {
  const isName = (c) => /^שם( מלא| העובד)?$/.test(c);
  const head = rows.findIndex((r) => r.some(isName) && r.some((c) => /נייד|טלפון/.test(c)));
  if (head < 0) throw new Error('לא מצאתי בגיליון הראשון כותרות "שם" ו"נייד".');
  const find = (test) => rows[head].findIndex(test);
  const nameAt = find(isName);
  const phoneAt = find((c) => /נייד/.test(c)) >= 0 ? find((c) => /נייד/.test(c)) : find((c) => /טלפון/.test(c));
  const mailAt = find((c) => /דוא|מייל|mail/i.test(c));
  const jobAt = find((c) => /תפקיד/.test(c));
  const seen = new Set();
  return rows.slice(head + 1).filter((r) => r[nameAt]).map((r) => {
    const phone = phoneDigits(r[phoneAt]);
    const problem = !phone ? 'חסר מספר נייד' : !/^05\d{8}$/.test(phone) ? 'מספר נייד לא תקין' : seen.has(phone) ? 'המספר מופיע פעמיים' : '';
    seen.add(phone);
    return { name: r[nameAt].replace(/\s+/g, ' ').slice(0, 80), phone, job: r[jobAt] || '', email: /^\S+@\S+\.\S+$/.test(r[mailAt] || '') ? r[mailAt].toLowerCase() : '', problem };
  });
}

/** השוואת שמות: בלי סוגריים, גרשיים ורווחים, ובלי הבדל בין כתיב "יי" ל"י". */
const nameKey = (n) => String(n || '').replace(/\([^)]*\)/g, '').replace(/[^\p{L}\p{N}]/gu, '').replace(/יי+/g, 'י').replace(/וו+/g, 'ו').toLowerCase();

/** משתמש קיים בלי טלפון (מייבוא קודם) עם אותו שם. רק התאמה יחידה, כדי לא לחבר לאדם הלא נכון. */
export function oldUserFor(name, users) {
  const same = users.filter((u) => !phoneDigits(u.phone) && nameKey(u.name) && nameKey(u.name) === nameKey(name));
  return same.length === 1 ? same[0] : null;
}

/** קוד אקראי של 4 ספרות, בלי רצפים קלים לניחוש ובלי חזרות. */
export function newPin(used = new Set()) {
  for (;;) {
    const n = crypto.getRandomValues(new Uint32Array(1))[0];
    if (n >= 4294960000) continue; // בלי הטיה
    const pin = String(n % 10000).padStart(4, '0');
    const easy = new Set(pin).size < 3 || '01234567890123456789'.includes(pin) || '98765432109876543210'.includes(pin);
    if (!easy && !used.has(pin)) { used.add(pin); return pin; }
  }
}
