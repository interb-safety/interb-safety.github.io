/** טופס רישום בפנקס הכללי, ותצוגה של רישום קיים. */
import { api } from '../api.js';
import { peekWorkers } from './registerpeople.js';
import { h, icon, field, sheet, toast, busy, spinner, errorState, fmtDate, fmtDateTime, todayYmd } from '../dom.js';
import { compressImage, blobToBase64, base64ToBlob } from '../image.js';
import { newClientId } from '../drafts.js';
import { STATUS, needs } from '../register-def.js';
import { RATIO, MIN_INK, inkLength, signaturePad, compactStrokes } from '../signpad.js';
import { drawStrokes } from '../formpdf.js';
import { openDoc } from './workerdocs.js';

const MAX_FILES = 8;
const MAX_BYTES = 15 * 1024 * 1024;
let seq = 0;

async function readFile(f) {
  const isPdf = f.type === 'application/pdf';
  if (!isPdf && !f.type.startsWith('image/')) throw new Error('אפשר לצרף PDF או תמונה.');
  if (f.size > MAX_BYTES) throw new Error('הקובץ גדול מ-15MB.');
  const blob = isPdf ? f : await compressImage(f, 2200, 0.78);
  return { name: f.name, mime: isPdf ? 'application/pdf' : 'image/jpeg', base64: await blobToBase64(blob) };
}

function filePicker(onFile, onError) {
  const pick = (label, ic, attrs) => {
    const input = h('input', { type: 'file', 'aria-label': label, ...attrs });
    input.addEventListener('change', async () => {
      const f = input.files && input.files[0];
      input.value = '';
      if (!f) return;
      try { await onFile(await readFile(f)); } catch (e) { onError(e.message); }
    });
    return h('label', { class: 'btn btn-ghost doc-pick' }, icon(ic, 20), label, input);
  };
  return h('div', { class: 'row-actions' }, pick('צילום', 'camera', { accept: 'image/*', capture: 'environment' }), pick('בחירת קובץ', 'upload', { accept: 'application/pdf,image/*' }));
}

function control(f, value) {
  if (f.type === 'multi') {
    const boxes = f.opts.map((o) => h('input', { type: 'checkbox', value: o, checked: (value || []).includes(o) }));
    const el = h('fieldset', { class: 'field reg-multi' }, h('legend', null, f.label), boxes.map((b) => h('label', { class: 'check' }, b, h('span', null, b.value))));
    return { el, get: () => boxes.filter((b) => b.checked).map((b) => b.value), set: (v) => boxes.forEach((b) => { b.checked = (v || []).includes(b.value); }), focus: () => boxes[0].focus() };
  }
  const input = f.type === 'select'
    ? h('select', null, h('option', { value: '' }, 'בחירה…'), f.opts.map((o) => h('option', { value: o }, o)))
    : f.type === 'area' ? h('textarea', { rows: '3', maxlength: '2000' })
      : h('input', { type: f.type, maxlength: f.type === 'text' ? '300' : null, min: f.type === 'number' ? '0' : null, inputmode: f.type === 'number' ? 'decimal' : null });
  const set = (v) => { input.value = v || ''; };
  set(value);
  return { el: field(f.label + (f.req ? '' : ' (לא חובה)'), input, f.hint), get: () => input.value.trim(), set, focus: () => input.focus() };
}

/**
 * טופס רישום חדש. previous: הרישום הקודם של אותו פריט, שממנו מועתקים הפרטים הקבועים.
 * preset: ערכים התחלתיים. known: הפריטים שכבר בפנקס, להשלמה אוטומטית.
 */
