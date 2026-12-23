import { api, fileUrl } from '../api.js';
import { quick } from '../live.js';
import { groupAlerts } from './alerts.js';
import { getTheme, setTheme } from '../theme.js';
import { h, icon, topbar, countChips, photo, spinner, errorState, emptyState, fmtDate, daysFrom, sheet, pullToRefresh } from '../dom.js';

const COLOR_WORD = { green: 'תקין', yellow: 'דורש תשומת לב', red: 'דחוף' };

export function scoreTag(score, color) {
  return h(
    'div',
    {
      class: `tag tag-${color}`,
      'aria-label': `ציון בטיחות ${score} — ${COLOR_WORD[color]}`,
      style: `--score:${Math.max(0, Math.min(100, Number(score) || 0))}`, // מילוי הטבעת
    },
    h('span', { class: 'tag-hole', 'aria-hidden': 'true' }),
    h('span', { class: 'tag-score', 'data-test': 'score' }, String(score)),
    h('span', { class: 'tag-label' }, 'ציון')
  );
}

function reportLine(p) {
  if (!p.lastReport) {
    return h('div', { class: 'metric metric-report' }, h('span', { class: 'metric-name' }, icon('file', 20), 'דוח ממונה אחרון'), h('span', { class: 'muted' }, 'אין עדיין'));
  }
  const age = -daysFrom(p.lastReport.date);
  const stale = age > 30;
  return h(
    'div',
    { class: 'metric metric-report' },
    h('span', { class: 'metric-name' }, icon('file', 20), 'דוח ממונה אחרון'),
    h(
      'a',
      { href: fileUrl(p.lastReport.fileId), target: '_blank', rel: 'noopener', class: stale ? 'is-stale' : '', onclick: (e) => e.stopPropagation() },
      fmtDate(p.lastReport.date),
      stale ? h('small', null, ` (לפני ${age} ימים)`) : null
    )
  );
}

/** יומן העבודה האחרון: היום, אתמול, או לפני כמה ימים (מסומן אם עבר יותר מיומיים). */
function logLine(p) {
  const href = `#/p/${encodeURIComponent(p.id)}/logs`;
  const name = h('span', { class: 'metric-name' }, icon('calendar', 20), 'יומן עבודה');
  if (!p.lastLog) return h('a', { class: 'metric metric-report metric-log', href }, name, h('span', { class: 'muted' }, 'אין עדיין'));
  const age = -daysFrom(p.lastLog.date);
  const when = age === 0 ? 'היום' : age === 1 ? 'אתמול' : fmtDate(p.lastLog.date);
  const draft = p.lastLog.status === 'draft' ? ' · טיוטה' : '';
  return h('a', { class: 'metric metric-report metric-log', href }, name,
    h('span', { class: age > 2 ? 'log-when is-stale' : 'log-when' }, when + draft, age > 2 ? h('small', null, ` (לפני ${age} ימים)`) : null));
}

function card(p) {
  const href = `#/p/${encodeURIComponent(p.id)}/feed`;
  return h(
    'article',
    { class: 'project-card', 'data-test': 'project-card' },
    h(
      'a',
      { class: 'project-link', href, 'aria-label': `פתיחת ${p.name}` },
      h('div', { class: 'cover' }, p.coverId ? photo(p.coverId, { w: 900, alt: '' }) : h('div', { class: 'cover-empty' }, icon('helmet', 40))),
      scoreTag(p.score, p.scoreColor),
      h('div', { class: 'project-head' }, h('h2', null, p.name), p.address ? h('p', null, p.address) : null)
    ),
    h(
      'div',
      { class: 'metrics' },
      h('a', { class: 'metric', href: `#/p/${encodeURIComponent(p.id)}/workers` }, h('span', { class: 'metric-name' }, icon('users', 20), 'עובדים'),
        countChips(p.workers, { red: 'פג תוקף', yellow: 'יפוג בקרוב', green: 'בתוקף' })),
      h('a', { class: 'metric', href: `#/p/${encodeURIComponent(p.id)}/equipment` }, h('span', { class: 'metric-name' }, icon('wrench', 20), 'ציוד'),
        countChips(p.equipment, { red: 'פג תוקף', yellow: 'יפוג בקרוב', green: 'בתוקף' })),
      h('a', { class: 'metric', href }, h('span', { class: 'metric-name' }, icon('alert', 20), 'ליקויים'),
        countChips(p.issues, { red: 'באיחור', yellow: 'פתוחים', green: 'סגורים' })),
      logLine(p),
      reportLine(p)
    )
  );
}

