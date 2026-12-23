#!/usr/bin/env node
/**
 * ממיר את הייצוא מ-Safeguard (raw/safeguard-workers.json, raw/safeguard-modules.json) ל-csv/normalized.json,
 * באותו מבנה שהייבוא מ-Cemento קורא, ועוד מסמכים לכל עובד.
 *
 *   node tools/safeguard/convert.js "C:\Users\<user>\Documents\safeguard-export"
 *
 * הפלט מכיל פרטים אישיים: הוא נשאר בתיקיית הייצוא, מחוץ לריפו.
 */
const fs = require('node:fs');
const path = require('node:path');

const NO_SITE = 'ציוד ללא אתר';
const MISSING = 'חסר'; // השרת צובע באדום (MISSING_DOC ב-Logic.gs)
const LABELS = {
  'Safety Induction Training': 'הדרכת בטיחות', 'Work at Height Certificate': 'עבודה בגובה', 'Job Induction Training': 'הדרכת תפקיד',
  VISA: 'אשרת עבודה', 'Work Permit': 'היתר עבודה', 'Driver License': 'רישיון נהיגה', 'Crane Operator License': 'רישיון מפעיל עגורן',
  'Electrician Certificate': 'רישיון חשמלאי', 'Concrete pump operator': 'מפעיל משאבת בטון', 'Safety Assistant Certificate': 'עוזר בטיחות',
  'Signalman Certificate': 'אתת', 'Foreman License': 'רישיון מנהל עבודה', 'Forklift Operator annual refresh': 'רענון מפעיל מלגזה',
  'Welder Certificate': 'רתך', 'Appointment of Scaffold Builder': 'מינוי בונה פיגומים', 'Appointment of Foreman': 'מינוי מנהל עבודה',
  'Professional Mast Climbing Manager': 'מנהל מקצועי לתורן מטפס', 'Specialist Crane Assembly Experience Statement': 'הצהרת ניסיון בהרכבת עגורן',
  'Documented Instruction': 'הדרכה מתועדת', 'First Aid Assistant': 'מגיש עזרה ראשונה',
};
const PERMIT_LABELS = new Set(['VISA', 'Work Permit']);
const COUNTRIES = {
  Eritrea: 'אריתריאה', Colombia: 'קולומביה', Sudan: 'סודן', Israel: 'ישראל', China: 'סין', 'Sri Lanka': 'סרי לנקה', Uzbekistan: 'אוזבקיסטן', Turkey: 'טורקיה', India: 'הודו', Thailand: 'תאילנד',
  Moldova: 'מולדובה', Uganda: 'אוגנדה', Ukraine: 'אוקראינה', Russia: 'רוסיה', Georgia: 'גאורגיה', Romania: 'רומניה', Bulgaria: 'בולגריה',
  'Israel - Palestinians Authority': 'הרשות הפלסטינית', Philippines: 'הפיליפינים', Nepal: 'נפאל', Portugal: 'פורטוגל',
};
const INCIDENT_KIND = { 0: 'תאונה', 1: 'כמעט ונפגע' };

/** תאריך ושעה ב-UTC → יום בלוח בישראל. תאריך בלי אזור זמן נשאר כמו שהוא. */
function ymd(v) {
  const s = String(v || '').trim();
  if (!s) return '';
  if (!/z$/i.test(s)) return /^\d{4}-\d{2}-\d{2}/.test(s) ? s.slice(0, 10) : '';
  const d = new Date(s.toUpperCase());
  return isNaN(d) ? '' : new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
}
const clean = (v) => String(v === null || v === undefined ? '' : v).replace(/\s+/g, ' ').trim();
/** שורת טבלה של Safeguard: [{data:{headerKey, display}}] או [[headerKey, display]] → {מפתח: {content, code, list}} */
function cells(row) {
  const out = {};
  (row || []).filter(Boolean).forEach((c) => {
    const [key, display] = Array.isArray(c) ? c : [c.data && c.data.headerKey, c.data && c.data.display];
    const d = (display && display.data) || {};
    out[key] = { content: clean(d.content), code: d.langCode || '', list: (d.list || []).filter(Boolean).map((x) => ({ content: clean(x.content), code: x.langCode || '' })) };
  });
  return out;
}
const text = (c) => (c && (c.content || c.list.map((x) => x.content).filter(Boolean).join(', '))) || '';
const isFile = (x) => x && typeof x === 'object' && typeof x.url === 'string' && /^https?:/.test(x.url);
const EXPIRY_FIELD = /exp|validity/i;

