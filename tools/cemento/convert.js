#!/usr/bin/env node
/**
 * ממיר את המטמון המקומי של Cemento (קובץ JSON שנשמר מהדפדפן) לנתונים של "שטח בטוח".
 *
 *   node tools/cemento/convert.js <cemento-local-cache.json> <תיקיית-פלט>
 *
 * הפלט (לא נכנס לגיט — יש בו פרטים אישיים):
 *   normalized.json            כל הנתונים במבנה אחיד
 *   projects.csv
 *   workers-<פרויקט>.csv       עובדים פעילים, בעמודות של הלשונית Workers (להדבקה בגיליון)
 *   workers-all-<פרויקט>.csv   כל העובדים, כולל לא פעילים ומורחקים
 *   equipment-<פרויקט>.csv     בעמודות של הלשונית Equipment
 *   posts-<פרויקט>.csv, comments-<פרויקט>.csv, reports-<פרויקט>.csv
 */
const fs = require('node:fs');
const path = require('node:path');
const { decodeTransit } = require('./transit');

const TZ = 'Asia/Jerusalem';
const SEVERITY = { 1: 'סיכון נמוך', 2: 'סיכון בינוני', 3: 'סיכון גבוה' };
const ISSUE_GROUPS = new Set(['safety_task', 'issue', 'quality_task']);
const CLOSED_STATE = 100;
const RESOLVED_STATE = 200;
const OPEN_STATE = 300;

// מזהי שדות קבועים של Cemento
const F = {
  emp: {
    name: '-fullName', idNumber: '-idNumber', phone: '-cellPhoneNumber', company: '-company', professions: '-professions',
    citizenship: '-citizenship', active: '-isActive', expelled: '-isExpelled', photo: '-employeeImage', address: '-address',
  },
  eq: {
    name: '-equipmentDetails', type: '-equipmentTypes', catalog: '-equipmentCatalogNumber', manufacturer: '-manufacturerNum',
    year: '-yearMan', location: '-equipmentLocation', active: '-ML8MKVI80GhmZ-83BMB', photos: ['-MJ82RFKm8UdSpVOAg5C', '-NRYBRfHN1ptAMZS3yQk', '-NRYDJU6si9AFs7P-N1G'],
  },
};

// ===================== עזרי תאריכים ו-CSV =====================

const pad = (n) => String(n).padStart(2, '0');

/** תאריך (יום) מחותמת זמן ש-Cemento שומר בחצות UTC או בסוף היום ב-UTC. */
function ymdUtc(ms) {
  if (ms === null || ms === undefined || ms === '' || !Number.isFinite(Number(ms))) return '';
  const d = new Date(Number(ms));
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
}

/** תאריך מקומי בישראל מחותמת זמן של אירוע אמיתי (יצירה, תאריך יעד). */
function ymdLocal(ms) {
  if (!ms) return '';
  return new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(new Date(Number(ms)));
}

const iso = (ms) => (ms ? new Date(Number(ms)).toISOString() : '');

/** YYYY-MM-DD → DD/MM/YYYY (כך מקלידים תאריך בגיליון עם אזור ישראל). */
function dmy(ymd) {
  if (!ymd) return '';
  const [y, m, d] = ymd.split('-');
  return `${d}/${m}/${y}`;
}

function csvCell(v) {
  if (v === null || v === undefined) return '';
  const s = String(v);
  return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}

/** CSV עם BOM כדי שאקסל יפתח עברית נכון. */
function toCsv(rows, columns) {
  const lines = [columns.map(csvCell).join(',')];
  for (const r of rows) lines.push(columns.map((c) => csvCell(r[c])).join(','));
  return '\uFEFF' + lines.join('\r\n') + '\r\n';
}

// ===================== קריאת המטמון =====================

const parse = (v) => {
  if (typeof v !== 'string') return v;
  try {
    return JSON.parse(v);
  } catch {
    return v;
  }
};

const he = (t) => (t && typeof t === 'object' ? t.he || t.en || '' : t || '');
const clean = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();

