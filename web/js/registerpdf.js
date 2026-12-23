/** הפקת הפנקס הכללי כ-PDF להדפסה: דף שער, 9 החלקים לפי הסדר של הטופס הרשמי, וחתימות. A4 לרוחב. */
import { PARTS, SECTIONS, STATUS, needs } from './register-def.js';
import { FONT, toJpeg, wrapText, drawStrokes, jpegsToPdf } from './formpdf.js';

const W = 1754;
const H = 1240;
const M = 60;
const FOOT = 60;
const LINE = 23;
const dmy = (v) => (/^\d{4}-\d{2}-\d{2}$/.test(v || '') ? v.split('-').reverse().join('.') : v || '');
const stamp = (iso) => (iso ? new Intl.DateTimeFormat('he-IL', { timeZone: 'Asia/Jerusalem', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }).format(new Date(iso)) : '');
const shown = (f, v) => (Array.isArray(v) ? v.join(', ') : f.type === 'date' ? dmy(v) : v || '');

/** העמודות של סעיף: כמו בטופס, ובסוף מי חתם ומתי זה נרשם בפועל. */
export function sectionColumns(s) {
  const { status } = needs(s.key);
  return [
    { label: 'מס׳', w: 0.45, get: (e) => String(e.serial) },
    { label: 'תאריך', w: 0.85, get: (e) => dmy(e.date) },
    ...(s.subject ? [{ label: s.subject, w: 1.4, get: (e) => e.subject }] : []),
    ...s.fields.map((f) => ({ label: f.label, w: f.w || 1, get: (e) => shown(f, e.data[f.k]) })),
    ...(status ? [{ label: 'תוצאה', w: 0.9, get: (e) => (STATUS[e.status] || {}).label || '', red: (e) => e.status > 1 }] : []),
    ...(s.end ? [{ label: 'סיום', w: 0.8, get: (e) => dmy(e.endedOn) }] : []),
    { label: 'חתימה', w: 1.3, sign: true, get: (e) => (e.signed ? e.signer : '') },
    { label: 'נרשם', w: 1, get: (e) => [stamp(e.createdAt), e.authorName, e.fileIds.length ? `קבצים: ${e.fileIds.length}` : ''].filter(Boolean).join(' · ') },
  ];
}

