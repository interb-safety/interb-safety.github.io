// הצגת PDF בתוך האפליקציה. הספרייה (Mozilla PDF.js 4.10.38) נטענת רק כשפותחים PDF ראשון.
import { h } from './dom.js';

let lib;
function load() {
  if (!lib) {
    lib = import('./vendor/pdf.min.js').then((m) => {
      m.GlobalWorkerOptions.workerSrc = new URL('./vendor/pdf.worker.min.js', import.meta.url).href;
      return m;
    });
    lib.catch(() => { lib = null; }); // אין רשת: הניסיון הבא טוען מחדש
  }
  return lib;
}

const MAX_PAGES = 30;

/** מצייר את עמודי ה-PDF לתוך box, אחד אחרי השני. stopped() מחזיר true כשהחלון נסגר. */
export async function renderPdf(box, blob, title, stopped = () => false) {
  const pdfjs = await load();
  const task = pdfjs.getDocument({ data: new Uint8Array(await blob.arrayBuffer()), isEvalSupported: false });
  const doc = await task.promise;
  try {
    const width = Math.max(box.clientWidth, 280);
    const ratio = Math.min(Math.max(window.devicePixelRatio || 1, 2), 3); // חד גם כשמגדילים באצבעות
    const count = Math.min(doc.numPages, MAX_PAGES);
    for (let n = 1; n <= count && !stopped(); n++) {
      const page = await doc.getPage(n);
      const viewport = page.getViewport({ scale: (width / page.getViewport({ scale: 1 }).width) * ratio });
      const canvas = h('canvas', { class: 'pdf-page', role: 'img', 'aria-label': `${title}, עמוד ${n} מתוך ${doc.numPages}` });
      canvas.width = Math.floor(viewport.width);
      canvas.height = Math.floor(viewport.height);
      await page.render({ canvasContext: canvas.getContext('2d'), viewport }).promise;
      if (n === 1) box.replaceChildren();
      box.append(canvas);
    }
    if (doc.numPages > count) box.append(h('p', { class: 'hint' }, `מוצגים ${count} עמודים מתוך ${doc.numPages}. את השאר אפשר לראות בהורדה.`));
  } finally {
    task.destroy();
  }
}
