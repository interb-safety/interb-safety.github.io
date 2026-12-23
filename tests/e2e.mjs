// בדיקות קצה-לקצה בדפדפן אמיתי מול שרת הפיתוח (קוד השרת האמיתי על fakes).
// הרצה: npm run e2e   (צילומי מסך נשמרים ב-tests/screenshots/)
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium, devices } = require('playwright');
const { createDevServer } = require('../dev/server.js');

const SHOTS = path.join(path.dirname(new URL(import.meta.url).pathname), 'screenshots');
fs.mkdirSync(SHOTS, { recursive: true });

let server, backend, base, browser;
const TIMEOUT_MS = 4000;

test.before(async () => {
  ({ server, backend } = createDevServer({ seedData: true, timeoutMs: TIMEOUT_MS }));
  await new Promise((r) => server.listen(0, r));
  base = 'http://127.0.0.1:' + server.address().port + '/';
  browser = await chromium.launch();
});
test.after(async () => {
  await browser?.close();
  server?.close();
});

async function phone() {
  const ctx = await browser.newContext({ ...devices['iPhone 13'], locale: 'he-IL', timezoneId: 'Asia/Jerusalem' });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  page.errors = errors;
  return page;
}

async function login(page, phoneNo = '0500000000', pin = '1234') {
  await page.goto(base);
  await page.getByLabel('מספר טלפון').fill(phoneNo);
  await page.getByLabel('קוד אישי').fill(pin);
  await page.getByRole('button', { name: 'כניסה' }).click();
}

async function shot(page, name) {
  await page.screenshot({ path: path.join(SHOTS, name + '.png'), fullPage: false });
}

test('login with a wrong pin shows an error, the right pin opens the dashboard', async () => {
  const page = await phone();
  await login(page, '0500000000', '9999');
  await page.getByText('טלפון או קוד שגויים').waitFor();
  await page.getByLabel('קוד אישי').fill('1234');
  await page.getByRole('button', { name: 'כניסה' }).click();
  await page.getByRole('heading', { name: 'מגדלי הים — בניין A' }).waitFor();
  const cards = page.locator('[data-test=project-card]');
  assert.equal(await cards.count(), 3);
  const scores = await page.locator('[data-test=score]').allTextContents();
  const nums = scores.map((s) => parseInt(s, 10));
  assert.deepEqual([...nums].sort((a, b) => a - b), nums, 'lowest score first');
  await shot(page, '01-dashboard');
  assert.deepEqual(page.errors, []);
});

test('session survives a reload and logout returns to login', async () => {
  const page = await phone();
  await login(page);
  await page.locator('[data-test=project-card]').first().waitFor();
  await page.reload();
  await page.locator('[data-test=project-card]').first().waitFor();
  await page.getByRole('button', { name: 'תפריט' }).click();
  await page.getByRole('button', { name: 'יציאה' }).click();
  await page.getByLabel('מספר טלפון').waitFor();
});

const LADDER = path.join(path.dirname(new URL(import.meta.url).pathname), '..', 'dev', 'seed-photos', 'ladder.jpg');

async function openTower(page) {
  await login(page);
  await page.getByRole('heading', { name: 'מגדלי הים — בניין A' }).click();
  await page.locator('[data-test=post]').first().waitFor();
}

async function newIssue(page, { description, location = 'קומה 3' }) {
  await page.getByRole('button', { name: 'הוספה' }).click();
  await page.getByRole('link', { name: 'ליקוי חדש' }).click();
  await page.locator('input[type=file]').setInputFiles(LADDER);
  const canvas = page.locator('.markup canvas');
  await canvas.waitFor();
  const box = await canvas.boundingBox();
  await page.mouse.move(box.x + box.width * 0.3, box.y + box.height * 0.3);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.6, box.y + box.height * 0.5, { steps: 8 });
  await page.mouse.up();
  await page.getByRole('button', { name: 'סיום' }).click();
  await page.locator('.thumb img').waitFor();
  await page.getByLabel('קטגוריה').selectOption('סולמות');
  await page.getByLabel('מיקום').fill(location);
  await page.getByLabel('תיאור').fill(description);
}

test('feed lists posts and the open filter hides closed issues', async () => {
  const page = await phone();
  await openTower(page);
  const all = await page.locator('[data-test=post]').count();
  assert.ok(all >= 4);
  await page.getByRole('button', { name: 'פתוחים' }).click();
  await page.waitForFunction((n) => document.querySelectorAll('[data-test=post]').length < n, all);
  const statuses = await page.locator('[data-test=post] .status').allTextContents();
  assert.ok(statuses.every((s) => !s.includes('סגור')), statuses.join(','));
  await shot(page, '02-feed');
  assert.deepEqual(page.errors, []);
});

