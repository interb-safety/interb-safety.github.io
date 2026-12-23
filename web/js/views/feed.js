import { api, seed } from '../api.js';
import { quick } from '../live.js';
import { h, icon, avatar, photo, spinner, errorState, emptyState, fmtDateTime, fmtShort, relDay, sheet, toast, pullToRefresh, confirmDialog } from '../dom.js';
import { listDrafts, deleteDraft, sendDraft, saveDraft, isRetryable } from '../drafts.js';

const PAGE = 20;
const feedState = new Map(); // סינון לכל פרויקט נשמר כשחוזרים מפוסט

const pageCall = (projectId, st, offset) => ['listPosts', { projectId, filter: st.filter, category: st.category, offset, limit: PAGE }];
export const firstCall = (projectId) => pageCall(projectId, { filter: 'all', category: '' }, 0);

export function statusPill(post) {
  if (post.type !== 'issue') return h('span', { class: 'status status-doc' }, icon('camera', 16), 'תיעוד');
  if (post.status === 'closed') return h('span', { class: 'status status-green' }, icon('check', 16), 'סגור');
  if (post.color === 'red') return h('span', { class: 'status status-red' }, icon('clock', 16), 'פתוח, באיחור');
  return h('span', { class: 'status status-yellow' }, icon('alert', 16), 'פתוח');
}

export function postMeta(post) {
  return h(
    'div',
    { class: 'post-meta' },
    post.location ? h('span', null, icon('pin', 16), post.location) : null,
    post.type === 'issue' && post.status !== 'closed' && post.dueDate ? h('span', null, icon('calendar', 16), `יעד ${fmtShort(post.dueDate)} (${relDay(post.dueDate)})`) : null,
    post.responsible ? h('span', null, icon('wrench', 16), post.responsible) : null,
    post.assigneeName ? h('span', null, icon('user', 16), post.assigneeName) : null
  );
}

function postCard(post) {
  const href = `#/post/${encodeURIComponent(post.id)}`;
  const n = post.commentCount;
  return h(
    'article',
    { class: 'post', 'data-test': 'post' },
    h('div', { class: 'post-head' }, avatar(post.authorName), h('div', { class: 'who' }, h('strong', null, post.authorName || 'משתמש'), h('time', { datetime: post.createdAt }, fmtDateTime(post.createdAt))), statusPill(post)),
    h(
      'a',
      { class: 'post-link', href, 'aria-label': 'פתיחת הפוסט' },
      h('div', { class: 'post-body' }, post.category ? h('h3', { class: 'cat' }, post.category) : null, postMeta(post), post.description ? h('p', { class: 'post-text is-clamped' }, post.description) : null),
      post.photoIds.length
        ? h('div', { class: 'post-photo' }, photo(post.photoIds[0], { w: 1000, alt: post.category || 'תמונה מהשטח' }), post.photoIds.length > 1 ? h('span', { class: 'more' }, `+${post.photoIds.length - 1}`) : null)
        : null
    ),
    h('div', { class: 'post-foot' }, h('span', { class: 'count' }, n ? `${n} תגובות` : 'אין תגובות'), h('a', { href }, icon('message', 18), 'הוספת הערה'))
  );
}

function draftCard(d, onRetry, onDelete) {
  const retry = h('button', { class: 'btn btn-primary', type: 'button' }, 'שליחה חוזרת');
  const del = h('button', { class: 'btn btn-ghost', type: 'button' }, 'מחיקה');
  const progress = h('p', { class: 'progress' });
  retry.addEventListener('click', () => onRetry(d, retry, progress));
  del.addEventListener('click', () => onDelete(d));
  return h(
    'div',
    { class: 'draft' },
    h('strong', null, icon('wifiOff', 18), 'ממתין לשליחה'),
    h('p', null, [d.payload.category, d.payload.description].filter(Boolean).join(' — ') || (d.type === 'issue' ? 'ליקוי' : 'תיעוד')),
    h('p', { class: 'muted' }, `${d.photos.length} תמונות · נשמר ${fmtDateTime(d.createdAt)}`),
    progress,
    h('div', { class: 'row-actions' }, retry, del)
  );
}

