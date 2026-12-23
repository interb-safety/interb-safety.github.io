const test = require('node:test');
const assert = require('node:assert/strict');
const L = require('../server/Logic.gs');
const { boot, ok, todayYmd, JPEG_B64, photo } = require('./helpers');

function withProject(name = 'מעונות הבינתחומי') {
  const s = boot();
  s.project = ok(s.call('saveProject', { name, address: 'הרצליה', active: true }, s.adminToken));
  return s;
}

function member(s) {
  ok(s.call('saveUser', { name: 'גאסן', phone: '0521112222', role: 'member', active: true, pin: '5678' }, s.adminToken));
  return ok(s.call('login', { phone: '0521112222', pin: '5678' })).token;
}

function issue(s, extra = {}, token = s.adminToken) {
  return ok(s.call('createPost', {
    projectId: s.project.id, type: 'issue', category: 'גידור פתחים וחללים', location: 'קומה 5',
    description: 'חסר גידור בפתח', photoIds: [photo(s, s.project.id)], ...extra,
  }, token));
}

// ---------- projects ----------

test('saveProject creates a project with its own Drive folder; members cannot save projects', () => {
  const s = withProject();
  assert.equal(s.project.name, 'מעונות הבינתחומי');
  assert.equal(s.project.active, true);
  const row = s.sheet('Projects').getDataRange().getValues()[1];
  const folderId = row[4];
  assert.ok(s.gas.state.folders.has(folderId));
  assert.equal(s.call('saveProject', { name: 'x', address: '', active: true }, member(s)).code, 'FORBIDDEN');
});

test('saveProject with a cover photo stores a link-shared file; getProject returns it to members', () => {
  const s = withProject();
  const p = ok(s.call('saveProject', { id: s.project.id, name: 'מעונות', address: 'הרצליה', active: true, coverBase64: JPEG_B64, coverMime: 'image/jpeg' }, s.adminToken));
  assert.ok(p.coverId);
  assert.equal(s.gas.state.files.get(p.coverId)._sharing, 'ANYONE_WITH_LINK');
  const got = ok(s.call('getProject', { id: s.project.id }, member(s)));
  assert.equal(got.name, 'מעונות');
  assert.equal(got.coverId, p.coverId);
});

test('listProjects hides archived projects unless asked', () => {
  const s = withProject();
  ok(s.call('saveProject', { name: 'ישן', address: '', active: false }, s.adminToken));
  assert.equal(ok(s.call('listProjects', {}, s.adminToken)).length, 1);
  assert.equal(ok(s.call('listProjects', { includeArchived: true }, s.adminToken)).length, 2);
});

// ---------- photos ----------

test('uploadPhoto stores a link-shared JPEG in the project folder', () => {
  const s = withProject();
  const id = photo(s, s.project.id);
  const f = s.gas.state.files.get(id);
  assert.equal(f._sharing, 'ANYONE_WITH_LINK');
  assert.equal(f.getMimeType(), 'image/jpeg');
  assert.equal(Buffer.from(f.getBlob().getBytes().map((b) => b & 255)).toString(), 'fake-jpeg-bytes');
});

test('uploadPhoto rejects bad mime, bad base64 and unknown projects', () => {
  const s = withProject();
  assert.equal(s.call('uploadPhoto', { projectId: s.project.id, base64: JPEG_B64, mime: 'text/html' }, s.adminToken).code, 'BAD_REQUEST');
  assert.equal(s.call('uploadPhoto', { projectId: s.project.id, base64: '!!!', mime: 'image/jpeg' }, s.adminToken).code, 'BAD_REQUEST');
  assert.equal(s.call('uploadPhoto', { projectId: 'nope', base64: JPEG_B64, mime: 'image/jpeg' }, s.adminToken).code, 'NOT_FOUND');
});

// ---------- posts ----------

test('createPost issue: open, yellow, default due date = today + 7, author name included', () => {
  const s = withProject();
  const p = issue(s);
  assert.equal(p.type, 'issue');
  assert.equal(p.status, 'open');
  assert.equal(p.color, 'yellow');
  assert.equal(p.dueDate, L.addDays(todayYmd(), 7));
  assert.equal(p.authorName, 'מנהל ראשי');
  assert.equal(p.photoIds.length, 1);
  assert.equal(p.commentCount, 0);
});

