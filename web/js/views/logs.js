/** לשונית "יומן" בפרויקט: היומן של היום ורשימת כל היומנים לפי חודשים. */
import { api } from '../api.js';
import { quick } from '../live.js';
import { h, icon, spinner, errorState, emptyState, todayYmd, addDaysYmd, pullToRefresh } from '../dom.js';
import { LOG_STATUS, logDay, openLogEditor, workersText } from './logedit.js';

const PAGE = 60;
export const firstCall = (projectId) => ['listLogs', { projectId, offset: 0, limit: PAGE }];
const monthName = (ymd) => new Intl.DateTimeFormat('he-IL', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(ymd + 'T00:00:00Z'));

function logRow(l) {
  const st = LOG_STATUS[l.status] || LOG_STATUS.draft;
  const facts = [
    l.serial ? `#${l.serial}` : '',
    l.totalWorkers ? workersText(l.totalWorkers) : '',
    l.counts.contractors ? `${l.companies.length || l.counts.contractors} קבלנים` : '',
    l.weather,
  ].filter(Boolean).join(' · ');
  const extras = [
    l.counts.pourings ? `${l.counts.pourings} יציקות` : '',
    l.counts.notes ? `${l.counts.notes} הערות` : '',
    l.fileId ? 'קובץ מצורף' : '',
  ].filter(Boolean).join(' · ');
  return h(
    'a',
    { class: 'record', href: `#/log/${encodeURIComponent(l.id)}`, 'data-test': 'log' },
    h('span', { class: `bar ${st.bar}`, 'aria-hidden': 'true' }),
    h('span', { class: 'r-main' },
      h('strong', null, logDay(l.date)),
      facts ? h('span', { class: 'r-sub' }, facts) : null,
      h('span', { class: `r-exp ${st.bar}` }, st.label, extras ? h('span', { class: 'muted' }, ` · ${extras}`) : null))
  );
}

export default async function logs(main, { project }, app) {
  const today = h('div', { class: 'log-today' });
  const list = h('div');
  const more = h('div', { class: 'load-more' });
  const fab = h('button', { class: 'fab', type: 'button', 'aria-label': 'יומן לתאריך אחר', onclick: () => create(state.hasToday ? addDaysYmd(todayYmd(), -1) : todayYmd()) }, icon('plus', 30));
  main.append(today, list, more, h('p', { class: 'section-note' }, 'יומן שנחתם ננעל לעריכה. מנהל יכול לאשר אותו או להחזיר אותו לטיוטה.'), fab);

  let loaded = [];
  let state = { hasMore: false, total: 0, hasToday: false };

  /** ליומן חדש מעתיקים את הצוות והקבלנים מהיומן האחרון. */
  async function create(date) {
    let template = null;
    if (loaded[0]) {
      try {
        template = (await quick('getLog', { id: loaded[0].id })).log;
      } catch {
        template = null; // אפשר גם בלי העתקה
      }
    }
    openLogEditor({ project, template, date, onSaved: (log) => app.navigate(`#/log/${encodeURIComponent(log.id)}`) });
  }

  /** מחזיר את היומן של היום אם יש, כדי שלא יופיע פעמיים. */
  function drawToday() {
    const t = todayYmd();
    const mine = loaded.find((l) => l.date === t);
    if (mine) {
      today.replaceChildren(h('p', { class: 'field-title' }, 'היום'), h('div', null, logRow(mine)));
      return mine;
    }
    today.replaceChildren(
      h('div', { class: 'log-cta' },
        h('div', null, h('strong', null, 'עוד אין יומן להיום'), h('p', null, logDay(t))),
        h('button', { class: 'btn btn-primary', type: 'button', 'data-test': 'new-log', onclick: () => create(t) }, icon('plus', 20), 'פתיחת יומן'))
    );
    return null;
  }

  function draw() {
    const todays = drawToday();
    const rest = loaded.filter((l) => l !== todays);
    if (!loaded.length) {
      list.replaceChildren(emptyState('עוד אין יומני עבודה בפרויקט.'));
      more.replaceChildren();
      return;
    }
    const groups = [];
    for (const l of rest) {
      const key = l.date.slice(0, 7);
      if (!groups.length || groups[groups.length - 1].key !== key) groups.push({ key, name: monthName(l.date), items: [] });
      groups[groups.length - 1].items.push(l);
    }
    list.replaceChildren(
      ...groups.map((g) => h('section', { class: 'log-month' },
        h('p', { class: 'field-title' }, `${g.name} · ${g.items.length} ${g.items.length === 1 ? 'יומן' : 'יומנים'}`),
        h('div', null, g.items.map(logRow))))
    );
    more.replaceChildren(state.hasMore
      ? h('button', { class: 'btn btn-ghost', type: 'button', onclick: (e) => load(true, e.currentTarget) }, `עוד יומנים (${state.total - loaded.length})`)
      : '');
  }

  function show(res, append = false) {
    loaded = append ? loaded.concat(res.logs) : res.logs;
    state = res;
    draw();
  }
  async function load(append = false, btn = null, force = false) {
    if (!append && !loaded.length) list.replaceChildren(spinner());
    if (btn) btn.disabled = true;
    try {
      if (append) show(await api('listLogs', { projectId: project.id, offset: loaded.length, limit: PAGE }), true);
      else show(force ? await api(...firstCall(project.id)) : await quick(...firstCall(project.id), (res) => show(res)));
    } catch (e) {
      if (btn) btn.disabled = false;
      if (e.code !== 'AUTH') list.replaceChildren(errorState(e, () => load(append)));
    }
  }

  await load();
  return pullToRefresh(() => load(false, null, true));
}
