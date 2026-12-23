import { icon } from './icons.js';
import { photoUrl, photoFallbackUrl } from './api.js';

const PROPS = new Set(['value', 'checked', 'disabled', 'selected', 'hidden', 'multiple', 'required']);

/** יוצר אלמנט. טקסט נכנס תמיד כ-textNode (בלי HTML), כך שתוכן משתמשים לא יכול להזריק קוד. */
export function h(tag, props, ...kids) {
  const el = document.createElement(tag);
  if (props) {
    for (const [k, v] of Object.entries(props)) {
      if (v === null || v === undefined || v === false) continue;
      if (k === 'class') el.className = v;
      else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
      else if (PROPS.has(k)) el[k] = v;
      else el.setAttribute(k, v === true ? '' : String(v));
    }
  }
  append(el, kids);
  return el;
}

export function append(el, kids) {
  for (const k of kids.flat(Infinity)) {
    if (k === null || k === undefined || k === false || k === '') continue;
    el.append(k instanceof Node ? k : document.createTextNode(String(k)));
  }
  return el;
}

export { icon };

// ---------- תאריכים ----------

export function todayYmd() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem' }).format(new Date());
}
export function addDaysYmd(ymd, n) {
  const d = new Date(ymd + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
export function daysFrom(ymd, today = todayYmd()) {
  return Math.round((Date.parse(ymd + 'T00:00:00Z') - Date.parse(today + 'T00:00:00Z')) / 86400000);
}
export function fmtDate(ymd) {
  if (!ymd) return '';
  const [y, m, d] = ymd.split('-');
  return `${d}.${m}.${y}`;
}
export function fmtShort(ymd) {
  if (!ymd) return '';
  const [, m, d] = ymd.split('-');
  return `${d}.${m}`;
}
export function fmtDateTime(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (isNaN(d)) return '';
  return new Intl.DateTimeFormat('he-IL', {
    timeZone: 'Asia/Jerusalem', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit',
  }).format(d);
}
export function relDay(ymd) {
  const n = daysFrom(ymd);
  if (n === 0) return 'היום';
  if (n === 1) return 'מחר';
  if (n === -1) return 'אתמול';
  return n > 0 ? `בעוד ${n} ימים` : `לפני ${-n} ימים`;
}

// ---------- רכיבים קטנים ----------

// גוונים בהשראת צבעי המערכת של iOS, כהים מספיק לאותיות לבנות
const AVATAR_COLORS = ['#0066CC', '#5856D6', '#A0459E', '#B4531F', '#1E7F5C', '#636366'];
export function avatar(name = '') {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  const initials = parts.slice(0, 2).map((p) => p[0]).join('') || '?';
  let hash = 0;
  for (const ch of name) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
  return h('span', { class: 'avatar', style: 'background:' + AVATAR_COLORS[hash % AVATAR_COLORS.length], 'aria-hidden': 'true' }, initials);
}

const COLOR_LABEL = { red: 'אדום', yellow: 'צהוב', green: 'ירוק' };
export function countChips(c, labels = {}) {
  return h(
    'span',
    { class: 'chips' },
    ['red', 'yellow', 'green'].map((k) =>
      h('span', { class: `chip chip-${k}${c[k] ? '' : ' is-zero'}`, title: labels[k] || COLOR_LABEL[k], 'aria-label': `${labels[k] || COLOR_LABEL[k]}: ${c[k]}` },
        h('span', { class: 'dot' }), String(c[k]))
    )
  );
}

export function photo(id, { w = 1200, alt = 'תמונה', cls = '' } = {}) {
  const img = h('img', { src: photoUrl(id, w), alt, loading: 'lazy', decoding: 'async', class: cls });
  let triedFallback = false;
  img.addEventListener('error', () => {
    const fb = photoFallbackUrl(id, w);
    if (!triedFallback && fb) {
      triedFallback = true;
      img.src = fb;
    } else {
      img.classList.add('is-broken');
    }
  });
  return img;
}

export function spinner(label = 'טוען…') {
  return h('div', { class: 'loading', role: 'status' }, h('span', { class: 'spin' }), label);
}

export function emptyState(text, action) {
  return h('div', { class: 'empty' }, h('p', null, text), action || null);
}

export function errorState(err, retry) {
  return h(
    'div',
    { class: 'empty is-error' },
    icon(err && err.code === 'NETWORK' ? 'wifiOff' : 'alert', 28),
    h('p', null, (err && err.message) || 'משהו השתבש.'),
    retry ? h('button', { class: 'btn btn-ghost', onclick: retry }, 'נסו שוב') : null
  );
}

// ---------- הודעות, חלונות ----------

let toastTimer;
export function toast(msg, kind = '') {
  let el = document.getElementById('toast');
  if (!el) {
    el = h('div', { id: 'toast', role: 'status' });
    document.body.append(el);
  }
  el.className = 'toast is-on ' + kind;
  el.textContent = msg;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (el.className = 'toast'), 3600);
}

/** חלון תחתון. מחזיר { el, close, closed } */
export function sheet(title, ...content) {
  const prev = document.activeElement;
  const body = h('div', { class: 'sheet-body' }, content);
  const closeBtn = h('button', { class: 'icon-btn', 'aria-label': 'סגירת החלון', type: 'button' }, icon('x'));
  const panel = h('div', { class: 'sheet', role: 'dialog', 'aria-modal': 'true', 'aria-label': title },
    h('div', { class: 'sheet-head' }, h('h2', null, title), closeBtn), body);
  const backdrop = h('div', { class: 'backdrop' }, panel);
  let resolveClosed;
  const closed = new Promise((r) => (resolveClosed = r));
  function close(value) {
    backdrop.classList.remove('is-open');
    document.removeEventListener('keydown', onKey);
    setTimeout(() => backdrop.remove(), 200);
    if (prev && prev.focus) prev.focus();
    resolveClosed(value);
  }
  function onKey(e) {
    // כשחלון פתוח מעל חלון, Escape סוגר רק את העליון
    if (e.key === 'Escape' && backdrop === [...document.querySelectorAll('.backdrop')].pop()) close();
  }
  closeBtn.addEventListener('click', () => close());
  backdrop.addEventListener('click', (e) => e.target === backdrop && close());
  document.addEventListener('keydown', onKey);
  document.body.append(backdrop);
  requestAnimationFrame(() => {
    backdrop.classList.add('is-open');
    const first = body.querySelector('input, select, textarea, button');
    if (first && !matchMedia('(pointer: coarse)').matches) first.focus();
  });
  return { el: panel, body, close, closed };
}

export function confirmDialog(text, okLabel = 'אישור', danger = false) {
  const ok = h('button', { class: 'btn ' + (danger ? 'btn-danger' : 'btn-primary'), type: 'button' }, okLabel);
  const cancel = h('button', { class: 'btn btn-ghost', type: 'button' }, 'ביטול');
  const s = sheet('לאשר?', h('p', { class: 'lead' }, text), h('div', { class: 'row-actions' }, ok, cancel));
  ok.addEventListener('click', () => s.close(true));
  cancel.addEventListener('click', () => s.close(false));
  return s.closed.then((v) => v === true);
}

// ---------- טופס ----------

let fieldSeq = 0;
export function field(label, control, hint) {
  const id = control.id || 'f' + ++fieldSeq;
  control.id = id;
  return h('div', { class: 'field' }, h('label', { for: id }, label), control, hint ? h('p', { class: 'hint' }, hint) : null);
}

/** כפתור שמראה "שולח…" ומונע לחיצה כפולה בזמן פעולה. */
export async function busy(btn, label, fn) {
  const old = btn.textContent;
  btn.disabled = true;
  btn.textContent = label;
  try {
    return await fn();
  } finally {
    btn.disabled = false;
    btn.textContent = old;
  }
}

// ---------- משיכה לרענון ----------

export function pullToRefresh(fn) {
  let startY = null;
  let pulling = false;
  const ind = h('div', { class: 'ptr', 'aria-hidden': 'true' }, icon('refresh', 20));
  document.body.append(ind);
  const onStart = (e) => {
    startY = window.scrollY <= 0 && e.touches.length === 1 ? e.touches[0].clientY : null;
  };
  const onMove = (e) => {
    if (startY === null) return;
    const dy = e.touches[0].clientY - startY;
    pulling = dy > 70;
    ind.style.transform = `translate(-50%, ${Math.min(dy, 90) - 50}px) rotate(${dy * 3}deg)`;
    ind.classList.toggle('is-ready', pulling);
  };
  const onEnd = () => {
    if (pulling) fn();
    startY = null;
    pulling = false;
    ind.style.transform = '';
    ind.classList.remove('is-ready');
  };
  window.addEventListener('touchstart', onStart, { passive: true });
  window.addEventListener('touchmove', onMove, { passive: true });
  window.addEventListener('touchend', onEnd);
  return () => {
    window.removeEventListener('touchstart', onStart);
    window.removeEventListener('touchmove', onMove);
    window.removeEventListener('touchend', onEnd);
    ind.remove();
  };
}

// ---------- מבנה מסך ----------

export function topbar({ title, back, actions = [], sub }) {
  return h(
    'header',
    { class: 'topbar' },
    h(
      'div',
      { class: 'topbar-row' },
      back ? h('a', { class: 'icon-btn', href: back, 'aria-label': 'חזרה' }, icon('back')) : null,
      h('div', { class: 'topbar-title' }, h('h1', null, title), sub ? h('p', null, sub) : null),
      h('div', { class: 'topbar-actions' }, actions)
    ),
    h('div', { class: 'hazard', 'aria-hidden': 'true' })
  );
}