test('createPost issue needs 1–5 photos and a category', () => {
  const s = withProject();
  const base = { projectId: s.project.id, type: 'issue', category: 'סולמות', description: 'x' };
  assert.equal(s.call('createPost', { ...base, photoIds: [] }, s.adminToken).code, 'BAD_REQUEST');
  const six = Array.from({ length: 6 }, () => photo(s, s.project.id));
  assert.equal(s.call('createPost', { ...base, photoIds: six }, s.adminToken).code, 'BAD_REQUEST');
  assert.equal(s.call('createPost', { ...base, category: '', photoIds: [six[0]] }, s.adminToken).code, 'BAD_REQUEST');
});

test('createPost doc has no status or color and needs a photo or text', () => {
  const s = withProject();
  const d = ok(s.call('createPost', { projectId: s.project.id, type: 'doc', description: 'כבל חשמל קרוע', photoIds: [] }, s.adminToken));
  assert.equal(d.status, '');
  assert.equal(d.color, null);
  assert.equal(s.call('createPost', { projectId: s.project.id, type: 'doc', description: '', photoIds: [] }, s.adminToken).code, 'BAD_REQUEST');
});

test('createPost keeps assignee, responsible contractor and an explicit due date', () => {
  const s = withProject();
  const me = ok(s.call('bootstrap', {}, s.adminToken)).user;
  const p = issue(s, { assigneeId: me.id, responsible: 'קבלן שלד', dueDate: '31/12/2099' });
  assert.equal(p.assigneeName, 'מנהל ראשי');
  assert.equal(p.responsible, 'קבלן שלד');
  assert.equal(p.dueDate, '2099-12-31');
  assert.equal(s.call('createPost', { projectId: s.project.id, type: 'issue', category: 'x', photoIds: [photo(s, s.project.id)], dueDate: 'לא תאריך' }, s.adminToken).code, 'BAD_REQUEST');
});

test('text that looks like a formula is stored and returned as plain text', () => {
  const s = withProject();
  const p = issue(s, { description: '=IMPORTXML("http://x","//a")', location: '+קומה 2' });
  const got = ok(s.call('getPost', { id: p.id }, s.adminToken)).post;
  assert.equal(got.description, '=IMPORTXML("http://x","//a")');
  assert.equal(got.location, '+קומה 2');
});

test('closePost and reopenPost flip status and leave system comments', () => {
  const s = withProject();
  const p = issue(s);
  const closed = ok(s.call('closePost', { postId: p.id, text: 'תוקן', photoIds: [photo(s, s.project.id)] }, s.adminToken));
  assert.equal(closed.post.status, 'closed');
  assert.equal(closed.post.color, 'green');
  assert.equal(closed.post.closedByName, 'מנהל ראשי');
  assert.equal(closed.comment.kind, 'closed');
  assert.equal(closed.comment.text, 'תוקן');
  assert.equal(s.call('closePost', { postId: p.id }, s.adminToken).code, 'BAD_REQUEST');
  const reopened = ok(s.call('reopenPost', { postId: p.id, text: 'חזר' }, s.adminToken));
  assert.equal(reopened.post.status, 'open');
  assert.equal(reopened.post.closedBy, '');
  assert.equal(reopened.post.dueDate, L.addDays(todayYmd(), 7));
  assert.equal(reopened.comment.kind, 'reopened');
  const full = ok(s.call('getPost', { id: p.id }, s.adminToken));
  assert.deepEqual(full.comments.map((c) => c.kind), ['closed', 'reopened']);
  assert.equal(full.post.commentCount, 2);
});

test('closing a documentation post is rejected', () => {
  const s = withProject();
  const d = ok(s.call('createPost', { projectId: s.project.id, type: 'doc', description: 'תיעוד', photoIds: [] }, s.adminToken));
  assert.equal(s.call('closePost', { postId: d.id }, s.adminToken).code, 'BAD_REQUEST');
});

test('addComment needs text or a photo; members can comment', () => {
  const s = withProject();
  const p = issue(s);
  const t = member(s);
  const c = ok(s.call('addComment', { postId: p.id, text: 'בטיפול' }, t));
  assert.equal(c.authorName, 'גאסן');
  assert.equal(c.kind, 'comment');
  assert.equal(s.call('addComment', { postId: p.id, text: '  ', photoIds: [] }, t).code, 'BAD_REQUEST');
});

