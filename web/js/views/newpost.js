import { h, icon, topbar, field, toast, todayYmd, addDaysYmd } from '../dom.js';
import { pickAndMark } from '../image.js';
import { saveDraft, deleteDraft, sendDraft, isRetryable, newClientId } from '../drafts.js';
import { getProject } from './project.js';

const MAX_PHOTOS = 5;

/** שדה תמונות: הוספה (צילום/גלריה → סימון), תצוגה מקדימה, מחיקה. */
export function photoPicker({ max = MAX_PHOTOS, label = 'הוספת תמונה' } = {}) {
  const blobs = [];
  const wrap = h('div', { class: 'thumbs' });
  const input = h('input', { type: 'file', accept: 'image/*', 'aria-label': label });
  const addBtn = h('label', { class: 'add-photo' }, icon('camera', 26), label, input);
  input.addEventListener('change', async () => {
    const file = input.files && input.files[0];
    input.value = '';
    if (!file) return;
    try {
      const marked = await pickAndMark(file);
      if (marked) {
        blobs.push(marked);
        draw();
      }
    } catch (e) {
      toast(e.message, 'error');
    }
  });
  function draw() {
    const thumbs = blobs.map((b, i) => {
      const url = URL.createObjectURL(b);
      return h('div', { class: 'thumb' }, h('img', { src: url, alt: `תמונה ${i + 1}`, onload: () => URL.revokeObjectURL(url) }),
        h('button', { type: 'button', 'aria-label': `הסרת תמונה ${i + 1}`, onclick: () => { blobs.splice(i, 1); draw(); } }, icon('x', 16)));
    });
    wrap.replaceChildren(...thumbs, blobs.length < max ? addBtn : '');
  }
  draw();
  return { el: wrap, blobs };
}

export default async function newpost(root, [projectId, type], app) {
  const project = await getProject(app, projectId);
  const isIssue = type === 'issue';
  const { settings, categories, users } = app.session;
  const feedHref = `#/p/${encodeURIComponent(projectId)}/feed`;

  const photos = photoPicker();
  const category = h('select', { required: isIssue }, h('option', { value: '' }, isIssue ? 'בחרו קטגוריה' : 'ללא'), categories.map((c) => h('option', { value: c }, c)));
  const place = h('input', { type: 'text', maxlength: '200', placeholder: 'למשל: קומה 5, חדר מדרגות' });
  const description = h('textarea', { maxlength: '2000', placeholder: isIssue ? 'מה הבעיה ומה צריך לעשות' : 'מה רואים בתמונה' });
  const assignee = h('select', null, h('option', { value: '' }, 'ללא'), users.map((u) => h('option', { value: u.id }, u.name)));
  const responsible = h('input', { type: 'text', maxlength: '100', placeholder: 'למשל: קבלן השלד' });
  const due = h('input', { type: 'date', value: addDaysYmd(todayYmd(), settings.default_due_days), min: todayYmd() });
  const err = h('p', { class: 'form-error', role: 'alert' });
  const progress = h('p', { class: 'progress', role: 'status' });
  const submitLabel = isIssue ? 'שליחת הליקוי' : 'שליחת התיעוד';
  const submit = h('button', { class: 'btn btn-primary btn-block', type: 'submit' }, icon('upload', 20), submitLabel);

  const form = h(
    'form',
    { novalidate: true, onsubmit: onSubmit },
    h('h2', { class: 'field-title' }, 'תמונות'),
    photos.el,
    isIssue ? field('קטגוריה', category) : null,
    field('מיקום', place),
    field('תיאור', description),
    isIssue ? h('div', { class: 'grid-2' }, field('אחראי מהצוות', assignee), field('גורם מבצע', responsible, 'מי מתקן בפועל, למשל קבלן משנה')) : null,
    isIssue ? field('תאריך יעד', due) : null,
    err,
    progress,
    submit
  );

  root.append(topbar({ title: isIssue ? 'ליקוי חדש' : 'תיעוד חדש', sub: project.name, back: feedHref }), h('main', { class: 'page page-narrow' }, form));

  async function onSubmit(e) {
    e.preventDefault();
    err.textContent = '';
    if (isIssue && !photos.blobs.length) return (err.textContent = 'צריך לצרף לפחות תמונה אחת של הליקוי.');
    if (isIssue && !category.value) return (err.textContent = 'בחרו קטגוריה.');
    if (!isIssue && !photos.blobs.length && !description.value.trim()) return (err.textContent = 'צריך תמונה או תיאור.');

    const payload = isIssue
      ? { category: category.value, location: place.value.trim(), description: description.value.trim(), assigneeId: assignee.value, responsible: responsible.value.trim(), dueDate: due.value }
      : { category: '', location: place.value.trim(), description: description.value.trim() };
    const draft = { id: newClientId(), projectId, type, payload, photos: photos.blobs.map((blob) => ({ blob })), createdAt: new Date().toISOString() };

    submit.disabled = true;
    // קודם שומרים במכשיר ("תיבת יציאה"), ורק אז שולחים — כך שום דבר לא הולך לאיבוד אם השליחה נתקעת
    const route = window.location.hash;
    const stillHere = () => window.location.hash === route;
    progress.textContent = 'שומר במכשיר…';
    const persisted = await saveDraft(draft);
    try {
      const post = await sendDraft(draft, (m) => (progress.textContent = m));
      await deleteDraft(draft.id);
      toast(isIssue ? 'הליקוי נשלח' : 'התיעוד נשלח');
      if (stillHere()) window.location.replace(`#/post/${encodeURIComponent(post.id)}`);
    } catch (e2) {
      if (isRetryable(e2)) {
        await saveDraft(draft); // שומר התקדמות: תמונות שכבר עלו לא יעלו שוב
        if (stillHere()) {
          toast(persisted ? 'אין חיבור. נשמר במכשיר וממתין לשליחה.' : 'אין חיבור. ממתין לשליחה — אל תסגרו את האפליקציה.');
          window.location.replace(feedHref);
        }
      } else if (stillHere()) {
        await deleteDraft(draft.id);
        err.textContent = e2.message;
        progress.textContent = '';
        submit.disabled = false;
      }
    }
  }
}
