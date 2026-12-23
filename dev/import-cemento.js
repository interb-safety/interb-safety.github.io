/**
 * טוען ייצוא מ-Cemento (הפלט של tools/cemento/convert.js + download.js) לשרת הפיתוח המקומי,
 * במקום נתוני הדמו. הנתונים נשארים בזיכרון בלבד.
 *
 *   CEMENTO_DIR="C:\Users\<user>\Documents\cemento-export" npm run dev
 *
 * מבנה התיקייה: csv/normalized.json, files/manifest.json, files/<kind>/<file>.
 * נטען: פרויקטים, עובדים וציוד פעילים, פוסטים של בטיחות עם תמונות ותגובות, הדוחות האחרונים,
 * ויומני העבודה (כולם; ה-PDF מצורף רק לאחרונים).
 * פוסטים, תגובות ומשתמשים נכתבים ישירות לגיליון, כדי לשמור תאריכים ומחברים מקוריים.
 */
const fs = require('node:fs');
const path = require('node:path');
const { dailyLogRow } = require('../tools/cemento/sheet-rows');

const ADMIN = { name: 'מנהל מערכת', phone: '0500000000', pin: '1234' };
const SAFETY_GROUPS = new Set(['safety_task', 'safety_record', 'issue']);
const MAX_PHOTOS = 10;
const MIME = { '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp', '.pdf': 'application/pdf' };

