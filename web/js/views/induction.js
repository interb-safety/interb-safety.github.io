/** הדרכת בטיחות על המסך: בוחרים שפה, העובד קורא, חותם באצבע, והטופס החתום נשמר בתעודות שלו. */
import { api } from '../api.js';
import { h, icon, sheet, toast, busy } from '../dom.js';
import { blobToBase64 } from '../image.js';
import { newClientId } from '../drafts.js';
import { INDUCTION, inductionBlocks } from '../induction-text.js';
import { buildFormPdf } from '../formpdf.js';
import { RATIO, MIN_INK, inkLength, signaturePad } from '../signpad.js';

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
