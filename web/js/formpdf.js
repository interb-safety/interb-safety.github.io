/**
 * בונה PDF של טופס חתום, בלי ספרייה. כל עמוד מצויר על canvas ונשמר כתמונה, ולכן הדפדפן
 * מטפל בערבית, בהינדי ובעברית כמו שצריך, והטופס נראה אותו דבר בכל מכשיר.
 */
const W = 1240; // A4 ב-150dpi
const H = 1754;
const M = 90;
const FOOT = 70;
export const FONT = "'Segoe UI', 'Noto Sans', 'Noto Sans Devanagari', 'Noto Naskh Arabic', 'Nirmala UI', Roboto, Arial, sans-serif";
const STYLES = {
  title: { size: 34, weight: 700, line: 44, before: 0, after: 14 },
  heading: { size: 25, weight: 700, line: 34, before: 20, after: 8, color: '#1f5a86' },
  subheading: { size: 22, weight: 700, line: 31, before: 12, after: 4 },
  item: { size: 20, weight: 400, line: 28, before: 0, after: 5 },
  sub: { size: 20, weight: 400, line: 28, before: 0, after: 4, indent: 36 },
};

/** שבירת שורות לפי מילים. measure(text) מחזיר רוחב. מילה ארוכה מהשורה נשברת לפי תווים. */
export function wrapText(text, width, measure) {
  const lines = [];
  let line = '';
  for (let word of text.split(/\s+/).filter(Boolean)) {
    const next = line ? `${line} ${word}` : word;
    if (measure(next) <= width) { line = next; continue; }
    if (line) lines.push(line);
    while (measure(word) > width && [...word].length > 1) {
      const chars = [...word];
      let n = chars.length - 1;
      while (n > 1 && measure(chars.slice(0, n).join('')) > width) n--;
      lines.push(chars.slice(0, n).join(''));
      word = chars.slice(n).join('');
    }
    line = word;
  }
  if (line) lines.push(line);
  return lines;
}

/** מצייר קווי חתימה (נקודות בין 0 ל-1 לרוחב, ובאותו קנה מידה לגובה) בתוך מלבן. */
export function drawStrokes(ctx, strokes, x, y, w, lineWidth) {
  ctx.strokeStyle = '#0b2a6b';
  ctx.lineWidth = lineWidth;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (const s of strokes) {
    ctx.beginPath();
    s.forEach(([px, py], i) => (i ? ctx.lineTo(x + px * w, y + py * w) : ctx.moveTo(x + px * w, y + py * w)));
    if (s.length === 1) ctx.lineTo(x + s[0][0] * w + 0.1, y + s[0][1] * w);
    ctx.stroke();
  }
}

