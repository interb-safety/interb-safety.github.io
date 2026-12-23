// שיתוף ליקוי עם התמונות עצמן (גם למי שאין לו גישה לאפליקציה, למשל קבלן משנה בוואטסאפ).
import { api, fileUrl } from './api.js';
import { h, icon, sheet, fmtDate } from './dom.js';
import { base64ToBlob } from './image.js';

export function shareText(post, projectName) {
  const lines = [];
  if (post.type === 'issue') {
    lines.push(`ליקוי בטיחות: ${post.category}`);
    lines.push(`פרויקט: ${projectName}`);
    if (post.location) lines.push(`מיקום: ${post.location}`);
    if (post.description) lines.push('', post.description, '');
    if (post.responsible) lines.push(`גורם מבצע: ${post.responsible}`);
    if (post.dueDate && post.status !== 'closed') lines.push(`לטיפול עד: ${fmtDate(post.dueDate)}`);
    if (post.status === 'closed') lines.push('סטטוס: נסגר');
  } else {
    lines.push(`תיעוד מהשטח: ${projectName}`);
    if (post.location) lines.push(`מיקום: ${post.location}`);
    if (post.description) lines.push('', post.description);
  }
  return lines.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

export async function openShare(post, projectName) {
  const text = shareText(post, projectName);
  const withLinks = post.photoIds.length
    ? text + '\n\nתמונות:\n' + post.photoIds.map((id) => fileUrl(id)).join('\n')
    : text;
  const status = h('p', { class: 'progress' }, post.photoIds.length ? 'מכין את התמונות…' : '');
  const nativeBtn = h('button', { class: 'btn btn-primary btn-block', type: 'button', hidden: true }, icon('share', 20), 'שליחה עם התמונות');
  const wa = h(
    'a',
    { class: 'btn btn-ghost btn-block', href: 'https://wa.me/?text=' + encodeURIComponent(withLinks), target: '_blank', rel: 'noopener' },
    'שליחה בוואטסאפ'
  );
  const s = sheet('שיתוף', h('p', { class: 'lead' }, 'שולחים את הליקוי עם התמונות, למשל לקבלן בוואטסאפ.'), status, h('div', { class: 'menu-list' }, nativeBtn, wa));

  let files = [];
  try {
    files = await Promise.all(
      post.photoIds.map(async (id, i) => {
        const d = await api('getPhotoData', { fileId: id });
        return new File([base64ToBlob(d.base64, d.mime)], `photo-${i + 1}.jpg`, { type: d.mime });
      })
    );
  } catch {
    files = [];
  }
  const canFiles = files.length > 0 && navigator.canShare && navigator.canShare({ files });
  if (navigator.share) {
    nativeBtn.hidden = false;
    if (!canFiles) nativeBtn.lastChild.textContent = 'שיתוף';
    nativeBtn.addEventListener('click', async () => {
      try {
        await navigator.share(canFiles ? { text, files } : { text: withLinks });
        s.close();
      } catch {
        /* המשתמש ביטל */
      }
    });
  }
  status.textContent = files.length || !post.photoIds.length ? '' : 'לא הצלחנו להכין את התמונות. אפשר לשלוח עם קישורים.';
}