function readCache(cache) {
  const L = cache.stores.dexieCementoPersistance || {};
  const M = cache.stores.MyDatabase || {};
  // מפתח בטבלה: <projectId>_<collection>_<page>. מזהה פרויקט יכול להכיל "_", לכן מפרקים מהסוף.
  const keyParts = (k) => {
    const m = /^(.*)_([A-Za-z0-9]+)_(\d+)$/.exec(k);
    return m ? { scope: m[1], name: m[2] } : { scope: '', name: '' };
  };
  const collection = (scope, name) => {
    const out = [];
    for (const [k, v] of Object.entries(L)) {
      const kp = keyParts(k);
      if (kp.scope !== scope || kp.name !== name) continue;
      const data = parse(parse(v).data);
      out.push(...(Array.isArray(data) ? data : Object.values(data || {})));
    }
    return out;
  };
  const transit = (key) => {
    const entry = M[key];
    if (!entry) return {};
    const raw = parse(entry.data);
    return raw && (Array.isArray(raw) || typeof raw === 'string') ? decodeTransit(raw) : raw || {};
  };
  const plain = (key) => (M[key] ? parse(M[key].data) || {} : {});
  const projectIds = [...new Set(Object.keys(L).map((k) => keyParts(k)).filter((kp) => kp.name === 'projects').map((kp) => kp.scope))];
  return { collection, transit, plain, projectIds };
}

/** ערך של SelectionList: {optionId: optionId} → תוויות לפי הגדרת השדה. */
function selectionLabels(value, propDef) {
  if (!value || typeof value !== 'object') return [];
  const labels = {};
  for (const o of (propDef && propDef.values) || []) labels[o.id] = he(o.title);
  return Object.keys(value).map((id) => labels[id] || '').filter(Boolean);
}

/** כל שדות ה-Certification וה-Date-תוקף של רשומה → {"תוקף <שם>": YYYY-MM-DD}. לוקחים את התוקף המאוחר ביותר. */
function expiriesOf(dyn, propDefs, skip = new Set()) {
  const out = {};
  for (const [pid, value] of Object.entries(dyn || {})) {
    const def = propDefs[pid];
    if (!def || skip.has(pid)) continue;
    const title = clean(he(def.title));
    if (def.type === 'Certification' && Array.isArray(value)) {
      const ttls = value.map((v) => Number(v && v.certificationTTL)).filter(Number.isFinite);
      if (!ttls.length) continue;
      out['תוקף ' + title.replace(/^תוקף\s+/, '')] = ymdUtc(Math.max(...ttls));
    } else if (def.type === 'Date' && /^תוקף/.test(title) && value) {
      out[title] = ymdUtc(value);
    }
  }
  return out;
}

const filesOf = (v) => (Array.isArray(v) ? v : v && typeof v === 'object' ? [v] : []).map((f) => f && f.uri).filter(Boolean);

// ===================== המרה =====================