/** תוקף של רשומת תעודה: שדה התוקף בטופס, או התאריך שמוצג ברשימה כשהוא מסומן כתוקף. */
function recordExpiry(rec) {
  if (rec.rec && rec.rec.guidanceExpiredDate) return ymd(rec.rec.guidanceExpiredDate);
  const f = (rec.f || []).find(([k, , v]) => EXPIRY_FIELD.test(k) && typeof v === 'string' && /^\d{4}-/.test(v))
    || (rec.f || []).find(([, l, v]) => /expir/i.test(l || '') && typeof v === 'string' && /^\d{4}-/.test(v));
  return f ? ymd(f[2]) : /exp/i.test(rec.dl || '') ? ymd(rec.date) : '';
}
const recordFiles = (rec) => (rec.f || []).flatMap(([, , v]) => (Array.isArray(v) ? v.filter(isFile).map((x) => x.url) : []))
  .concat(rec.rec && rec.rec.guidanceFileUrl ? [rec.rec.guidanceFileUrl] : []);

function convertWorker(o) {
  const c = cells(o.row);
  const p = o.p || {};
  const expiries = {};
  const documents = [];
  for (const d of o.docs || []) {
    const label = LABELS[d.label] || clean(d.label);
    const kind = PERMIT_LABELS.has(d.label) ? 'permit' : 'cert';
    const recs = (d.recs || []).map((r) => ({ expiry: recordExpiry(r), files: recordFiles(r) }))
      .sort((a, b) => b.expiry.localeCompare(a.expiry));
    if (recs[0] && recs[0].expiry) expiries['תוקף ' + label] = recs[0].expiry;
    else if (!recs.length && d.grp === 'required' && d.status === 'missing' && !expiries['תוקף ' + label]) expiries['תוקף ' + label] = MISSING;
    recs.forEach((r, i) => r.files.forEach((uri) => documents.push({ kind, label, uri, expiry: r.expiry, current: i === 0 })));
  }
  if (p.passportPhoto) documents.unshift({ kind: 'cert', label: 'תעודה מזהה', uri: p.passportPhoto, expiry: '', current: true });
  // אותה תעודה מופיעה לפעמים בכמה קבוצות (חובה, רשות, אחר)
  const seen = new Set();
  const unique = documents.filter((d) => !seen.has(d.uri) && seen.add(d.uri));
  const citizenship = COUNTRIES[p.citizenship] || clean(p.citizenship);
  return {
    projectName: clean(o.site) || text(c.site), cementoId: String(o.wlid), workerId: String(o.wid),
    name: clean([p.firstName, p.lastName].filter(Boolean).join(' ')) || text(c.name), idNumber: text(c.workerId) || clean(p.workerId),
    employer: text(c.contractor), phone: clean(p.phone || p.workerPhone), profession: text(c.craft), citizenship,
    foreign: !!citizenship && citizenship !== 'ישראל', birthDate: ymd(p.dateOfBirth), address: '',
    active: c.activityStatus ? c.activityStatus.list.some((x) => x.code === 'active') : true, expelled: false,
    photoUri: p.workerPhoto || '', expiries, documents: unique,
  };
}

function convertEquipment(e) {
  const c = cells(e.row);
  const q = e.eq || {};
  const expiries = {};
  const documents = [];
  for (const d of e.docs || []) {
    const label = clean(d.name && d.name.text);
    const recs = (d.documents || []).slice().sort((a, b) => ymd(b.expiryDate).localeCompare(ymd(a.expiryDate)));
    const exp = ymd(d.exp) || (recs[0] ? ymd(recs[0].expiryDate) : '');
    if (exp) expiries['תוקף ' + label] = exp;
    else if (d.status === 'bad' && !recs.length) expiries['תוקף ' + label] = MISSING;
    recs.forEach((r, i) => recordFiles(r).forEach((uri) => documents.push({ kind: d.kind, label, uri, expiry: ymd(r.expiryDate), current: i === 0 })));
  }
  return {
    projectName: clean(e.site) || NO_SITE, cementoId: String(e.id), name: clean(q.name) || text(c.equipmentName),
    type: clean(q.type && q.type.text) || text(c.equipmentType), serial: clean(q.serialNumber) || text(c.serialNumber), year: '',
    location: text(c.location), contractor: clean(q.contractor), active: !!q.isActive && !q.isShutdown,
    photoUris: q.imageUrl ? [q.imageUrl] : [], expiries, documents,
  };
}

const post = (over) => ({
  assignee: '', responsible: '', severity: '', dueDate: '', closedBy: '', closedAt: '', location: '', photoUris: [], attachmentUris: [],
  type: 'doc', group: 'safety_record', status: '', ...over,
});

