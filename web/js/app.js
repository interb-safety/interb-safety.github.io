import { api, getToken, clearToken, onAuthLost, saveCachedSession, loadCachedSession } from './api.js';
import { h, errorState, spinner } from './dom.js';

const ROUTES = [
  [/^#\/login$/, () => import('./views/login.js'), { public: true }],
  [/^#\/?$/, () => import('./views/dashboard.js')],
  [/^#\/p\/([^/]+)\/(feed|logs|register|workers|equipment|reports)$/, () => import('./views/project.js')],
  [/^#\/p\/([^/]+)\/register\/([a-zA-Z0-9]+)$/, () => import('./views/registersection.js')],
  [/^#\/p\/([^/]+)\/new\/(issue|doc)$/, () => import('./views/newpost.js')],
  [/^#\/post\/([^/]+)$/, () => import('./views/post.js')],
  [/^#\/log\/([^/]+)$/, () => import('./views/log.js')],
  [/^#\/alerts$/, () => import('./views/alerts.js'), { admin: true }],
  [/^#\/admin(?:\/(users|projects))?$/, () => import('./views/admin.js'), { admin: true }],
];

const app = {
  root: document.getElementById('app'),
  session: null,
  navigate(hash) {
    if (location.hash === hash) render();
    else location.hash = hash;
  },
  async loadSession(force = false) {
    if (app.session && !force) return app.session;
    const known = force ? null : loadCachedSession();
    if (known) { // פותחים מיד עם פרטי הכניסה מהפעם הקודמת, ומעדכנים ברקע. ההרשאות נבדקות ממילא בשרת
      app.session = known;
      const token = getToken();
      api('bootstrap').then((s) => {
        if (token !== getToken()) return;
        app.session = s;
        saveCachedSession(s);
      }).catch(() => {});
      return known;
    }
    try {
      app.session = await api('bootstrap');
      saveCachedSession(app.session);
    } catch (e) {
      const cached = e.code === 'NETWORK' ? loadCachedSession() : null;
      if (!cached) throw e;
      app.session = cached;
    }
    return app.session;
  },
  logout() {
    clearToken();
    app.session = null;
    location.hash = '#/login';
  },
};
window.__app = app;

let renderSeq = 0;
let cleanup = null;

async function render() {
  const seq = ++renderSeq;
  const hash = location.hash || '#/';
  const route = ROUTES.find(([re]) => re.test(hash));
  if (!route) {
    location.replace('#/');
    return;
  }
  const [re, loader, opts = {}] = route;
  if (!opts.public && !getToken()) {
    location.replace('#/login');
    return;
  }
  if (cleanup) {
    try {
      cleanup();
    } catch {
      /* מתעלמים */
    }
    cleanup = null;
  }
  try {
    if (!opts.public) {
      if (!app.session) app.root.replaceChildren(spinner());
      await app.loadSession();
      if (opts.admin && app.session.user.role !== 'admin') {
        location.replace('#/');
        return;
      }
    }
    const mod = await loader();
    if (seq !== renderSeq) return;
    const params = hash.match(re).slice(1);
    const view = h('div', { class: 'view' });
    app.root.replaceChildren(view);
    window.scrollTo(0, 0);
    const result = await mod.default(view, params, app);
    if (seq !== renderSeq) {
      if (typeof result === 'function') result();
      return;
    }
    cleanup = typeof result === 'function' ? result : null;
  } catch (err) {
    if (seq !== renderSeq) return;
    if (err.code === 'AUTH') return;
    app.root.replaceChildren(h('div', { class: 'view' }, errorState(err, render)));
  }
}

onAuthLost(() => {
  app.session = null;
  if (location.hash !== '#/login') location.hash = '#/login';
});
window.addEventListener('hashchange', render);
render();

if ('serviceWorker' in navigator && window.isSecureContext) {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}
