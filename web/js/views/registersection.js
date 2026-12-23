/** סעיף אחד בפנקס הכללי: מצב כל פריט, וכל הרישומים מהחדש לישן. */
import { api } from '../api.js';
import { quick } from '../live.js';
import { h, icon, topbar, spinner, errorState, emptyState, fmtDate, todayYmd, pullToRefresh } from '../dom.js';
import { SECTION, STATUS, entryState } from '../register-def.js';
import { getProject } from './project.js';
import { openEntryForm, showEntry } from './registerentry.js';

const PAGE = 50;

export default async function registerSection(root, [projectId, key], app) {
  const s = SECTION[key];
  const back = `#/p/${encodeURIComponent(projectId)}/register`;
  if (!s) return void location.replace(back);
  const project = await getProject(app, projectId);
  const user = app.session.user;
  const items = h('div');
  const list = h('div');
  const more = h('div', { class: 'load-more' });
  const fab = h('button', { class: 'fab', type: 'button', 'aria-label': 'רישום חדש', 'data-test': 'new-entry', onclick: () => add() }, icon('plus', 30));
  root.append(topbar({ title: s.title, sub: `${project.name} · פנקס כללי ${s.no}`, back }),
    h('main', { class: 'page page-narrow' }, h('p', { class: 'section-note' }, [s.note, `המקור: ${s.law}.`].filter(Boolean).join(' ')), items, list, more, fab));

  let entries = [];
  let state = { hasMore: false, total: 0 };
  let latest = [];
  const changed = () => load(true);
  /** זיהוי ובקרה הם רישום אחד שמתעדכן, ולכן מתחילים מהאחרון. */
  const add = (previous = s.subject ? null : latest[0] || null) => openEntryForm(s, project, user, { previous, known: latest, onSaved: changed });

  const row = (e, onclick, tag = null) => {
    const st = e.voidedAt ? { color: '', text: `בוטל: ${e.voidReason}` } : tag;
    const result = STATUS[e.status];
    return h('button', { class: `record${e.voidedAt ? ' is-void' : ''}`, type: 'button', 'data-test': 'entry', onclick },
      h('span', { class: `bar ${e.voidedAt ? '' : (st && st.color) || (result ? result.color : '')}`, 'aria-hidden': 'true' }),
      h('span', { class: 'r-main' },
        h('strong', null, e.subject || fmtDate(e.date)),
        h('span', { class: 'r-sub' }, [`#${e.serial}`, e.subject ? fmtDate(e.date) : '', e.data.role || e.data.docType || e.data.trigger || e.data.kind || '', e.fileIds.length ? `${e.fileIds.length} קבצים` : ''].filter(Boolean).join(' · ')),
        st ? h('span', { class: `r-exp ${st.color}` }, st.text) : result ? h('span', { class: `r-exp ${result.color}` }, result.label) : null));
  };

  function draw() {
    const today = todayYmd();
    const live = s.every && s.subject ? latest.filter((e) => !e.endedOn) : [];
    items.replaceChildren(live.length ? h('section', { class: 'log-month' }, h('p', { class: 'field-title' }, `באתר עכשיו · ${live.length} · לחיצה פותחת בדיקה חדשה`),
      h('div', null, live.map((e) => row(e, () => add(e), entryState(e, today))))) : '');
    if (!entries.length) {
      list.replaceChildren(emptyState('עוד אין רישומים בסעיף הזה.', h('button', { class: 'btn btn-primary', type: 'button', onclick: () => add() }, icon('plus', 20), 'רישום ראשון')));
    } else {
      list.replaceChildren(h('p', { class: 'field-title' }, `כל הרישומים · ${state.total}`),
        h('div', null, entries.map((e) => row(e, () => showEntry(s, project, user, e, changed), s.every ? null : entryState(e, today)))));
    }
    more.replaceChildren(state.hasMore ? h('button', { class: 'btn btn-ghost', type: 'button', onclick: loadMore }, `עוד רישומים (${state.total - entries.length})`) : '');
  }
  const homeCall = ['registerHome', { projectId }];
  const listCall = ['listRegister', { projectId, section: key, offset: 0, limit: PAGE }];
  const useHome = (d) => { latest = d.latest.filter((e) => e.section === key); };
  const useList = (d) => { entries = d.entries; state = d; };

  async function load(force = false) {
    if (!entries.length) list.replaceChildren(spinner());
    try {
      const get = (call, use) => (force ? api(...call) : quick(...call, (d) => { use(d); draw(); }));
      const [a, b] = await Promise.all([get(homeCall, useHome), get(listCall, useList)]);
      useHome(a);
      useList(b);
      draw();
    } catch (e) {
      if (e.code !== 'AUTH') list.replaceChildren(errorState(e, () => load(force)));
    }
  }
  async function loadMore(ev) {
    ev.currentTarget.disabled = true;
    try {
      const d = await api('listRegister', { projectId, section: key, offset: entries.length, limit: PAGE });
      entries = entries.concat(d.entries);
      state = d;
    } catch { /* הכפתור חוזר ואפשר לנסות שוב */ }
    draw();
  }
  await load();
  return pullToRefresh(() => load(true));
}
