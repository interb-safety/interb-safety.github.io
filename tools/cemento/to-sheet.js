#!/usr/bin/env node
/**
 * מכין את יומני העבודה מ-Cemento להעברה לגיליון האמיתי של "שטח בטוח".
 *
 *   node tools/cemento/to-sheet.js "C:\Users\<user>\Documents\cemento-export"
 *
 * קורא את csv/normalized.json ואת files/manifest.json (הפלט של convert.js ו-download.js), וכותב ל-<תיקייה>/sheet/:
 *   - DailyLogs.csv: כל היומנים, בעמודות של הלשונית DailyLogs. במקום מזהה פרויקט כתוב שם הפרויקט,
 *     והשרת מחליף אותו במזהה בפעם הראשונה שפותחים את היומן. החותמים כתובים בשמם.
 *   - "יומני עבודה מ-Cemento/<פרויקט>/<תאריך> #<מספר>.pdf": היומנים החתומים. גוררים את התיקייה ל-Drive
 *     ומריצים בעורך את linkLogFiles(). ההוראות המלאות ב-SETUP.md.
 *
 * הפלט מכיל פרטים אישיים: הוא נשאר בתיקיית הייצוא, מחוץ לריפו.
 */
const fs = require('node:fs');
const path = require('node:path');
const { loadServer } = require('../../dev/load-server');
const { toCsv } = require('./convert');
const { dailyLogRow, logFileName } = require('./sheet-rows');

const FILES_FOLDER = 'יומני עבודה מ-Cemento'; // אותו שם כמו LOG_IMPORT_FOLDER_ ב-Code.gs
const CELL_MAX = 50000; // מגבלת תא בגיליון

/** תא שמתחיל ב-= + - @ נקרא בגיליון כנוסחה. גרש בהתחלה שומר אותו כטקסט, והשרת מוריד אותו (fromSheet). */
const sheetSafe = (v) => (typeof v === 'string' && /^[=+\-@]/.test(v) ? "'" + v : v);
/** שם תיקייה בטוח ל-Windows, בלי לשנות שם פרויקט רגיל. */
const safeDirName = (s) => String(s).replace(/[<>:"/\\|?*]/g, '_').trim();

function toSheet(dir) {
  const data = JSON.parse(fs.readFileSync(path.join(dir, 'csv', 'normalized.json'), 'utf8'));
  const manifestPath = path.join(dir, 'files', 'manifest.json');
  const manifest = fs.existsSync(manifestPath) ? JSON.parse(fs.readFileSync(manifestPath, 'utf8')) : {};
  const columns = loadServer().ctx.SCHEMA.DailyLogs;

  const out = path.join(dir, 'sheet');
  const filesRoot = path.join(out, FILES_FOLDER);
  fs.rmSync(filesRoot, { recursive: true, force: true });
  fs.mkdirSync(filesRoot, { recursive: true });

  const rows = [];
  const counts = {};
  const tooLong = [];
  for (const l of data.dailyLogs || []) {
    const row = { id: '', project_id: l.projectName, file_id: '', ...dailyLogRow(l, (name) => String(name || '').trim()) };
    for (const c of columns) {
      row[c] = sheetSafe(row[c] === null || row[c] === undefined ? '' : row[c]);
      if (String(row[c]).length > CELL_MAX) tooLong.push(`${l.projectName} ${l.date} (${c})`);
    }
    rows.push(row);

    const c = (counts[l.projectName] = counts[l.projectName] || { project: l.projectName, logs: 0, pdf: 0 });
    c.logs += 1;
    const rel = l.pdfUri && manifest[l.pdfUri];
    const src = rel && path.join(dir, 'files', rel);
    if (src && fs.existsSync(src)) {
      const projectDir = path.join(filesRoot, safeDirName(l.projectName));
      fs.mkdirSync(projectDir, { recursive: true });
      fs.copyFileSync(src, path.join(projectDir, logFileName(l)));
      c.pdf += 1;
    }
  }
  // ישנים למעלה, כמו שהיומנים נכתבו
  rows.sort((a, b) => String(a.log_date).localeCompare(String(b.log_date)) || (Number(a.serial) || 0) - (Number(b.serial) || 0));
  fs.writeFileSync(path.join(out, 'DailyLogs.csv'), toCsv(rows, columns));
  return { counts: Object.values(counts), tooLong, out };
}

if (require.main === module) {
  const dir = process.argv[2];
  if (!dir) {
    console.error('שימוש: node tools/cemento/to-sheet.js <תיקיית הייצוא>');
    process.exit(1);
  }
  const { counts, tooLong, out } = toSheet(dir);
  console.table(counts);
  if (tooLong.length) console.warn('תאים ארוכים מדי לגיליון (יחתכו):', tooLong.join(', '));
  console.log('נכתב ל-' + out);
}

module.exports = { toSheet, FILES_FOLDER };