function convertCache(cache) {
  const { collection, transit, plain, projectIds } = readCache(cache);

  const members = transit('@members_map:global');
  const trades = transit('@trades_map:global');
  const subCats = transit('@quasiStatics_subCategoriesMap:global');
  const companies = {};
  for (const c of collection('global', 'companies')) companies[c.id] = c.name || '';
  const memberName = (ref) => clean((ref && members[ref.id] && members[ref.id].displayName) || '');

  const out = { projects: [], workers: [], equipment: [], posts: [], comments: [], reports: [], dailyLogs: [] };

  for (const pid of projectIds) {
    const proj = collection(pid, 'projects')[0];
    if (!proj) continue;
    const projectName = clean(proj.title);
    const pd = proj.dynamicData || {};
    const address = [clean([pd['-siteStreetPO'] || pd['-siteAddress'], pd['-siteHouseNumber']].filter(Boolean).join(' ')), clean(pd['-siteCity'])]
      .filter(Boolean).join(', ');
    out.projects.push({ cementoId: pid, name: projectName, address, coverUri: (pd['-projectImage'] && pd['-projectImage'].uri) || '' });

    const props = plain(`@propertiesTypes_projectProperties:${pid}`);
    const empProps = props.employeesInfo || {};
    const eqProps = props.equipmentInfo || {};
    const buildings = transit(`@buildings_map:${pid}`);
    const floors = transit(`@floors_map:${pid}`);
    const units = transit(`@units_map:${pid}`);

    // ---- עובדים ----
    for (const e of collection(pid, 'employees')) {
      if (e.isDeleted) continue;
      const d = e.dynamicData || {};
      out.workers.push({
        projectName,
        cementoId: e.id,
        name: clean(d[F.emp.name]),
        idNumber: clean(d[F.emp.idNumber]),
        employer: selectionLabels(d[F.emp.company], empProps[F.emp.company]).join(', '),
        phone: clean(d[F.emp.phone]),
        profession: selectionLabels(d[F.emp.professions], empProps[F.emp.professions]).join(', '),
        citizenship: selectionLabels(d[F.emp.citizenship], empProps[F.emp.citizenship]).join(', '),
        birthDate: ymdUtc(Object.entries(d).find(([k]) => empProps[k] && /^תאריך לידה/.test(he(empProps[k].title)))?.[1]),
        address: clean(d[F.emp.address]),
        active: d[F.emp.active] === true,
        expelled: d[F.emp.expelled] === true,
        photoUri: filesOf(d[F.emp.photo])[0] || '',
        expiries: expiriesOf(d, empProps),
      });
    }

    // ---- ציוד ----
    for (const q of collection(pid, 'equipment')) {
      if (q.isDeleted) continue;
      const d = q.dynamicData || {};
      out.equipment.push({
        projectName,
        cementoId: q.id,
        name: clean(d[F.eq.name]) || selectionLabels(d[F.eq.type], eqProps[F.eq.type]).join(', '),
        type: selectionLabels(d[F.eq.type], eqProps[F.eq.type]).join(', '),
        serial: clean(d[F.eq.catalog] || d[F.eq.manufacturer]),
        year: clean(d[F.eq.year]),
        location: clean(d[F.eq.location]),
        active: d[F.eq.active] !== false,
        photoUris: F.eq.photos.flatMap((k) => filesOf(d[k])),
        expiries: expiriesOf(d, eqProps),
      });
    }

    // ---- פוסטים ותגובות ----
    const allComments = collection(pid, 'comments').filter((c) => !c.isDeleted).sort((a, b) => a.createdAt - b.createdAt);
    const locationText = (loc) => {
      if (!loc) return '';
      const b = loc.building && buildings[loc.building.id];
      const f = loc.building && loc.floor && floors[loc.building.id] && floors[loc.building.id][loc.floor.id];
      const u = loc.building && loc.unit && units[loc.building.id] && units[loc.building.id][loc.unit.id];
      const desc = f ? clean(f.description) : '';
      const num = f ? f.num : loc.floor && loc.floor.num;
      // תיאור שהוא רק מספר ("-1") מוצג כמו ב-Cemento: "קומה -1"
      const floorText = desc && !/^-?\d+$/.test(desc) ? desc : desc || (num !== undefined && num !== null) ? `קומה ${desc || num}` : '';
      return [b && clean(b.title), floorText, u && clean(u.title)].filter(Boolean).join(' / ');
    };
    const companyOfMember = (ref) => {
      const m = ref && members[ref.id];
      const cid = m && m.projects && m.projects[pid] && m.projects[pid].companyId;
      return clean(companies[cid] || '');
    };

    for (const p of collection(pid, 'posts')) {
      if (p.isDeleted) continue;
      const groups = Object.keys((p.dynamicData && p.dynamicData.groups) || {});
      const group = groups[0] || '';
      const isIssue = p.isIssue === true || groups.some((g) => ISSUE_GROUPS.has(g));
      const tradeId = p.trade && p.trade.id;
      const sub = p.subCategory && tradeId && subCats[tradeId] && subCats[tradeId][p.subCategory.id];
      const trade = tradeId && trades[tradeId];
      const mine = allComments.filter((c) => c.parentId === p.id);
      const closing = [...mine].reverse().find((c) => c.data && c.data.status === CLOSED_STATE);
      const closed = isIssue && p.issueState === CLOSED_STATE;
      out.posts.push({
        projectName,
        cementoId: p.id,
        type: isIssue ? 'issue' : 'doc',
        group,
        category: clean(he(sub && sub.title) || he(trade && trade.title)),
        location: locationText(p.location),
        description: clean(p.title),
        author: memberName(p.owner),
        createdAt: iso(p.createdAt),
        assignee: memberName(p.assignTo),
        responsible: companyOfMember(p.assignTo),
        severity: SEVERITY[p.severity] || '',
        dueDate: isIssue ? ymdLocal(p.dueDate) : '',
        status: isIssue ? (closed ? 'closed' : 'open') : '',
        closedBy: closed && closing ? memberName(closing.owner) : '',
        closedAt: closed && closing ? iso(closing.createdAt) : '',
        photoUris: Object.values(p.images || {}).map((i) => i && i.uri).filter(Boolean),
        attachmentUris: Object.values(p.attachments || {}).map((a) => a && a.uri).filter(Boolean),
      });
    }

    // סטטוסים ב-Cemento: 300 פתוח, 200 טופל וממתין לאישור, 100 סגור. ב"שטח בטוח" יש רק פתוח/סגור.
    const lastState = {};
    for (const c of allComments) {
      const status = c.data && c.data.status;
      let text = clean(c.content);
      const photos = filesOf(c.images);
      let kind = 'comment';
      if (status === CLOSED_STATE) kind = 'closed';
      else if (status === RESOLVED_STATE) text = text || 'סומן כטופל, ממתין לאישור';
      else if (status === OPEN_STATE && lastState[c.parentId] === CLOSED_STATE) kind = 'reopened';
      else if (!text && !photos.length) continue; // שינויים אחרים (שיוך וכו') בלי תוכן
      if (status !== undefined && status !== null) lastState[c.parentId] = status;
      out.comments.push({ projectName, postCementoId: c.parentId, kind, author: memberName(c.owner), createdAt: iso(c.createdAt), text, photoUris: photos });
    }

    // ---- יומני עבודה ודוחות (טפסים) ----
    const formProps = props.formsInfo || {};
    const placeName = locationById(buildings, floors, units);
    const seenForms = new Set();
    for (const f of collection(pid, 'forms')) {
      if (f.isDeleted || seenForms.has(f.id)) continue;
      seenForms.add(f.id);
      if (f.type === DAILY_LOG_TYPE) {
        out.dailyLogs.push(dailyLogOf(f, { projectName, formProps, trades, companies, memberName, placeName }));
        continue;
      }
      if (!f.uri) continue;
      out.reports.push({ projectName, cementoId: f.id, formType: f.type || '', templateId: f.formTemplateId || '', reportDate: ymdUtc(f.reportDate), uri: f.uri, author: memberName(f.generator) });
    }
  }

  out.reports.sort((a, b) => a.reportDate.localeCompare(b.reportDate));
  out.dailyLogs.sort((a, b) => a.date.localeCompare(b.date) || a.serial - b.serial);
  return out;
}