test('listPosts: newest first, open/closed/category filters and pagination', () => {
  const s = withProject();
  const a = issue(s, { category: 'סולמות' });
  const b = issue(s);
  const c = issue(s);
  ok(s.call('closePost', { postId: b.id }, s.adminToken));
  ok(s.call('createPost', { projectId: s.project.id, type: 'doc', description: 'תיעוד', photoIds: [] }, s.adminToken));
  const all = ok(s.call('listPosts', { projectId: s.project.id, filter: 'all' }, s.adminToken));
  assert.equal(all.posts.length, 4);
  assert.equal(all.posts[0].type, 'doc');
  assert.equal(all.hasMore, false);
  assert.deepEqual(ok(s.call('listPosts', { projectId: s.project.id, filter: 'open' }, s.adminToken)).posts.map((p) => p.id), [c.id, a.id]);
  assert.deepEqual(ok(s.call('listPosts', { projectId: s.project.id, filter: 'closed' }, s.adminToken)).posts.map((p) => p.id), [b.id]);
  assert.deepEqual(ok(s.call('listPosts', { projectId: s.project.id, category: 'סולמות' }, s.adminToken)).posts.map((p) => p.id), [a.id]);
  const page = ok(s.call('listPosts', { projectId: s.project.id, offset: 1, limit: 2 }, s.adminToken));
  assert.equal(page.posts.length, 2);
  assert.equal(page.hasMore, true);
});

// ---------- workers / equipment ----------

test('listRecords exposes the default expiry columns and fields', () => {
  const s = withProject();
  const w = ok(s.call('listRecords', { kind: 'workers', projectId: s.project.id }, s.adminToken));
  assert.deepEqual(w.expiryColumns, ['תוקף הדרכת בטיחות', 'תוקף עבודה בגובה']);
  assert.deepEqual(w.fields, ['name', 'id_number', 'birth_date', 'foreign_worker', 'employer', 'phone', 'notes']);
  const e = ok(s.call('listRecords', { kind: 'equipment', projectId: s.project.id }, s.adminToken));
  assert.deepEqual(e.expiryColumns, ['תוקף בדיקת בודק מוסמך']);
  assert.equal(s.call('listRecords', { kind: 'cats', projectId: s.project.id }, s.adminToken).code, 'BAD_REQUEST');
});

test('saveRecord stores expiries (as real date cells) and computes the color', () => {
  const s = withProject();
  const today = todayYmd();
  const r = ok(s.call('saveRecord', {
    kind: 'workers', projectId: s.project.id,
    values: { name: 'מוחמד', birth_date: '1990-01-01', id_number: '012345678', employer: 'קבלן שלד', phone: '0501234567', notes: '' },
    expiries: { 'תוקף הדרכת בטיחות': L.addDays(today, -1), 'תוקף עבודה בגובה': L.addDays(today, 100) },
  }, s.adminToken));
  assert.equal(r.color, 'red');
  assert.equal(r.values.id_number, '012345678');
  const rawCell = s.sheet('Workers').getDataRange().getValues()[1][7];
  assert.ok(rawCell instanceof Date || Object.prototype.toString.call(rawCell) === '[object Date]');
  const list = ok(s.call('listRecords', { kind: 'workers', projectId: s.project.id }, s.adminToken));
  assert.equal(list.records[0].expiries['תוקף הדרכת בטיחות'], L.addDays(today, -1));
  const fixed = ok(s.call('saveRecord', { kind: 'workers', projectId: s.project.id, id: r.id, values: { name: 'מוחמד' }, expiries: { 'תוקף הדרכת בטיחות': L.addDays(today, 200) } }, s.adminToken));
  assert.equal(fixed.color, 'green');
});