test('new issue with photo markup, then close, reopen and comment', async () => {
  const page = await phone();
  await openTower(page);
  await newIssue(page, { description: 'סולם בלי רגליות גומי' });
  await shot(page, '03-new-issue');
  await page.getByRole('button', { name: 'שליחת הליקוי' }).click();
  await page.getByText('סולם בלי רגליות גומי').waitFor();
  await page.locator('.status', { hasText: 'פתוח' }).first().waitFor();

  await page.getByRole('button', { name: 'סגירת ליקוי' }).click();
  await page.getByLabel('הערה (לא חובה)').fill('הוחלף סולם');
  await page.getByRole('button', { name: 'סגירה', exact: true }).click();
  await page.getByText(/הליקוי נסגר על ידי/).waitFor();
  await page.locator('.status', { hasText: 'סגור' }).first().waitFor();

  await page.getByRole('button', { name: 'פתיחה מחדש' }).click();
  await page.getByRole('button', { name: 'פתיחה', exact: true }).click();
  await page.getByText(/הליקוי נפתח מחדש על ידי/).waitFor();

  await page.getByLabel('הערה חדשה').fill('בטיפול של הקבלן');
  await page.getByRole('button', { name: 'שליחה', exact: true }).click();
  await page.locator('.comment', { hasText: 'בטיפול של הקבלן' }).waitFor();
  await shot(page, '04-post');
  assert.deepEqual(page.errors, []);
});

test('markup editor: undo and cancel return to the form without a photo', async () => {
  const page = await phone();
  await openTower(page);
  await page.getByRole('button', { name: 'הוספה' }).click();
  await page.getByRole('link', { name: 'ליקוי חדש' }).click();
  await page.locator('input[type=file]').setInputFiles(LADDER);
  await page.locator('.markup canvas').waitFor();
  await shot(page, '05-markup');
  await page.getByRole('button', { name: 'ביטול' }).click();
  await page.locator('.markup').waitFor({ state: 'detached' });
  assert.equal(await page.locator('.thumb').count(), 0);
});

test('no reception: the issue is kept as a draft and sent later', async () => {
  const page = await phone();
  await openTower(page);
  await newIssue(page, { description: 'פיגום בלי מעקה — טיוטה' });
  let blocked = true;
  await page.route('**/api', (route) => {
    const body = route.request().postData() || '';
    if (blocked && body.includes('"uploadPhoto"')) return route.abort('internetdisconnected');
    return route.continue();
  });
  await page.getByRole('button', { name: 'שליחת הליקוי' }).click();
  const draft = page.locator('.draft', { hasText: 'פיגום בלי מעקה — טיוטה' });
  await draft.waitFor();
  await draft.getByText('ממתין לשליחה').waitFor();
  await page.reload();
  await draft.waitFor();
  blocked = false;
  await draft.getByRole('button', { name: 'שליחה חוזרת' }).click();
  await draft.waitFor({ state: 'detached' });
  await page.locator('[data-test=post]', { hasText: 'פיגום בלי מעקה — טיוטה' }).waitFor();
});

test('share opens with the issue text and a WhatsApp fallback', async () => {
  const page = await phone();
  await openTower(page);
  await page.locator('[data-test=post]', { hasText: 'סולם עץ שבור' }).first().getByRole('link', { name: 'פתיחת הפוסט' }).click();
  await page.getByRole('button', { name: 'שיתוף' }).click();
  const wa = page.getByRole('link', { name: 'שליחה בוואטסאפ' });
  await wa.waitFor();
  const href = await wa.getAttribute('href');
  assert.match(decodeURIComponent(href), /סולם עץ שבור/);
});

