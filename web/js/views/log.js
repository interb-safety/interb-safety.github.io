/** יומן עבודה אחד: כל הסעיפים, הליקויים מאותו יום, חתימה, אישור וקובץ. */
import { api, fileUrl } from '../api.js';
import { quick } from '../live.js';
import { h, icon, topbar, toast, sheet, field, busy, confirmDialog, fmtDateTime } from '../dom.js';
import { compressImage, blobToBase64 } from '../image.js';
import { statusPill } from './feed.js';
import { getProject } from './project.js';
import { logStatusPill, logDay, openLogEditor, OFFICIAL_LABELS, workersText } from './logedit.js';

const MAX_BYTES = 15 * 1024 * 1024;
const fmtNum = (n) => (n === null || n === undefined || n === '' ? '' : Number(n).toLocaleString('he-IL'));

function card(title, ic, body, aside) {
  return h('section', { class: 'log-card' },
    h('h2', { class: 'log-card-title' }, h('span', { class: 'ic-badge', 'aria-hidden': 'true' }, icon(ic, 17)), h('span', null, title), aside ? h('span', { class: 'log-card-aside' }, aside) : null),
    body);
}

function kv(rows) {
  const items = rows.filter(([, v]) => v !== '' && v !== null && v !== undefined);
  return items.length ? h('dl', { class: 'details log-details' }, items.map(([k, v]) => [h('dt', null, k), h('dd', null, v)])) : null;
}

function lines(items, render) {
  return h('ul', { class: 'log-lines' }, items.map((x) => h('li', null, render(x))));
}

function sections(log) {
  const out = [];
  out.push(card('מידע כללי', 'calendar', kv([
    ['מספר סידורי', log.serial ? `#${log.serial}` : ''],
    ['שעות עבודה באתר', log.workStart && log.workEnd ? `${log.workStart} עד ${log.workEnd}` : log.workStart || log.workEnd],
    ['מזג אוויר', log.weather || 'לא צוין'],
    ['פירוט מזג אוויר', log.weatherNote],
  ])));

  const officials = Object.entries(OFFICIAL_LABELS).map(([role, label]) => [label, (log.officials[role] || []).join(', ')]);
  out.push(card('בעלי תפקידים', 'user', kv(officials) || h('p', { class: 'log-empty' }, 'לא צוינו בעלי תפקידים.')));

  out.push(card('קבלנים ועובדים', 'users',
    log.contractors.length
      ? lines(log.contractors, (c) => [
        h('div', { class: 'log-line-head' }, h('strong', null, c.company || 'קבלן'), c.workers !== null && c.workers !== undefined ? h('span', { class: 'log-count' }, workersText(c.workers)) : null),
        [c.trade, c.location].filter(Boolean).length ? h('p', { class: 'log-line-sub' }, [c.trade, c.location].filter(Boolean).join(' · ')) : null,
        c.description ? h('p', { class: 'log-line-text' }, c.description) : null,
      ])
      : h('p', { class: 'log-empty' }, 'לא נרשמו קבלנים.'),
    log.totalWorkers ? workersText(log.totalWorkers) : null));

  if (log.tools.length) {
    out.push(card('כלים הנדסיים', 'wrench', lines(log.tools, (t) => [
      h('div', { class: 'log-line-head' }, h('strong', null, t.name || 'כלי'), t.amount ? h('span', { class: 'log-count' }, `×${fmtNum(t.amount)}`) : null),
      t.company ? h('p', { class: 'log-line-sub' }, t.company) : null,
      t.description ? h('p', { class: 'log-line-text' }, t.description) : null,
    ])));
  }
  if (log.pourings.length) {
    out.push(card('יציקות', 'helmet', lines(log.pourings, (p) => [
      h('div', { class: 'log-line-head' }, h('strong', null, [p.element, p.location].filter(Boolean).join(' · ') || 'יציקה'),
        p.quantity ? h('span', { class: 'log-count' }, `${fmtNum(p.quantity)} מ"ק`) : null),
      h('p', { class: 'log-line-sub' }, [p.concrete, p.pump, p.labTest,
        p.constructorArrived === true ? 'הקונסטרוקטור הגיע' : p.constructorArrived === false ? 'הקונסטרוקטור לא הגיע' : ''].filter(Boolean).join(' · ')),
      p.description ? h('p', { class: 'log-line-text' }, p.description) : null,
    ])));
  }
  if (log.notes.length) {
    out.push(card('הערות', 'message', lines(log.notes, (n) => [
      n.type ? h('p', { class: 'log-line-sub' }, n.type) : null,
      h('p', { class: 'log-line-text' }, n.text),
    ])));
  }
  return out;
}

