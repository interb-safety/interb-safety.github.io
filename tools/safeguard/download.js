#!/usr/bin/env node
/**
 * מוריד את התמונות והמסמכים שב-csv/normalized.json אל files/. בטוח להריץ שוב: קובץ שירד לא יורד שוב.
 *   node tools/safeguard/download.js "C:\Users\<user>\Documents\safeguard-export"
 */
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const CONCURRENCY = 5;
/** סוג הקובץ לפי התוכן: הכותרות של Safeguard לא תמיד נכונות. */
function sniff(b) {
  if (b.length < 12) return '';
  if (b[0] === 0xff && b[1] === 0xd8) return '.jpg';
  if (b.subarray(0, 4).toString('latin1') === '\x89PNG') return '.png';
  if (b.subarray(0, 1024).toString('latin1').includes('%PDF')) return '.pdf';
  if (b.subarray(0, 4).toString('latin1') === 'RIFF' && b.subarray(8, 12).toString('latin1') === 'WEBP') return '.webp';
  if (b.subarray(4, 8).toString('latin1') === 'ftyp') return '.heic';
  if (b.subarray(0, 2).toString('latin1') === 'PK') return '.docx';
  return '';
}
function jobs(data) {
  const out = new Map();
  const add = (uri, dir) => uri && !out.has(uri) && out.set(uri, dir);
  data.workers.forEach((w) => { add(w.photoUri, 'workers'); w.documents.forEach((d) => add(d.uri, d.kind === 'permit' ? 'permits' : 'certs')); });
  data.equipment.forEach((q) => { q.photoUris.forEach((u) => add(u, 'equipment')); q.documents.forEach((d) => add(d.uri, 'equipment-docs')); });
  data.posts.concat(data.comments).forEach((p) => p.photoUris.forEach((u) => add(u, 'photos')));
  data.reports.forEach((r) => add(r.uri, 'reports'));
  return [...out];
}
async function run(dir) {
  const data = JSON.parse(fs.readFileSync(path.join(dir, 'csv', 'normalized.json'), 'utf8'));
  const root = path.join(dir, 'files');
  const mf = path.join(root, 'manifest.json');
  const manifest = fs.existsSync(mf) ? JSON.parse(fs.readFileSync(mf, 'utf8')) : {};
  const todo = jobs(data).filter(([u]) => !(manifest[u] && fs.existsSync(path.join(root, manifest[u]))));
  const failed = [];
  let i = 0;
  let done = 0;
  const save = () => fs.writeFileSync(mf, JSON.stringify(manifest, null, 1));
  fs.mkdirSync(root, { recursive: true });
  const worker = async () => {
    while (i < todo.length) {
      const [uri, kind] = todo[i++];
      try {
        const res = await fetch(uri, { signal: AbortSignal.timeout(60000) });
        if (!res.ok) throw new Error('HTTP ' + res.status);
        const buf = Buffer.from(await res.arrayBuffer());
        const ext = sniff(buf);
        if (!ext) throw new Error('לא קובץ מוכר, ' + buf.length + ' בתים, ' + res.headers.get('content-type'));
        const rel = kind + '/' + crypto.createHash('sha1').update(uri).digest('hex').slice(0, 20) + ext;
        fs.mkdirSync(path.join(root, kind), { recursive: true });
        fs.writeFileSync(path.join(root, rel), buf);
        manifest[uri] = rel;
      } catch (e) {
        failed.push({ kind, hash: crypto.createHash('sha1').update(uri).digest('hex').slice(0, 20), error: e.message });
      }
      if (++done % 100 === 0) { save(); console.log(`${done}/${todo.length}, נכשלו ${failed.length}`); }
    }
  };
  await Promise.all(Array.from({ length: CONCURRENCY }, worker));
  save();
  fs.writeFileSync(path.join(root, 'failed.json'), JSON.stringify(failed, null, 1));
  console.log(`סיום: ${Object.keys(manifest).length} קבצים, נכשלו ${failed.length}`);
}
if (require.main === module) run(process.argv[2]).catch((e) => { console.error(e); process.exit(1); });
module.exports = { jobs, sniff };
