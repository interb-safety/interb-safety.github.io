import { api } from '../api.js';
import { h, icon, sheet, toast, confirmDialog, spinner, errorState, busy } from '../dom.js';
import { renderPdf } from '../pdf.js';
import { compressImage, blobToBase64, base64ToBlob } from '../image.js';
import { newClientId } from '../drafts.js';

const MAX_DOCS = 10;
const MAX_BYTES = 15 * 1024 * 1024;
export const DOC_KINDS = {
  cert: { ids: 'certIds', title: 'צילומי תעודות', one: 'תעודה' },
  permit: { ids: 'permitIds', title: 'צילום אישור עבודה', one: 'אישור עבודה' },
};
const ID_LABEL = 'תעודה מזהה';
const PERMIT_LABELS = ['אשרת עבודה', 'היתר עבודה'];
const EXPIRY_PREFIX = /^תוקף /;

/** השם של קובץ: מה שנבחר לו, ואם אין, "תעודה 2". */
export const docName = (worker, doc, id, i) => (worker.docLabels || {})[id] || `${DOC_KINDS[doc].one} ${i + 1}`;

/** הקובץ פרטי ב-Drive ואין לו קישור, לכן הוא מגיע דרך השרת. */
export const loadDoc = (worker, id) => async () => {
  const d = await api('getWorkerDoc', { workerId: worker.id, fileId: id });
  return base64ToBlob(d.base64, d.mime);
};

/** בחירת סוג התעודה. האפשרויות הן עמודות התוקף שבגיליון, כדי שהתוקף יופיע ליד השם. */
function labelSelect(doc, columns, value, onPick) {
  const names = columns.map((c) => c.replace(EXPIRY_PREFIX, ''));
  const options = doc === 'permit' ? PERMIT_LABELS : [...names.filter((n) => !PERMIT_LABELS.includes(n)), ID_LABEL];
  if (value && !options.includes(value)) options.push(value);
  return h('select', { 'aria-label': `סוג: ${DOC_KINDS[doc].one}`, onchange: (e) => onPick(e.currentTarget.value, e.currentTarget) },
    h('option', { value: '', selected: !value }, 'בחירת סוג…'),
    options.map((o) => h('option', { value: o, selected: o === value }, o)));
}

/** מציג קובץ, תמונה או PDF. load מחזיר Blob (מהטלפון, או מהשרת). extra נוסף מעל הקובץ. */
export function openDoc(title, load, extra = null) {
  const box = h('div', { class: 'doc-view' });
  const s = sheet(title, extra, box);
  s.el.classList.add('sheet-tall');
  let url = '';
  let gone = false;
  s.closed.then(() => {
    gone = true;
    if (url) URL.revokeObjectURL(url);
  });
  async function show() {
    box.replaceChildren(spinner());
    try {
      const blob = await load();
      if (gone) return;
      url = URL.createObjectURL(blob);
      const isPdf = blob.type === 'application/pdf';
      const pages = h('div', { class: 'pdf-pages' }, isPdf ? spinner() : h('img', { src: url, alt: title }));
      box.replaceChildren(
        pages,
        h('a', { class: 'btn btn-ghost btn-block', href: url, download: `${title}.${isPdf ? 'pdf' : 'jpg'}` }, icon('file', 20), 'הורדת הקובץ')
      );
      if (isPdf) {
        // קובץ שלא מצליחים לצייר עדיין אפשר להוריד
        await renderPdf(pages, blob, title, () => gone).catch(() => {
          if (!gone) pages.replaceChildren(h('p', { class: 'lead' }, 'אי אפשר להציג את הקובץ כאן. אפשר להוריד אותו.'));
        });
      }
    } catch (e) {
      if (!gone) box.replaceChildren(errorState(e, show));
    }
  }
  show();
}

/**
 * אזור קבצים בטופס העובד (תעודות או אישור עבודה). קבצים חדשים נשמרים רק ב-upload(workerId), אחרי שמירת הפרטים,
 * וכך זה עובד גם לעובד חדש שעוד אין לו מזהה. onChange(rec) נקרא עם העובד המעודכן אחרי כל העלאה או הסרה.
 */
