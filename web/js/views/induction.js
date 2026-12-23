/** הדרכת בטיחות על המסך: בוחרים שפה, העובד קורא, חותם באצבע, והטופס החתום נשמר בתעודות שלו. */
import { api } from '../api.js';
import { h, icon, sheet, toast, busy } from '../dom.js';
import { blobToBase64 } from '../image.js';
import { newClientId } from '../drafts.js';
import { INDUCTION, inductionBlocks } from '../induction-text.js';
import { buildFormPdf, drawStrokes } from '../formpdf.js';

const RATIO = 0.42; // גובה הלוח ביחס לרוחב
const MIN_INK = 0.25; // אורך קו מינימלי, ביחס לרוחב: נגיעה מקרית היא לא חתימה

/** אורך כל הקווים ביחס לרוחב הלוח. */
export function inkLength(strokes) {
  return strokes.reduce((sum, s) => sum + s.slice(1).reduce((a, p, i) => a + Math.hypot(p[0] - s[i][0], p[1] - s[i][1]), 0), 0);
}

/** לוח חתימה. הקווים נשמרים ביחס לרוחב, ולכן סיבוב הטלפון לא מוחק את החתימה. */
function signaturePad(label, hint, onChange) {
  const canvas = h('canvas', { class: 'sign-canvas', role: 'img', 'aria-label': label });
  const ph = h('span', { class: 'sign-hint', 'aria-hidden': 'true' }, hint);
  const el = h('div', { class: 'sign-pad' }, canvas, ph);
  const strokes = [];
  let current = null;
  let pointer = null;

  function draw() {
    const w = el.clientWidth;
    if (!w) return;
    const k = Math.min(window.devicePixelRatio || 1, 3);
    const pw = Math.round(w * k);
    if (canvas.width !== pw) {
      canvas.width = pw;
      canvas.height = Math.round(pw * RATIO);
    }
    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    drawStrokes(ctx, strokes, 0, 0, canvas.width, Math.max(2.5 * k, canvas.width * 0.007));
    ph.hidden = strokes.length > 0;
  }
  const point = (e) => {
    const r = canvas.getBoundingClientRect();
    const clamp = (v, max) => Math.min(Math.max(v, 0), max);
    return [clamp((e.clientX - r.left) / r.width, 1), clamp((e.clientY - r.top) / r.width, RATIO)];
  };
  canvas.addEventListener('pointerdown', (e) => {
    if (pointer !== null) return; // כף יד שנשענת על המסך
    e.preventDefault();
    pointer = e.pointerId;
    canvas.setPointerCapture(pointer);
    current = [point(e)];
    strokes.push(current);
    draw();
  });
  canvas.addEventListener('pointermove', (e) => {
    if (!current || e.pointerId !== pointer) return;
    e.preventDefault();
    current.push(point(e));
    draw();
  });
  const end = (e) => {
    if (e.pointerId !== pointer) return;
    pointer = current = null;
    onChange();
  };
  canvas.addEventListener('pointerup', end);
  canvas.addEventListener('pointercancel', end);
  const watch = new ResizeObserver(draw);
  watch.observe(el);
  return {
    el, strokes,
    clear() { strokes.length = 0; pointer = current = null; draw(); onChange(); },
    stop: () => watch.disconnect(),
  };
}

const TAGS = { heading: 'h3', subheading: 'h4', item: 'p', sub: 'p' };
const now = () => new Intl.DateTimeFormat('he-IL', { timeZone: 'Asia/Jerusalem', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }).format(new Date()).replace(',', '');

/** פותח את ההדרכה לעובד שכבר נשמר. onSaved(rec) נקרא עם העובד המעודכן אחרי השמירה. */
export function openInduction(worker, project, instructor, onSaved) {
  const v = worker.values;
  const box = h('div');
  const s = sheet('הדרכת בטיחות', box);
  s.el.classList.add('sheet-tall');
  let pad = null;
  s.closed.then(() => pad && pad.stop());

  function chooseLanguage() {
    if (pad) pad.stop();
    pad = null;
    box.replaceChildren(
      h('p', { class: 'lead' }, h('strong', null, v.name), h('br'), 'באיזו שפה העובד קורא?'),
      h('div', { class: 'lang-list' }, Object.entries(INDUCTION).map(([code, t]) =>
        h('button', { class: 'cert-row', type: 'button', lang: code, 'data-test': 'lang', onclick: () => read(code) },
          h('span', { class: 'cert-text' }, h('strong', null, t.name)), icon('forward', 18)))));
    s.body.scrollTop = 0;
  }

  function read(lang) {
    const t = INDUCTION[lang];
    const ui = t.ui;
    const he = lang === 'he';
    const both = (key) => (he ? ui[key] : `${ui[key]} · ${INDUCTION.he.ui[key]}`);
    const clientId = newClientId(); // ניסיון חוזר אחרי ניתוק לא שומר פעמיים
    const err = h('p', { class: 'form-error', role: 'alert' });
    const agree = h('input', { type: 'checkbox' });
    const submit = h('button', { class: 'btn btn-primary btn-block', type: 'button', disabled: true }, both('submit'));
    const ready = () => { submit.disabled = !(agree.checked && inkLength(pad.strokes) >= MIN_INK); };
    pad = signaturePad(ui.signature, ui.signHere, ready);
    agree.addEventListener('change', ready);
    const details = [[ui.worker, v.name], [ui.id, v.id_number], [ui.contractor, v.employer], [ui.site, project.name], [ui.instructor, instructor]];

    submit.addEventListener('click', async () => {
      err.textContent = '';
      const strokes = pad.strokes.map((x) => x.slice());
      try {
        const rec = await busy(submit, 'שומר…', async () => {
          const at = now();
          const pdf = await buildFormPdf({
            dir: t.dir, title: he ? t.title : `${t.title} | ${INDUCTION.he.title}`, blocks: inductionBlocks(lang),
            rows: [...details, [ui.date, at]], statementTitle: t.statementTitle, statement: t.statement,
            signatureLabel: ui.signature, strokes, ratio: RATIO, footer: `נחתם דיגיטלית על המסך, ${at}`,
          });
          return api('signInduction', { workerId: worker.id, clientId, lang, base64: await blobToBase64(pdf) });
        });
        onSaved(rec);
        s.close();
        toast('ההדרכה נחתמה ונשמרה בתעודות');
      } catch (e) {
        ready();
        err.textContent = `${e.message} החתימה נשארה כאן, אפשר ללחוץ שוב.`;
      }
    });

    box.replaceChildren(
      h('button', { class: 'btn btn-ghost', type: 'button', onclick: chooseLanguage }, 'החלפת שפה'),
      h('article', { class: 'induction', lang, dir: t.dir },
        h('h2', null, t.title),
        inductionBlocks(lang).map((b) => h(TAGS[b.type], { class: b.type === 'sub' ? 'sub' : null }, b.text)),
        h('h3', null, t.statementTitle),
        h('dl', null, details.map(([k, x]) => h('div', null, h('dt', null, k), h('dd', null, h('bdi', null, x || '-'))))),
        h('label', { class: 'check induction-agree' }, agree, h('span', null, t.statement)),
        h('div', { class: 'sign-head' }, h('strong', null, both('signature')),
          h('button', { class: 'btn btn-ghost', type: 'button', onclick: () => pad.clear() }, both('clear'))),
        pad.el, err, submit));
    s.body.scrollTop = 0;
    s.el.scrollTop = 0;
  }

  chooseLanguage();
}