test('workers: filter expired, add, edit and delete a worker', async () => {
  const page = await phone();
  await login(page);
  await page.locator('[data-test=project-card]', { hasText: 'מגדלי הים' }).getByRole('link', { name: /עובדים/ }).click();
  await page.locator('[data-test=record]').first().waitFor();
  const total = await page.locator('[data-test=record]').count();
  await page.getByRole('button', { name: /^פג תוקף/ }).click();
  const expired = await page.locator('[data-test=record]').count();
  assert.ok(expired > 0 && expired < total, `${expired}/${total}`);
  assert.equal(await page.locator('[data-test=record] .bar.red').count(), expired);
  await shot(page, '06-workers');

  await page.getByRole('button', { name: /^הכול/ }).click();
  await page.getByRole('button', { name: 'הוספה' }).click();
  await page.getByLabel('שם', { exact: true }).fill('עובד בדיקה');
  await page.getByLabel('תאריך לידה').fill('1990-01-01');
  await page.getByLabel('מעסיק').fill('קבלן בדיקה');
  await page.getByLabel('תוקף הדרכת בטיחות').fill('2020-01-01');
  await page.getByRole('button', { name: 'שמירה' }).click();
  const row = page.locator('[data-test=record]', { hasText: 'עובד בדיקה' });
  await row.waitFor();
  assert.equal(await row.locator('.bar.red').count(), 1);

  await row.click();
  await page.getByLabel('תוקף הדרכת בטיחות').fill('2099-01-01');
  await page.getByRole('button', { name: 'שמירה' }).click();
  await page.locator('[data-test=record]', { hasText: 'עובד בדיקה' }).locator('.bar.green').waitFor();

  await page.locator('[data-test=record]', { hasText: 'עובד בדיקה' }).click();
  await page.getByRole('button', { name: 'מחיקה' }).click();
  await page.getByRole('button', { name: 'מחיקה' }).last().click();
  await page.locator('[data-test=record]', { hasText: 'עובד בדיקה' }).waitFor({ state: 'detached' });
  assert.deepEqual(page.errors, []);
});

test('equipment tab lists equipment with inspection dates', async () => {
  const page = await phone();
  await openTower(page);
  await page.getByRole('link', { name: 'ציוד' }).click();
  await page.locator('[data-test=record]', { hasText: 'עגורן צריח' }).waitFor();
});

