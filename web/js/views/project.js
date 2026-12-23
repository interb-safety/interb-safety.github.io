import { h, icon, topbar } from '../dom.js';
import { quick, prefetch } from '../live.js';

const TABS = [
  ['feed', 'עדכונים', 'feed'],
  ['logs', 'יומן', 'calendar'],
  ['register', 'פנקס', 'book'],
  ['workers', 'עובדים', 'users'],
  ['equipment', 'ציוד', 'wrench'],
  ['reports', 'דוחות', 'file'],
];
const LOADERS = {
  feed: () => import('./feed.js'),
  logs: () => import('./logs.js'),
  register: () => import('./register.js'),
  workers: () => import('./records.js'),
  equipment: () => import('./records.js'),
  reports: () => import('./reports.js'),
};

/** פרויקט מהזיכרון או מהשרת (לשם, תמונה ומצב ארכיון). */
export async function getProject(app, id) {
  app.projects = app.projects || new Map();
  if (!app.projects.has(id)) app.projects.set(id, await quick('getProject', { id }, (p) => app.projects.set(id, p)));
  return app.projects.get(id);
}

export default async function project(root, [projectId, tab], app) {
  const proj = await getProject(app, projectId);
  const base = `#/p/${encodeURIComponent(projectId)}`;
  root.classList.add('has-tabbar');
  const main = h('main', { class: 'page page-narrow' });
  root.append(
    topbar({ title: proj.name, sub: tab === 'register' ? 'פנקס כללי' : TABS.find((t) => t[0] === tab)[1], back: '#/' }),
    main,
    h(
      'nav',
      { class: 'tabbar', 'aria-label': 'מסכי הפרויקט' },
      TABS.map(([key, label, ic]) => h('a', { href: `${base}/${key}`, 'aria-current': key === tab ? 'page' : null }, icon(ic, 24), label))
    )
  );
  const mod = await LOADERS[tab]();
  const cleanup = await mod.default(main, { project: proj, kind: tab }, app);
  warmUp(projectId);
  return cleanup;
}

/** אחרי שהמסך הראשון מוכן, טוענים ברקע את שאר הלשוניות של הפרויקט, כדי שייפתחו מיד. */
const warmed = new Set();
async function warmUp(projectId) {
  if (warmed.has(projectId) || (navigator.connection && navigator.connection.saveData)) return;
  warmed.add(projectId);
  const calls = [];
  for (const [key] of TABS) calls.push((await LOADERS[key]()).firstCall(projectId, key));
  prefetch(calls);
}