// ===================== יומני עבודה =====================

const DAILY_LOG_TYPE = 'dailyReport';
// סטטוס יומן ב-Cemento: 300 טיוטה בלי חתימות, 250 נחתם על ידי צד אחד, 100 נחתם על ידי שני הצדדים והופק PDF
const LOG_STATUS = { 300: 'draft', 250: 'signed', 100: 'approved' };
const OFFICIALS = {
  projectManager: '-officialsProjectManager',
  safetyAssistant: '-officialsSafetyAssistant',
  signedForeman: '-officialsSignedForman',
  foreman: '-officialsForeman',
  additional: '-officialsAdditionalOfficials',
};

/** שעה מקומית HH:MM מחותמת זמן (ב-Cemento רק השעה של שעות העבודה משמעותית). */
function hhmmLocal(ms) {
  if (!ms) return '';
  return new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(Number(ms)));
}

/** שדה Location של טופס: {locationId: locationId} → "בניין / קומה / יחידה". */
function locationById(buildings, floors, units) {
  const floorText = (fl) => {
    const desc = clean(fl.description);
    if (desc && !/^-?\d+$/.test(desc)) return desc;
    const n = desc || fl.num;
    return n !== undefined && n !== null && n !== '' ? `קומה ${n}` : '';
  };
  return (value) => {
    if (!value || typeof value !== 'object') return '';
    return Object.keys(value).map((id) => {
      if (buildings[id]) return clean(buildings[id].title);
      for (const [bid, map] of Object.entries(floors || {})) {
        if (map && map[id]) return [buildings[bid] && clean(buildings[bid].title), floorText(map[id])].filter(Boolean).join(' / ');
      }
      for (const [bid, map] of Object.entries(units || {})) {
        if (map && map[id]) return [buildings[bid] && clean(buildings[bid].title), clean(map[id].title)].filter(Boolean).join(' / ');
      }
      return '';
    }).filter(Boolean).join(', ');
  };
}