/** PDF שבו כל עמוד הוא תמונת JPEG. pages: [{ bytes: Uint8Array, width, height }] */
export function jpegsToPdf(pages) {
  const enc = new TextEncoder();
  const parts = [];
  const offsets = [];
  let size = 0;
  const push = (d) => {
    const b = typeof d === 'string' ? enc.encode(d) : d;
    parts.push(b);
    size += b.length;
  };
  const obj = (n, head, stream) => {
    offsets[n] = size;
    push(`${n} 0 obj\n${head}\n`);
    if (stream) { push('stream\n'); push(stream); push('\nendstream\n'); }
    push('endobj\n');
  };
  push('%PDF-1.4\n');
  push(new Uint8Array([37, 226, 227, 207, 211, 10])); // סימון שהקובץ בינארי
  obj(1, '<< /Type /Catalog /Pages 2 0 R >>');
  obj(2, `<< /Type /Pages /Count ${pages.length} /Kids [${pages.map((_, i) => `${3 + i * 3} 0 R`).join(' ')}] >>`);
  pages.forEach((p, i) => {
    const n = 3 + i * 3;
    const [pw, ph] = p.width > p.height ? [842, 595] : [595, 842]; // A4 לרוחב או לאורך
    const draw = enc.encode(`q ${pw} 0 0 ${ph} 0 0 cm /Im0 Do Q`);
    obj(n, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pw} ${ph}] /Resources << /XObject << /Im0 ${n + 1} 0 R >> >> /Contents ${n + 2} 0 R >>`);
    obj(n + 1, `<< /Type /XObject /Subtype /Image /Width ${p.width} /Height ${p.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${p.bytes.length} >>`, p.bytes);
    obj(n + 2, `<< /Length ${draw.length} >>`, draw);
  });
  const xref = size;
  const count = offsets.length;
  push(`xref\n0 ${count}\n0000000000 65535 f \n${offsets.slice(1).map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`);
  push(`trailer\n<< /Size ${count} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  const out = new Uint8Array(size);
  let at = 0;
  parts.forEach((b) => { out.set(b, at); at += b.length; });
  return out;
}

export const toJpeg = (canvas) => new Promise((resolve, reject) =>
  canvas.toBlob((b) => (b ? b.arrayBuffer().then((a) => resolve(new Uint8Array(a)), reject) : reject(new Error('יצירת הטופס נכשלה. נסו שוב.'))), 'image/jpeg', 0.82));

/**
 * form: { dir, title, blocks, rows: [[תווית, ערך]], statementTitle, statement, signatureLabel, strokes, ratio, footer }
 * ratio: גובה לוח החתימה חלקי הרוחב שלו.
 */
export async function buildFormPdf(form) {
  const rtl = form.dir === 'rtl';
  const start = rtl ? W - M : M;
  const step = rtl ? -1 : 1;
  const pages = [];
  let canvas;
  let ctx;
  let y;

  function newPage() {
    canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    ctx = canvas.getContext('2d');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, W, H);
    ctx.textBaseline = 'alphabetic';
    y = M;
  }
  async function endPage() {
    font(16, 400);
    ctx.fillStyle = '#555';
    ctx.textAlign = 'center';
    ctx.direction = 'rtl';
    ctx.fillText(`${form.footer} · עמוד ${pages.length + 1}`, W / 2, H - 45);
    pages.push({ bytes: await toJpeg(canvas), width: W, height: H });
    canvas.width = canvas.height = 0; // משחרר זיכרון בטלפון
  }
  const font = (size, weight) => { ctx.font = `${weight} ${size}px ${FONT}`; };
  const measure = (t) => ctx.measureText(t).width;
  function line(text, x, base, color = '#111') {
    ctx.fillStyle = color;
    ctx.textAlign = 'start';
    ctx.direction = form.dir;
    ctx.fillText(text, x, base);
  }
  async function room(h) {
    if (y + h <= H - M - FOOT + 30) return;
    await endPage();
    newPage();
  }
  async function block({ type, text }) {
    const s = STYLES[type];
    const indent = s.indent || 0;
    font(s.size, s.weight);
    const lines = wrapText(text, W - 2 * M - indent, measure);
    y += s.before;
    // כותרת לא נשארת לבד בתחתית עמוד
    await room(s.line * (s.weight === 700 ? lines.length + 2 : 1));
    for (const l of lines) {
      await room(s.line);
      font(s.size, s.weight);
      line(l, start + step * indent, y + s.size, s.color);
      y += s.line;
    }
    y += s.after;
  }

  newPage();
  await block({ type: 'title', text: form.title });
  for (const b of form.blocks) await block(b);

  // הפרטים, ההצהרה והחתימה נשארים יחד באותו עמוד
  const sigW = 520;
  const sigH = Math.round(sigW * form.ratio);
  const rowH = 42;
  font(STYLES.item.size, 400);
  const need = 60 + wrapText(form.statement, W - 2 * M, measure).length * 28 + form.rows.length * rowH + sigH + 90;
  await room(need);
  await block({ type: 'heading', text: form.statementTitle });
  await block({ type: 'item', text: form.statement });
  y += 10;
  for (const [label, value] of form.rows) {
    font(20, 700);
    const text = `${label}:`;
    line(text, start, y + 24);
    const x = start + step * (measure(text) + 14);
    font(20, 400);
    const room1 = W - 2 * M - measure(text) - 40;
    line(wrapText(String(value || '-'), Math.max(room1, 200), measure)[0] || '-', x, y + 24);
    y += rowH;
  }
  font(20, 700);
  line(`${form.signatureLabel}:`, start, y + 24);
  y += 38;
  const sx = rtl ? W - M - sigW : M;
  ctx.strokeStyle = '#999';
  ctx.lineWidth = 1.5;
  ctx.strokeRect(sx, y, sigW, sigH);
  drawStrokes(ctx, form.strokes, sx, y, sigW, 4);
  await endPage();
  return new Blob([jpegsToPdf(pages)], { type: 'application/pdf' });
}