test('saveRecord validates name and dates; deleteRecord removes', () => {
  const s = withProject();
  assert.equal(s.call('saveRecord', { kind: 'equipment', projectId: s.project.id, values: { name: '' }, expiries: {} }, s.adminToken).code, 'BAD_REQUEST');
  assert.equal(s.call('saveRecord', { kind: 'equipment', projectId: s.project.id, values: { name: 'מנוף' }, expiries: { 'תוקף בדיקת בודק מוסמך': '99/99/9999' } }, s.adminToken).code, 'BAD_REQUEST');
  const r = ok(s.call('saveRecord', { kind: 'equipment', projectId: s.project.id, values: { name: 'מנוף', type: 'עגורן' }, expiries: {} }, s.adminToken));
  ok(s.call('deleteRecord', { kind: 'equipment', id: r.id }, s.adminToken));
  assert.equal(ok(s.call('listRecords', { kind: 'equipment', projectId: s.project.id }, s.adminToken)).records.length, 0);
});

test('an expiry column added by hand in the sheet shows up, and hand-typed dates are read', () => {
  const s = withProject();
  const sh = s.sheet('Workers');
  const headers = sh.getDataRange().getValues()[0];
  sh.getRange(1, headers.length + 1).setValue('תוקף בדיקה רפואית');
  sh.appendRow(['w1', s.project.id, 'יוסי', '', '', '', '', '', '', '1/1/2000']);
  sh.appendRow(['w2', s.project.id, 'דני', '', '', '', '', 'לא תאריך', '', '']);
  const list = ok(s.call('listRecords', { kind: 'workers', projectId: s.project.id }, s.adminToken));
  assert.ok(list.expiryColumns.includes('תוקף בדיקה רפואית'));
  const yossi = list.records.find((r) => r.values.name === 'יוסי');
  assert.equal(yossi.expiries['תוקף בדיקה רפואית'], '2000-01-01');
  assert.equal(yossi.color, 'red');
  assert.equal(list.records.find((r) => r.values.name === 'דני').color, 'green');
  assert.equal(list.records[0].values.name, 'יוסי');
});

// ---------- reports + dashboard ----------

test('addReport stores the file; listReports newest first', () => {
  const s = withProject();
  ok(s.call('addReport', { projectId: s.project.id, reportDate: '2026-10-01', base64: JPEG_B64, mime: 'application/pdf', fileName: 'a.pdf' }, s.adminToken));
  const r2 = ok(s.call('addReport', { projectId: s.project.id, reportDate: '2026-11-01', base64: JPEG_B64, mime: 'application/pdf', fileName: 'b.pdf' }, s.adminToken));
  assert.equal(s.gas.state.files.get(r2.fileId)._sharing, 'ANYONE_WITH_LINK');
  const list = ok(s.call('listReports', { projectId: s.project.id }, s.adminToken));
  assert.deepEqual(list.map((r) => r.reportDate), ['2026-11-01', '2026-10-01']);
  assert.equal(list[0].uploadedByName, 'מנהל ראשי');
  assert.equal(s.call('addReport', { projectId: s.project.id, reportDate: '', base64: JPEG_B64, mime: 'application/pdf' }, s.adminToken).code, 'BAD_REQUEST');
});

test('dashboard counts colors, scores, sorts lowest first and skips archived projects', () => {
  const s = withProject('פרויקט עם בעיות');
  const today = todayYmd();
  const quiet = ok(s.call('saveProject', { name: 'פרויקט שקט', address: '', active: true }, s.adminToken));
  ok(s.call('saveProject', { name: 'ארכיון', address: '', active: false }, s.adminToken));
  const pid = s.project.id;
  ok(s.call('saveRecord', { kind: 'workers', projectId: pid, values: { name: 'א', birth_date: '1990-01-01' }, expiries: { 'תוקף הדרכת בטיחות': L.addDays(today, -5) } }, s.adminToken));
  ok(s.call('saveRecord', { kind: 'workers', projectId: pid, values: { name: 'ב', birth_date: '1990-01-01' }, expiries: { 'תוקף הדרכת בטיחות': L.addDays(today, 300) } }, s.adminToken));
  ok(s.call('saveRecord', { kind: 'equipment', projectId: pid, values: { name: 'מנוף' }, expiries: { 'תוקף בדיקת בודק מוסמך': L.addDays(today, 10) } }, s.adminToken));
  issue(s, { dueDate: L.addDays(today, -2) });
  const done = issue(s);
  ok(s.call('closePost', { postId: done.id }, s.adminToken));
  ok(s.call('createPost', { projectId: pid, type: 'doc', description: 'לא נספר', photoIds: [] }, s.adminToken));
  ok(s.call('addReport', { projectId: pid, reportDate: '2026-11-15', base64: JPEG_B64, mime: 'application/pdf' }, s.adminToken));

  const d = ok(s.call('dashboard', {}, member(s)));
  assert.deepEqual(d.projects.map((p) => p.name), ['פרויקט עם בעיות', 'פרויקט שקט']);
  const p = d.projects[0];
  assert.deepEqual(p.workers, { red: 1, yellow: 0, green: 1 });
  assert.deepEqual(p.equipment, { red: 0, yellow: 1, green: 0 });
  assert.deepEqual(p.issues, { red: 1, yellow: 0, green: 1 });
  assert.equal(p.score, 60);
  assert.equal(p.scoreColor, 'yellow');
  assert.equal(p.lastReport.date, '2026-11-15');
  assert.equal(d.projects[1].id, quiet.id);
  assert.equal(d.projects[1].score, 100);
  assert.equal(d.projects[1].lastReport, null);
});

