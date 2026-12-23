import { api, fileUrl } from '../api.js';
import { quick } from '../live.js';
import { h, icon, field, sheet, toast, spinner, errorState, emptyState, fmtDate, fmtDateTime, todayYmd, busy, pullToRefresh } from '../dom.js';
import { compressImage, blobToBase64 } from '../image.js';

const MAX_BYTES = 15 * 1024 * 1024;

export const firstCall = (projectId) => ['listReports', { projectId }];

export default async function reports(main, { project }) {
  const list = h('div');
  const fab = h('button', { class: 'fab', type: 'button', 'aria-label': 'הוספה', onclick: () => upload() }, icon('plus', 30));
  main.append(list, h('p', { class: 'section-note' }, 'הדוח האחרון מופיע בכרטיס הפרויקט במסך הסיכום.'), fab);

  function show(rows) {
    if (!rows.length) return list.replaceChildren(emptyState('עוד לא הועלו דוחות ממונה בטיחות לפרויקט.'));
    list.replaceChildren(
      ...rows.map((r) =>
        h(
          'a',
          { class: 'record', href: fileUrl(r.fileId), target: '_blank', rel: 'noopener', 'data-test': 'report' },
          h('span', { class: 'r-main' }, h('strong', null, `דוח מתאריך ${fmtDate(r.reportDate)}`), h('span', { class: 'r-sub' }, `הועלה על ידי ${r.uploadedByName || 'משתמש'}, ${fmtDateTime(r.uploadedAt)}`))
        )
      )
    );
  }
  async function load(force = false) {
    if (!force) list.replaceChildren(spinner());
    try {
      show(force ? await api(...firstCall(project.id)) : await quick(...firstCall(project.id), show));
    } catch (e) {
      if (e.code !== 'AUTH') list.replaceChildren(errorState(e, () => load()));
    }
  }

  function upload() {
    const date = h('input', { type: 'date', value: todayYmd(), max: todayYmd(), required: true });
    const file = h('input', { type: 'file', accept: 'application/pdf,image/*', required: true });
    const err = h('p', { class: 'form-error', role: 'alert' });
    const btn = h('button', { class: 'btn btn-primary btn-block', type: 'submit' }, icon('upload', 20), 'העלאה');
    const s = sheet(
      'דוח ממונה חדש',
      h('form', {
        novalidate: true,
        async onsubmit(e) {
          e.preventDefault();
          err.textContent = '';
          const f = file.files && file.files[0];
          if (!date.value) return (err.textContent = 'בחרו תאריך.');
          if (!f) return (err.textContent = 'בחרו קובץ PDF או תמונה.');
          const isPdf = f.type === 'application/pdf';
          if (!isPdf && !f.type.startsWith('image/')) return (err.textContent = 'אפשר להעלות PDF או תמונה.');
          if (f.size > MAX_BYTES) return (err.textContent = 'הקובץ גדול מ-15MB.');
          try {
            await busy(btn, 'מעלה…', async () => {
              const blob = isPdf ? f : await compressImage(f, 2400, 0.8);
              await api('addReport', { projectId: project.id, reportDate: date.value, base64: await blobToBase64(blob), mime: isPdf ? 'application/pdf' : 'image/jpeg', fileName: f.name });
            });
            s.close();
            toast('הדוח הועלה');
            load();
          } catch (e2) {
            err.textContent = e2.message;
          }
        },
      }, field('תאריך הדוח', date), field('קובץ הדוח', file, 'PDF או צילום של הדוח'), err, btn)
    );
  }

  await load();
  return pullToRefresh(() => load(true));
}
