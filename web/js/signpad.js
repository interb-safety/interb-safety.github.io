/** לוח חתימה באצבע, משותף להדרכת הבטיחות ולפנקס הכללי. */
import { h } from './dom.js';
import { drawStrokes } from './formpdf.js';

export const RATIO = 0.42; // גובה הלוח ביחס לרוחב
export const MIN_INK = 0.25; // אורך קו מינימלי, ביחס לרוחב: נגיעה מקרית היא לא חתימה

/** אורך כל הקווים ביחס לרוחב הלוח. */
export function inkLength(strokes) {
  return strokes.reduce((sum, s) => sum + s.slice(1).reduce((a, p, i) => a + Math.hypot(p[0] - s[i][0], p[1] - s[i][1]), 0), 0);
}

/** לוח חתימה. הקווים נשמרים ביחס לרוחב, ולכן סיבוב הטלפון לא מוחק את החתימה. */
export function signaturePad(label, hint, onChange) {
  const canvas = h('canvas', { class: 'sign-canvas', role: 'img', 'aria-label': label });
  const ph = h('span', { class: 'sign-hint', 'aria-hidden': 'true' }, hint);
  const el = h('div', { class: 'sign-pad' }, canvas, ph);
  const strokes = [];
  let current = null;
  let pointer = null;

  function draw() {
    const w = el.clientWidth;
    if (!w) return;
    const k = Math.min(window.devicePixelRatio || 1, 3);
    const pw = Math.round(w * k);
    if (canvas.width !== pw) {
      canvas.width = pw;
      canvas.height = Math.round(pw * RATIO);
    }
    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    drawStrokes(ctx, strokes, 0, 0, canvas.width, Math.max(2.5 * k, canvas.width * 0.007));
    ph.hidden = strokes.length > 0;
  }
  const point = (e) => {
    const r = canvas.getBoundingClientRect();
    const clamp = (v, max) => Math.min(Math.max(v, 0), max);
    return [clamp((e.clientX - r.left) / r.width, 1), clamp((e.clientY - r.top) / r.width, RATIO)];
  };
  canvas.addEventListener('pointerdown', (e) => {
    if (pointer !== null) return; // כף יד שנשענת על המסך
    e.preventDefault();
    pointer = e.pointerId;
    canvas.setPointerCapture(pointer);
    current = [point(e)];
    strokes.push(current);
    draw();
  });
  canvas.addEventListener('pointermove', (e) => {
    if (!current || e.pointerId !== pointer) return;
    e.preventDefault();
    current.push(point(e));
    draw();
  });
  const end = (e) => {
    if (e.pointerId !== pointer) return;
    pointer = current = null;
    onChange();
  };
  canvas.addEventListener('pointerup', end);
  canvas.addEventListener('pointercancel', end);
  const watch = new ResizeObserver(draw);
  watch.observe(el);
  return {
    el, strokes,
    clear() { strokes.length = 0; pointer = current = null; draw(); onChange(); },
    stop: () => watch.disconnect(),
  };
}

/** החתימה לשמירה: מורידים נקודות צפופות ומעגלים, כדי שתתפוס מעט מקום. */
export function compactStrokes(strokes) {
  const r = (n) => Math.round(n * 1000) / 1000;
  return strokes.map((s) => {
    const out = [];
    s.forEach((p, i) => {
      const last = out[out.length - 1];
      if (!last || i === s.length - 1 || Math.hypot(p[0] - last[0], p[1] - last[1]) >= 0.006) out.push([r(p[0]), r(p[1])]);
    });
    return out;
  });
}