function importCemento(server, { dir, maxReports = 24, maxLogFiles = 60, maxDocWorkers = 40, log = () => {} } = {}) {
  const { ctx, call } = server;
  const data = JSON.parse(fs.readFileSync(path.join(dir, 'csv', 'normalized.json'), 'utf8'));
  const manifestPath = path.join(dir, 'files', 'manifest.json');
  const manifest = fs.existsSync(manifestPath) ? JSON.parse(fs.readFileSync(manifestPath, 'utf8')) : {};
  const localFile = (uri) => {
    const rel = uri && manifest[uri];
    const full = rel && path.join(dir, 'files', rel);
    return full && fs.existsSync(full) ? full : null;
  };
  const must = (r) => {
    if (!r.ok) throw new Error('import failed: ' + JSON.stringify(r));
    return r.data;
  };

  ctx.SETUP_ADMIN = { ...ADMIN };
  ctx.setup();
  const admin = must(call('login', { phone: ADMIN.phone, pin: ADMIN.pin })).token;

  // ---- משתמשים: אנשים מ-Cemento נשמרים כמשתמשים לא פעילים (לשם בלבד, בלי כניסה) ----
  const userIds = {};
  const userId = (name) => {
    const n = String(name || '').trim();
    if (!n) return '';
    if (!userIds[n]) {
      userIds[n] = ctx.newId_();
      ctx.insertRow_('Users', { id: userIds[n], name: n, phone: '', role: 'member', active: false, created_at: new Date().toISOString(), token_ver: 0 });
    }
    return userIds[n];
  };

  // ---- עמודות תוקף: מוסיפים לגיליון כל עמודה שחסרה ----
  const ensureColumns = (sheetName, cols) => {
    const sh = ctx.SpreadsheetApp.getActiveSpreadsheet().getSheetByName(sheetName);
    const headers = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0].map((h) => String(h).trim());
    let col = headers.length;
    cols.filter((c) => !headers.includes(c)).forEach((c) => sh.getRange(1, ++col).setValue(c));
    delete ctx.MEMO_['t:' + sheetName];
  };
  const expiryCols = (rows) => [...new Set(rows.flatMap((r) => Object.keys(r.expiries || {})))];

  const upload = (projectId, uri) => {
    const file = localFile(uri);
    const mime = file && MIME[path.extname(file).toLowerCase()];
    if (!mime || mime === 'application/pdf') return null;
    return must(call('uploadPhoto', { projectId, base64: fs.readFileSync(file).toString('base64'), mime }, admin)).fileId;
  };

  const counts = [];
  for (const p of data.projects) {
    const cover = localFile(p.coverUri);
    const project = must(call('saveProject', {
      name: p.name, address: p.address || '', active: true,
      ...(cover ? { coverBase64: fs.readFileSync(cover).toString('base64'), coverMime: MIME[path.extname(cover).toLowerCase()] } : {}),
    }, admin));
    const mine = (list) => list.filter((x) => x.projectName === p.name);

    // ---- עובדים וציוד פעילים ----
    const workers = mine(data.workers).filter((w) => w.active && !w.expelled);
    ensureColumns('Workers', ['birth_date', 'foreign_worker', 'cert_file_ids', 'permit_file_ids', 'doc_labels', ...expiryCols(workers)]);
    let docWorkers = 0;
    let docFiles = 0;
    for (const w of workers) {
      const notes = [w.profession && `מקצוע: ${w.profession}`, w.citizenship && !/^ישראלי?$/.test(w.citizenship) && `אזרחות: ${w.citizenship}`].filter(Boolean).join(' · ');
      // ישירות לטבלה: עובדים קיימים לא נחסמים בגלל תאריך לידה חסר
      // מסמכי עובדים (Safeguard): רק לחלק מהעובדים, כי שרת הפיתוח מחזיק הכול בזיכרון. הקבצים נשארים פרטיים
      const sent = { cert: [], permit: [] };
      const labels = {};
      const docs = (w.documents || []).filter((d) => d.current && localFile(d.uri) && MIME[path.extname(localFile(d.uri)).toLowerCase()]);
      if (docs.length && docWorkers < maxDocWorkers) {
        docWorkers += 1;
        for (const d of docs) {
          const file = localFile(d.uri);
          const blob = ctx.Utilities.newBlob([...fs.readFileSync(file)], MIME[path.extname(file).toLowerCase()], `${d.label} ${w.name}`);
          const fileId = ctx.projectFolder_(ctx.findRow_('Projects', project.id)).createFile(blob).getId();
          sent[d.kind].push(fileId);
          labels[fileId] = d.label;
          docFiles += 1;
        }
      }
      ctx.insertRow_('Workers', {
        ...w.expiries,
        id: ctx.newId_(), foreign_worker: w.foreign ? 'TRUE' : '', cert_file_ids: sent.cert.join(','), permit_file_ids: sent.permit.join(','), doc_labels: docs.length ? JSON.stringify(labels) : '', project_id: project.id, name: w.name || 'ללא שם', id_number: w.idNumber || '', birth_date: w.birthDate || '',
        employer: w.employer || '', phone: w.phone || '', notes,
      });
    }
    const equipment = mine(data.equipment).filter((q) => q.active);
    ensureColumns('Equipment', expiryCols(equipment));
    for (const q of equipment) {
      const notes = [q.contractor && `קבלן: ${q.contractor}`, q.location && `מיקום: ${q.location}`, q.year && `שנת ייצור: ${q.year}`].filter(Boolean).join(' · ');
      // ישירות לטבלה: בתוקף יכול להיות כתוב "חסר", והטופס מקבל רק תאריך
      ctx.insertRow_('Equipment', {
        ...q.expiries,
        id: ctx.newId_(), project_id: project.id, name: q.name || q.type || 'ללא שם', type: q.type || '', serial: q.serial || '', notes,
      });
    }

    // ---- פוסטים של בטיחות ותגובות, עם התאריכים והמחברים המקוריים ----
    const postIds = {};
    const posts = mine(data.posts).filter((x) => SAFETY_GROUPS.has(x.group));
    for (const x of posts) {
      const photoIds = x.photoUris.slice(0, MAX_PHOTOS).map((u) => upload(project.id, u)).filter(Boolean);
      const id = ctx.newId_();
      postIds[x.cementoId] = id;
      const isIssue = x.type === 'issue';
      const description = [x.description, x.severity && `(${x.severity})`].filter(Boolean).join(' ');
      ctx.insertRow_('Posts', {
        id, project_id: project.id, type: x.type, category: x.category || (isIssue ? 'אחר' : ''), location: x.location || '',
        description, photo_ids: photoIds.join(','), author_id: userId(x.author), created_at: x.createdAt,
        assignee_id: isIssue ? userId(x.assignee) : '', responsible: isIssue ? x.responsible || '' : '',
        due_date: isIssue ? x.dueDate || '' : '', status: isIssue ? x.status || 'open' : '',
        closed_by: x.status === 'closed' ? userId(x.closedBy) : '', closed_at: x.status === 'closed' ? x.closedAt || '' : '',
      });
    }
    let commentCount = 0;
    for (const c of mine(data.comments)) {
      const postId = postIds[c.postCementoId];
      if (!postId) continue;
      const photoIds = c.photoUris.slice(0, MAX_PHOTOS).map((u) => upload(project.id, u)).filter(Boolean);
      ctx.insertRow_('Comments', {
        id: ctx.newId_(), post_id: postId, author_id: userId(c.author), created_at: c.createdAt,
        kind: c.kind, text: c.text || '', photo_ids: photoIds.join(','),
      });
      commentCount += 1;
    }

    // ---- דוחות: האחרונים שיש להם קובץ מקומי ----
    const reports = mine(data.reports).filter((r) => localFile(r.uri) && path.extname(localFile(r.uri)) === '.pdf').slice(-maxReports);
    for (const r of reports) {
      must(call('addReport', {
        projectId: project.id, reportDate: r.reportDate, mime: 'application/pdf',
        base64: fs.readFileSync(localFile(r.uri)).toString('base64'), fileName: 'report.pdf',
      }, admin));
    }
    // ---- יומני עבודה: נכתבים ישירות, עם המספר הסידורי, התאריכים והחותמים המקוריים ----
    const logs = mine(data.dailyLogs || []);
    const logIds = {};
    for (const l of logs) {
      const id = ctx.newId_();
      logIds[l.cementoId] = id;
      ctx.insertRow_('DailyLogs', { id, project_id: project.id, ...dailyLogRow(l, userId) });
    }
    const logFiles = logs.filter((l) => localFile(l.pdfUri)).slice(-maxLogFiles);
    for (const l of logFiles) {
      must(call('attachLogFile', { id: logIds[l.cementoId], mime: 'application/pdf', base64: fs.readFileSync(localFile(l.pdfUri)).toString('base64') }, admin));
    }

    counts.push({ project: p.name, workers: workers.length, docWorkers, docFiles, equipment: equipment.length, posts: posts.length, comments: commentCount, reports: reports.length,
      dailyLogs: logs.length, logFiles: logFiles.length });
  }

  const known = new Set(ctx.readRows_('Categories').map((c) => String(c.name)));
  new Set(data.posts.map((x) => x.category).filter((c) => c && !known.has(c))).forEach((c) => ctx.insertRow_('Categories', { name: c, active: 'TRUE' }));

  ctx.bumpTables_(Object.keys(ctx.SCHEMA)); // כתבנו ישירות לגיליון
  log(counts);
  return { admin: ADMIN, counts };
}

module.exports = { importCemento, ADMIN };
