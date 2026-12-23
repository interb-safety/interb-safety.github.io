import { api } from '../api.js';
import { h, icon, field, sheet, toast, confirmDialog, spinner, errorState, emptyState, fmtDate, relDay, daysFrom, todayYmd, busy, pullToRefresh } from '../dom.js';
import { quick } from '../live.js';
import { workerDocsField } from './workerdocs.js';
import { showCerts } from './certs.js';
import { openInduction } from './induction.js';

const KINDS = {
  workers: {
    one: 'עובד', add: 'עובד חדש', edit: 'עריכת עובד', sheetName: 'Workers',
    labels: { name: 'שם', id_number: 'ת״ז או דרכון', birth_date: 'תאריך לידה', foreign_worker: 'עובד זר', employer: 'מעסיק', phone: 'טלפון', notes: 'הערות' },
    types: { phone: 'tel', id_number: 'text', birth_date: 'date' },
    sub: (r) => r.values.employer,
  },
  equipment: {
    one: 'פריט ציוד', add: 'ציוד חדש', edit: 'עריכת ציוד', sheetName: 'Equipment',
    labels: { name: 'שם', type: 'סוג', serial: 'מספר סידורי', notes: 'הערות' },
    types: {},
    sub: (r) => [r.values.type, r.values.serial].filter(Boolean).join(', '),
  },
};
const FILTERS = [
  ['all', 'הכול'],
  ['red', 'פג או חסר'],
  ['yellow', 'יפוג בקרוב'],
  ['green', 'בתוקף'],
];
export const firstCall = (projectId, kind) => ['listRecords', { kind, projectId }];

const INDUCTION_COL = 'תוקף הדרכת בטיחות';
const NEED_ID = 'כדי לחתום על הדרכת הבטיחות צריך ת״ז או דרכון.';
const MIN_AGE = 18;
/** מי שנולד עד התאריך הזה (כולל) הוא היום בן 18 ומעלה. */
const adultCutoff = () => {
  const today = todayYmd();
  return +today.slice(0, 4) - MIN_AGE + today.slice(4);
};
const short = (col) => col.replace(/^תוקף /, '');

/** השורה הכי חשובה לגבי תוקף: מה פג, מה עומד לפוג, או עד מתי בתוקף. */
function expiryLine(r) {
  const dated = Object.entries(r.expiries).filter(([, d]) => d).sort((a, b) => (a[1] < b[1] ? -1 : 1));
  const expired = dated.filter(([, x]) => daysFrom(x) < 0);
  const missing = Object.entries(r.unreadable || {}).filter(([, v]) => v === 'חסר').map(([c]) => short(c));
  if (missing.length) {
    const also = expired.length ? ` · פג תוקף: ${expired.map(([c]) => short(c)).join(', ')}` : '';
    return h('span', { class: 'r-exp red' }, `חסר: ${missing.join(', ')}${also}`);
  }
  if (!dated.length) return h('span', { class: 'r-exp muted' }, 'אין תאריכי תוקף');
  const [col, d] = dated[0];
  if (r.color === 'red') {
    const first = expired[0] || dated[0]; // השעון במכשיר יכול להיות שונה מעט מהשרת
    const more = expired.length > 1 ? ` ועוד ${expired.length - 1}` : '';
    return h('span', { class: 'r-exp red' }, `פג תוקף: ${short(first[0])} (${fmtDate(first[1])})${more}`);
  }
  if (r.color === 'yellow') return h('span', { class: 'r-exp yellow' }, `${short(col)} יפוג ${relDay(d)} (${fmtDate(d)})`);
  return h('span', { class: 'r-exp green' }, `בתוקף עד ${fmtDate(d)}`);
}

