/** הוספת משתמשים מקובץ Excel: בחירה, תפקיד, יצירת קודים אקראיים, והעתקת הודעה אישית לכל אחד. */
import { api } from '../api.js';
import { h, icon, sheet, toast, busy, spinner } from '../dom.js';
import { readFirstSheet, peopleFromRows, phoneDigits, oldUserFor, newPin } from '../xlsx.js';

const link = () => location.origin + location.pathname;
export const message = (p) => `שלום ${p.name}, נפתח לך משתמש באפליקציית הבטיחות "שטח בטוח" של Inter B.\nכניסה: ${link()}\nטלפון: ${p.phone}\nקוד אישי: ${p.pin}\nהקוד אישי, אין להעביר אותו.`;

export async function copy(t, done) {
  try { await navigator.clipboard.writeText(t); toast(done); } catch { toast('ההעתקה נחסמה בדפדפן', 'error'); }
}

export async function importUsers(file, onDone) {
  const box = h('div', null, spinner());
  const s = sheet('הוספת משתמשים מאקסל', box);
  s.el.classList.add('sheet-tall');
  let people;
  let noMail = [];
  try {
    const [rows, users] = await Promise.all([file.arrayBuffer().then(readFirstSheet), api('listUsers')]);
    const known = new Set(users.map((u) => phoneDigits(u.phone)));
    people = peopleFromRows(rows).map((p) => ({ ...p, problem: p.problem || (known.has(p.phone) ? 'כבר רשום, לא ישתנה' : ''), role: 'member', state: '' }));
    // מי שכבר רשום בלי דוא״ל: משלימים אותו מהקובץ, בלי לגעת בקוד ובהרשאה
    noMail = people.flatMap((p) => {
      const u = p.email && users.find((x) => p.phone && phoneDigits(x.phone) === p.phone && !x.email);
      return u ? [{ ...u, email: p.email }] : [];
    });
    const taken = new Set();
    people.forEach((p) => { // מי שכבר מופיע בלי טלפון מהמערכת הקודמת יופעל, ולא ייווצר פעמיים
      const old = p.problem ? null : oldUserFor(p.name, users);
      if (old && !taken.has(old.id)) { p.id = old.id; taken.add(old.id); }
    });
  } catch (e) {
    return box.replaceChildren(h('p', { class: 'form-error', role: 'alert' }, e.message));
  }
  const ready = people.filter((p) => !p.problem);
  const skipped = people.filter((p) => p.problem);
  const err = h('p', { class: 'form-error', role: 'alert' });
  const go = h('button', { class: 'btn btn-primary btn-block', type: 'button', 'data-test': 'create-users' });
  const setRole = (p, role) => { p.role = role; p.select.value = role; };
  const count = () => {
    const n = ready.filter((p) => p.box.checked).length;
    go.textContent = n === 1 ? 'יצירת משתמש אחד' : `יצירת ${n} משתמשים`;
    go.disabled = !n;
  };

  const addMails = noMail.length ? h('button', { class: 'btn btn-ghost btn-block', type: 'button', 'data-test': 'add-mails', onclick: async () => {
    err.textContent = '';
    try {
      await busy(addMails, 'שומר…', async () => { while (noMail.length) { await api('saveUser', noMail[0]); noMail.shift(); } });
      addMails.remove();
      toast('הדוא״ל נשמר');
      onDone();
    } catch (e) { err.textContent = e.message; }
  } }, `השלמת דוא״ל ל־${noMail.length} רשומים`) : null;

  const rows = ready.map((p) => {
    p.box = h('input', { type: 'checkbox', checked: true, onchange: count });
    p.select = h('select', { 'aria-label': `הרשאה של ${p.name}`, onchange: (e) => { p.role = e.target.value; } }, h('option', { value: 'member' }, 'חבר צוות'), h('option', { value: 'admin' }, 'מנהל'));
    return h('div', { class: 'import-row', 'data-test': 'import-row' },
      h('label', { class: 'import-who' }, p.box, h('span', null, h('strong', null, p.name), h('small', null, [p.job, p.phone, p.id ? 'קיים מהמערכת הקודמת, יופעל' : ''].filter(Boolean).join(' · ')))), p.select);
  });
  const skippedList = skipped.length ? [h('p', { class: 'field-title' }, `לא ייווצרו · ${skipped.length}`),
    h('div', { class: 'import-list' }, skipped.map((p) => h('div', { class: 'import-row' }, h('span', { class: 'import-who' }, h('span', null, h('strong', null, p.name), h('small', null, p.problem))))))] : [];

  box.replaceChildren(...[
    ready.length ? h('p', { class: 'section-note' }, 'חבר צוות ממלא, מדווח וחותם. מנהל גם מוסיף פרויקטים ומשתמשים, ומאשר יומנים.') : h('p', { class: 'section-note' }, 'אין בקובץ אנשים חדשים להוספה.'),
    ready.length ? h('div', { class: 'row-actions' },
      h('button', { class: 'btn btn-ghost', type: 'button', onclick: () => ready.forEach((p) => setRole(p, 'member')) }, 'כולם חברי צוות'),
      h('button', { class: 'btn btn-ghost', type: 'button', 'data-test': 'all-admin', onclick: () => ready.forEach((p) => setRole(p, 'admin')) }, 'כולם מנהלים')) : null,
    ready.length ? h('div', { class: 'import-list' }, rows) : null, ...skippedList, addMails, err, ready.length ? go : null].filter(Boolean));
  count();

  go.addEventListener('click', async () => {
    err.textContent = '';
    const chosen = ready.filter((p) => p.box.checked && p.state !== 'saved');
    const used = new Set(ready.map((p) => p.pin).filter(Boolean));
    ready.forEach((p) => { p.box.disabled = p.select.disabled = true; });
    await busy(go, 'יוצר…', async () => {
      for (const [i, p] of chosen.entries()) {
        go.textContent = `יוצר ${i + 1} מתוך ${chosen.length}…`;
        p.pin = p.pin || newPin(used); // בניסיון חוזר נשאר אותו קוד
        try {
          // ניסיון קודם שנקטע אולי נשמר בשרת: מאתרים את המשתמש וקובעים לו את אותו קוד
          const old = !p.id && p.state === 'failed' ? (await api('listUsers')).find((u) => phoneDigits(u.phone) === p.phone) : null;
          await api('saveUser', { id: p.id || (old ? old.id : ''), name: p.name, phone: p.phone, role: p.role, active: true, pin: p.pin, email: p.email });
          p.state = 'saved';
        } catch (e) {
          p.state = 'failed';
          p.error = e.message;
          if (e.code === 'AUTH') break;
        }
      }
    });
    const saved = ready.filter((p) => p.state === 'saved');
    const failed = ready.filter((p) => p.box.checked && p.state !== 'saved');
    if (saved.length) onDone();
    if (failed.length) err.textContent = `לא נוצרו: ${failed.map((p) => `${p.name}${p.error ? ` (${p.error})` : ''}`).join(', ')}.`;
    go.textContent = 'ניסיון נוסף';
    go.disabled = false;
    if (!saved.length) return;
    box.replaceChildren(...[
      h('p', { class: 'import-warn' }, 'הקודים מוצגים רק עכשיו. העתיקו אותם לפני שסוגרים; אחרי הסגירה אפשר רק לקבוע קוד חדש.'),
      h('button', { class: 'btn btn-ghost btn-block', type: 'button', 'data-test': 'copy-all', onclick: () => copy(saved.map((p) => `${p.name}\t${p.phone}\t${p.pin}`).join('\n'), 'הרשימה הועתקה') }, icon('file', 20), 'העתקת כל הרשימה'),
      h('div', { class: 'import-list' }, saved.map((p) => h('div', { class: 'import-row', 'data-test': 'pin-row' },
        h('span', { class: 'import-who' }, h('span', null, h('strong', null, p.name), h('small', null, p.phone))),
        h('span', { class: 'import-pin', dir: 'ltr' }, p.pin),
        h('button', { class: 'btn btn-ghost', type: 'button', 'aria-label': `העתקת הודעה אל ${p.name}`, onclick: () => copy(message(p), `ההודעה אל ${p.name} הועתקה`) }, 'העתקת הודעה')))),
      ...skippedList, err, failed.length ? go : null].filter(Boolean));
  });
}