/** data: { project, entries, workers: [{name, id, employer, induction}], from, to }. onPage(n) אחרי כל עמוד. */
export async function buildRegisterPdf({ project, entries, workers, from, to }, onPage = () => {}) {
  const pages = [];
  const made = stamp(new Date().toISOString());
  let canvas;
  let ctx;
  let y;
  const font = (size, weight = 400) => { ctx.font = `${weight} ${size}px ${FONT}`; };
  const measure = (t) => ctx.measureText(t).width;
  function text(t, x, base, color = '#111', align = 'right') {
    ctx.fillStyle = color;
    ctx.textAlign = align;
    ctx.direction = 'rtl';
    ctx.fillText(t, x, base);
  }
  function newPage() {
    canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    ctx = canvas.getContext('2d');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, W, H);
    y = M;
  }
  async function endPage() {
    font(16);
    text(`פנקס כללי · ${project.name} · הופק ב־${made} · עמוד ${pages.length + 1}`, W / 2, H - 30, '#555', 'center');
    pages.push({ bytes: await toJpeg(canvas), width: W, height: H });
    canvas.width = canvas.height = 0;
    onPage(pages.length);
  }
  async function room(need) {
    if (y + need <= H - FOOT) return false;
    await endPage();
    newPage();
    return true;
  }
  function para(t, size, weight = 400, color = '#111') {
    font(size, weight);
    for (const l of wrapText(t, W - 2 * M, measure)) {
      y += size * 1.35;
      text(l, W - M, y, color);
    }
    y += size * 0.3;
  }

  async function table(cols, rows) {
    // כל עמודה רחבה לפחות כמו המילה הארוכה בה (עד גבול), כדי שתאריכים ומספרים לא יישברו; השאר מתחלק לפי המשקל
    const longest = (t) => Math.max(0, ...String(t || '').split(/\s+/).map(measure));
    font(17, 700);
    const mins = cols.map((c) => Math.min(150, 14 + Math.max(longest(c.label), ...rows.map((r) => longest(c.get(r))))));
    const spare = Math.max(0, W - 2 * M - mins.reduce((a, b) => a + b, 0));
    const total = cols.reduce((a, c) => a + c.w, 0);
    const raw = cols.map((c, i) => mins[i] + (c.w / total) * spare);
    const scale = (W - 2 * M) / raw.reduce((a, b) => a + b, 0);
    const widths = raw.map((w) => w * scale);
    const cells = (values, weight) => {
      font(17, weight);
      return values.map((v, i) => String(v || '').split('\n').flatMap((l) => wrapText(l, widths[i] - 12, measure)));
    };
    function box(lines, height, head, colorOf = () => '#111') {
      let x = W - M;
      lines.forEach((ls, i) => {
        if (head) { ctx.fillStyle = '#e6efe2'; ctx.fillRect(x - widths[i], y, widths[i], height); }
        ctx.strokeStyle = '#888';
        ctx.lineWidth = 1;
        ctx.strokeRect(x - widths[i], y, widths[i], height);
        font(17, head ? 700 : 400);
        ls.forEach((l, k) => text(l, x - 6, y + 20 + k * LINE, colorOf(i)));
        x -= widths[i];
      });
    }
    const head = cells(cols.map((c) => c.label), 700);
    const headH = Math.max(...head.map((l) => l.length)) * LINE + 10;
    const drawHead = () => { box(head, headH, true); y += headH; };
    await room(headH + 90);
    drawHead();
    for (const e of rows) {
      const lines = cells(cols.map((c) => c.get(e)), 400);
      const signI = cols.findIndex((c) => c.sign);
      const hasSign = signI >= 0 && e.strokes && e.strokes.length;
      const signH = hasSign ? Math.round((widths[signI] - 16) * 0.42) : 0;
      let height = Math.max(...lines.map((l, i) => l.length * LINE + 10 + (i === signI ? signH : 0)));
      const voided = e.voidedAt ? `בוטל ב־${stamp(e.voidedAt)} על ידי ${e.voidedByName || 'משתמש'}. סיבה: ${e.voidReason}` : '';
      const voidH = voided ? LINE + 8 : 0;
      const max = H - FOOT - M - headH - voidH;
      if (height > max) { // רישום ארוך מעמוד שלם: מקצרים, והנוסח המלא באפליקציה
        height = max;
        const fit = Math.floor((max - 10) / LINE);
        lines.forEach((l) => { if (l.length > fit) { l.length = fit; l[fit - 1] = '… (המשך באפליקציה)'; } });
      }
      if (await room(height + voidH)) drawHead();
      box(lines, height, false, (i) => (voided ? '#888' : cols[i].red && cols[i].red(e) ? '#c00' : '#111'));
      if (hasSign) {
        const right = W - M - widths.slice(0, signI).reduce((a, b) => a + b, 0);
        ctx.save(); // חתימה לא יוצאת מהתא שלה
        ctx.beginPath();
        ctx.rect(right - widths[signI], y, widths[signI], height);
        ctx.clip();
        drawStrokes(ctx, e.strokes, right - widths[signI] + 8, y + lines[signI].length * LINE + 6, widths[signI] - 16, 2.5);
        ctx.restore();
      }
      if (voided) {
        ctx.strokeStyle = '#c00';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(M, y + height / 2);
        ctx.lineTo(W - M, y + height / 2);
        ctx.stroke();
        y += height;
        ctx.strokeStyle = '#888';
        ctx.lineWidth = 1;
        ctx.strokeRect(M, y, W - 2 * M, voidH);
        font(17, 700);
        text(wrapText(voided, W - 2 * M - 12, measure)[0], W - M - 6, y + 21, '#c00');
        y += voidH;
      } else y += height;
    }
    y += 18;
  }

  const of = (key) => entries.filter((e) => e.section === key);
  const identity = of('identity').filter((e) => !e.voidedAt).pop();

  newPage();
  y = 250;
  font(64, 700); text('פנקס כללי', W / 2, y, '#111', 'center');
  y += 62; font(38, 700); text('לעבודות בנייה ובנייה הנדסית', W / 2, y, '#111', 'center');
  y += 90; font(34, 700); text(project.name, W / 2, y, '#35752a', 'center');
  y += 48; font(24); text((identity && identity.data.siteAddress) || project.address || '', W / 2, y, '#333', 'center');
  y += 70;
  for (const l of [
    identity ? `המבצע: ${identity.data.contractor || ''} · מס׳ בפנקס הקבלנים: ${identity.data.contractorReg || ''}` : '',
    from || to ? `בדיקות ואירועים מ־${dmy(from) || 'תחילת הפנקס'} עד ${dmy(to) || 'היום'}` : 'כל הרישומים מתחילת הפנקס',
    `הופק ב־${made}`,
    'פקודת הבטיחות בעבודה [נוסח חדש], תש״ל-1970 · צו הבטיחות בעבודה (פנקס כללי), תש״ך-1959',
    'תקנות הבטיחות בעבודה (עבודות בנייה), תשמ״ח-1988, כולל תיקון תשפ״ו-2025',
    'הפנקס נשמר פתוח לעיון מפקח עבודה לפחות שנתיים מיום הרישום האחרון (סעיף 200 לפקודה).',
  ].filter(Boolean)) { font(22); text(l, W / 2, y, '#333', 'center'); y += 40; }
  await endPage();

  newPage();
  for (const part of PARTS) {
    if (y > M) await room(260);
    para(`חלק ${part.n}: ${part.title}`, 30, 700, '#35752a');
    for (const s of SECTIONS.filter((x) => x.part === part.n)) {
      const rows = of(s.key);
      await room(190);
      para(`${s.no} ${s.title}`, 22, 700);
      para(s.law, 16, 400, '#555');
      y += 8;
      if (!rows.length) { para('אין רישומים.', 18, 400, '#555'); y += 10; continue; }
      if (s.key === 'identity') { // כמו בטופס: שורה לכל פרט, וכל עדכון מוצג בנפרד
        const flat = rows.flatMap((e) => [
          { a: 'רישום', b: `מס׳ ${e.serial}, ${dmy(e.date)}${e.voidedAt ? ` (בוטל: ${e.voidReason})` : ''}` },
          ...s.fields.filter((f) => e.data[f.k]).map((f) => ({ a: f.label, b: shown(f, e.data[f.k]) })),
          { a: s.signAs, b: e.signer, strokes: e.strokes }]);
        await table([{ label: 'פרט', w: 1, get: (r) => r.a }, { label: 'תוכן', w: 2.4, get: (r) => r.b }, { label: 'חתימה', w: 0.8, sign: true, get: () => '' }], flat);
        continue;
      }
      await table(sectionColumns(s), rows);
    }
    if (part.n === 9 && workers.length) {
      await room(190);
      para('9.3 הדרכת בטיחות שנחתמה בכרטיס העובד', 22, 700);
      para('הטפסים החתומים עצמם שמורים בתעודות של כל עובד באפליקציה.', 16, 400, '#555');
      y += 8;
      await table([
        { label: 'מס׳', w: 0.4, get: (w) => String(w.n) }, { label: 'שם העובד', w: 2, get: (w) => w.name }, { label: 'ת״ז או דרכון', w: 1.2, get: (w) => w.id },
        { label: 'מעסיק', w: 2, get: (w) => w.employer }, { label: 'הדרכת בטיחות בתוקף עד', w: 1.2, get: (w) => dmy(w.induction) || 'חסר', red: (w) => !w.induction || w.expired },
      ], workers);
    }
  }
  await endPage();
  return new Blob([jpegsToPdf(pages)], { type: 'application/pdf' });
}