test('dashboard is cached but a write clears the cache', () => {
  const s = withProject();
  assert.deepEqual(ok(s.call('dashboard', {}, s.adminToken)).projects[0].issues, { red: 0, yellow: 0, green: 0 });
  issue(s);
  assert.deepEqual(ok(s.call('dashboard', {}, s.adminToken)).projects[0].issues, { red: 0, yellow: 1, green: 0 });
});

// ---------- share ----------

test('getPhotoData returns the bytes of a photo used in a post or comment, and nothing else', () => {
  const s = withProject();
  const p = issue(s);
  const d = ok(s.call('getPhotoData', { fileId: p.photoIds[0] }, member(s)));
  assert.equal(d.mime, 'image/jpeg');
  assert.equal(Buffer.from(d.base64, 'base64').toString(), 'fake-jpeg-bytes');
  const c = ok(s.call('addComment', { postId: p.id, text: '', photoIds: [photo(s, s.project.id)] }, s.adminToken));
  ok(s.call('getPhotoData', { fileId: c.photoIds[0] }, s.adminToken));
  const stray = photo(s, s.project.id);
  assert.equal(s.call('getPhotoData', { fileId: stray }, s.adminToken).code, 'NOT_FOUND');
});

test('createPost with the same clientId twice (a retried send) does not duplicate the post', () => {
  const s = withProject();
  const a = issue(s, { clientId: 'abc123def456' });
  const b = issue(s, { clientId: 'abc123def456' });
  assert.equal(a.id, 'abc123def456');
  assert.equal(b.id, a.id);
  assert.equal(ok(s.call('listPosts', { projectId: s.project.id }, s.adminToken)).posts.length, 1);
  assert.equal(s.call('createPost', { projectId: s.project.id, type: 'doc', description: 'x', clientId: 'abc123def456' }, member(s)).code, 'BAD_REQUEST');
  assert.equal(s.call('createPost', { projectId: s.project.id, type: 'doc', description: 'x', clientId: 'bad id!' }, s.adminToken).code, 'BAD_REQUEST');
});

// ---------- rows pasted by hand into the sheet ----------

test('worker rows pasted without an id, using the project name, are fixed up and editable', () => {
  const s = withProject();
  const sh = s.sheet('Workers');
  sh.appendRow(['', 'מעונות הבינתחומי', 'פלוני אלמוני', '', 'קבלן', '', '', '1/1/2000', '']);
  sh.appendRow(['', '  מעונות הבינתחומי ', 'אלמוני פלוני', '', '', '', '', '', '']);
  const d = ok(s.call('dashboard', {}, s.adminToken));
  assert.deepEqual(d.projects[0].workers, { red: 1, yellow: 0, green: 1 });
  const list = ok(s.call('listRecords', { kind: 'workers', projectId: s.project.id }, s.adminToken));
  assert.equal(list.records.length, 2);
  const p = list.records.find((r) => r.values.name === 'פלוני אלמוני');
  assert.ok(p.id);
  assert.equal(p.color, 'red');
  const rows = s.sheet('Workers').getDataRange().getValues();
  assert.ok(rows.slice(1).every((r) => r[0] && r[1] === s.project.id));
  ok(s.call('saveRecord', { kind: 'workers', projectId: s.project.id, id: p.id, values: { name: 'פלוני אלמוני' }, expiries: { 'תוקף הדרכת בטיחות': '2099-01-01' } }, s.adminToken));
});