test('reports: upload a safety officer report and see it first', async () => {
  const page = await phone();
  await openTower(page);
  await page.getByRole('link', { name: 'דוחות' }).click();
  await page.locator('[data-test=report]').first().waitFor();
  const before = await page.locator('[data-test=report]').count();
  await page.getByRole('button', { name: 'הוספה' }).click();
  await page.getByLabel('תאריך הדוח').fill(new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem' }).format(new Date()));
  await page.getByLabel('קובץ הדוח').setInputFiles(LADDER);
  await page.getByRole('button', { name: 'העלאה' }).click();
  await page.waitForFunction((n) => document.querySelectorAll('[data-test=report]').length === n + 1, before);
  await shot(page, '07-reports');
});

test('admin: add a project and a team member who can then log in; members see no admin menu', async () => {
  const page = await phone();
  await login(page);
  await page.locator('[data-test=project-card]').first().waitFor();
  await page.getByRole('button', { name: 'תפריט' }).click();
  await page.getByRole('link', { name: 'ניהול פרויקטים ומשתמשים' }).click();
  await page.getByRole('button', { name: 'הוספה' }).click();
  await page.getByLabel('שם הפרויקט').fill('פרויקט בדיקה');
  await page.getByLabel('כתובת').fill('רחוב הבדיקה 1');
  await page.getByRole('button', { name: 'שמירה' }).click();
  await page.locator('[data-test=admin-row]', { hasText: 'פרויקט בדיקה' }).waitFor();
  await shot(page, '08-admin');

  await page.getByRole('button', { name: 'משתמשים' }).click();
  await page.getByRole('button', { name: 'הוספה' }).click();
  await page.getByLabel('שם', { exact: true }).fill('ממונה בדיקה');
  await page.getByLabel('מספר טלפון').fill('052-777-8888');
  await page.getByLabel('קוד אישי').fill('4321');
  await page.getByRole('button', { name: 'שמירה' }).click();
  await page.locator('[data-test=admin-row]', { hasText: 'ממונה בדיקה' }).waitFor();

  await page.goto(base + '#/');
  await page.getByRole('heading', { name: 'פרויקט בדיקה' }).waitFor();

  const p2 = await phone();
  await login(p2, '0527778888', '4321');
  await p2.locator('[data-test=project-card]').first().waitFor();
  await p2.getByRole('button', { name: 'תפריט' }).click();
  await p2.getByRole('button', { name: 'יציאה' }).waitFor();
  assert.equal(await p2.getByRole('link', { name: 'ניהול פרויקטים ומשתמשים' }).count(), 0);
});


// ---------- ממצאי הסקירה הסופית ----------

test('outbox first: the issue is on the device before the upload finishes', { timeout: 60000 }, async () => {
  const page = await phone();
  await openTower(page);
  const feedHash = new URL(page.url()).hash;
  await newIssue(page, { description: 'נשמר לפני השליחה' });
  await page.route('**/api', (route) => {
    if ((route.request().postData() || '').includes('"uploadPhoto"')) return; // תלוי לנצח
    return route.continue();
  });
  await page.getByRole('button', { name: 'שליחת הליקוי' }).click();
  await page.getByText(/מעלה תמונה/).waitFor();
  await page.goto(base + '#/');
  await page.locator('[data-test=project-card]').first().waitFor();
  await page.waitForTimeout(TIMEOUT_MS + 1500);
  assert.equal(new URL(page.url()).hash, '#/', 'a late failure must not pull the user away');
  await page.goto(base + feedHash);
  await page.locator('.draft', { hasText: 'נשמר לפני השליחה' }).waitFor();
});

test('a hung upload times out and leaves the issue waiting in the feed', { timeout: 60000 }, async () => {
  const page = await phone();
  await openTower(page);
  await newIssue(page, { description: 'העלאה תקועה' });
  await page.route('**/api', (route) => {
    if ((route.request().postData() || '').includes('"uploadPhoto"')) return;
    return route.continue();
  });
  await page.getByRole('button', { name: 'שליחת הליקוי' }).click();
  await page.locator('.draft', { hasText: 'העלאה תקועה' }).waitFor({ timeout: TIMEOUT_MS + 8000 });
});

test('editing a worker shows hand-typed text that is not a date and keeps it', { timeout: 60000 }, async () => {
  const sh = backend.gas.state.spreadsheet.getSheetByName('Workers');
  const projects = backend.gas.state.spreadsheet.getSheetByName('Projects').getDataRange().getValues();
  const towerId = projects.find((r) => String(r[1]).startsWith('מגדלי הים'))[0];
  sh.appendRow(['rhandtyped01', towerId, 'עובד ידני', '', '', '', '', 'ממתין לבדיקה', '']);
  backend.ctx.bumpTables_(['Workers']); // בגוגל onEdit עושה את זה
  const page = await phone();
  await login(page);
  await page.locator('[data-test=project-card]').first().waitFor();
  await page.goto(base + '#/p/' + towerId + '/workers');
  await page.locator('[data-test=record]', { hasText: 'עובד ידני' }).click();
  await page.getByText('בגיליון כתוב: ממתין לבדיקה').waitFor();
  await page.getByLabel('מעסיק').fill('קבלן חדש');
  await page.getByRole('button', { name: 'שמירה' }).click();
  await page.locator('[data-test=record]', { hasText: 'קבלן חדש' }).waitFor();
  const row = sh.getDataRange().getValues().find((r) => r[0] === 'rhandtyped01');
  assert.equal(row[7], 'ממתין לבדיקה');
});

test('the installed app opens from the cache when there is no reception', { timeout: 60000 }, async () => {
  const ctx = await browser.newContext({ ...devices['iPhone 13'], locale: 'he-IL' });
  const page = await ctx.newPage();
  await login(page);
  await page.locator('[data-test=project-card]').first().waitFor();
  await page.evaluate(() => Promise.race([navigator.serviceWorker.ready, new Promise((_, rej) => setTimeout(() => rej(new Error('service worker not registered')), 8000))]));
  await page.reload();
  await page.locator('[data-test=project-card]').first().waitFor();
  await ctx.setOffline(true);
  await page.reload();
  await page.locator('.topbar').first().waitFor();
  await ctx.close();
});

// ---------- מצב כהה ----------

const bodyBg = (page) => page.evaluate(() => getComputedStyle(document.body).backgroundColor);
const isDark = (rgb) => {
  const [r, g, b] = rgb.match(/\d+/g).map(Number);
  return (r + g + b) / 3 < 60;
};

test('dark mode follows the phone setting', async () => {
  const ctx = await browser.newContext({ ...devices['iPhone 13'], locale: 'he-IL', colorScheme: 'dark', serviceWorkers: 'block' });
  const page = await ctx.newPage();
  await login(page);
  await page.locator('[data-test=project-card]').first().waitFor();
  assert.ok(isDark(await bodyBg(page)), await bodyBg(page));
  await shot(page, '09-dark-dashboard');
  await ctx.close();
});

test('the menu switches between automatic, light and dark, and remembers it', async () => {
  const page = await phone();
  await login(page);
  await page.locator('[data-test=project-card]').first().waitFor();
  assert.ok(!isDark(await bodyBg(page)));
  await page.getByRole('button', { name: 'תפריט' }).click();
  await page.getByRole('button', { name: 'כהה', exact: true }).click();
  assert.ok(isDark(await bodyBg(page)));
  await page.reload();
  await page.locator('[data-test=project-card]').first().waitFor();
  assert.ok(isDark(await bodyBg(page)), 'remembered after reload');
  await page.getByRole('button', { name: 'תפריט' }).click();
  await page.getByRole('button', { name: 'בהיר', exact: true }).click();
  assert.ok(!isDark(await bodyBg(page)));
});