export function openEntryForm(s, project, user, { previous = null, preset = {}, known = [], onSaved }) {
  const need = needs(s.key);
  const clientId = newClientId();
  const files = [];
  const kept = (f) => (previous && f.keep ? previous.data[f.k] : undefined);
  const date = h('input', { type: 'date', value: todayYmd(), max: todayYmd(), required: true });
  const dl = h('datalist', { id: `reg-dl-${++seq}` }, [...new Set(known.map((e) => e.subject).filter(Boolean))].map((n) => h('option', { value: n })));
  const subject = s.subject ? h('input', { type: 'text', maxlength: '160', list: dl.id, autocomplete: 'off', value: previous ? previous.subject : '' }) : null;
  const ctl = Object.fromEntries(s.fields.map((f) => [f.k, control(f, preset[f.k] !== undefined ? preset[f.k] : kept(f) !== undefined ? kept(f) : (s.key === 'identity' && f.k === 'siteName' ? project.name : s.key === 'identity' && f.k === 'siteAddress' ? project.address : ''))]));
  const err = h('p', { class: 'form-error', role: 'alert' });
  const submit = h('button', { class: 'btn btn-primary btn-block', type: 'button', 'data-test': 'save-entry' }, need.sign ? 'חתימה ושמירה בפנקס' : 'שמירה בפנקס');
  let status = 0;
  let workers = [];

  // בחירת פיגום או ציוד מוכר ממלאת את הפרטים הקבועים; בחירת עובד ממלאת ת"ז
  if (subject) subject.addEventListener('change', () => {
    const name = subject.value.trim();
    const old = known.find((e) => e.subject === name);
    if (old) s.fields.forEach((f) => { if (f.keep && !String(ctl[f.k].get()).length) ctl[f.k].set(old.data[f.k]); });
    const w = workers.find((x) => x.values.name === name);
    if (signer && ['training', 'roles'].includes(s.key) && !signer.value.trim()) signer.value = name;
    if (w && ctl.idNumber && !ctl.idNumber.get()) ctl.idNumber.set(w.values.id_number);
    if (w && ctl.phone && !ctl.phone.get()) ctl.phone.set(w.values.phone);
  });
  if (s.people) peekWorkers(project.id).then((list) => {
    workers = list;
    dl.replaceChildren(...[...new Set([...known.map((e) => e.subject), ...list.map((w) => w.values.name)])].map((n) => h('option', { value: n })));
  });
  // בהדרכה קבוצתית הנושא, המדריך והמקום זהים לכל העובדים
  const last = known[0];
  if (last && !previous) s.fields.filter((f) => f.keepLast && last.date === todayYmd()).forEach((f) => ctl[f.k].set(last.data[f.k]));

  const statusBtns = need.status ? Object.entries(STATUS).map(([n, st]) => h('button', { class: `reg-status ${st.color}`, type: 'button', 'aria-pressed': 'false', 'data-test': `status-${n}`, onclick: () => {
    status = Number(n);
    statusBtns.forEach((b, i) => b.setAttribute('aria-pressed', String(i + 1 === status)));
  } }, st.label)) : null;

  const workerSigns = s.key === 'training' || s.key === 'subcontractors' || s.key === 'roles' || s.key === 'inspector' || s.key === 'tester' || s.key.startsWith('rcdQ') || s.key === 'electricFirst' || s.key === 'panelYear';
  const signer = need.signShown ? h('input', { type: 'text', maxlength: '120', value: workerSigns ? '' : user.name }) : null;
  const pad = need.signShown ? signaturePad(s.signAs, 'חתמו כאן באצבע', () => {}) : null;

  const fileList = h('div', { class: 'doc-list' });
  const drawFiles = () => fileList.replaceChildren(...files.map((f, i) => h('div', { class: 'cert-row' }, icon('file', 20), h('span', { class: 'cert-text' }, h('strong', null, f.name)),
    h('button', { class: 'icon-btn', type: 'button', 'aria-label': `הסרת ${f.name}`, onclick: () => { files.splice(i, 1); drawFiles(); } }, icon('x', 18)))));
  const picker = filePicker((f) => {
    if (files.length >= MAX_FILES) throw new Error(`אפשר לצרף עד ${MAX_FILES} קבצים.`);
    files.push(f);
    drawFiles();
  }, (m) => { err.textContent = m; });

  const fail = (msg, el) => { err.textContent = msg; if (el) el.focus(); return false; };
  function valid() {
    if (!date.value || date.value > todayYmd()) return fail('בחרו תאריך עד היום.', date);
    if (subject && !subject.value.trim()) return fail(`חסר: ${s.subject}.`, subject);
    for (const f of s.fields) if (f.req && !ctl[f.k].get().length) return fail(`חסר: ${f.label}.`, ctl[f.k]);
    if (need.status && !status) return fail('סמנו את תוצאת הבדיקה.', statusBtns[0]);
    if (status > 1 && ctl.notes && !ctl.notes.get()) return fail('פרטו מה הליקוי.', ctl.notes);
    if (need.file && !files.length) return fail('צרפו את המסמך.');
    const inked = pad && inkLength(pad.strokes) >= MIN_INK;
    if (need.sign && !inked) return fail('חסרה חתימה.');
    if (pad && pad.strokes.length && !inked) return fail('החתימה קצרה מדי. נקו וחתמו שוב.');
    if (inked && !signer.value.trim()) return fail('כתבו את שם החותם.', signer);
    return true;
  }
  submit.addEventListener('click', async () => {
    err.textContent = '';
    if (!valid()) return;
    try {
      const entry = await busy(submit, 'שומר…', () => api('addRegisterEntry', {
        projectId: project.id, section: s.key, clientId, date: date.value, subject: subject ? subject.value.trim() : '', status,
        data: Object.fromEntries(Object.entries(ctl).map(([k, c]) => [k, c.get()])),
        signer: pad && pad.strokes.length ? signer.value.trim() : '', strokes: pad ? compactStrokes(pad.strokes) : [],
        files: files.map(({ mime, base64 }) => ({ mime, base64 })),
      }));
      sh.close();
      toast(`נרשם בפנקס, מס׳ ${entry.serial}`);
      onSaved(entry);
    } catch (e) {
      err.textContent = `${e.message} שום דבר לא נמחק מהטופס, אפשר ללחוץ שוב.`;
    }
  });

  const sh = sheet(s.title,
    s.note ? h('p', { class: 'section-note' }, s.note) : null,
    field(s.every ? 'תאריך הבדיקה' : 'תאריך', date), subject ? [field(s.subject, subject), dl] : null,
    s.fields.filter((f) => f.k !== 'notes').map((f) => ctl[f.k].el),
    statusBtns ? h('div', { class: 'field' }, h('span', { class: 'reg-label' }, 'תוצאת הבדיקה'), h('div', { class: 'reg-statuses', role: 'group', 'aria-label': 'תוצאת הבדיקה' }, statusBtns)) : null,
    ctl.notes ? ctl.notes.el : null,
    h('div', { class: 'field' }, h('span', { class: 'reg-label' }, need.file ? 'המסמך' : 'קבצים (לא חובה)'), fileList, picker),
    pad ? [
      h('div', { class: 'sign-head' }, h('strong', null, s.signAs + (need.sign ? '' : ' (לא חובה)')), h('button', { class: 'btn btn-ghost', type: 'button', onclick: () => pad.clear() }, 'ניקוי')),
      field('שם החותם', signer), pad.el] : null,
    err, submit);
  sh.el.classList.add('sheet-tall');
  if (pad) sh.closed.then(() => pad.stop());
}

