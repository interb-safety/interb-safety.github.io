/** לשונית "פנקס" בפרויקט: מה דורש טיפול, 9 חלקי הפנקס הכללי והפקת PDF. */
import { api } from '../api.js';
import { quick } from '../live.js';
import { h, icon, field, sheet, spinner, errorState, todayYmd, fmtDate, busy, pullToRefresh } from '../dom.js';
import { PARTS, SECTIONS, SECTION, dueItems, missingItems } from '../register-def.js';
import { openDoc } from './workerdocs.js';
import { openEntryForm } from './registerentry.js';

export const firstCall = (projectId) => ['registerHome', { projectId }];
const COLLAPSED = 6;

export default async function register(main, { project }, app) {
  const todo = h('div');
  const parts = h('div');
  main.append(todo, parts,
    h('button', { class: 'btn btn-ghost btn-block', type: 'button', 'data-test': 'book', onclick: () => openBook(project) }, icon('file', 20), 'הפקת הפנקס להדפסה (PDF)'),
    h('p', { class: 'section-note' }, 'לפי הטופס הרשמי של הפנקס הכללי ותיקון תשפ״ו לתקנות. כדאי להדפיס עותק ולשמור אותו באתר. רישום שנשמר לא נמחק; טעות מבטלים עם סיבה.'));
  let showAll = false;
  let home = null;

  const add = (key, opts) => openEntryForm(SECTION[key], project, app.session.user, { known: home.latest.filter((e) => e.section === key), ...opts, onSaved: () => load(true) });

  function drawTodo() {
    const today = todayYmd();
    const missing = missingItems(home.latest);
    const due = dueItems(home.latest, today);
    const rows = [
      ...due.map(({ entry, section, state }) => {
        const s = SECTION[section];
        const again = !!s.every;
        return h('button', { class: 'record', type: 'button', 'data-test': 'due',
          onclick: () => (again ? add(section, { previous: entry }) : app.navigate(`#/p/${encodeURIComponent(project.id)}/register/${section}`)) },
        h('span', { class: `bar ${state.color}`, 'aria-hidden': 'true' }),
        h('span', { class: 'r-main' }, h('strong', null, entry.subject || s.title), h('span', { class: 'r-sub' }, entry.subject ? s.title : ''), h('span', { class: `r-exp ${state.color}` }, state.text)));
      }),
      ...missing.map((m) => h('button', { class: 'record', type: 'button', 'data-test': 'missing', onclick: () => add(m.section, { preset: m.preset }) },
        h('span', { class: 'bar red', 'aria-hidden': 'true' }), h('span', { class: 'r-main' }, h('strong', null, m.text), h('span', { class: 'r-sub' }, SECTION[m.section].title)))),
    ];
    if (!rows.length) {
      todo.replaceChildren(h('div', { class: 'log-cta' }, h('div', null, h('strong', null, 'הפנקס מעודכן'), h('p', null, 'אין בדיקות שהגיע מועדן, לפי מה שרשום בפנקס.')), icon('check', 26)));
      return;
    }
    todo.replaceChildren(
      h('p', { class: 'field-title' }, `דורש טיפול · ${rows.length}`),
      h('div', null, showAll ? rows : rows.slice(0, COLLAPSED)),
      !showAll && rows.length > COLLAPSED ? h('button', { class: 'btn btn-ghost btn-block', type: 'button', onclick: () => { showAll = true; drawTodo(); } }, `הצגת עוד ${rows.length - COLLAPSED}`) : '');
  }

  function show(data) {
    home = data;
    drawTodo();
    parts.replaceChildren(...PARTS.map((p) => h('section', { class: 'log-month' },
      h('p', { class: 'field-title' }, `חלק ${p.n} · ${p.title}`),
      h('div', null, SECTIONS.filter((s) => s.part === p.n).map((s) => {
        const n = home.counts[s.key] || 0;
        return h('a', { class: 'record', href: `#/p/${encodeURIComponent(project.id)}/register/${s.key}`, 'data-test': 'section' },
          h('span', { class: 'r-main' }, h('strong', null, s.title), h('span', { class: 'r-sub' }, n === 0 ? 'אין רישומים' : n === 1 ? 'רישום אחד' : `${n} רישומים`)));
      })))));
  }

  async function load(force = false) {
    if (!home) todo.replaceChildren(spinner());
    try {
      show(force ? await api(...firstCall(project.id)) : await quick(...firstCall(project.id), show));
    } catch (e) {
      if (e.code !== 'AUTH') todo.replaceChildren(errorState(e, () => load(force)));
    }
  }
  await load();
  return pullToRefresh(() => load(true));
}

/** הפקת הפנקס: כולו, או בדיקות ואירועים בטווח תאריכים. */
function openBook(project) {
  const from = h('input', { type: 'date', max: todayYmd() });
  const to = h('input', { type: 'date', max: todayYmd() });
  const err = h('p', { class: 'form-error', role: 'alert' });
  const btn = h('button', { class: 'btn btn-primary btn-block', type: 'button' }, 'הפקת PDF');
  btn.addEventListener('click', async () => {
    err.textContent = '';
    if (from.value && to.value && from.value > to.value) return (err.textContent = 'תאריך ההתחלה מאוחר מתאריך הסיום.');
    try {
      const blob = await busy(btn, 'אוסף את הרישומים…', async () => {
        const [{ entries }, { records }, { buildRegisterPdf }] = await Promise.all([
          api('exportRegister', { projectId: project.id, from: from.value, to: to.value }),
          api('listRecords', { kind: 'workers', projectId: project.id }),
          import('../registerpdf.js'),
        ]);
        const today = todayYmd();
        const workers = records.map((r) => ({ name: r.values.name, id: r.values.id_number, employer: r.values.employer, induction: r.expiries['תוקף הדרכת בטיחות'] || '' }))
          .sort((a, b) => a.name.localeCompare(b.name, 'he')).map((w, i) => ({ ...w, n: i + 1, expired: !!w.induction && w.induction < today }));
        return buildRegisterPdf({ project, entries, workers, from: from.value, to: to.value }, (n) => { btn.textContent = `מכין עמוד ${n + 1}…`; });
      });
      s.close();
      openDoc(`פנקס כללי ${project.name} ${fmtDate(todayYmd())}`, async () => blob);
    } catch (e) {
      err.textContent = e.message;
    }
  });
  const s = sheet('הפקת הפנקס להדפסה',
    h('p', { class: 'lead' }, 'בלי תאריכים יופק הפנקס כולו. התאריכים מסננים רק בדיקות, אירועים והדרכות.'),
    h('div', { class: 'grid-2' }, field('מתאריך', from), field('עד תאריך', to)), err, btn);
}
