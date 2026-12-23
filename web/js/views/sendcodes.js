/** קוד חדש לכל עובד, ומייל אישי מוכן שהמנהל שולח בעצמו מתוכנת המייל שלו. */
import { api } from '../api.js';
import { h, sheet, busy } from '../dom.js';
import { newPin } from '../xlsx.js';
import { message, copy } from './userimport.js';

export const mailLink = (email, body) =>
  `mailto:${encodeURIComponent(email).replace('%40', '@')}?subject=${encodeURIComponent('הקוד האישי שלך לאפליקציה "שטח בטוח"')}&body=${encodeURIComponent(body.replace(/\n/g, '\r\n'))}`;

export function sendCodes(users, myId, onDone) {
  const used = new Set();
  const people = users.filter((u) => u.active && u.phone && u.id !== myId);
  const s = sheet('שליחת קודים אישיים', h('div', null,
    h('p', { class: 'import-warn' }, 'קוד חדש מבטל את הקוד הקודם ומנתק את העובד מהמכשירים שלו. לוחצים רק למי שצריך. הקוד מוצג עד שסוגרים את המסך.'),
    people.length ? h('div', { class: 'import-list' }, people.map(personRow)) : h('p', { class: 'hint' }, 'אין משתמשים פעילים אחרים.')));
  s.el.classList.add('sheet-tall');

  function personRow(u) {
    const email = h('input', { type: 'email', inputmode: 'email', dir: 'ltr', maxlength: '120', value: u.email || '', placeholder: 'דוא״ל', 'aria-label': `דוא״ל של ${u.name}` });
    const err = h('small', { class: 'form-error', role: 'alert' });
    const make = h('button', { class: 'btn btn-ghost', type: 'button', 'data-test': 'new-code', 'aria-label': `קוד חדש ל${u.name}` }, 'קוד חדש');
    const row = h('div', { class: 'import-row code-row', 'data-test': 'code-row' },
      h('span', { class: 'import-who' }, h('span', null, h('strong', null, u.name), h('small', null, u.phone), email, err)), make);
    make.addEventListener('click', async () => {
      err.textContent = '';
      const to = email.value.trim();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) return (err.textContent = 'צריך כתובת דוא״ל.');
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
      make.replaceWith(h('span', { class: 'code-ready' }, h('span', { class: 'import-pin', dir: 'ltr' }, pin), mail,
        h('button', { class: 'btn btn-ghost', type: 'button', 'aria-label': `העתקת הודעה אל ${u.name}`, onclick: () => copy(text, `ההודעה אל ${u.name} הועתקה`) }, 'העתקה')));
      mail.focus();
    });
    return row;
  }
}
