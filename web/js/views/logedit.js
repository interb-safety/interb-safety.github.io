/** עורך יומן עבודה (חלון תחתון) ועזרים שמשותפים לרשימה וליומן. */
import { api } from '../api.js';
import { h, icon, field, sheet, toast, busy, todayYmd, fmtDate } from '../dom.js';

export const LOG_STATUS = {
  draft: { label: 'טיוטה', cls: 'status-yellow', bar: 'yellow', ic: 'edit' },
  signed: { label: 'נחתם', cls: 'status-green', bar: 'green', ic: 'check' },
  approved: { label: 'נחתם ואושר', cls: 'status-green', bar: 'green', ic: 'check' },
};

/** "עובד אחד" / "5 עובדים". */
export const workersText = (n) => (Number(n) === 1 ? 'עובד אחד' : `${Number(n).toLocaleString('he-IL')} עובדים`);

export function logStatusPill(status) {
  const s = LOG_STATUS[status] || LOG_STATUS.draft;
  return h('span', { class: `status ${s.cls}` }, icon(s.ic, 16), s.label);
}

/** "יום רביעי, 31.12.2025" */
export function logDay(ymd) {
  if (!ymd) return '';
  const day = new Intl.DateTimeFormat('he-IL', { weekday: 'long', timeZone: 'UTC' }).format(new Date(ymd + 'T00:00:00Z'));
  return `${day}, ${fmtDate(ymd)}`;
}

const WEATHER = ['בהיר', 'מעונן חלקית', 'מעונן', 'גשום', 'סוער', 'חם מאוד', 'קר'];
const NOTE_TYPES = ['כללי', 'בטיחות', 'איכות', 'לוח זמנים', 'הוראת מפקח', 'עיכוב'];
export const OFFICIAL_LABELS = {
  projectManager: 'מנהל הפרויקט',
  foreman: 'מנהל עבודה',
  safetyAssistant: 'עוזר בטיחות',
  additional: 'בעלי תפקידים נוספים',
};

let listSeq = 0;
function datalist(values) {
  const id = 'dl' + ++listSeq;
  const uniq = [...new Set(values.filter(Boolean))].sort((a, b) => a.localeCompare(b, 'he'));
  return { id, el: h('datalist', { id }, uniq.map((v) => h('option', { value: v }))) };
}

/** רשימה של שורות שאפשר להוסיף ולמחוק (קבלנים, כלים, יציקות, הערות). */
function rowsEditor(title, addLabel, cols, rows) {
  const list = h('div', { class: 'rows' });
  const items = [];
  function addRow(data = {}, focus = false) {
    const read = {};
    const cells = cols.map((c) => {
      if (c.type === 'check') {
        const box = h('input', { type: 'checkbox', checked: data[c.key] === true });
        read[c.key] = () => (box.checked ? true : null);
        return h('label', { class: 'check row-check' }, box, c.label);
      }
      if (c.type === 'select') {
        const sel = h('select', { 'aria-label': c.label },
          h('option', { value: '' }, c.label),
          [...new Set([...c.options, data[c.key]].filter(Boolean))].map((o) => h('option', { value: o, selected: o === data[c.key] }, o)));
        read[c.key] = () => sel.value;
        return sel;
      }
      const v = data[c.key];
      const input = h(c.multiline ? 'textarea' : 'input', {
        type: c.multiline ? null : c.type === 'number' ? 'number' : 'text',
        inputmode: c.type === 'number' ? 'decimal' : null,
        min: c.type === 'number' ? '0' : null,
        step: c.type === 'number' ? 'any' : null,
        rows: c.multiline ? '2' : null,
        placeholder: c.label,
        'aria-label': c.label,
        maxlength: c.max || null,
        list: c.list || null,
        class: c.wide ? 'wide' : null,
        value: v === null || v === undefined ? '' : String(v),
      });
      read[c.key] = () => input.value.trim();
      return input;
    });
    const item = { alive: true, read: () => Object.fromEntries(cols.map((c) => [c.key, read[c.key]()])) };
    const remove = h('button', {
      class: 'icon-btn row-remove', type: 'button', 'aria-label': `הסרת שורה מ${title}`,
      onclick: () => {
        item.alive = false;
        row.remove();
      },
    }, icon('x', 18));
    const row = h('div', { class: 'row-card' }, h('div', { class: 'row-fields' }, cells), remove);
    items.push(item);
    list.append(row);
    if (focus) row.querySelector('input, select, textarea').focus();
  }
  rows.forEach((r) => addRow(r));
  const add = h('button', { class: 'btn btn-ghost add-row', type: 'button', onclick: () => addRow({}, true) }, icon('plus', 18), addLabel);
  return {
    el: h('section', { class: 'log-edit-section' }, h('h3', null, title), list, add),
    value: () => items.filter((i) => i.alive).map((i) => i.read()),
  };
}