export default async function feed(main, { project }, app) {
  const st = feedState.get(project.id) || { filter: 'all', category: '' };
  feedState.set(project.id, st);
  const drafts = h('div');
  const list = h('div');
  const more = h('div', { class: 'load-more' });
  let offset = 0;

  const pills = [
    ['all', 'הכול'],
    ['open', 'פתוחים'],
    ['closed', 'סגורים'],
  ].map(([key, label]) =>
    h('button', {
      class: 'pill', type: 'button', 'aria-pressed': String(st.filter === key),
      onclick: () => {
        st.filter = key;
        pills.forEach((p, i) => p.setAttribute('aria-pressed', String(['all', 'open', 'closed'][i] === key)));
        reload();
      },
    }, label)
  );
  const cat = h('select', { 'aria-label': 'קטגוריה', onchange: () => { st.category = cat.value; reload(); } },
    h('option', { value: '' }, 'כל הקטגוריות'),
    app.session.categories.map((c) => h('option', { value: c, selected: c === st.category }, c)));

  const fab = h('button', { class: 'fab', type: 'button', 'aria-label': 'הוספה', onclick: () => addMenu(project) }, icon('plus', 30));
  main.append(h('div', { class: 'filters' }, pills, cat), drafts, list, more, fab);

  async function showDrafts() {
    const ds = await listDrafts(project.id);
    drafts.replaceChildren(...ds.map((d) => draftCard(d, retryDraft, removeDraft)));
  }
  async function retryDraft(d, btn, progress) {
    btn.disabled = true;
    try {
      await sendDraft(d, (m) => (progress.textContent = m));
      await deleteDraft(d.id);
      toast(d.type === 'issue' ? 'הליקוי נשלח' : 'התיעוד נשלח');
      await showDrafts();
      reload();
    } catch (e) {
      await saveDraft(d); // שומר התקדמות (תמונות שכבר עלו)
      progress.textContent = isRetryable(e) ? 'עדיין אין חיבור. נסו שוב כשתהיה קליטה.' : e.message;
      btn.disabled = false;
    }
  }
  async function removeDraft(d) {
    if (await confirmDialog('למחוק את הטיוטה? התמונות שלה לא יישלחו.', 'מחיקה', true)) {
      await deleteDraft(d.id);
      showDrafts();
    }
  }

  let turn = 0; // סינון שהוחלף באמצע טעינה: מתעלמים מהתשובה הישנה
  function show(r, reset) {
    if (reset) {
      offset = 0;
      list.replaceChildren();
    }
    offset += r.posts.length;
    r.posts.forEach((p) => seed('getPost', { id: p.id }, { post: p, comments: null }));
    list.append(...r.posts.map(postCard));
    if (!list.children.length) {
      list.append(emptyState(st.filter === 'all' && !st.category ? 'עוד אין עדכונים בפרויקט. צלמו ליקוי ראשון עם הכפתור +' : 'אין פוסטים שמתאימים לסינון.'));
    }
    more.replaceChildren(r.hasMore ? h('button', { class: 'btn btn-ghost', type: 'button', onclick: () => loadPage(false) }, 'עוד עדכונים') : '');
  }
  async function loadPage(reset, force = false) {
    const mine = ++turn;
    const call = pageCall(project.id, st, reset ? 0 : offset);
    if (reset && !force) list.replaceChildren(spinner());
    more.replaceChildren();
    try {
      const r = reset && !force ? await quick(...call, (d) => mine === turn && show(d, true)) : await api(...call);
      if (mine === turn) show(r, reset);
    } catch (e) {
      if (e.code === 'AUTH' || mine !== turn) return;
      if (reset) list.replaceChildren(errorState(e, reload));
      else more.replaceChildren(errorState(e, () => loadPage(false)));
    }
  }
  function reload() {
    return loadPage(true);
  }

  showDrafts();
  await reload();
  return pullToRefresh(() => {
    showDrafts();
    loadPage(true, true);
  });
}

function addMenu(project) {
  const base = `#/p/${encodeURIComponent(project.id)}/new`;
  const s = sheet(
    'מה מוסיפים?',
    h(
      'div',
      { class: 'menu-list' },
      h('a', { class: 'menu-item', href: `${base}/issue` }, icon('alert'), 'ליקוי חדש'),
      h('a', { class: 'menu-item', href: `${base}/doc` }, icon('camera'), 'תיעוד')
    )
  );
  s.body.querySelectorAll('a').forEach((a) => a.addEventListener('click', () => s.close()));
}