/** שורות של שדה Array/Complex ב-Cemento, לפי הסדר שלהן. */
const rowsOf = (v) => Object.values(v && typeof v === 'object' ? v : {}).filter((x) => x && typeof x === 'object')
  .sort((a, b) => (a.ordinalNo || 0) - (b.ordinalNo || 0));
const num = (v) => (v === '' || v === null || v === undefined || !Number.isFinite(Number(v)) ? null : Number(v));

function dailyLogOf(f, { projectName, formProps, trades, companies, memberName, placeName }) {
  const d = f.dynamicData || {};
  const pick = (value, pid, fallback) => {
    const labels = selectionLabels(value, formProps[pid]);
    if (labels.length || !fallback) return labels.join(', ');
    return Object.keys(value || {}).map(fallback).filter(Boolean).join(', ');
  };
  const companyName = (id) => clean(companies[id] || '');
  const tradeName = (id) => clean(he(trades[id] && trades[id].title));
  const memberIds = (value) => Object.keys(value && typeof value === 'object' ? value : {});

  const officials = {};
  for (const [key, pid] of Object.entries(OFFICIALS)) officials[key] = memberIds(d[pid]).map((id) => memberName({ id })).filter(Boolean);

  // קבלנים: לכל חברה כמה שורות של מקצוע, מספר עובדים ותיאור.
  // הטופס ממלא מראש את כל חברות הפרויקט; חברה בלי שורת עבודה לא הייתה באתר באותו יום, ולכן לא נכנסת.
  const contractors = [];
  for (const company of rowsOf(d['-arrayOfArrayOfCompanyJobComplex'])) {
    const name = Object.keys(company.title || {}).map(companyName).filter(Boolean).join(', ');
    for (const job of rowsOf(company.data)) {
      const j = job.data || {};
      contractors.push({
        company: name,
        trade: pick(j['-companyJobTrade'], '-companyJobTrade', tradeName),
        workers: num(j['-companyJobNumberOfWorkers']),
        description: clean(j['-companyJobDescription']),
        location: placeName(j['-companyJobLocation']),
      });
    }
  }

  const tools = rowsOf(d['-toolsArrayOfToolsComplex']).map((t) => {
    const x = t.data || {};
    return {
      name: pick(x['-toolsToolName'], '-toolsToolName'),
      company: pick(x['-toolsToolCompany'], '-toolsToolCompany', companyName),
      amount: num(x['-toolsToolAmount']),
      description: clean(x['-toolsToolJobDescription']),
    };
  });

  const pourings = rowsOf(d['-pouringsArrayOfPouringComplex']).map((p) => {
    const x = p.data || {};
    const arrived = x['-pouringsPouringConstructorArrived'];
    return {
      element: pick(x['-pouringsPouringElement'], '-pouringsPouringElement'),
      location: placeName(x['-pouringsPouringLocation']),
      concrete: pick(x['-pouringsPouringBetonType'], '-pouringsPouringBetonType'),
      quantity: num(x['-pouringsPouringQuantity']),
      pump: pick(x['-pouringsPouringPumpType'], '-pouringsPouringPumpType'),
      labTest: pick(x['-pouringsPouringLabTest'], '-pouringsPouringLabTest'),
      constructorArrived: arrived === true ? true : arrived === false ? false : null,
      description: clean(x['-pouringsPouringJobDescription']),
      approvalUris: filesOf(x['-pouringsPouringConstructorApproval']),
    };
  });

  const notes = rowsOf(d['-commentsArrayOfCommentsComplex']).map((c) => {
    const x = c.data || {};
    return { type: pick(x['-commentsTypeOfComment'], '-commentsTypeOfComment'), text: clean(x['-commentsJobDescription']) };
  }).filter((n) => n.text || n.type);

  const hours = d['-siteWorkingHours'] || {};
  const signatures = Object.values(f.signatures || {}).filter(Boolean);
  return {
    projectName,
    cementoId: f.id,
    date: ymdUtc(f.reportDate),
    serial: num(d['-formSerialNumber']),
    status: LOG_STATUS[f.status] || 'draft',
    workStart: hhmmLocal(hours.startTS),
    workEnd: hhmmLocal(hours.endTS),
    weather: pick(d['-weather'], '-weather'),
    weatherNote: clean(d['-weatherAdditionalInfo']),
    officials,
    contractors,
    totalWorkers: contractors.reduce((s, c) => s + (c.workers || 0), 0),
    tools,
    pourings,
    notes,
    author: memberName(f.generator),
    createdAt: iso(f.createdTS),
    signedBy: signatures.map((s) => clean((s.user && s.user.displayName) || memberName(s.user))).filter(Boolean),
    signatureUris: signatures.map((s) => s.uri).filter(Boolean),
    pdfUri: f.uri || '',
  };
}