export default async function logView(root, [logId], app) {
  const { log, newerId, olderId, posts } = await quick('getLog', { id: logId }, () => {
    if (root.isConnected && !document.querySelector('.backdrop')) reload();
  });
  const project = await getProject(app, log.projectId);
  const user = app.session.user;
  const isAdmin = user.role === 'admin';
  const back = `#/p/${encodeURIComponent(log.projectId)}/logs`;
  const nav = (id, ic, label) => (id
    ? h('a', { class: 'icon-btn', href: `#/log/${encodeURIComponent(id)}`, 'aria-label': label }, icon(ic))
    : h('span', { class: 'icon-btn is-disabled', 'aria-hidden': 'true' }, icon(ic)));

  const reload = () => app.navigate(`#/log/${encodeURIComponent(log.id)}`);
  async function run(btn, label, action, okMsg, confirmText) {
    if (confirmText && !(await confirmDialog(confirmText, label))) return;
    try {
      await busy(btn, '…', () => api(action, { id: log.id }));
      toast(okMsg);
      reload();
    } catch (e) {
      toast(e.message, 'error');
    }
  }

  // ---- פעולות לפי מצב היומן והרשאה ----
  const actions = [];
  const btn = (cls, ic, label, onclick) => h('button', { class: `btn ${cls}`, type: 'button', onclick: (e) => onclick(e.currentTarget) }, icon(ic, 20), label);
  if (log.status === 'draft') {
    actions.push(btn('btn-ghost', 'edit', 'עריכה', () => openLogEditor({ project, log, onSaved: reload })));
    actions.push(btn('btn-primary', 'check', 'חתימה', (b) => run(b, 'חתימה', 'signLog', 'היומן נחתם',
      'אחרי החתימה אי אפשר לערוך את היומן. לחתום על היומן?')));
  } else if (isAdmin) {
    if (log.status === 'signed') actions.push(btn('btn-primary', 'check', 'אישור', (b) => run(b, 'אישור', 'approveLog', 'היומן אושר')));
    actions.push(btn('btn-ghost', 'undo', 'החזרה לטיוטה', (b) => run(b, 'החזרה לטיוטה', 'reopenLog', 'היומן חזר לטיוטה',
      'היומן יחזור לטיוטה והחתימות יימחקו. להמשיך?')));
  }
  const fileAction = log.fileId
    ? h('a', { class: 'btn btn-ghost', href: fileUrl(log.fileId), target: '_blank', rel: 'noopener' }, icon('file', 20), 'הקובץ המצורף')
    : btn('btn-ghost', 'upload', 'צירוף קובץ', () => attach());
  const canDelete = isAdmin || (log.status === 'draft' && log.authorId === user.id);

  const signLine = [
    log.signedByName ? `נחתם על ידי ${log.signedByName}${log.signedAt ? `, ${fmtDateTime(log.signedAt)}` : ''}` : '',
    log.approvedByName ? `אושר על ידי ${log.approvedByName}${log.approvedAt ? `, ${fmtDateTime(log.approvedAt)}` : ''}` : '',
  ].filter(Boolean);

  root.append(
    topbar({ title: logDay(log.date), sub: `יומן עבודה · ${project.name}`, back, actions: [nav(olderId, 'back', 'יומן קודם'), nav(newerId, 'forward', 'יומן הבא')] }),
    h('main', { class: 'page page-narrow log-page' },
      h('div', { class: 'log-status' },
        logStatusPill(log.status),
        h('div', { class: 'log-status-text' },
          signLine.length ? signLine.map((t) => h('p', null, t)) : h('p', null, log.authorName ? `נפתח על ידי ${log.authorName}` : 'טיוטה'))),
      actions.length ? h('div', { class: 'actions-bar log-actions' }, actions) : null,
      sections(log),
      card('בטיחות באותו יום', 'alert',
        posts.length
          ? h('div', { class: 'log-posts' }, posts.map((p) => h('a', { class: 'record', href: `#/post/${encodeURIComponent(p.id)}` },
            h('span', { class: 'r-main' }, h('strong', null, p.description || p.category || 'פוסט'),
              h('span', { class: 'r-sub' }, [p.category, p.location, p.authorName].filter(Boolean).join(' · '))),
            statusPill(p))))
          : h('p', { class: 'log-empty' }, 'לא נפתחו ליקויים או תיעודים ביום הזה.'),
        posts.length ? String(posts.length) : null),
      h('div', { class: 'actions-bar log-actions' }, fileAction,
        log.fileId ? btn('btn-ghost', 'upload', 'החלפת קובץ', () => attach()) : null,
        canDelete ? btn('btn-ghost btn-danger-text', 'trash', 'מחיקת היומן', async () => {
          if (!(await confirmDialog(`למחוק את היומן של ${logDay(log.date)}? אי אפשר לשחזר אותו.`, 'מחיקה', true))) return;
          try {
            await api('deleteLog', { id: log.id });
            toast('היומן נמחק');
            app.navigate(back);
          } catch (e) {
            toast(e.message, 'error');
          }
        }) : null))
  );

  function attach() {
    const file = h('input', { type: 'file', accept: 'application/pdf,image/*', required: true });
    const err = h('p', { class: 'form-error', role: 'alert' });
    const send = h('button', { class: 'btn btn-primary btn-block', type: 'submit' }, icon('upload', 20), 'העלאה');
    const s = sheet('צירוף קובץ ליומן', h('form', {
      novalidate: true,
      async onsubmit(e) {
        e.preventDefault();
        err.textContent = '';
        const f = file.files && file.files[0];
        if (!f) return (err.textContent = 'בחרו קובץ PDF או תמונה.');
        const isPdf = f.type === 'application/pdf';
        if (!isPdf && !f.type.startsWith('image/')) return (err.textContent = 'אפשר להעלות PDF או תמונה.');
        if (f.size > MAX_BYTES) return (err.textContent = 'הקובץ גדול מ-15MB.');
        try {
          await busy(send, 'מעלה…', async () => {
            const blob = isPdf ? f : await compressImage(f, 2400, 0.8);
            await api('attachLogFile', { id: log.id, base64: await blobToBase64(blob), mime: isPdf ? 'application/pdf' : 'image/jpeg' });
          });
          s.close();
          toast('הקובץ צורף');
          reload();
        } catch (e2) {
          err.textContent = e2.message;
        }
      },
    }, field('הקובץ', file, 'למשל היומן החתום כ-PDF או צילום שלו'), err, send));
  }
}
