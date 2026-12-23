import { api } from '../api.js';
import { h, icon, sheet, toast, confirmDialog, spinner, errorState, busy } from '../dom.js';
import { compressImage, blobToBase64, base64ToBlob } from '../image.js';
import { newClientId } from '../drafts.js';

const MAX_DOCS = 10;
const MAX_BYTES = 15 * 1024 * 1024;
export const DOC_KINDS = {
  cert: { ids: 'certIds', title: 'צילומי תעודות', one: 'תעודה' },
  permit: { ids: 'permitIds', title: 'צילום אישור עבודה', one: 'אישור עבודה' },
};

/** מציג קובץ. load מחזיר Blob (מהטלפון, או מהשרת: הקובץ ב-Drive פרטי ואין לו קישור). */
function openDoc(title, load) {
  const box = h('div', { class: 'doc-view' });
  const s = sheet(title, box);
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
      box.replaceChildren(
        isPdf ? h('p', { class: 'lead' }, 'שמור כקובץ PDF.') : h('img', { src: url, alt: title }),
        h('a', { class: 'btn btn-ghost btn-block', href: url, download: `${title}.${isPdf ? 'pdf' : 'jpg'}` }, icon('file', 20), 'הורדת הקובץ')
      );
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
export function workerDocsField(doc, worker, onChange) {
  const K = DOC_KINDS[doc];
  let saved = worker ? worker[K.ids] || [] : [];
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
        pending.push({ clientId: newClientId(), blob: isPdf ? f : await compressImage(f, 2000, 0.8) });
        draw();
      } catch (e) {
        toast(e.message, 'error');
      }
    });
    return h('label', { class: 'btn btn-ghost doc-pick' }, icon(ic, 20), label, input);
  }

  function row(n, sub, view, remove) {
    return h('div', { class: 'doc-row', 'data-test': doc },
      h('button', { class: 'doc-open', type: 'button', onclick: view }, icon('file', 20),
        h('span', null, `${K.one} ${n}`), sub ? h('span', { class: 'muted' }, sub) : null),
      h('button', { class: 'icon-btn', type: 'button', 'aria-label': `הסרת ${K.one} ${n}`, onclick: (e) => remove(e.currentTarget) }, icon('trash', 18)));
  }

  async function removeSaved(id, n, btn) {
    if (!(await confirmDialog(`להסיר את ${K.one} ${n} של ${name}?`, 'הסרה', true))) return;
    btn.disabled = true;
    try {
      const rec = await api('removeWorkerDoc', { workerId: worker.id, fileId: id });
      saved = rec[K.ids];
      draw();
      onChange(rec);
    } catch (e) {
      btn.disabled = false;
      toast(e.message, 'error');
    }
  }

  function draw() {
    rows.replaceChildren(
      ...saved.map((id, i) => row(i + 1, '', () => openDoc(`${K.one} ${i + 1}, ${name}`, async () => {
        const d = await api('getWorkerDoc', { workerId: worker.id, fileId: id });
        return base64ToBlob(d.base64, d.mime);
      }), (btn) => removeSaved(id, i + 1, btn))),
      ...pending.map((p, i) => {
        const n = saved.length + i + 1;
        return row(n, 'יעלה בשמירה', () => openDoc(`${K.one} ${n}, ${name}`, async () => p.blob), () => {
          pending.splice(pending.indexOf(p), 1);
          draw();
        });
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
    /** מעלה את מה שממתין. קובץ שעלה יורד מהרשימה, כך שניסיון חוזר ממשיך מהמקום שנעצר. */
    async upload(workerId, btn) {
      while (pending.length) {
        const p = pending[0];
        const rec = await busy(btn, pending.length > 1 ? `מעלה קבצים (${pending.length})…` : 'מעלה קובץ…', async () =>
          api('addWorkerDoc', { doc, workerId, clientId: p.clientId, base64: await blobToBase64(p.blob), mime: p.blob.type }));
        pending.shift();
        onChange(rec);
      }
    },
  };
}
