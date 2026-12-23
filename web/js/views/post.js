import { api, fileUrl } from '../api.js';
import { quick } from '../live.js';
import { h, icon, topbar, avatar, photo, field, toast, sheet, fmtDateTime, fmtDate, relDay, spinner, errorState } from '../dom.js';
import { blobToBase64 } from '../image.js';
import { statusPill } from './feed.js';
import { photoPicker } from './newpost.js';
import { getProject } from './project.js';
import { openShare } from '../share.js';

async function uploadAll(projectId, blobs, progress) {
  const ids = [];
  for (let i = 0; i < blobs.length; i++) {
    progress.textContent = `מעלה תמונה ${i + 1} מתוך ${blobs.length}…`;
    ids.push((await api('uploadPhoto', { projectId, base64: await blobToBase64(blobs[i]), mime: 'image/jpeg' })).fileId);
  }
  return ids;
}

function commentEl(c) {
  const system =
    c.kind === 'closed'
      ? h('span', { class: 'sys' }, icon('check', 16), `הליקוי נסגר על ידי ${c.authorName}`)
      : c.kind === 'reopened'
        ? h('span', { class: 'sys' }, icon('reopen', 16), `הליקוי נפתח מחדש על ידי ${c.authorName}`)
        : null;
  return h(
    'div',
    { class: `comment ${c.kind}${system ? ' is-system' : ''}` },
    avatar(c.authorName),
    h(
      'div',
      { class: 'c-body' },
      system || h('strong', null, c.authorName),
      h('time', { datetime: c.createdAt }, fmtDateTime(c.createdAt)),
      c.text ? h('p', { class: 'post-text' }, c.text) : null,
      c.photoIds.length ? h('div', { class: 'c-photos' }, c.photoIds.map((id) => h('a', { href: fileUrl(id), target: '_blank', rel: 'noopener' }, photo(id, { w: 400, alt: 'תמונה בתגובה' })))) : null
    )
  );
}

function details(post) {
  const rows = [];
  const add = (k, v) => v && rows.push(h('dt', null, k), h('dd', null, v));
  add('מיקום', post.location);
  if (post.type === 'issue') {
    add('אחראי מהצוות', post.assigneeName);
    add('גורם מבצע', post.responsible);
    if (post.status !== 'closed') add('תאריך יעד', `${fmtDate(post.dueDate)} (${relDay(post.dueDate)})`);
    if (post.status === 'closed') add('נסגר', `${post.closedByName}, ${fmtDateTime(post.closedAt)}`);
  }
  return rows.length ? h('dl', { class: 'details' }, rows) : null;
}