function themeSwitch() {
  const opts = [['auto', 'אוטומטי'], ['light', 'בהיר'], ['dark', 'כהה']];
  const buttons = opts.map(([key, label]) =>
    h('button', {
      type: 'button', 'aria-pressed': String(getTheme() === key),
      onclick: () => {
        setTheme(key);
        buttons.forEach((b, i) => b.setAttribute('aria-pressed', String(opts[i][0] === key)));
      },
    }, label)
  );
  return h('div', { class: 'theme-switch' }, h('p', null, 'מראה'), h('div', { class: 'segmented', role: 'group', 'aria-label': 'מראה' }, buttons));
}

function menu(app) {
  const u = app.session.user;
  const s = sheet(
    'תפריט',
    h('p', { class: 'lead' }, u.name, h('br'), h('small', { class: 'muted' }, u.role === 'admin' ? 'מנהל' : 'חבר צוות')),
    h(
      'div',
      { class: 'menu-list' },
      u.role === 'admin' ? h('a', { class: 'menu-item', href: '#/admin/projects' }, icon('settings'), 'ניהול פרויקטים ומשתמשים') : null,
      h('button', { class: 'menu-item', type: 'button', onclick: () => { s.close(); app.logout(); } }, icon('logout'), 'יציאה')
    ),
    themeSwitch()
  );
  s.body.querySelectorAll('a').forEach((a) => a.addEventListener('click', () => s.close()));
}

export default async function dashboard(root, _p, app) {
  const list = h('div', { class: 'cards' });
  const search = h('input', { type: 'search', placeholder: 'חיפוש פרויקט', 'aria-label': 'חיפוש פרויקט', class: 'search' });
  let projects = [];

  const refreshBtn = h('button', { class: 'icon-btn', type: 'button', 'aria-label': 'רענון', onclick: () => load(true) }, icon('refresh'));
  const menuBtn = h('button', { class: 'icon-btn', type: 'button', 'aria-label': 'תפריט', onclick: () => menu(app) }, icon('menu'));

  const isAdmin = app.session.user.role === 'admin';
  const badge = h('span', { class: 'bell-count', hidden: true, 'aria-hidden': 'true' });
  const bell = isAdmin ? h('a', { class: 'icon-btn bell', href: '#/alerts', 'aria-label': 'התראות', 'data-test': 'bell' }, icon('bell'), badge) : null;
  function showBell(d) {
    const red = groupAlerts(d.items).filter((r) => r.level === 'red').length;
    badge.textContent = red > 99 ? '99+' : String(red);
    badge.hidden = !red;
    bell.setAttribute('aria-label', red ? `התראות: ${red} חריגות` : 'התראות');
  }

  root.append(
    topbar({ title: app.session.settings.app_name, sub: 'סיכום בטיחות', actions: [bell, refreshBtn, menuBtn].filter(Boolean) }),
    h('main', { class: 'page' }, h('div', { class: 'search-wrap' }, icon('search', 18), search), list)
  );

  function draw() {
    const q = search.value.trim();
    const shown = q ? projects.filter((p) => p.name.includes(q) || p.address.includes(q)) : projects;
    if (!projects.length) {
      list.replaceChildren(
        emptyState(
          'אין עדיין פרויקטים פעילים.',
          app.session.user.role === 'admin' ? h('a', { class: 'btn btn-primary', href: '#/admin/projects' }, 'הוספת פרויקט') : h('span', { class: 'muted' }, 'מנהל המערכת יכול להוסיף פרויקט.')
        )
      );
    } else if (!shown.length) {
      list.replaceChildren(emptyState('אין פרויקט בשם הזה.'));
    } else {
      list.replaceChildren(...shown.map(card));
    }
  }

  function show(d) {
    projects = d.projects;
    app.projects = app.projects || new Map();
    projects.forEach((p) => app.projects.set(p.id, { id: p.id, name: p.name, address: p.address, coverId: p.coverId, active: true }));
    draw();
  }
  async function load(force = false) {
    if (!projects.length) list.replaceChildren(spinner());
    refreshBtn.classList.add('is-spinning');
    try {
      show(force ? await api('dashboard') : await quick('dashboard', {}, show));
    } catch (e) {
      if (e.code !== 'AUTH') list.replaceChildren(errorState(e, () => load(true)));
    } finally {
      refreshBtn.classList.remove('is-spinning');
    }
  }

  search.addEventListener('input', draw);
  await load();
  const loadBell = (force) => (isAdmin ? (force ? api('alerts') : quick('alerts', {}, showBell)).then(showBell).catch(() => {}) : null); // הפעמון לא מעכב את המסך
  loadBell(false);
  return pullToRefresh(() => { loadBell(true); return load(true); });
}
