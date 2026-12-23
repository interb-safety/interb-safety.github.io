#!/usr/bin/env node
/**
 * שמות לתעודות שיובאו מ-Safeguard לפני שהייתה עמודת doc_labels.
 *   node tools/safeguard/labels.js "C:\Users\<user>\Documents\safeguard-export"
 * כותב ל-<תיקייה>/deploy/Labels.gs סקריפט חד-פעמי: מדביקים כקובץ נוסף ב-Apps Script, מריצים sgl_labels, ומוחקים.
 * הקובץ מכיל רק סוגי תעודות ותחיליות של שמות קבצים, בלי פרטים של עובדים. בטוח להריץ שוב.
 */
const fs = require('node:fs');
const path = require('node:path');

const PREFIX = 8;

function build(dir) {
  const data = JSON.parse(fs.readFileSync(path.join(dir, 'csv', 'normalized.json'), 'utf8'));
  const manifest = JSON.parse(fs.readFileSync(path.join(dir, 'files', 'manifest.json'), 'utf8'));
  const labelOf = {};
  for (const w of data.workers.filter((x) => x.active)) {
    for (const d of w.documents.filter((x) => x.current && manifest[x.uri])) {
      const key = path.basename(manifest[d.uri]).slice(0, PREFIX);
      if (labelOf[key] && labelOf[key] !== d.label) throw new Error('שתי תעודות שונות עם אותה תחילית: ' + key);
      labelOf[key] = d.label;
    }
  }
  const byLabel = {};
  for (const [k, l] of Object.entries(labelOf)) byLabel[l] = (byLabel[l] || '') + k;
  const code = fs.readFileSync(path.join(__dirname, 'labels.gs'), 'utf8').replace(/\r\n/g, '\n');
  return { count: Object.keys(labelOf).length, code: code.replace('/*DATA*/{}', () => JSON.stringify(byLabel, null, 1)) };
}

if (require.main === module) {
  const { count, code } = build(process.argv[2]);
  fs.writeFileSync(path.join(process.argv[2], 'deploy', 'Labels.gs'), code);
  console.log({ count, chars: code.length });
}
module.exports = { build };
