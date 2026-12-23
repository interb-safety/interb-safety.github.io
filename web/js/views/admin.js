import { api } from '../api.js';
import { h, icon, topbar, field, sheet, toast, spinner, errorState, emptyState, busy } from '../dom.js';
import { importUsers } from './userimport.js';
import { sendCodes } from './sendcodes.js';
import { compressImage, blobToBase64 } from '../image.js';

export default async function admin(root, [tab = 'projects'], app) {
  const list = h('div', { class: 'admin-list' });
  const seg = h(
    'div',
    { class: 'segmented', role: 'group', 'aria-label': 'מה מנהלים' },
    [['projects', 'פרויקטים'], ['users', 'משתמשים']].map(([key, label]) =>
      h('button', { type: 'button', 'aria-pressed': String(tab === key), onclick: () => (location.hash = '#/admin/' + key) }, label)
    )
  );
  const fab = h('button', { class: 'fab', type: 'button', 'aria-label': 'הוספה', style: 'bottom: calc(22px + var(--safe-b))', onclick: () => (tab === 'users' ? editUser(null) : editProject(null)) }, icon('plus', 30));
  root.append(topbar({ title: 'ניהול', sub: app.session.settings.app_name, back: '#/' }), h('main', { class: 'page page-narrow' }, seg, list), fab);

  const row = (title, sub, badges, onclick) =>
    h('button', { class: 'record', type: 'button', 'data-test': 'admin-row', onclick },
      h('span', { class: 'r-main' }, h('strong', null, title, badges), sub ? h('span', { class: 'r-sub' }, sub) : null));

  async function load() {
    list.replaceChildren(spinner());
    try {
      if (tab === 'users') {
        const users = await api('listUsers');
        const file = h('input', { type: 'file', accept: '.xlsx', 'aria-label': 'הוספת משתמשים מאקסל', onchange: () => {
          const f = file.files[0];
          file.value = '';
          if (f) importUsers(f, () => { app.loadSession(true).catch(() => {}); load(); });
        } });
        list.replaceChildren(
          h('label', { class: 'btn btn-ghost btn-block doc-pick' }, icon('upload', 20), 'הוספת משתמשים מאקסל', file),
          h('button', { class: 'btn btn-ghost btn-block doc-pick', type: 'button', 'data-test': 'send-codes', onclick: () => sendCodes(users, app.session.user.id, load) }, icon('message', 20), 'שליחת קודים אישיים במייל'),
          ...users.map((u) =>
            row(u.name, [u.phone, u.email].filter(Boolean).join(' · '), [h('span', { class: 'badge' }, u.role === 'admin' ? 'מנהל' : 'חבר צוות'), u.active ? null : h('span', { class: 'badge off' }, 'מושבת')], () => editUser(u))
          )
        );
      } else {
        const projects = await api('listProjects', { includeArchived: true });
        if (!projects.length) return list.replaceChildren(emptyState('עוד אין פרויקטים. הוסיפו את הראשון עם הכפתור +'));
        list.replaceChildren(...projects.map((p) => row(p.name, p.address, p.active ? null : h('span', { class: 'badge off' }, 'בארכיון'), () => editProject(p))));
      }
    } catch (e) {
      if (e.code !== 'AUTH') list.replaceChildren(errorState(e, load));
    }
  }

  function editProject(p) {
    const name = h('input', { type: 'text', maxlength: '120', value: p ? p.name : '', required: true });
    const address = h('input', { type: 'text', maxlength: '200', value: p ? p.address : '' });
    const active = h('input', { type: 'checkbox', checked: p ? p.active : true });
    const cover = h('input', { type: 'file', accept: 'image/*' });
    const err = h('p', { class: 'form-error', role: 'alert' });
    const save = h('button', { class: 'btn btn-primary btn-block', type: 'submit' }, 'שמירה');
    const s = sheet(
      p ? 'עריכת פרויקט' : 'פרויקט חדש',
      h('form', {
        novalidate: true,
        async onsubmit(e) {
          e.preventDefault();
          err.textContent = '';
          if (!name.value.trim()) return (err.textContent = 'חסר שם פרויקט.');
          try {
            await busy(save, 'שומר…', async () => {
              const payload = { id: p ? p.id : '', name: name.value.trim(), address: address.value.trim(), active: active.checked };
              const f = cover.files && cover.files[0];
              if (f) {
                payload.coverBase64 = await blobToBase64(await compressImage(f, 1600, 0.75));
                payload.coverMime = 'image/jpeg';
              }
              const saved = await api('saveProject', payload);
              if (app.projects) app.projects.delete(saved.id);
            });
            s.close();
            toast('הפרויקט נשמר');
            load();
          } catch (e2) {
            err.textContent = e2.message;
          }
        },
      },
      field('שם הפרויקט', name),
      field('כתובת', address),
      field('תמונת שער (לא חובה)', cover),
      h('label', { class: 'check' }, active, 'פרויקט פעיל (מופיע במסך הסיכום)'),
      err,
      save)
    );
  }

  function editUser(u) {
    const name = h('input', { type: 'text', maxlength: '80', value: u ? u.name : '', required: true });
    const phone = h('input', { type: 'tel', inputmode: 'tel', dir: 'ltr', value: u ? u.phone : '', required: true });
    const email = h('input', { type: 'email', inputmode: 'email', dir: 'ltr', maxlength: '120', value: u ? u.email || '' : '' });
    const role = h('select', null, h('option', { value: 'member', selected: !u || u.role === 'member' }, 'חבר צוות'), h('option', { value: 'admin', selected: u && u.role === 'admin' }, 'מנהל'));
    const active = h('input', { type: 'checkbox', checked: u ? u.active : true });
    const pin = h('input', { type: 'password', inputmode: 'numeric', maxlength: '6', autocomplete: 'new-password', dir: 'ltr' });
    const err = h('p', { class: 'form-error', role: 'alert' });
    const save = h('button', { class: 'btn btn-primary btn-block', type: 'submit' }, 'שמירה');
    const s = sheet(
      u ? 'עריכת משתמש' : 'משתמש חדש',
      h('form', {
        novalidate: true,
        async onsubmit(e) {
          e.preventDefault();
          err.textContent = '';
          if (!name.value.trim() || !phone.value.trim()) return (err.textContent = 'צריך שם וטלפון.');
          if (!u && !/^\d{4,6}$/.test(pin.value)) return (err.textContent = 'קוד אישי: 4–6 ספרות.');
          if (pin.value && !/^\d{4,6}$/.test(pin.value)) return (err.textContent = 'קוד אישי: 4–6 ספרות.');
          try {
            await busy(save, 'שומר…', () =>
              api('saveUser', { id: u ? u.id : '', name: name.value.trim(), phone: phone.value, role: role.value, active: active.checked, pin: pin.value, email: email.value.trim() })
            );
            s.close();
            toast('המשתמש נשמר');
            app.loadSession(true).catch(() => {});
            load();
          } catch (e2) {
            err.textContent = e2.message;
          }
        },
      },
      field('שם', name),
      field('מספר טלפון', phone),
      field('דוא״ל (לא חובה)', email, 'מנהל עם דוא״ל מקבל התראות במייל'),
      field('תפקיד', role, 'מנהל יכול להוסיף פרויקטים ומשתמשים'),
      field(u ? 'קוד חדש (לא חובה)' : 'קוד אישי', pin, '4–6 ספרות. מוסרים אותו לעובד באופן אישי.'),
      h('label', { class: 'check' }, active, 'משתמש פעיל'),
      err,
      save)
    );
  }

  await load();
}