export default async function records(main, { project, kind }, app) {
  const K = KINDS[kind];
  let data = { fields: [], expiryColumns: [], records: [] };
  let filter = 'all';
  const pills = h('div', { class: 'filters' });
  const search = h('input', { type: 'search', class: 'search', placeholder: 'חיפוש לפי שם', 'aria-label': 'חיפוש לפי שם' });
  const list = h('div');
  const fab = h('button', { class: 'fab', type: 'button', 'aria-label': 'הוספה', onclick: () => edit(null) }, icon('plus', 30));
  main.append(
    pills,
    h('div', { class: 'search-wrap' }, icon('search', 18), search),
    list,
    h('p', { class: 'section-note' }, `רשימה ארוכה? אפשר להדביק אותה ישירות בגיליון, בלשונית ${K.sheetName}. כל עמודה שמתחילה ב"תוקף " נספרת כתאריך תפוגה.`),
    fab
  );

  function draw() {
    const counts = { all: data.records.length, red: 0, yellow: 0, green: 0 };
    data.records.forEach((r) => counts[r.color]++);
    pills.replaceChildren(
      ...FILTERS.map(([key, label]) =>
        h('button', { class: 'pill', type: 'button', 'aria-pressed': String(filter === key), onclick: () => { filter = key; draw(); } }, `${label} (${counts[key]})`)
      )
    );
    const q = search.value.trim();
    const shown = data.records.filter((r) => (filter === 'all' || r.color === filter) && (!q || r.values.name.includes(q) || (K.sub(r) || '').includes(q)));
    if (!data.records.length) return list.replaceChildren(emptyState(`עוד אין ${kind === 'workers' ? 'עובדים' : 'ציוד'} בפרויקט.`));
    if (!shown.length) return list.replaceChildren(emptyState('אין רשומות שמתאימות לסינון.'));
    list.replaceChildren(
      ...shown.map((r) =>
        h(
          'button',
          { class: 'record', type: 'button', 'data-test': 'record', onclick: () => edit(r) },
          h('span', { class: `bar ${r.color}`, 'aria-hidden': 'true' }),
          h('span', { class: 'r-main' }, h('strong', null, r.values.name), K.sub(r) ? h('span', { class: 'r-sub' }, K.sub(r)) : null, expiryLine(r),
            r.underage ? h('span', { class: 'r-exp red' }, `מתחת לגיל ${MIN_AGE}`) : null,
            r.values.foreign_worker && !r.permitIds.length ? h('span', { class: 'r-exp yellow' }, 'חסר צילום אישור עבודה') : null),
          r.certIds && r.certIds.length ? h('span', { class: 'r-doc', role: 'img', 'aria-label': 'יש צילום תעודה', title: 'יש צילום תעודה' }, icon('file', 18)) : null
        )
      )
    );
  }

  function show(d) {
    data = d;
    draw();
  }
  /** מציג רשומה שנשמרה עכשיו, בלי לחכות לטעינה מחדש של כל הרשימה. */
  function showSaved(rec) {
    if (rec.projectId !== project.id) return;
    show({ ...data, records: data.records.some((x) => x.id === rec.id) ? data.records.map((x) => (x.id === rec.id ? rec : x)) : [rec, ...data.records] });
  }
  async function load(force = false) {
    if (!data.records.length) list.replaceChildren(spinner());
    try {
      show(force ? await api(...firstCall(project.id, kind)) : await quick(...firstCall(project.id, kind), show));
    } catch (e) {
      if (e.code !== 'AUTH') list.replaceChildren(errorState(e, () => load(true)));
    }
  }

  /** הגעה מהתראה: פותחים ישר את הכרטיס. */
  function openAsked() {
    const r = app.openRecord && data.records.find((x) => x.id === app.openRecord);
    app.openRecord = null;
    if (r) edit(r);
  }

  function edit(r) {
    const inputs = {};
    const isNewWorker = kind === 'workers' && !r;
    const docs = kind === 'workers' ? { cert: workerDocsField('cert', r, showSaved, data.expiryColumns), permit: workerDocsField('permit', r, showSaved, data.expiryColumns) } : null;
    const fields = data.fields.map((f) => {
      if (f === 'foreign_worker') {
        inputs[f] = h('input', { type: 'checkbox', role: 'switch', checked: !!(r && r.values[f]) });
        // אישור העבודה מופיע מתחת למתג, רק כשהוא דלוק
        const sync = () => { docs.permit.el.hidden = !inputs[f].checked; };
        inputs[f].addEventListener('change', sync);
        sync();
        return [h('label', { class: 'switch-row' }, h('span', null, K.labels[f]), inputs[f]), docs.permit.el];
      }
      inputs[f] = f === 'notes'
        ? h('textarea', { maxlength: '2000', value: r ? r.values[f] : '' })
        : h('input', { type: K.types[f] || 'text', maxlength: '300', value: r ? r.values[f] : '', dir: f === 'phone' ? 'ltr' : null });
      if (f === 'birth_date') {
        inputs[f].max = adultCutoff();
        return field(K.labels[f], inputs[f], `אפשר להקים רק עובד מגיל ${MIN_AGE} ומעלה.`);
      }
      return field(K.labels[f] || f, inputs[f]);
    });
    const dates = {};
    const dateFields = data.expiryColumns.map((c) => {
      dates[c] = h('input', { type: 'date', value: r ? r.expiries[c] || '' : '' });
      const typed = r && r.unreadable && r.unreadable[c];
      return field(c, dates[c], typed === 'חסר' ? 'האישור הזה חסר.' : typed ? `בגיליון כתוב: ${typed}` : null);
    });
    let savedId = r ? r.id : ''; // עובד חדש שנשמר אבל קובץ שלו לא עלה: ניסיון חוזר לא יוצר אותו שוב
    const err = h('p', { class: 'form-error', role: 'alert' });
    const save = h('button', { class: 'btn btn-primary', type: 'submit' }, 'שמירה');
    const del = r ? h('button', { class: 'btn btn-ghost', type: 'button' }, icon('trash', 18), 'מחיקה') : null;
    // הרשומה העדכנית מהרשימה: אולי נוסף לה קובץ מאז שהטופס נפתח
    const present = docs && r ? h('button', { class: 'btn btn-primary btn-block certs-btn', type: 'button', onclick: () => showCerts(data.records.find((x) => x.id === r.id) || r, data.expiryColumns, project) },
      icon('file', 20), 'הצגת תעודות') : null;
    const induct = docs && r ? h('button', { class: 'btn btn-ghost btn-block certs-btn', type: 'button', onclick: () => {
      if (!r.values.id_number) return (err.textContent = `${NEED_ID} מלאו אותו ולחצו על שמירה.`), err.scrollIntoView({ block: 'center' });
      openInduction(r, project, app.session.user.name, (rec) => {
        r = rec; // הטופס הפתוח ממשיך מהמצב החדש, בלי למחוק מה שהוקלד
        showSaved(rec);
        docs.cert.refresh(rec);
        if (dates[INDUCTION_COL]) dates[INDUCTION_COL].value = rec.expiries[INDUCTION_COL] || '';
      });
    } }, icon('edit', 20), 'הדרכת בטיחות וחתימה') : null;
    const saveSign = isNewWorker ? h('button', { class: 'btn btn-ghost btn-block', type: 'submit' }, 'שמירה והדרכת בטיחות עם חתימה') : null;
    const s = sheet(
      r ? K.edit : K.add,
      present,
      induct,
      h('form', {
        novalidate: true,
        async onsubmit(e) {
          e.preventDefault();
          err.textContent = '';
          if (!inputs.name.value.trim()) return (err.textContent = 'חסר שם.');
          const thenSign = !!saveSign && e.submitter === saveSign;
          if (thenSign && !inputs.id_number.value.trim()) return (err.textContent = NEED_ID);
          const btn = thenSign ? saveSign : save;
          const birth = inputs.birth_date ? inputs.birth_date.value : '';
          if (isNewWorker && !birth) return (err.textContent = 'חסר תאריך לידה.');
          if (birth && birth > adultCutoff() && (!r || birth !== r.values.birth_date)) return (err.textContent = `העובד מתחת לגיל ${MIN_AGE}. אי אפשר להקים אותו במערכת.`);
          // בעריכה שולחים רק מה שהשתנה, כדי לא לדרוס ערכים שהוקלדו בגיליון
          const values = {};
          data.fields.forEach((f) => {
            const v = f === 'foreign_worker' ? (inputs[f].checked ? 'TRUE' : '') : inputs[f].value.trim();
            if (!r || v !== (r.values[f] || '')) values[f] = v;
          });
          const expiries = {};
          data.expiryColumns.forEach((c) => {
            const v = dates[c].value;
            if (!r || v !== (r.expiries[c] || '')) expiries[c] = v;
          });
          let stored = false;
          try {
            const rec = await busy(btn, 'שומר…', () => api('saveRecord', { kind, projectId: project.id, id: savedId, values, expiries }));
            savedId = rec.id;
            stored = true;
            showSaved(rec);
            if (docs) await docs.cert.upload(savedId, btn);
            if (docs && inputs.foreign_worker && inputs.foreign_worker.checked) await docs.permit.upload(savedId, btn);
            s.close();
            toast('נשמר');
            load();
            if (thenSign) openInduction(rec, project, app.session.user.name, showSaved);
          } catch (e2) {
            err.textContent = stored ? `הפרטים נשמרו, אבל קובץ לא עלה. ${e2.message} אפשר ללחוץ שוב על שמירה.` : e2.message;
          }
        },
      }, fields, dateFields.length ? h('div', { class: 'grid-2' }, dateFields) : null, docs && docs.cert.el, err, h('div', { class: 'row-actions' }, save, del), saveSign)
    );
    if (del) {
      del.addEventListener('click', async () => {
        if (!(await confirmDialog(`למחוק את "${r.values.name}"?`, 'מחיקה', true))) return;
        try {
          await api('deleteRecord', { kind, id: r.id });
          s.close();
          toast('נמחק');
          show({ ...data, records: data.records.filter((x) => x.id !== r.id) });
          load();
        } catch (e) {
          err.textContent = e.message;
        }
      });
    }
  }

  search.addEventListener('input', draw);
  await load();
  openAsked();
  return pullToRefresh(() => load(true));
}
