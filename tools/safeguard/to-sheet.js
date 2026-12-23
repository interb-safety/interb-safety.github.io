#!/usr/bin/env node
/**
 * מכין את הנתונים מ-Safeguard להעלאה לחשבון Google של האפליקציה הנפרדת.
 *   node tools/safeguard/to-sheet.js "C:\Users\<user>\Documents\safeguard-export"
 *
 * כותב ל-<תיקייה>/sheet/Safeguard-import/: קובצי CSV לכל לשונית, וקובצי ZIP עם הקבצים (עד 40MB כל אחד).
 * שם קובץ: <w = פרטי של עובד | p = תמונה | r = מסמך>_<מספר פרויקט>_<מזהה>. גוררים את התיקייה ל-Drive ומריצים את import.gs.
 * נכללים עובדים וציוד פעילים בלבד, ומכל תעודה הרשומה האחרונה. השאר נשאר בתיקיית הייצוא.
 */
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');

const OUT = 'Safeguard-import';
const ZIP_MAX = 40 * 1024 * 1024;
const OK_EXT = new Set(['.jpg', '.png', '.webp', '.pdf']);

const csv = (rows, cols) => '\uFEFF' + [cols, ...rows.map((r) => cols.map((c) => r[c]))]
  .map((l) => l.map((v) => '"' + String(v === undefined || v === null ? '' : v).replace(/"/g, '""') + '"').join(',')).join('\r\n');

/** ZIP בלי דחיסה (התמונות כבר דחוסות). */
function zipStore(entries) {
  const parts = [];
  const central = [];
  let at = 0;
  for (const { name, data } of entries) {
    const n = Buffer.from(name);
    const h = Buffer.alloc(30);
    h.writeUInt32LE(0x04034b50, 0); h.writeUInt16LE(20, 4); h.writeUInt16LE(0x21, 12);
    h.writeUInt32LE(zlib.crc32(data), 14); h.writeUInt32LE(data.length, 18); h.writeUInt32LE(data.length, 22); h.writeUInt16LE(n.length, 26);
    const c = Buffer.alloc(46);
    c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(20, 4); h.copy(c, 6, 4, 30); c.writeUInt32LE(at, 42);
    parts.push(h, n, data);
    central.push(c, n);
    at += 30 + n.length + data.length;
  }
  const cd = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(entries.length, 8); end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(at, 16);
  return Buffer.concat([...parts, cd, end]);
}

function toSheet(dir) {
  const data = JSON.parse(fs.readFileSync(path.join(dir, 'csv', 'normalized.json'), 'utf8'));
  const manifest = JSON.parse(fs.readFileSync(path.join(dir, 'files', 'manifest.json'), 'utf8'));
  const projects = data.projects.map((p) => p.name);
  const files = new Map();
  const missing = [];
  const ref = (uri, kind, project) => {
    const rel = manifest[uri];
    if (!rel || !(OK_EXT.has(path.extname(rel)) || (kind === 'r' && path.extname(rel) === '.docx'))) { missing.push(kind); return ''; }
    const name = `${kind}_${projects.indexOf(project)}_${path.basename(rel)}`;
    files.set(name, path.join(dir, 'files', rel));
    return name;
  };
  const refs = (uris, kind, project) => [...new Set(uris.map((u) => ref(u, kind, project)).filter(Boolean))].join(',');

  const active = (x) => x.active;
  const workers = data.workers.filter(active).map((w) => {
    const docs = (kind) => w.documents.filter((d) => d.current && d.kind === kind).map((d) => d.uri);
    return {
      ...w.expiries, id: 'sgw' + w.cementoId, project_id: w.projectName, name: w.name, id_number: w.idNumber, birth_date: w.birthDate,
      foreign_worker: w.foreign ? 'TRUE' : '', employer: w.employer, phone: w.phone,
      notes: [w.profession && 'מקצוע: ' + w.profession, w.foreign && 'אזרחות: ' + w.citizenship].filter(Boolean).join(' · '),
      cert_file_ids: refs(docs('cert'), 'w', w.projectName), permit_file_ids: refs(docs('permit'), 'w', w.projectName),
    };
  });
  const equipment = data.equipment.filter(active).map((q) => ({
    ...q.expiries, id: 'sge' + q.cementoId, project_id: q.projectName, name: q.name || q.type, type: q.type, serial: q.serial,
    notes: [q.contractor && 'קבלן: ' + q.contractor, q.location && 'מיקום: ' + q.location].filter(Boolean).join(' · '),
  }));
  const posts = data.posts.map((x) => ({
    id: x.cementoId, project_id: x.projectName, type: x.type, category: x.category, location: x.location, description: x.description,
    photo_ids: refs(x.photoUris, 'p', x.projectName), author_id: x.author, created_at: x.createdAt, assignee_id: '', responsible: x.responsible,
    due_date: x.dueDate, status: x.status, closed_by: x.closedBy, closed_at: x.closedAt,
  }));
  const comments = data.comments.map((c, i) => ({
    id: 'sgc' + i + '-' + c.postCementoId, post_id: c.postCementoId, author_id: c.author, created_at: c.createdAt, kind: c.kind, text: c.text,
    photo_ids: refs(c.photoUris, 'p', c.projectName),
  }));
  const reports = data.reports.map((r) => ({
    id: 'sgr' + r.cementoId, project_id: r.projectName, report_date: r.reportDate, file_id: ref(r.uri, 'r', r.projectName), uploaded_by: '', uploaded_at: r.reportDate + 'T09:00:00.000Z',
  })).filter((r) => r.file_id);

  const out = path.join(dir, 'sheet', OUT);
  fs.rmSync(out, { recursive: true, force: true });
  fs.mkdirSync(out, { recursive: true });
  const tables = { Projects: projects.map((name) => ({ name })), Workers: workers, Equipment: equipment, Posts: posts, Comments: comments, Reports: reports };
  for (const [k, rows] of Object.entries(tables)) fs.writeFileSync(path.join(out, k + '.csv'), csv(rows, [...new Set(rows.flatMap((r) => Object.keys(r)))]));

  let batch = [];
  let size = 0;
  let zips = 0;
  let bytes = 0;
  const flush = () => {
    if (!batch.length) return;
    fs.writeFileSync(path.join(out, `files-${String(++zips).padStart(2, '0')}.zip`), zipStore(batch));
    batch = [];
    size = 0;
  };
  for (const [name, file] of [...files].sort()) {
    const buf = fs.readFileSync(file);
    if (size + buf.length > ZIP_MAX) flush();
    batch.push({ name, data: buf });
    size += buf.length;
    bytes += buf.length;
  }
  flush();
  return { out, counts: Object.fromEntries(Object.entries(tables).map(([k, r]) => [k, r.length])), files: files.size, mb: Math.round(bytes / 1048576), zips, missing: missing.length };
}

if (require.main === module) console.log(toSheet(process.argv[2]));
module.exports = { toSheet, zipStore, OUT };