function convertPosts(m) {
  const posts = [];
  const comments = [];
  const rows = (k) => ((m.lists[k] || {}).rows || []).map((r) => ({ id: r.id, c: cells(r.rowData) }));
  const urls = (list) => (list || []).map((x) => (typeof x === 'string' ? x : x && x.url)).filter(Boolean);

  for (const { id, c } of rows('issueDataList')) {
    const d = m.issues[id] || {};
    const log = (d.activityLog || []).slice().sort((a, b) => a.createdAt - b.createdAt);
    const field = (d.formFields || []).filter(Boolean).find((f) => f.key === 'photos');
    const treated = log.filter((x) => x.type !== 'opened');
    const last = treated[treated.length - 1];
    const closed = c.status.code === 'Findings_Tour.status.2';
    const project = text(c.site);
    posts.push(post({
      projectName: project, cementoId: 'issue-' + id, type: 'issue', group: 'issue', category: text(c.riskCategory), location: text(c.issueLocation),
      description: text(c.description), author: text(c.reporter), createdAt: new Date(text(c.date).toUpperCase()).toISOString(),
      responsible: [text(c.contractor), text(c.responsible)].filter(Boolean).join(' · '), dueDate: ymd(text(c.deadLine)),
      status: closed ? 'closed' : 'open', closedBy: closed && last ? clean(last.actorName) : '',
      closedAt: closed && text(c.DateTimeRepair) ? new Date(text(c.DateTimeRepair).toUpperCase()).toISOString() : '',
      photoUris: urls(field && field.initialValue),
    }));
    treated.forEach((x) => comments.push({
      projectName: project, postCementoId: 'issue-' + id, author: clean(x.actorName), createdAt: new Date(x.createdAt).toISOString(),
      kind: closed && x === last ? 'closed' : 'comment', text: clean(x.comments), photoUris: urls(x.imageUrls),
    }));
  }
  for (const { id, c } of rows('incidents')) {
    const d = m.incidents[id] || { incident: {} };
    const i = d.incident;
    posts.push(post({
      projectName: text(c.site), cementoId: 'incident-' + id, category: 'אירוע בטיחות',
      location: clean(((d.lists || {}).incidentLocation || {})[(i.lists || {}).incidentLocation]),
      description: [`${INCIDENT_KIND[i.classification] || 'אירוע'} בתאריך ${ymd(i.accidentDate).split('-').reverse().join('/')}, חומרה: ${text(c.severity) || 'לא צוינה'}`,
        clean(i.summary), clean(i.additionalInformation), clean(i.detailedReport)].filter(Boolean).join('\n'),
      author: text(c.reporter), createdAt: new Date(i.createdAt || text(c.recordDate).toUpperCase()).toISOString(), photoUris: urls(d.photos),
    }));
  }
  for (const { id, c } of rows('toolboxCards')) {
    const n = text(c.participants);
    posts.push(post({
      projectName: text(c.site), cementoId: 'toolbox-' + id, category: 'הדרכת בטיחות',
      description: [`הדרכת בטיחות${c.status.code.endsWith('draft') ? ' (טיוטה)' : ''}`, text(c.topics) && 'נושאים: ' + text(c.topics),
        text(c.subtopics) && 'פירוט: ' + text(c.subtopics), n && 'משתתפים: ' + n].filter(Boolean).join('\n'),
      author: text(c.reporter), createdAt: new Date(text(c.date).toUpperCase()).toISOString(),
    }));
  }
  for (const { id, c } of rows('ptpDataList')) {
    posts.push(post({
      projectName: text(c.site), cementoId: 'ptp-' + id, category: 'תכנון עבודה (PTP)',
      description: ['תכנון עבודה לפני ביצוע', text(c.tasks) && 'משימות: ' + text(c.tasks), text(c.contractor) && 'קבלן: ' + text(c.contractor),
        text(c.participants) && 'משתתפים: ' + text(c.participants)].filter(Boolean).join('\n'),
      author: text(c.reporter), createdAt: new Date(text(c.creationDate).toUpperCase()).toISOString(),
    }));
  }
  const INSPECTION = { '1': 'ממתין לאישור', '2': 'פורסם', '0': 'טיוטה' };
  for (const { id, c } of rows('inspectionDataList')) {
    const d = m.inspections[id] || {};
    const status = c.status.code.split('.').pop();
    if (status === 'pending') continue; // בדיקה שתוכננה ולא בוצעה: נשארת ב-CSV בלבד
    const topics = (d.topics || []).map((t) => clean(t.title && t.title.text)).filter(Boolean);
    posts.push(post({
      projectName: text(c.site), cementoId: 'inspection-' + id, category: 'מבדק בטיחות',
      description: [`${text(c.inspectionType)} (${INSPECTION[status] || status})`, topics.length && 'נושאים: ' + topics.join(', '),
        +text(c.score) ? 'ציון: ' + text(c.score) : ''].filter(Boolean).join('\n'),
      author: text(c.reporterName), createdAt: new Date(text(c.recordDate).toUpperCase()).toISOString(),
    }));
  }
  for (const { id, c } of rows('safetyTourDataList')) {
    posts.push(post({
      projectName: text(c.site), cementoId: 'tour-' + id, category: 'סיור בטיחות',
      description: `סיור בטיחות: ${text(c.tourName)}\nתקופה: ${text(c.dates)}\nציון: ${text(c.score)}`,
      author: text(c.reporter), createdAt: text(c.reportDate) + 'T09:00:00.000Z',
    }));
  }
  posts.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  return { posts, comments };
}