/** רישום קיים: כל הפרטים, הקבצים והחתימה. אפשר לצרף קובץ, לסמן סיום או לבטל, אבל לא לערוך. */
export function showEntry(s, project, user, entry, onChanged) {
  const box = h('div', null, spinner());
  const sh = sheet(`רישום מס׳ ${entry.serial}`, box);
  sh.el.classList.add('sheet-tall');
  const err = h('p', { class: 'form-error', role: 'alert' });
  const changed = (e, msg) => { entry = { ...entry, ...e }; toast(msg); draw(); onChanged(); };

  function ask(title, control2, label, okText, run, danger = false) {
    const e2 = h('p', { class: 'form-error', role: 'alert' });
    const ok = h('button', { class: `btn btn-block ${danger ? 'btn-danger' : 'btn-primary'}`, type: 'button' }, okText);
    const s2 = sheet(title, field(label, control2), e2, ok);
    ok.addEventListener('click', async () => {
      e2.textContent = '';
      try { await busy(ok, 'שומר…', run); s2.close(); } catch (e) { e2.textContent = e.message; }
    });
  }

  function draw() {
    const e = entry;
    const st = STATUS[e.status];
    const rows = [['תאריך', fmtDate(e.date)], s.subject ? [s.subject, e.subject] : null,
      ...s.fields.map((f) => { const v = e.data[f.k]; return v && v.length ? [f.label, Array.isArray(v) ? v.join(', ') : f.type === 'date' ? fmtDate(v) : v] : null; }),
      st ? ['תוצאת הבדיקה', st.label] : null, e.endedOn ? [s.end, fmtDate(e.endedOn)] : null,
      ['נרשם על ידי', `${e.authorName || 'משתמש'}, ${fmtDateTime(e.createdAt)}`]].filter(Boolean);
    const made = e.createdAt ? new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem' }).format(new Date(e.createdAt)) : '';
    const canVoid = !e.voidedAt && (user.role === 'admin' || (e.authorId === user.id && made === todayYmd()));
    let sig = null;
    if (e.signed && e.strokes && e.strokes.length) {
      sig = h('canvas', { class: 'sign-canvas', role: 'img', 'aria-label': `חתימה: ${e.signer}`, width: '900', height: String(Math.round(900 * RATIO)) });
      drawStrokes(sig.getContext('2d'), e.strokes, 0, 0, 900, 6);
    }
    box.replaceChildren(...[
      e.voidedAt ? h('p', { class: 'reg-void' }, `הרישום בוטל ב־${fmtDateTime(e.voidedAt)} על ידי ${e.voidedByName || 'משתמש'}. סיבה: ${e.voidReason}`) : null,
      h('dl', { class: 'reg-dl' }, rows.map(([k, v]) => h('div', null, h('dt', null, k), h('dd', null, v || '-')))),
      e.fileIds.length ? h('div', { class: 'certs-list' }, e.fileIds.map((id, i) => h('button', { class: 'cert-row', type: 'button', onclick: () => openDoc(`${e.subject || s.title} (${i + 1})`, async () => {
        const d = await api('getRegisterFile', { id: e.id, fileId: id });
        return base64ToBlob(d.base64, d.mime);
      }) }, icon('file', 20), h('span', { class: 'cert-text' }, h('strong', null, `קובץ ${i + 1}`)), icon('forward', 18)))) : null,
      sig ? [h('div', { class: 'sign-head' }, h('strong', null, `${s.signAs}: ${e.signer}`)), h('div', { class: 'sign-pad' }, sig)] : null,
      err,
      e.voidedAt ? null : h('div', { class: 'field' }, h('span', { class: 'reg-label' }, 'צירוף קובץ לרישום'), filePicker(async (f) => {
        err.textContent = '';
        toast('שומר את הקובץ…');
        changed(await api('addRegisterFile', { id: e.id, mime: f.mime, base64: f.base64 }), 'הקובץ צורף');
      }, (m) => { err.textContent = m; })),
      !e.voidedAt && s.end && !e.endedOn ? h('button', { class: 'btn btn-ghost btn-block', type: 'button', 'data-test': 'end', onclick: () => {
        const d = h('input', { type: 'date', value: todayYmd(), min: e.date, max: todayYmd() });
        ask(s.end, d, 'תאריך', 'שמירה', async () => changed(await api('endRegisterEntry', { id: e.id, date: d.value }), 'נרשם סיום'));
      } }, `סימון: ${s.end}`) : null,
      canVoid ? h('button', { class: 'btn btn-ghost btn-block reg-void-btn', type: 'button', 'data-test': 'void', onclick: () => {
        const r = h('textarea', { rows: '2', maxlength: '300' });
        ask('ביטול רישום שגוי', r, 'סיבת הביטול (תישאר גלויה בפנקס)', 'ביטול הרישום', async () => changed(await api('voidRegisterEntry', { id: e.id, reason: r.value.trim() }), 'הרישום סומן כמבוטל'), true);
      } }, 'ביטול הרישום בגלל טעות') : null,
    ].flat().filter(Boolean));
  }

  async function load() {
    try { entry = await api('getRegisterEntry', { id: entry.id }); draw(); } catch (e) { box.replaceChildren(errorState(e, load)); }
  }
  load();
}
