const test = require('node:test');
const assert = require('node:assert/strict');
const { createDevServer } = require('../dev/server');

async function withServer(fn) {
  const { server, backend } = createDevServer({ seedData: true });
  await new Promise((r) => server.listen(0, r));
  const base = 'http://127.0.0.1:' + server.address().port;
  try {
    await fn(base, backend);
  } finally {
    server.close();
  }
}

const api = (base, action, payload, token) =>
  fetch(base + '/api', { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: JSON.stringify({ action, payload, token }) }).then((r) => r.json());

test('dev server: seeded login, dashboard, photos and dev config', async () => {
  await withServer(async (base) => {
    const login = await api(base, 'login', { phone: '0500000000', pin: '1234' });
    assert.equal(login.ok, true);
    const dash = await api(base, 'dashboard', {}, login.data.token);
    assert.equal(dash.data.projects.length, 3);
    const cover = dash.data.projects[0].coverId;
    const img = await fetch(base + '/drive/' + cover);
    assert.equal(img.status, 200);
    assert.equal(img.headers.get('content-type'), 'image/jpeg');
    const cfg = await (await fetch(base + '/config.js')).text();
    assert.match(cfg, /apiUrl: '\/api'/);
  });
});

test('dev server refuses paths outside web/', async () => {
  await withServer(async (base) => {
    const r = await fetch(base + '/..%2fserver%2fCode.gs');
    assert.equal(r.status, 404);
    const r2 = await fetch(base + '/drive/nope');
    assert.equal(r2.status, 404);
  });
});

test('the web app is installable: manifest, icons and service worker are served', async () => {
  await withServer(async (base) => {
    const m = await (await fetch(base + '/manifest.webmanifest')).json();
    assert.equal(m.name, 'שטח בטוח Inter B');
    assert.equal(m.dir, 'rtl');
    assert.equal(m.lang, 'he');
    assert.equal(m.display, 'standalone');
    assert.equal(m.start_url, './');
    const sizes = m.icons.map((i) => i.sizes);
    assert.ok(sizes.includes('192x192') && sizes.includes('512x512'));
    for (const i of m.icons) {
      const r = await fetch(base + '/' + i.src);
      assert.equal(r.status, 200, i.src);
      assert.equal(r.headers.get('content-type'), 'image/png');
    }
    assert.equal((await fetch(base + '/icons/apple-touch-icon.png')).status, 200);
    const sw = await (await fetch(base + '/sw.js')).text();
    assert.doesNotThrow(() => new Function(sw));
    // כל קובץ שה-service worker שומר מראש חייב להתקיים
    const shell = JSON.parse(sw.match(/const SHELL = (\[[\s\S]*?\]);/)[1].replace(/'/g, '"'));
    for (const f of shell) {
      const r = await fetch(base + '/' + f.replace(/^\.\//, ''));
      assert.equal(r.status, 200, f);
    }
  });
});
