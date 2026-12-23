import { h, icon, sheet, fmtDate, daysFrom } from '../dom.js';
import { docName, loadDoc, openDoc } from './workerdocs.js';

const MISSING = 'חסר';
const short = (col) => col.replace(/^תוקף /, '');

/** תוקף לתצוגה: הצבע וגם המילים, כדי שלא יהיה תלוי בצבע בלבד. */
function validity(ymd) {
  if (!ymd) return { color: '', text: '' };
  return daysFrom(ymd) < 0 ? { color: 'red', text: `פג תוקף ב־${fmtDate(ymd)}` } : { color: 'green', text: `בתוקף עד ${fmtDate(ymd)}` };
}

/** כל מה שמציגים על עובד: קבצים לפי סדר עמודות התוקף, ואז מה שחסר. */
export function certRows(worker, columns) {
  const labels = worker.docLabels || {};
  const files = ['cert', 'permit'].flatMap((doc) => (worker[doc === 'cert' ? 'certIds' : 'permitIds'] || []).map((id, i) => ({
    id, label: docName(worker, doc, id, i), named: !!labels[id], ymd: labels[id] ? worker.expiries['תוקף ' + labels[id]] || '' : '',
  })));
  const order = columns.map(short);
  const rank = (f) => (f.named ? (order.includes(f.label) ? order.indexOf(f.label) : order.length) : order.length + 1);
  files.sort((a, b) => rank(a) - rank(b));
  // שני קבצים מאותו סוג (שני צדדים של אשרה): ממספרים, כדי שאפשר יהיה להבדיל
  const count = {};
  files.forEach((f) => { count[f.label] = (count[f.label] || 0) + 1; f.title = count[f.label] > 1 ? `${f.label} (${count[f.label]})` : f.label; });
  const has = new Set(files.filter((f) => f.named).map((f) => f.label));
  const allNamed = files.every((f) => f.named);
  const missing = columns.filter((c) => !has.has(short(c))).flatMap((c) => {
    if ((worker.unreadable || {})[c] === MISSING) return [{ label: short(c), text: MISSING }];
    // יש תאריך אבל אין קובץ. כשיש קבצים בלי שם אי אפשר לדעת, ולכן לא טוענים שחסר
    if (worker.expiries[c] && allNamed) return [{ label: short(c), text: `${validity(worker.expiries[c]).text}, לא צורף קובץ` }];
    return [];
  });
  return { files, missing };
}

/** מסך להצגה למפקח: לקריאה בלבד, בלי עריכה ובלי מחיקה. */
export function showCerts(worker, columns, project) {
  const v = worker.values;
  const { files, missing } = certRows(worker, columns);
  const s = sheet('תעודות עובד',
    h('div', { class: 'certs-head' },
      h('strong', null, v.name),
      v.id_number ? h('span', null, 'ת״ז או דרכון: ', h('bdi', null, v.id_number)) : null,
      h('span', null, [v.employer, project.name].filter(Boolean).join(' · '))),
    files.length
      ? h('div', { class: 'certs-list' }, files.map((f) => {
        const st = validity(f.ymd);
        return h('button', { class: 'cert-row', type: 'button', 'data-test': 'cert', onclick: () => openDoc(f.title, loadDoc(worker, f.id)) },
          icon('file', 22), h('span', { class: 'cert-text' }, h('strong', null, f.title), st.text ? h('span', { class: st.color }, st.text) : null), icon('forward', 18));
      }))
      : h('p', { class: 'lead' }, 'עוד לא צורפו תעודות לעובד הזה.'),
    missing.length ? [
      h('p', { class: 'field-title' }, 'חסר'),
      h('div', { class: 'certs-list' }, missing.map((m) => h('div', { class: 'cert-row', 'data-test': 'cert-missing' },
        icon('alert', 22), h('span', { class: 'cert-text' }, h('strong', null, m.label), h('span', { class: 'red' }, m.text))))),
    ] : null);
  s.el.classList.add('sheet-tall');
}
