#!/usr/bin/env node
/**
 * מוריד את התמונות והדוחות מתוך normalized.json לתיקייה מקומית (מחוץ לריפו).
 *
 *   node tools/cemento/download.js <normalized.json> <תיקיית-קבצים> [--only=photos|reports|dailylogs]
 *
 * בטוח להריץ שוב: קובץ שכבר ירד לא יורד שוב. בסוף נכתב manifest.json: קישור → נתיב מקומי.
 * לא מורידים צילומי תעודת זהות ואישורים אישיים — הם לא נכללים ב-normalized.json.
 */
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const CONCURRENCY = 6;
const EXT_BY_TYPE = { 'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp', 'application/pdf': '.pdf', 'image/heic': '.heic' };

/** שם קובץ יציב לפי הנתיב בקישור (בלי פרמטרי החתימה), כדי שהורדה חוזרת תזהה אותו. */
function localName(uri) {
  const u = new URL(uri);
  const hash = crypto.createHash('sha1').update(u.origin + u.pathname).digest('hex').slice(0, 16);
  const m = /\.(jpe?g|png|webp|pdf|heic)(?=$|[/?])/i.exec(decodeURIComponent(u.pathname));
  return hash + (m ? '.' + m[1].toLowerCase().replace('jpeg', 'jpg') : '');
}

function collectUris(data, only) {
  const jobs = [];
  const add = (uri, dir) => uri && jobs.push({ uri, dir });
  const want = (kind) => !only || only === kind;
  if (want('photos')) {
    data.posts.forEach((p) => p.photoUris.forEach((u) => add(u, 'photos')));
    data.comments.forEach((c) => c.photoUris.forEach((u) => add(u, 'photos')));
    data.workers.filter((w) => w.active && !w.expelled).forEach((w) => add(w.photoUri, 'workers'));
    data.equipment.filter((q) => q.active).forEach((q) => q.photoUris.forEach((u) => add(u, 'equipment')));
    data.projects.forEach((p) => add(p.coverUri, 'projects'));
  }
  if (want('reports')) data.reports.forEach((r) => add(r.uri, 'reports'));
  // יומני עבודה: רק ה-PDF הסופי. חתימות ואישורי קונסטרוקטור לא יורדים (נשארים כקישור ב-normalized.json)
  if (want('dailylogs')) (data.dailyLogs || []).forEach((l) => add(l.pdfUri, 'dailylogs'));
  const seen = new Set();
  return jobs.filter((j) => !seen.has(j.uri) && seen.add(j.uri));
}

async function downloadOne(job, outDir) {
  const base = localName(job.uri);
  const dir = path.join(outDir, job.dir);
  const existing = fs.existsSync(dir) && fs.readdirSync(dir).find((f) => f.startsWith(base.split('.')[0]));
  if (existing) return path.join(job.dir, existing);
  const res = await fetch(job.uri, { redirect: 'follow' });
  if (!res.ok) throw new Error('HTTP ' + res.status);
  const buf = Buffer.from(await res.arrayBuffer());
  const type = (res.headers.get('content-type') || '').split(';')[0];
  const name = path.extname(base) ? base : base + (EXT_BY_TYPE[type] || '');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, name), buf);
  return path.join(job.dir, name);
}

async function run(src, outDir, only) {
  const data = JSON.parse(fs.readFileSync(src, 'utf8'));
  const jobs = collectUris(data, only);
  const manifestPath = path.join(outDir, 'manifest.json');
  const manifest = fs.existsSync(manifestPath) ? JSON.parse(fs.readFileSync(manifestPath, 'utf8')) : {};
  const failed = [];
  let done = 0;
  let i = 0;
  async function worker() {
    while (i < jobs.length) {
      const job = jobs[i++];
      try {
        manifest[job.uri] = (await downloadOne(job, outDir)).split(path.sep).join('/');
      } catch (e) {
        failed.push({ uri: job.uri.split('?')[0], error: e.message });
      }
      done += 1;
      if (done % 50 === 0 || done === jobs.length) console.log(`${done}/${jobs.length}`);
    }
  }
  fs.mkdirSync(outDir, { recursive: true });
  await Promise.all(Array.from({ length: CONCURRENCY }, worker));
  fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 1));
  fs.writeFileSync(path.join(outDir, 'failed.json'), JSON.stringify(failed, null, 1));
  console.log(`ירדו ${Object.keys(manifest).length} קבצים, נכשלו ${failed.length}`);
}

if (require.main === module) {
  const [src, outDir, flag] = process.argv.slice(2);
  if (!src || !outDir) {
    console.error('שימוש: node tools/cemento/download.js <normalized.json> <תיקיית-קבצים> [--only=photos|reports|dailylogs]');
    process.exit(1);
  }
  run(src, outDir, flag && flag.replace('--only=', '')).catch((e) => {
    console.error(e);
    process.exit(1);
  });
}

module.exports = { localName, collectUris };
