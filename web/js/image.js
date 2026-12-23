import { h, icon } from './dom.js';

const MARKUP_COLOR = '#ff7a00';

export function loadImage(blob) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => resolve({ img, url });
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('לא הצלחנו לפתוח את התמונה. נסו תמונה אחרת.'));
    };
    img.src = url;
  });
}

function toBlob(canvas, quality) {
  return new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('שמירת התמונה נכשלה'))), 'image/jpeg', quality)
  );
}

/** מקטין לצלע ארוכה של max פיקסלים ושומר כ-JPEG (200–400KB בדרך כלל). */
export async function compressImage(file, max = 1600, quality = 0.72) {
  const { img, url } = await loadImage(file);
  try {
    const scale = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
    canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
    return await toBlob(canvas, quality);
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function blobToBase64(blob) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).replace(/^data:[^,]*,/, ''));
    r.onerror = () => reject(r.error);
    r.readAsDataURL(blob);
  });
}

export function base64ToBlob(b64, mime) {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Blob([bytes], { type: mime });
}

/** מסך סימון: מציירים באצבע בכתום על התמונה. מחזיר Blob חדש, או null אם בוטל. */
export async function markupEditor(blob) {
  const { img, url } = await loadImage(blob);
  const canvas = document.createElement('canvas');
  canvas.width = img.naturalWidth;
  canvas.height = img.naturalHeight;
  canvas.setAttribute('aria-label', 'התמונה לסימון');
  const ctx = canvas.getContext('2d');
  const lineWidth = Math.max(6, Math.round(Math.max(canvas.width, canvas.height) * 0.009));
  const strokes = [];
  let current = null;

  function redraw() {
    ctx.drawImage(img, 0, 0);
    ctx.strokeStyle = MARKUP_COLOR;
    ctx.lineWidth = lineWidth;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (const s of strokes) {
      ctx.beginPath();
      s.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
      if (s.length === 1) ctx.lineTo(s[0][0] + 0.1, s[0][1]);
      ctx.stroke();
    }
  }
  function point(e) {
    const r = canvas.getBoundingClientRect();
    return [((e.clientX - r.left) * canvas.width) / r.width, ((e.clientY - r.top) * canvas.height) / r.height];
  }
  canvas.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    canvas.setPointerCapture(e.pointerId);
    current = [point(e)];
    strokes.push(current);
    redraw();
  });
  canvas.addEventListener('pointermove', (e) => {
    if (!current) return;
    e.preventDefault();
    current.push(point(e));
    redraw();
  });
  const end = () => (current = null);
  canvas.addEventListener('pointerup', end);
  canvas.addEventListener('pointercancel', end);

  const stage = h('div', { class: 'markup-stage' }, canvas);
  function fit() {
    const w = stage.clientWidth - 12;
    const hgt = stage.clientHeight - 12;
    const k = Math.min(w / canvas.width, hgt / canvas.height);
    canvas.style.width = Math.floor(canvas.width * k) + 'px';
    canvas.style.height = Math.floor(canvas.height * k) + 'px';
  }

  return new Promise((resolve) => {
    const cancelBtn = h('button', { class: 'btn btn-ghost', type: 'button' }, 'ביטול');
    const undoBtn = h('button', { class: 'btn btn-ghost', type: 'button', 'aria-label': 'צעד אחורה' }, icon('undo', 20), 'צעד אחורה');
    const clearBtn = h('button', { class: 'btn btn-ghost', type: 'button' }, 'נקה');
    const doneBtn = h('button', { class: 'btn btn-yellow', type: 'button' }, icon('check', 20), 'סיום');
    const overlay = h(
      'div',
      { class: 'markup', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'סימון על התמונה' },
      h('div', { class: 'markup-bar' }, h('div', null, h('strong', null, 'סמנו את הבעיה'), h('p', null, 'ציירו באצבע על התמונה')), cancelBtn),
      stage,
      h('div', { class: 'markup-tools' }, undoBtn, clearBtn, doneBtn)
    );
    const prevOverflow = document.body.style.overflow;
    function finish(result) {
      window.removeEventListener('resize', fit);
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = prevOverflow;
      overlay.remove();
      URL.revokeObjectURL(url);
      resolve(result);
    }
    function onKey(e) {
      if (e.key === 'Escape') finish(null);
    }
    cancelBtn.addEventListener('click', () => finish(null));
    undoBtn.addEventListener('click', () => {
      strokes.pop();
      redraw();
    });
    clearBtn.addEventListener('click', () => {
      strokes.length = 0;
      redraw();
    });
    doneBtn.addEventListener('click', async () => {
      doneBtn.disabled = true;
      try {
        finish(strokes.length ? await toBlob(canvas, 0.8) : blob);
      } catch {
        finish(blob);
      }
    });
    document.addEventListener('keydown', onKey);
    window.addEventListener('resize', fit);
    document.body.style.overflow = 'hidden';
    document.body.append(overlay);
    redraw();
    requestAnimationFrame(fit);
  });
}

/** בוחר תמונה, מכווץ ופותח סימון. מחזיר Blob או null. */
export async function pickAndMark(file) {
  const small = await compressImage(file);
  return markupEditor(small);
}
