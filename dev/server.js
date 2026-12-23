/**
 * שרת פיתוח מקומי: מגיש את web/ ומריץ את קוד ה-Apps Script האמיתי על fakes בזיכרון.
 *   npm run dev            → http://localhost:8080  (כניסה: 0500000000 / 1234)
 *   PORT=9000 LATENCY_MS=800 SEED=0 npm run dev
 */
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { loadServer } = require('./load-server');
const { seed } = require('./seed');
const { importCemento } = require('./import-cemento');

const WEB = path.join(__dirname, '..', 'web');
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png',
  '.svg': 'image/svg+xml', '.jpg': 'image/jpeg', '.ico': 'image/x-icon',
};
const devConfig = (timeoutMs) => `export const CONFIG = {
  apiUrl: '/api',
  timeoutMs: ${timeoutMs},
  uploadTimeoutMs: ${timeoutMs},
  photoUrl: (id, w) => '/drive/' + encodeURIComponent(id),
  fileUrl: (id) => '/drive/' + encodeURIComponent(id),
};
`;

function createDevServer({ seedData = true, latencyMs = 0, timeoutMs = 60000, cementoDir = '' } = {}) {
  const DEV_CONFIG = devConfig(timeoutMs);
  const backend = loadServer();
  // CEMENTO_DIR: נתונים אמיתיים מייצוא Cemento (תיקייה מקומית מחוץ לריפו) במקום נתוני הדמו
  const demo = cementoDir
    ? importCemento(backend, { dir: cementoDir, log: (c) => console.table(c) })
    : seedData ? seed(backend) : null;

  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://localhost');
    if (req.method === 'POST' && url.pathname === '/api') {
      let body = '';
      req.on('data', (c) => (body += c));
      req.on('end', () => {
        setTimeout(() => {
          const out = backend.ctx.doPost({ postData: { contents: body } });
          res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
          res.end(out.getContent());
        }, latencyMs);
      });
      return;
    }
    if (url.pathname.startsWith('/drive/')) {
      const f = backend.gas.state.files.get(decodeURIComponent(url.pathname.slice(7)));
      if (!f) return send404(res);
      res.writeHead(200, { 'Content-Type': f.getMimeType(), 'Cache-Control': 'max-age=3600' });
      return res.end(f.getBlob()._bytes);
    }
    if (url.pathname === '/config.js') {
      res.writeHead(200, { 'Content-Type': TYPES['.js'], 'Cache-Control': 'no-store' });
      return res.end(DEV_CONFIG);
    }
    const rel = url.pathname === '/' ? 'index.html' : decodeURIComponent(url.pathname).replace(/^\/+/, '');
    const file = path.resolve(WEB, rel);
    if (!file.startsWith(WEB + path.sep) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) return send404(res);
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
    fs.createReadStream(file).pipe(res);
  });
  return { server, backend, demo };
}

function send404(res) {
  res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
  res.end('לא נמצא');
}

if (require.main === module) {
  const port = +process.env.PORT || 8080;
  const { server, demo } = createDevServer({
    seedData: process.env.SEED !== '0', latencyMs: +process.env.LATENCY_MS || 0, cementoDir: process.env.CEMENTO_DIR || '',
  });
  server.listen(port, '127.0.0.1', () => { // רק מהמחשב הזה: ייתכנו כאן נתונים אמיתיים
    console.log('שטח בטוח Inter B — שרת פיתוח: http://localhost:' + port);
    if (demo) console.log('כניסה: ' + demo.admin.phone + ' / ' + demo.admin.pin + (demo.member ? '  (חבר צוות: ' + demo.member.phone + ' / ' + demo.member.pin + ')' : ''));
  });
}

module.exports = { createDevServer };
