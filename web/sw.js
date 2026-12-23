// Service worker: האפליקציה נפתחת גם בלי קליטה (הקבצים שמורים), ומתעדכנת לבד כשיש רשת.
const CACHE = 'interb-safety-v11';
const NETWORK_WAIT_MS = 1000; // בקליטה חלשה לא מחכים לרשת יותר מזה אם יש עותק שמור
const SHELL = [
  './',
  './index.html',
  './config.js',
  './manifest.webmanifest',
  './css/app.css',
  './icons/icon-192.png',
  './icons/icon.svg',
  './js/app.js',
  './js/api.js',
  './js/live.js',
  './js/dom.js',
  './js/icons.js',
  './js/image.js',
  './js/pdf.js',
  './js/drafts.js',
  './js/formpdf.js',
  './js/induction-text.js',
  './js/signpad.js',
  './js/xlsx.js',
  './js/views/alerts.js',
  './js/views/userimport.js',
  './js/views/sendcodes.js',
  './js/register-def.js',
  './js/registerpdf.js',
  './js/share.js',
  './js/theme.js',
  './js/views/login.js',
  './js/views/dashboard.js',
  './js/views/project.js',
  './js/views/feed.js',
  './js/views/post.js',
  './js/views/logs.js',
  './js/views/log.js',
  './js/views/logedit.js',
  './js/views/newpost.js',
  './js/views/records.js',
  './js/views/workerdocs.js',
  './js/views/certs.js',
  './js/views/induction.js',
  './js/views/register.js',
  './js/views/registersection.js',
  './js/views/registerentry.js',
  './js/views/registerpeople.js',
  './js/views/reports.js',
  './js/views/admin.js'
];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL.map((u) => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE && k.startsWith('interb-safety-')).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);

  // קבצי האפליקציה: קודם רשת (כדי לקבל עדכונים); אם אין רשת או שהיא איטית — מהשמור
  if (url.origin === self.location.origin) {
    event.respondWith(networkFirst(req));
    return;
  }

  // גופנים: מהשמור, ובמקביל מתעדכנים
  if (url.hostname === 'fonts.googleapis.com' || url.hostname === 'fonts.gstatic.com') {
    event.respondWith(
      caches.open(CACHE).then((c) =>
        c.match(req).then((hit) => {
          const net = fetch(req).then((res) => {
            if (res.ok || res.type === 'opaque') c.put(req, res.clone());
            return res;
          }).catch(() => hit);
          return hit || net;
        })
      )
    );
  }
});

function fromCache(req) {
  return caches.match(req, { ignoreSearch: true }).then((r) => r || (req.mode === 'navigate' ? caches.match('./index.html') : undefined));
}

function networkFirst(req) {
  return new Promise((resolve) => {
    let done = false;
    const finish = (res) => {
      if (!done && res) {
        done = true;
        resolve(res);
      }
    };
    const timer = setTimeout(() => fromCache(req).then(finish), NETWORK_WAIT_MS);
    // no-cache: שואל את השרת אם הקובץ השתנה. בלי זה הדפדפן מחזיק גרסה ישנה עד 10 דקות אחרי פרסום
    fetch(req.mode === 'navigate' ? req.url : req, { cache: 'no-cache' })
      .then((res) => {
        clearTimeout(timer);
        if (res.ok) {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(req, copy));
        }
        finish(res);
      })
      .catch(() => {
        clearTimeout(timer);
        fromCache(req).then((r) => finish(r || Response.error()));
      });
  });
}
