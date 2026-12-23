/** התראות למנהלים: כל מה שחורג או מתקרב למועד, בכל הפרויקטים. */
import { quick } from '../live.js';
import { api } from '../api.js';
import { h, topbar, spinner, errorState, emptyState, pullToRefresh } from '../dom.js';

const KINDS = [['all', 'הכול'], ['worker', 'עובדים'], ['equipment', 'ציוד'], ['issue', 'ליקויים'], ['register', 'פנקס'], ['log', 'יומנים'], ['report', 'דוחות']];
const PAGE = 20;

/** שורה אחת לכל עובד או פריט, גם כשיש לו כמה חריגות. */
export function groupAlerts(items) {
  const rows = new Map();
  for (const i of items) {
    const byItem = i.kind === 'worker' || i.kind === 'equipment' || i.title === 'פנקס כללי'; // כל רישומי החובה שחסרים באתר: שורה אחת
    const id = byItem ? i.key.split(':').slice(0, 3).join(':') : i.key;
    const row = rows.get(id);
    if (!row) rows.set(id, { ...i, texts: [i], recordId: i.key.split(':')[2] });
    else {
      row.texts.push(i);
      if (i.level === 'red') row.level = 'red';
    }
  }
  return [...rows.values()].sort((a, b) => (a.level === b.level ? 0 : a.level === 'red' ? -1 : 1));
}

export default async function alerts(root, _p, app) {
  const pills = h('div', { class: 'filters' });
  const list = h('div');
  root.append(topbar({ title: 'התראות', sub: 'כל הפרויקטים', back: '#/' }), h('main', { class: 'page page-narrow' }, pills, list));
  let rows = null;
  let kind = 'all';
  const open = new Set(); // פרויקטים שנפתחו במלואם

  function draw() {
    const n = (k) => rows.filter((r) => k === 'all' || r.kind === k).length;
    pills.replaceChildren(...KINDS.filter(([k]) => k === 'all' || n(k)).map(([k, label]) =>
      h('button', { class: 'pill', type: 'button', 'aria-pressed': String(kind === k), onclick: () => { kind = k; draw(); } }, `${label} (${n(k)})`)));
    const shown = rows.filter((r) => kind === 'all' || r.kind === kind);
    if (!shown.length) return list.replaceChildren(emptyState('אין התראות. הכול בתוקף ובמועד.'));
    const groups = new Map();
    shown.forEach((r) => groups.set(r.projectId, [...(groups.get(r.projectId) || []), r]));
    list.replaceChildren(...[...groups.entries()].map(([pid, all]) => {
      const red = all.filter((r) => r.level === 'red').length;
      const some = open.has(pid) ? all : all.slice(0, PAGE);
      return h('section', { class: 'log-month', 'data-test': 'alert-group' },
        h('p', { class: 'field-title' }, `${all[0].projectName} · ${red} חריגות · ${all.length - red} מתקרבים`),
        h('div', null, some.map((r) => h('button', { class: 'record', type: 'button', 'data-test': 'alert', onclick: () => {
          if (r.kind === 'worker' || r.kind === 'equipment') app.openRecord = r.recordId; // הרשימה תיפתח ישר על הכרטיס
          app.navigate(r.link);
        } },
        h('span', { class: `bar ${r.level}`, 'aria-hidden': 'true' }),
        h('span', { class: 'r-main' }, h('strong', null, r.title), r.texts.map((t) => h('span', { class: `r-exp ${t.level}` }, t.text)))))),
        all.length > some.length ? h('button', { class: 'btn btn-ghost btn-block', type: 'button', onclick: () => { open.add(pid); draw(); } }, `הצגת עוד ${all.length - some.length}`) : null);
    }));
  }
  const show = (d) => { rows = groupAlerts(d.items); draw(); };
  async function load(force = false) {
    if (!rows) list.replaceChildren(spinner());
    try {
      show(force ? await api('alerts') : await quick('alerts', {}, show));
    } catch (e) {
      if (e.code !== 'AUTH') list.replaceChildren(errorState(e, () => load(true)));
    }
  }
  await load();
  return pullToRefresh(() => load(true));
}