/** יומן כשורת טקסט אחת לכל נושא — לקובץ CSV שנפתח באקסל. */
function dailyLogCsvRow(l) {
  const status = { draft: 'טיוטה', signed: 'נחתם', approved: 'נחתם ואושר' }[l.status] || l.status;
  return {
    date: dmy(l.date),
    serial: l.serial ?? '',
    status,
    work_hours: l.workStart && l.workEnd ? `${l.workStart} עד ${l.workEnd}` : '',
    weather: [l.weather, l.weatherNote].filter(Boolean).join(' · '),
    total_workers: l.totalWorkers,
    contractors: l.contractors.map((c) => [c.company, c.trade, c.workers !== null ? `${c.workers} עובדים` : '', c.description].filter(Boolean).join(' – ')).join(' | '),
    tools: l.tools.map((t) => [t.name, t.amount !== null ? `×${t.amount}` : '', t.company, t.description].filter(Boolean).join(' ')).join(' | '),
    pourings: l.pourings.map((p) => [p.element, p.location, p.concrete, p.quantity !== null ? `${p.quantity} מ"ק` : '', p.description].filter(Boolean).join(' – ')).join(' | '),
    notes: l.notes.map((n) => [n.type, n.text].filter(Boolean).join(': ')).join(' | '),
    project_manager: l.officials.projectManager.join(', '),
    foreman: [...l.officials.signedForeman, ...l.officials.foreman].join(', '),
    safety_assistant: l.officials.safetyAssistant.join(', '),
    signed_by: l.signedBy.join(', '),
    author: l.author,
    cementoId: l.cementoId,
  };
}
const DAILY_LOG_COLS = ['date', 'serial', 'status', 'work_hours', 'weather', 'total_workers', 'contractors', 'tools', 'pourings', 'notes',
  'project_manager', 'foreman', 'safety_assistant', 'signed_by', 'author', 'cementoId'];

// ===================== כתיבת קבצים =====================

