/** נתוני דמו לשרת הפיתוח המקומי (שמות בדויים). */
const fs = require('node:fs');
const path = require('node:path');

const PHOTOS = path.join(__dirname, 'seed-photos');
const b64 = (f) => fs.readFileSync(path.join(PHOTOS, f)).toString('base64');

const DEMO_ADMIN = { name: 'מנהל לדוגמה', phone: '0500000000', pin: '1234' };
const DEMO_MEMBER = { name: 'מנהל עבודה לדוגמה', phone: '0501111111', pin: '1111' };

function ymdOffset(days) {
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem' }).format(new Date());
  const d = new Date(today + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function seed(server) {
  const { ctx, call } = server;
  const must = (r) => {
    if (!r.ok) throw new Error('seed failed: ' + JSON.stringify(r));
    return r.data;
  };
  ctx.SETUP_ADMIN = { ...DEMO_ADMIN };
  ctx.setup();
  const admin = must(call('login', { phone: DEMO_ADMIN.phone, pin: DEMO_ADMIN.pin })).token;
  const memberUser = must(call('saveUser', { ...DEMO_MEMBER, role: 'member', active: true }, admin));
  const member = must(call('login', { phone: DEMO_MEMBER.phone, pin: DEMO_MEMBER.pin })).token;

  const realNow = ctx.nowMs_;
  const at = (daysAgo, hour) => {
    const t = Date.now() - daysAgo * 86400000;
    ctx.nowMs_ = () => t - (t % 3600000) + (hour - 12) * 3600000;
  };

  const projects = [
    { name: 'מגדלי הים — בניין A', address: 'שדרות הים 12, חיפה', cover: 'cover-tower.jpg' },
    { name: 'מרכז מסחרי הדקל', address: 'דרך הדקל 3, כפר סבא', cover: 'cover-mall.jpg' },
    { name: 'מרלו"ג צפון', address: 'אזור תעשייה, חדרה', cover: 'cover-logistics.jpg' },
  ].map((p) => must(call('saveProject', { name: p.name, address: p.address, active: true, coverBase64: b64(p.cover), coverMime: 'image/jpeg' }, admin)));

  const workerNames = ['מוחמד ח׳', 'אלכסנדר פ׳', 'יוסי כ׳', 'סרגיי ל׳', 'אחמד ע׳', 'דוד מ׳', 'ראמי ס׳', 'איגור ב׳', 'חיים ש׳', 'ואסים ד׳'];
  const employers = ['קבלן שלד', 'חשמל בע"מ', 'טיח וגבס', 'אינסטלציה'];
  const plan = [
    { expired: 3, soon: 2, ok: 5 },
    { expired: 0, soon: 1, ok: 9 },
    { expired: 6, soon: 1, ok: 3 },
  ];
  projects.forEach((p, pi) => {
    const { expired, soon } = plan[pi];
    workerNames.forEach((name, i) => {
      const training = i < expired ? ymdOffset(-10 - i * 7) : i < expired + soon ? ymdOffset(5 + i * 3) : ymdOffset(120 + i * 20);
      must(call('saveRecord', {
        kind: 'workers', projectId: p.id,
        values: { name, id_number: String(200000000 + pi * 1000 + i), birth_date: `${1975 + i * 3}-0${(i % 9) + 1}-15`, employer: employers[i % employers.length], phone: '05' + (20000000 + i * 1111 + pi), notes: '' },
        expiries: { 'תוקף הדרכת בטיחות': training, 'תוקף עבודה בגובה': i % 3 === 0 ? ymdOffset(200) : '' },
      }, admin));
    });
    [['עגורן צריח', 'עגורן', pi === 2 ? -3 : 90], ['במת הרמה', 'במה', 20], ['פיגום חזיתי', 'פיגום', 160]].forEach(([name, type, days], i) => {
      must(call('saveRecord', {
        kind: 'equipment', projectId: p.id,
        values: { name, type, serial: 'SN-' + (1000 + pi * 10 + i), notes: '' },
        expiries: { 'תוקף בדיקת בודק מוסמך': ymdOffset(days) },
      }, admin));
    });
  });

  const photo = (projectId, file) => must(call('uploadPhoto', { projectId, base64: b64(file), mime: 'image/jpeg' }, admin)).fileId;
  const post = (token, payload) => must(call('createPost', payload, token));

  const [tower, mall, logistics] = projects;
  at(9, 8);
  const p1 = post(member, {
    projectId: tower.id, type: 'issue', category: 'גידור פתחים וחללים', location: 'קומה 5, ליד הפיר',
    description: 'נמצא פתח ברצפה בלי גידור ובלי כיסוי. יש לגדר מיד או לכסות בכיסוי מקובע.',
    photoIds: [photo(tower.id, 'opening.jpg')], responsible: 'קבלן שלד', dueDate: ymdOffset(-6),
  });
  at(8, 10);
  must(call('addComment', { postId: p1.id, text: 'דיברתי עם מנהל העבודה של הקבלן, מטפלים היום.' }, admin));
  at(7, 9);
  const p2 = post(admin, {
    projectId: tower.id, type: 'issue', category: 'פיגומים', location: 'חזית מזרחית',
    description: 'חסר מעקה עליון בפיגום החזיתי.', photoIds: [photo(tower.id, 'scaffold.jpg')], assigneeId: memberUser.id,
  });
  at(6, 15);
  must(call('closePost', { postId: p2.id, text: 'הותקן מעקה, נבדק.', photoIds: [photo(tower.id, 'scaffold.jpg')] }, member));
  at(3, 8);
  post(admin, {
    projectId: tower.id, type: 'doc', description: 'כבל חשמל קרוע בחצר — מהווה סכנת חיים, הועבר לחשמלאי.',
    photoIds: [photo(tower.id, 'cable.jpg')],
  });
  at(1, 11);
  post(member, {
    projectId: tower.id, type: 'issue', category: 'סולמות', location: 'קומה 2, דירה 7',
    description: 'סולם עץ שבור — להוציא מהאתר.', photoIds: [photo(tower.id, 'ladder.jpg')], responsible: 'טיח וגבס',
  });
  at(2, 9);
  const m1 = post(admin, {
    projectId: mall.id, type: 'issue', category: 'חשמל', location: 'חניון',
    description: 'לוח חשמל זמני פתוח.', photoIds: [photo(mall.id, 'cable.jpg')],
  });
  must(call('closePost', { postId: m1.id, text: 'נסגר וננעל.' }, member));
  at(4, 13);
  post(admin, {
    projectId: logistics.id, type: 'issue', category: 'גידור פתחים וחללים', location: 'גג, צד צפון',
    description: 'חסר גידור היקפי בגג.', photoIds: [photo(logistics.id, 'opening.jpg')], dueDate: ymdOffset(-1),
  });
  ctx.nowMs_ = realNow;

  must(call('addReport', { projectId: tower.id, reportDate: ymdOffset(-12), base64: b64('cover-tower.jpg'), mime: 'image/jpeg', fileName: 'report.jpg' }, admin));
  must(call('addReport', { projectId: mall.id, reportDate: ymdOffset(-30), base64: b64('cover-mall.jpg'), mime: 'image/jpeg', fileName: 'report.jpg' }, admin));
  return { admin: DEMO_ADMIN, member: DEMO_MEMBER };
}

module.exports = { seed, DEMO_ADMIN, DEMO_MEMBER };