export default async function postView(root, [postId], app) {
  // מהרשימה כבר יש לנו את הפוסט עצמו: מציגים אותו מיד, והתגובות מגיעות אחריו (comments: null)
  const { post, comments } = await quick('getPost', { id: postId }, (d) => {
    commentsList.replaceChildren(...d.comments.map(commentEl));
    const busyNow = document.querySelector('.backdrop') || text.value || cPhotos.blobs.length;
    const { commentCount: _a, ...before } = post;
    const { commentCount: _b, ...after } = d.post;
    if (JSON.stringify(before) !== JSON.stringify(after) && root.isConnected && !busyNow) rerender();
  }, (e) => {
    if (!comments) commentsList.replaceChildren(errorState(e, rerender));
  });
  const commentsList = h('div', null, comments ? comments.map(commentEl) : spinner());
  const project = await getProject(app, post.projectId);

  const actions = [];
  if (post.type === 'issue') {
    actions.push(
      post.status === 'closed'
        ? h('button', { class: 'btn btn-ghost', type: 'button', onclick: () => reopenSheet() }, icon('reopen', 20), 'פתיחה מחדש')
        : h('button', { class: 'btn btn-primary', type: 'button', onclick: () => closeSheet() }, icon('check', 20), 'סגירת ליקוי')
    );
  }
  actions.push(h('button', { class: 'btn btn-ghost', type: 'button', onclick: () => openShare(post, project.name) }, icon('share', 20), 'שיתוף'));

  // ---- תגובה חדשה ----
  const text = h('textarea', { rows: '1', maxlength: '2000', placeholder: 'כתבו הערה…', 'aria-label': 'הערה חדשה' });
  const cPhotos = photoPicker({ max: 3, label: 'תמונה' });
  const cProgress = h('p', { class: 'progress' });
  const send = h('button', { class: 'btn btn-primary', type: 'submit' }, 'שליחה');
  const composer = h(
    'form',
    {
      class: 'composer',
      async onsubmit(e) {
        e.preventDefault();
        if (!text.value.trim() && !cPhotos.blobs.length) return text.focus();
        send.disabled = true;
        try {
          const photoIds = await uploadAll(post.projectId, cPhotos.blobs, cProgress);
          const c = await api('addComment', { postId, text: text.value.trim(), photoIds });
          commentsList.append(commentEl(c));
          text.value = '';
          rerenderPhotos();
          toast('ההערה נוספה');
        } catch (err) {
          toast(err.message, 'error');
        } finally {
          cProgress.textContent = '';
          send.disabled = false;
        }
      },
    },
    h('div', { class: 'composer-row' }, text, send),
    cPhotos.el,
    cProgress
  );
  function rerenderPhotos() {
    const fresh = photoPicker({ max: 3, label: 'תמונה' });
    cPhotos.el.replaceWith(fresh.el);
    cPhotos.el = fresh.el;
    cPhotos.blobs = fresh.blobs;
  }

  root.append(
    topbar({ title: post.type === 'issue' ? 'ליקוי' : 'תיעוד', sub: project.name, back: `#/p/${encodeURIComponent(post.projectId)}/feed` }),
    h(
      'main',
      { class: 'page page-narrow' },
      h(
        'article',
        { class: 'post' },
        post.photoIds.length ? h('div', { class: 'gallery' }, post.photoIds.map((id, i) => h('a', { href: fileUrl(id), target: '_blank', rel: 'noopener', 'aria-label': `תמונה ${i + 1} בגודל מלא` }, photo(id, { w: 1600, alt: post.category || 'תמונה מהשטח' })))) : null,
        h('div', { class: 'post-head' }, avatar(post.authorName), h('div', { class: 'who' }, h('strong', null, post.authorName), h('time', null, fmtDateTime(post.createdAt))), statusPill(post)),
        h('div', { class: 'post-body' }, post.category ? h('h2', { class: 'cat' }, post.category) : null, post.description ? h('p', { class: 'post-text' }, post.description) : null),
        details(post),
        h('div', { class: 'actions-bar' }, actions)
      ),
      h('section', { class: 'comments', 'aria-label': 'תגובות' }, h('h2', null, 'תגובות'), commentsList, composer)
    )
  );

  function rerender() {
    app.navigate(`#/post/${encodeURIComponent(postId)}`);
  }

  function closeSheet() {
    const note = h('textarea', { maxlength: '2000', placeholder: 'מה תוקן' });
    const pics = photoPicker({ max: 3, label: 'צילום התיקון' });
    const progress = h('p', { class: 'progress' });
    const btn = h('button', { class: 'btn btn-primary btn-block', type: 'submit' }, 'סגירה');
    const s = sheet(
      'סגירת ליקוי',
      h('form', {
        async onsubmit(e) {
          e.preventDefault();
          btn.disabled = true;
          try {
            const photoIds = await uploadAll(post.projectId, pics.blobs, progress);
            await api('closePost', { postId, text: note.value.trim(), photoIds });
            s.close();
            toast('הליקוי נסגר');
            rerender();
          } catch (err) {
            progress.textContent = err.message;
            btn.disabled = false;
          }
        },
      }, field('הערה (לא חובה)', note), pics.el, progress, btn)
    );
  }

  function reopenSheet() {
    const note = h('textarea', { maxlength: '2000', placeholder: 'למה נפתח שוב' });
    const progress = h('p', { class: 'progress' });
    const btn = h('button', { class: 'btn btn-primary btn-block', type: 'submit' }, 'פתיחה');
    const s = sheet(
      'פתיחה מחדש',
      h('p', { class: 'lead' }, `הליקוי ייפתח שוב עם תאריך יעד חדש: עוד ${app.session.settings.default_due_days} ימים.`),
      h('form', {
        async onsubmit(e) {
          e.preventDefault();
          btn.disabled = true;
          try {
            await api('reopenPost', { postId, text: note.value.trim() });
            s.close();
            toast('הליקוי נפתח מחדש');
            rerender();
          } catch (err) {
            progress.textContent = err.message;
            btn.disabled = false;
          }
        },
      }, field('סיבה (לא חובה)', note), progress, btn)
    );
  }
}