const WORKER_COLS = ['id', 'project_id', 'name', 'id_number', 'employer', 'phone', 'notes'];
const EQUIPMENT_COLS = ['id', 'project_id', 'name', 'type', 'serial', 'notes'];
const safeName = (s) => s.replace(/[\\/:*?"<>|]+/g, '-').trim();

function expiryColumns(rows) {
  const set = new Set();
  rows.forEach((r) => Object.keys(r.expiries).forEach((k) => set.add(k)));
  return [...set].sort((a, b) => a.localeCompare(b, 'he'));
}

function workerSheetRow(w, expCols) {
  const notes = [w.profession && `מקצוע: ${w.profession}`, w.citizenship && w.citizenship !== 'ישראלי' && `אזרחות: ${w.citizenship}`]
    .filter(Boolean).join(' · ');
  const row = { id: '', project_id: w.projectName, name: w.name, id_number: w.idNumber, employer: w.employer, phone: w.phone, notes };
  expCols.forEach((c) => (row[c] = dmy(w.expiries[c] || '')));
  return row;
}

function equipmentSheetRow(q, expCols) {
  const notes = [q.location && `מיקום: ${q.location}`, q.year && `שנת ייצור: ${q.year}`].filter(Boolean).join(' · ');
  const row = { id: '', project_id: q.projectName, name: q.name, type: q.type, serial: q.serial, notes };
  expCols.forEach((c) => (row[c] = dmy(q.expiries[c] || '')));
  return row;
}

function writeOutputs(data, outDir) {
  fs.mkdirSync(outDir, { recursive: true });
  const write = (name, content) => fs.writeFileSync(path.join(outDir, name), content);
  write('normalized.json', JSON.stringify(data, null, 1));
  write('projects.csv', toCsv(data.projects, ['name', 'address', 'cementoId']));
  const counts = [];
  for (const p of data.projects) {
    const tag = safeName(p.name);
    const of = (list) => list.filter((x) => x.projectName === p.name);
    const workersAll = of(data.workers);
    const workersActive = workersAll.filter((w) => w.active && !w.expelled);
    const wCols = expiryColumns(workersActive);
    write(`workers-${tag}.csv`, toCsv(workersActive.map((w) => workerSheetRow(w, wCols)), [...WORKER_COLS, ...wCols]));
    const allCols = expiryColumns(workersAll);
    write(`workers-all-${tag}.csv`, toCsv(workersAll.map((w) => ({ ...workerSheetRow(w, allCols), active: w.active ? 'כן' : 'לא', expelled: w.expelled ? 'כן' : '', profession: w.profession, citizenship: w.citizenship, birth_date: dmy(w.birthDate) })),
      [...WORKER_COLS, 'profession', 'citizenship', 'birth_date', 'active', 'expelled', ...allCols]));
    const eq = of(data.equipment).filter((q) => q.active);
    const eCols = expiryColumns(eq);
    write(`equipment-${tag}.csv`, toCsv(eq.map((q) => equipmentSheetRow(q, eCols)), [...EQUIPMENT_COLS, ...eCols]));
    const posts = of(data.posts);
    const postRow = (x) => ({ ...x, created_at: x.createdAt, due_date: x.dueDate, closed_by: x.closedBy, closed_at: x.closedAt, photos: x.photoUris.length });
    write(`posts-${tag}.csv`, toCsv(posts.map(postRow),
      ['cementoId', 'created_at', 'author', 'type', 'group', 'category', 'location', 'description', 'severity', 'status', 'due_date', 'assignee', 'responsible', 'closed_by', 'closed_at', 'photos']));
    const comments = of(data.comments);
    write(`comments-${tag}.csv`, toCsv(comments.map((c) => ({ ...c, photos: c.photoUris.length })), ['postCementoId', 'createdAt', 'author', 'kind', 'text', 'photos']));
    const reports = of(data.reports);
    write(`reports-${tag}.csv`, toCsv(reports, ['reportDate', 'author', 'templateId', 'cementoId']));
    const logs = of(data.dailyLogs || []);
    write(`daily-logs-${tag}.csv`, toCsv(logs.map(dailyLogCsvRow), DAILY_LOG_COLS));
    counts.push({ project: p.name, workersActive: workersActive.length, workersAll: workersAll.length, equipmentActive: eq.length, equipmentAll: of(data.equipment).length,
      issues: posts.filter((x) => x.type === 'issue').length, docs: posts.filter((x) => x.type === 'doc').length, comments: comments.length, reports: reports.length,
      dailyLogs: logs.length });
  }
  return counts;
}

/**
 * מוסיף למטמון טפסים שנשמרו בקובץ נפרד ({projectId, dailyReports: [...]}) — למשל יומני עבודה
 * שנטענו בדפדפן אחרי ששמרנו את המטמון המלא. טופס שכבר קיים במטמון לא נוסף פעמיים.
 */
function mergeExtraForms(cache, extra) {
  const L = (cache.stores.dexieCementoPersistance = cache.stores.dexieCementoPersistance || {});
  const pid = extra && extra.projectId;
  const forms = (extra && (extra.dailyReports || extra.forms)) || [];
  if (!pid || !Array.isArray(forms)) throw new Error('קובץ טפסים לא תקין: חסר projectId או רשימת טפסים');
  let page = 90000;
  while (L[`${pid}_forms_${page}`]) page++;
  L[`${pid}_forms_${page}`] = { data: Object.fromEntries(forms.map((f) => [f.id, f])) };
  return cache;
}

if (require.main === module) {
  const [src, outDir, ...extras] = process.argv.slice(2);
  if (!src || !outDir) {
    console.error('שימוש: node tools/cemento/convert.js <cemento-local-cache.json> <תיקיית-פלט> [daily-reports-*.json ...]');
    process.exit(1);
  }
  const cache = JSON.parse(fs.readFileSync(src, 'utf8'));
  extras.forEach((file) => mergeExtraForms(cache, JSON.parse(fs.readFileSync(file, 'utf8'))));
  const data = convertCache(cache);
  console.table(writeOutputs(data, outDir));
}

module.exports = { convertCache, mergeExtraForms, toCsv, ymdUtc, ymdLocal, hhmmLocal, dmy, writeOutputs, expiryColumns };