/**
 * פותח את עורך היומן.
 * log: יומן קיים לעריכה (מלא, מ-getLog), או null ליומן חדש.
 * template: היומן האחרון בפרויקט — ממנו מעתיקים צוות, קבלנים וכלים ליומן חדש.
 */
export function openLogEditor({ project, log, template, date, onSaved }) {
  const src = log || template || {};
  const isNew = !log;
  const sugg = (list, key) => (list || []).map((x) => x[key]);
  const dl = {
    company: datalist([...sugg(src.contractors, 'company'), ...sugg(src.tools, 'company')]),
    trade: datalist(sugg(src.contractors, 'trade')),
    tool: datalist(sugg(src.tools, 'name')),
    element: datalist(['תקרה', 'קירות', 'עמודים', 'רפסודה', 'קורות', 'מדרגות', 'כלונסאות', ...sugg(src.pourings, 'element')]),
    concrete: datalist(['ב-20', 'ב-30', 'ב-40', 'ב-50', ...sugg(src.pourings, 'concrete')]),
  };

  const dateInput = h('input', { type: 'date', value: log ? log.date : date || todayYmd(), max: todayYmd(), required: true });
  const start = h('input', { type: 'time', value: src.workStart || '07:00' });
  const end = h('input', { type: 'time', value: src.workEnd || '16:00' });
  const weatherValue = log ? log.weather : '';
  const weather = h('select', null, h('option', { value: '' }, 'לא צוין'),
    [...new Set([...WEATHER, weatherValue].filter(Boolean))].map((w) => h('option', { value: w, selected: w === weatherValue }, w)));
  const weatherNote = h('input', { type: 'text', maxlength: '300', value: log ? log.weatherNote : '', placeholder: 'למשל: עיכוב בגלל גשם' });

  const officials = {};
  const officialFields = Object.entries(OFFICIAL_LABELS).map(([role, label]) => {
    officials[role] = h('input', { type: 'text', maxlength: '300', value: ((src.officials && src.officials[role]) || []).join(', ') });
    return field(label, officials[role]);
  });

  // ביומן חדש מעתיקים את מי שהיה באתר אתמול, אבל לא את התיאורים, היציקות וההערות
  const copyRows = (rows, keys) => (rows || []).map((r) => Object.fromEntries(keys.map((k) => [k, r[k]])));
  const contractors = rowsEditor('קבלנים ועובדים', 'הוספת קבלן', [
    { key: 'company', label: 'חברה', list: dl.company.id, max: 120 },
    { key: 'trade', label: 'מקצוע', list: dl.trade.id, max: 80 },
    { key: 'workers', label: 'עובדים', type: 'number' },
    { key: 'description', label: 'מה עשו היום', wide: true, multiline: true, max: 500 },
  ], log ? log.contractors : copyRows(src.contractors, ['company', 'trade', 'workers']));
  const tools = rowsEditor('כלים הנדסיים', 'הוספת כלי', [
    { key: 'name', label: 'כלי', list: dl.tool.id, max: 80 },
    { key: 'amount', label: 'כמות', type: 'number' },
    { key: 'company', label: 'חברה', list: dl.company.id, max: 120 },
    { key: 'description', label: 'עבודה', wide: true, max: 500 },
  ], log ? log.tools : copyRows(src.tools, ['name', 'amount', 'company']));
  const pourings = rowsEditor('יציקות', 'הוספת יציקה', [
    { key: 'element', label: 'אלמנט', list: dl.element.id, max: 80 },
    { key: 'location', label: 'מיקום', max: 120 },
    { key: 'concrete', label: 'סוג בטון', list: dl.concrete.id, max: 80 },
    { key: 'quantity', label: 'כמות (מ"ק)', type: 'number' },
    { key: 'constructorArrived', label: 'הקונסטרוקטור הגיע', type: 'check' },
    { key: 'description', label: 'תיאור', wide: true, max: 500 },
  ], log ? log.pourings : []);
  const notes = rowsEditor('הערות', 'הוספת הערה', [
    { key: 'type', label: 'סוג', type: 'select', options: NOTE_TYPES },
    { key: 'text', label: 'הערה', wide: true, multiline: true, max: 2000 },
  ], log ? log.notes : []);

  const err = h('p', { class: 'form-error', role: 'alert' });
  const save = h('button', { class: 'btn btn-primary btn-block', type: 'submit' }, icon('check', 20), isNew ? 'פתיחת היומן' : 'שמירה');
  const copied = isNew && template
    ? h('p', { class: 'hint log-copied' }, `הצוות, הקבלנים והכלים הועתקו מהיומן של ${fmtDate(template.date)}. עדכנו לפי מה שקרה היום.`)
    : null;

  const s = sheet(
    isNew ? 'יומן עבודה חדש' : `עריכת יומן ${fmtDate(log.date)}`,
    h('form', {
      class: 'log-form',
      novalidate: true,
      async onsubmit(e) {
        e.preventDefault();
        err.textContent = '';
        if (!dateInput.value) return (err.textContent = 'בחרו תאריך.');
        const split = (v) => v.split(/[,،\n]/).map((x) => x.trim()).filter(Boolean);
        const payload = {
          id: log ? log.id : '',
          projectId: project.id,
          date: dateInput.value,
          workStart: start.value,
          workEnd: end.value,
          weather: weather.value,
          weatherNote: weatherNote.value.trim(),
          officials: Object.fromEntries(Object.keys(OFFICIAL_LABELS).map((r) => [r, split(officials[r].value)])),
          contractors: contractors.value(),
          tools: tools.value(),
          pourings: pourings.value(),
          notes: notes.value(),
        };
        try {
          const saved = await busy(save, 'שומר…', () => api('saveLog', payload));
          s.close();
          toast(isNew ? 'היומן נפתח' : 'נשמר');
          if (onSaved) onSaved(saved);
        } catch (e2) {
          err.textContent = e2.message;
        }
      },
    },
    Object.values(dl).map((d) => d.el),
    copied,
    h('section', { class: 'log-edit-section' }, h('h3', null, 'מידע כללי'),
      isNew ? field('תאריך', dateInput) : null,
      h('div', { class: 'grid-2 grid-2-always' }, field('תחילת עבודה', start), field('סוף עבודה', end)),
      h('div', { class: 'grid-2' }, field('מזג אוויר', weather), field('פירוט', weatherNote))),
    h('section', { class: 'log-edit-section' }, h('h3', null, 'בעלי תפקידים'), h('p', { class: 'hint' }, 'כמה שמות? הפרידו בפסיק.'), officialFields),
    contractors.el,
    tools.el,
    pourings.el,
    notes.el,
    err,
    save)
  );
  s.el.classList.add('sheet-tall');
  return s;
}
