/** קוד חדש לכל עובד: שליחה לכולם מהשרת, או מייל אישי מוכן שהמנהל שולח מתוכנת המייל שלו. */
import { api } from '../api.js';
import { h, sheet, busy, confirmDialog } from '../dom.js';
import { newPin } from '../xlsx.js';
import { message, copy } from './userimport.js';

export const mailLink = (email, body) =>
  `mailto:${encodeURIComponent(email).replace('%40', '@')}?subject=${encodeURIComponent('הקוד האישי שלך לאפליקציה "שטח בטוח"')}&body=${encodeURIComponent(body.replace(/\n/g, '\r\n'))}`;

export function sendCodes(users, myId, onDone) {
  const used = new Set();
  const people = users.filter((u) => u.active && u.phone && u.id !== myId);
  const rows = [];
  let sending = false;
  let closed = false;
  const sendAll = h('button', { class: 'btn btn-primary btn-block', type: 'button', 'data-test': 'send-all' });
  const status = h('p', { class: 'hint', role: 'status' });
  const s = sheet('שליחת קודים אישיים', h('div', null,
    h('p', { class: 'import-warn' }, 'קוד חדש מבטל את הקוד הקודם ומנתק את העובד מהמכשירים שלו. לוחצים רק למי שצריך.'),
    people.length ? [sendAll, status] : null,
    people.length ? h('div', { class: 'import-list' }, people.map(personRow)) : h('p', { class: 'hint' }, 'אין משתמשים פעילים אחרים.')));
  s.el.classList.add('sheet-tall');
  s.closed.then(() => (closed = true));
  const picked = () => rows.filter((r) => r.pick.checked && !r.pick.disabled);
  function refresh() {
    const n = picked().length;
    sendAll.textContent = n ? `שליחת קוד במייל ל־${n} מסומנים` : 'אין מסומנים לשליחה';
    sendAll.disabled = sending || !n;
  }
  sendAll.addEventListener('click', async () => {
    const list = picked();
    const bad = list.filter((r) => !r.valid());
    if (bad.length) return bad[0].email.focus();
    if (!(await confirmDialog(`ליצור קוד חדש ל־${list.length} עובדים ולשלוח לכל אחד מייל אישי? הקודים הקודמים שלהם יפסיקו לעבוד.`, 'שליחה'))) return;
    sending = true;
    rows.forEach((r) => r.lock(true));
    refresh();
    let sent = 0;
    for (const [i, r] of list.entries()) {
      if (closed) break; // סגירת המסך עוצרת את השליחה
      status.textContent = `שולח ${i + 1} מתוך ${list.length}. לא לסגור את המסך.`;
      try {
        r.done(await api('sendCode', { id: r.id, email: r.email.value.trim() }));
        sent++;
      } catch (e) {
        r.fail(e.code === 'NETWORK' ? 'לא ברור אם נשלח. כדאי לבדוק מול העובד לפני שליחה נוספת.' : e.message);
        if (e.code === 'AUTH') break;
      }
    }
    sending = false;
    rows.forEach((r) => r.lock(false));
    status.textContent = sent === list.length ? `נשלחו ${sent} מיילים.` : `נשלחו ${sent} מתוך ${list.length}. הסיבה מופיעה ליד כל שם.`;
    refresh();
    onDone();
  });
  refresh();

  function personRow(u) {
    const email = h('input', { type: 'email', inputmode: 'email', dir: 'ltr', maxlength: '120', value: u.email || '', placeholder: 'דוא״ל', 'aria-label': `דוא״ל של ${u.name}` });
    const err = h('small', { class: 'form-error', role: 'alert' });
    const when = (t) => (t ? `קוד נשלח ב־${new Date(t).toLocaleString('he-IL', { day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit' })}` : '');
    const sentAt = h('small', { 'data-test': 'code-sent' }, when(u.codeSentAt));
    const pick = h('input', { type: 'checkbox', 'aria-label': `שליחה אל ${u.name}`, checked: !!u.email && !u.codeSentAt, onchange: () => refresh() });
    const valid = () => {
      const good = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.value.trim());
      err.textContent = good ? '' : 'צריך כתובת דוא״ל.';
      return good;
    };
    const make = h('button', { class: 'btn btn-ghost', type: 'button', 'data-test': 'new-code', 'aria-label': `קוד חדש ל${u.name}` }, 'קוד חדש');
    const row = h('div', { class: 'import-row code-row', 'data-test': 'code-row' },
      h('label', { class: 'code-pick' }, pick), h('span', { class: 'import-who' }, h('span', null, h('strong', null, u.name), h('small', null, u.phone), sentAt, email, err)), make);
    make.addEventListener('click', async () => {
      if (!valid()) return;
      const to = email.value.trim();
      const pin = newPin(used);
      try {
        await busy(make, 'יוצר…', () => api('saveUser', { ...u, email: to, pin }));
      } catch (e) {
        return (err.textContent = e.message);
      }
      onDone();
      const text = message({ name: u.name, phone: u.phone, pin });
      const mail = h('a', { class: 'btn btn-primary', href: mailLink(to, text), 'data-test': 'open-mail', 'aria-label': `פתיחת מייל אל ${u.name}`, onclick: () => { mail.textContent = 'פתיחה שוב'; mail.className = 'btn btn-ghost'; } }, 'פתיחת המייל');
      email.disabled = true;
      pick.checked = false;
      pick.disabled = true; // כבר יש לו קוד חדש על המסך
      refresh();
      make.replaceWith(h('span', { class: 'code-ready' }, h('span', { class: 'import-pin', dir: 'ltr' }, pin), mail,
        h('button', { class: 'btn btn-ghost', type: 'button', 'aria-label': `העתקת הודעה אל ${u.name}`, onclick: () => copy(text, `ההודעה אל ${u.name} הועתקה`) }, 'העתקה')));
      mail.focus();
    });
    rows.push({
      id: u.id, pick, email, valid,
      lock: (on) => { make.disabled = on; pick.disabled = on || !make.isConnected; email.disabled = on || !make.isConnected; },
      done: (saved) => { sentAt.textContent = when(saved.codeSentAt); u.email = saved.email; pick.checked = false; },
      fail: (msg) => { err.textContent = msg; if (msg.startsWith('לא ברור')) pick.checked = false; },
    });
    return row;
  }
}