function convertReports(m) {
  return ((m.lists.safetyManagementPlanDataList || {}).rows || []).map((r) => {
    const c = cells(r.rowData);
    const att = r.rowData.filter(Boolean).map((x) => x.data).find((x) => x && x.headerKey === 'attachment');
    const uri = (((att && att.display && att.display.data.list) || [])[0] || { onPress: {} }).onPress.url || '';
    return { projectName: text(c.distribution), cementoId: String(r.id), formType: text(c.documentCategory), title: text(c.name), reportDate: ymd(text(c.creationDate)), uri, author: '' };
  });
}

function toCsv(rows) {
  const cols = [...new Set(rows.flatMap((r) => Object.keys(r)))];
  const q = (v) => {
    const s = v === null || v === undefined ? '' : String(v);
    return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  };
  return '\uFEFF' + [cols, ...rows.map((r) => cols.map((k) => r[k]))].map((l) => l.map(q).join(',')).join('\r\n');
}

function convert(raw) {
  const workers = Object.values(raw.workers).map(convertWorker);
  const equipment = Object.values(raw.modules.equipment).map(convertEquipment);
  const { posts, comments } = convertPosts(raw.modules);
  const reports = convertReports(raw.modules);
  const names = [...new Set([...workers, ...equipment, ...posts, ...reports].map((x) => x.projectName))].filter(Boolean)
    .sort((a, b) => (a === NO_SITE) - (b === NO_SITE) || a.localeCompare(b, 'he'));
  return { projects: names.map((name) => ({ cementoId: '', name, address: '', coverUri: '' })), workers, equipment, posts, comments, reports, dailyLogs: [] };
}

function run(dir) {
  const read = (f) => JSON.parse(fs.readFileSync(path.join(dir, 'raw', f), 'utf8'));
  const modules = read('safeguard-modules.json');
  const data = convert({ workers: read('safeguard-workers.json').workers, modules });
  const out = path.join(dir, 'csv');
  fs.mkdirSync(out, { recursive: true });
  fs.writeFileSync(path.join(out, 'normalized.json'), JSON.stringify(data));
  const flat = ({ expiries, documents, photoUri, photoUris, attachmentUris, cementoId, ...r }) => ({ ...r, ...expiries, ...(documents ? { מסמכים: documents.length } : {}) });
  for (const k of ['workers', 'equipment', 'posts', 'comments']) fs.writeFileSync(path.join(out, k + '.csv'), toCsv(data[k].map(flat)));
  for (const k of ['inspectionDataList', 'eqpInspectionDataList']) {
    fs.writeFileSync(path.join(out, k + '.csv'), toCsv(modules.lists[k].rows.map((r) => Object.fromEntries(
      Object.entries(cells(r.rowData)).filter(([key]) => !['report', 'trash', 'undefined'].includes(key)).map(([key, c]) => [key, text(c) || c.code])))));
  }
  return data;
}

if (require.main === module) {
  const data = run(process.argv[2]);
  console.table(data.projects.map((p) => {
    const n = (k, f = () => true) => data[k].filter((x) => x.projectName === p.name && f(x)).length;
    return { project: p.name, workers: n('workers'), active: n('workers', (w) => w.active), equipment: n('equipment'), activeEq: n('equipment', (q) => q.active),
      issues: n('posts', (x) => x.type === 'issue'), docs: n('posts', (x) => x.type === 'doc'), comments: n('comments'), reports: n('reports') };
  }));
}

module.exports = { convert, ymd, recordExpiry, NO_SITE };