export function workerDocsField(doc, worker, onChange, columns = []) {
  const K = DOC_KINDS[doc];
  let saved = worker ? worker[K.ids] || [] : [];
  let labels = (worker && worker.docLabels) || {};
  const pending = [];
  const name = worker ? worker.values.name : 'עובד חדש';
  const rows = h('div', { class: 'doc-list' });

  function pick(label, ic, attrs) {
    const input = h('input', { type: 'file', 'aria-label': `${K.title}: ${label}`, ...attrs });
    input.addEventListener('change', async () => {
      const f = input.files && input.files[0];
      input.value = '';
      if (!f) return;
      try {
        if (saved.length + pending.length >= MAX_DOCS) throw new Error(`אפשר לצרף עד ${MAX_DOCS} קבצים.`);
        const isPdf = f.type === 'application/pdf';
        if (!isPdf && !f.type.startsWith('image/')) throw new Error('אפשר לצרף תמונה או PDF.');
        if (f.size > MAX_BYTES) throw new Error('הקובץ גדול מ-15MB.');
        pending.push({ clientId: newClientId(), label: '', blob: isPdf ? f : await compressImage(f, 2000, 0.8) });
        draw();
      } catch (e) {
        toast(e.message, 'error');
      }
    });
    return h('label', { class: 'btn btn-ghost doc-pick' }, icon(ic, 20), label, input);
  }

  function row(label, sub, view, remove, extra = null) {
    return h('div', { class: 'doc-row', 'data-test': doc },
      h('button', { class: 'doc-open', type: 'button', onclick: view }, icon('file', 20),
        h('span', null, label), sub ? h('span', { class: 'muted' }, sub) : null),
      h('button', { class: 'icon-btn', type: 'button', 'aria-label': `הסרת ${label}`, onclick: (e) => remove(e.currentTarget) }, icon('trash', 18)), extra);
  }

  async function removeSaved(id, label, btn) {
    if (!(await confirmDialog(`להסיר את "${label}" של ${name}?`, 'הסרה', true))) return;
    btn.disabled = true;
    try {
      const rec = await api('removeWorkerDoc', { workerId: worker.id, fileId: id });
      saved = rec[K.ids];
      labels = rec.docLabels || {};
      draw();
      onChange(rec);
    } catch (e) {
      btn.disabled = false;
      toast(e.message, 'error');
    }
  }

  async function rename(id, label, select) {
    select.disabled = true;
    try {
      const rec = await api('setWorkerDocLabel', { workerId: worker.id, fileId: id, label });
      labels = rec.docLabels || {};
      draw();
      onChange(rec);
      toast('הסוג נשמר');
    } catch (e) {
      select.value = labels[id] || '';
      toast(e.message, 'error');
    }
    select.disabled = false;
  }

  function draw() {
    rows.replaceChildren(
      ...saved.map((id, i) => {
        const label = docName({ docLabels: labels }, doc, id, i);
        const pick = () => h('div', { class: 'field' }, h('p', { class: 'field-title' }, 'סוג התעודה'), labelSelect(doc, columns, labels[id] || '', (v, el) => rename(id, v, el)));
        return row(label, '', () => openDoc(`${label}, ${name}`, loadDoc(worker, id), pick()), (btn) => removeSaved(id, label, btn));
      }),
      ...pending.map((p, i) => {
        const n = saved.length + i + 1;
        return row(p.label || `${K.one} ${n}`, 'יעלה בשמירה', () => openDoc(`${p.label || K.one}, ${name}`, async () => p.blob), () => {
          pending.splice(pending.indexOf(p), 1);
          draw();
        }, labelSelect(doc, columns, p.label, (v) => { p.label = v; draw(); }));
      })
    );
    rows.hidden = !rows.children.length;
  }
  draw();

  const el = h('div', { class: 'field', role: 'group', 'aria-label': K.title },
    h('p', { class: 'field-title' }, K.title),
    rows,
    h('div', { class: 'doc-actions' },
      pick('צילום', 'camera', { accept: 'image/*', capture: 'environment' }),
      pick('בחירת קובץ', 'upload', { accept: 'image/*,application/pdf' })),
    h('p', { class: 'hint' }, 'תמונה או PDF. הקובץ פרטי, ונפתח רק למי שמחובר לאפליקציה.'));

  return {
    el,
    /** העובד עודכן מחוץ לאזור הזה (נחתמה הדרכה). */
    refresh(rec) {
      saved = rec[K.ids] || [];
      labels = rec.docLabels || {};
      draw();
    },
    /** מעלה את מה שממתין. קובץ שעלה יורד מהרשימה, כך שניסיון חוזר ממשיך מהמקום שנעצר. */
    async upload(workerId, btn) {
      while (pending.length) {
        const p = pending[0];
        const rec = await busy(btn, pending.length > 1 ? `מעלה קבצים (${pending.length})…` : 'מעלה קובץ…', async () =>
          api('addWorkerDoc', { doc, workerId, clientId: p.clientId, label: p.label, base64: await blobToBase64(p.blob), mime: p.blob.type }));
        pending.shift();
        onChange(rec);
      }
    },
  };
}
