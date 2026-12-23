import { api, setToken, isConfigured, saveCachedSession } from '../api.js';
import { h, field } from '../dom.js';

export default function login(root, _params, app) {
  const phone = h('input', { type: 'tel', inputmode: 'tel', autocomplete: 'tel', required: true, placeholder: '050-0000000', dir: 'ltr' });
  const pin = h('input', { type: 'password', inputmode: 'numeric', autocomplete: 'current-password', required: true, maxlength: '6', pattern: '[0-9]*', dir: 'ltr' });
  const err = h('p', { class: 'form-error', role: 'alert' });
  const btn = h('button', { class: 'btn btn-primary btn-block', type: 'submit' }, 'כניסה');

  const form = h(
    'form',
    {
      class: 'login-form',
      novalidate: true,
      async onsubmit(e) {
        e.preventDefault();
        err.textContent = '';
        if (!phone.value.trim() || !pin.value.trim()) {
          err.textContent = 'צריך למלא טלפון וקוד.';
          return;
        }
        btn.disabled = true;
        btn.textContent = 'נכנסים…';
        try {
          const d = await api('login', { phone: phone.value, pin: pin.value });
          setToken(d.token);
          app.session = null;
          const s = await app.loadSession(true);
          saveCachedSession(s);
          location.hash = '#/';
        } catch (e2) {
          err.textContent = e2.message;
          pin.select();
        } finally {
          btn.disabled = false;
          btn.textContent = 'כניסה';
        }
      },
    },
    field('מספר טלפון', phone),
    field('קוד אישי', pin),
    err,
    btn
  );

  root.append(
    h(
      'main',
      { class: 'login' },
      h('div', { class: 'login-brand' }, h('img', { class: 'login-mark', src: 'icons/icon.svg', alt: '', width: 88, height: 88 }), h('h1', null, 'שטח בטוח'), h('p', { class: 'login-co' }, 'Inter B'), h('p', null, 'בטיחות באתרי הבנייה שלנו: ליקויים, עובדים, ציוד ודוחות.')),
      h('div', { class: 'hazard', 'aria-hidden': 'true' }),
      isConfigured()
        ? form
        : h('div', { class: 'notice' }, h('strong', null, 'האפליקציה עוד לא מחוברת לשרת.'), h('p', null, 'צריך להדביק את כתובת ה-Web App בקובץ config.js. ההוראות בקובץ SETUP.md.'))
    )
  );
}
