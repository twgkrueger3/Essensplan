// Render-Kern: Navigation (Tabs, Stapel, Sheets), DOM-Abgleich, Bausteine im iOS-Stil
import { Fmt, WEEKDAY_SHORT } from './model.js';

// ---------- Handler ----------
const H = new Map();
let hid = 0;
/** Registriert eine Aktion für das nächste Rendern und liefert ihre ID. */
export function act(fn) { const id = 'h' + (++hid); H.set(id, fn); return id; }

// ---------- Navigation ----------
let pid = 0;
export const mkPage = (view, p = {}, s = {}) => ({ uid: 'p' + (++pid), view, p, s });

export const ui = {
  tab: 'week',
  roots: { week: mkPage('weekRoot'), dishes: mkPage('dishesRoot'), stats: mkPage('statsRoot') },
  stacks: { week: [], dishes: [], stats: [] },
  modals: [],
  sheet: null, // Aktionsblatt {title, actions:[{label, fn, destructive}]}
  toast: null
};

export const VIEWS = {};
let renderFn = null;
export function setRender(fn) { renderFn = fn; }
export function render() { renderFn && renderFn(); }

export function push(view, p = {}, s = {}) {
  const pg = mkPage(view, p, s);
  if (ui.modals.length) ui.modals[ui.modals.length - 1].pages.push(pg);
  else ui.stacks[ui.tab].push(pg);
  render();
}
export function pop() {
  if (ui.modals.length) {
    const m = ui.modals[ui.modals.length - 1];
    if (m.pages.length > 1) m.pages.pop(); else ui.modals.pop();
  } else ui.stacks[ui.tab].pop();
  render();
}
export function openModal(view, p = {}, s = {}, opts = {}) {
  ui.modals.push({ uid: 'm' + (++pid), pages: [mkPage(view, p, s)], full: !!opts.full, onClose: opts.onClose });
  render();
}
export function closeModal() {
  const m = ui.modals.pop();
  if (m && m.onClose) m.onClose();
  render();
}
export function actionSheet(title, actions) { ui.sheet = { title, actions }; render(); }
export function toast(text) {
  ui.toast = text;
  render();
  clearTimeout(toast.t);
  toast.t = setTimeout(() => { ui.toast = null; render(); }, 2200);
}

// ---------- DOM-Abgleich (hält Fokus, Scrollpositionen und Eingaben stabil) ----------
function sameNode(a, b) {
  if (a.nodeType !== b.nodeType) return false;
  if (a.nodeType !== 1) return true;
  return a.tagName === b.tagName && a.getAttribute('data-key') === b.getAttribute('data-key') && a.getAttribute('data-page') === b.getAttribute('data-page') && a.getAttribute('type') === b.getAttribute('type');
}
function syncAttrs(from, to) {
  for (const { name } of [...from.attributes]) if (!to.hasAttribute(name)) from.removeAttribute(name);
  for (const { name, value } of [...to.attributes]) if (from.getAttribute(name) !== value) from.setAttribute(name, value);
}
function morph(from, to) {
  syncAttrs(from, to);
  const tag = from.tagName;
  if (tag === 'INPUT') {
    if (from.type === 'checkbox' || from.type === 'radio') from.checked = to.checked;
    else if (from.type !== 'file' && document.activeElement !== from && from.value !== to.getAttribute('value')) from.value = to.getAttribute('value') ?? '';
    return;
  }
  if (tag === 'TEXTAREA') {
    if (document.activeElement !== from && from.value !== to.value) from.value = to.value;
    return;
  }
  morphChildren(from, to);
  if (tag === 'SELECT') {
    const sel = [...to.options].findIndex(o => o.hasAttribute('selected'));
    if (sel >= 0 && from.selectedIndex !== sel) from.selectedIndex = sel;
  }
}
function morphChildren(from, to) {
  const a = [...from.childNodes], b = [...to.childNodes];
  for (let i = 0; i < b.length; i++) {
    const n = b[i], o = a[i];
    if (!o) { from.appendChild(n); continue; }
    if (sameNode(o, n)) {
      if (o.nodeType === 1) morph(o, n);
      else if (o.nodeValue !== n.nodeValue) o.nodeValue = n.nodeValue;
    } else from.replaceChild(n, o);
  }
  for (let i = b.length; i < a.length; i++) from.removeChild(a[i]);
}

const scrollMemory = {};
/** Erst resetHandlers(), dann HTML erzeugen (vergibt neue Handler-IDs), dann paint(). */
export function paint(root, html) {
  const tpl = document.createElement('div');
  tpl.innerHTML = html;
  morphChildren(root, tpl);
  for (const el of root.querySelectorAll('[data-page]')) {
    if (!el._restored) { el._restored = true; el.scrollTop = scrollMemory[el.dataset.page] || 0; }
  }
}
export function resetHandlers() { H.clear(); hid = 0; }

export function installEvents(root) {
  root.addEventListener('click', e => {
    const el = e.target.closest('[data-a]');
    if (!el || el.hasAttribute('disabled') || el.classList.contains('disabled')) return;
    const fn = H.get(el.dataset.a);
    if (fn) { e.preventDefault(); fn(e, el); }
  });
  root.addEventListener('input', e => {
    const el = e.target.closest('[data-in]');
    if (el) H.get(el.dataset.in)?.(el.value, el);
  });
  root.addEventListener('change', e => {
    const el = e.target.closest('[data-ch]');
    if (!el) return;
    const fn = H.get(el.dataset.ch);
    if (!fn) return;
    if (el.type === 'checkbox') fn(el.checked, el);
    else if (el.type === 'file') fn(el.files, el);
    else fn(el.value, el);
  });
  root.addEventListener('scroll', e => {
    const el = e.target;
    if (el.dataset && el.dataset.page) scrollMemory[el.dataset.page] = el.scrollTop;
  }, true);
}

// ---------- Bausteine ----------
export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const I = {
  calendar: '<rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/>',
  book: '<path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/>',
  chart: '<path d="M12 20V10M18 20V4M6 20v-4"/>',
  gear: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/>',
  check: '<path d="M20 6 9 17l-5-5"/>',
  circle: '<circle cx="12" cy="12" r="9.5"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  minus: '<path d="M5 12h14"/>',
  x: '<path d="M18 6 6 18M6 6l12 12"/>',
  back: '<path d="m15 18-6-6 6-6"/>',
  chevron: '<path d="m9 18 6-6-6-6"/>',
  trash: '<path d="M3 6h18M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/>',
  share: '<path d="M4 12v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8M16 6l-4-4-4 4M12 2v13"/>',
  download: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3"/>',
  upload: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M17 8l-5-5-5 5M12 3v12"/>',
  clock: '<circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 2"/>',
  alert: '<path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0zM12 9v4M12 17h.01"/>',
  alertc: '<circle cx="12" cy="12" r="10"/><path d="M12 8v4M12 16h.01"/>',
  users: '<path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75"/>',
  userplus: '<path d="M16 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="8.5" cy="7" r="4"/><path d="M20 8v6M23 11h-6"/>',
  edit: '<path d="M12 20h9M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4z"/>',
  swap: '<path d="M17 1l4 4-4 4"/><path d="M3 11V9a4 4 0 0 1 4-4h14M7 23l-4-4 4-4"/><path d="M21 13v2a4 4 0 0 1-4 4H3"/>',
  undo: '<path d="M9 14 4 9l5-5"/><path d="M20 20v-7a4 4 0 0 0-4-4H4"/>',
  home: '<path d="m3 9 9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><path d="M9 22V12h6v10"/>',
  walk: '<path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z"/><circle cx="12" cy="10" r="3"/>',
  fork: '<path d="M7 2v5a2 2 0 0 0 4 0V2M9 2v20M17 22V2c-2 1.5-3 4-3 7v4h3"/>',
  layers: '<path d="M12 2 2 7l10 5 10-5-10-5zM2 17l10 5 10-5M2 12l10 5 10-5"/>',
  bag: '<path d="M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4zM3 6h18M16 10a4 4 0 0 1-8 0"/>',
  bulb: '<path d="M9 18h6M10 22h4M12 2a7 7 0 0 0-4 12.7V17h8v-2.3A7 7 0 0 0 12 2z"/>',
  search: '<circle cx="11" cy="11" r="8"/><path d="m21 21-4.35-4.35"/>',
  play: '<path d="M6 3l14 9-14 9z"/>',
  note: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6M16 13H8M16 17H8"/>',
  arrow: '<path d="M5 12h14M12 5l7 7-7 7"/>',
  turn: '<path d="m15 10 5 5-5 5"/><path d="M4 4v7a4 4 0 0 0 4 4h12"/>',
  more: '<circle cx="12" cy="12" r="9.5"/><path d="M8 12h.01M12 12h.01M16 12h.01"/>',
  leaf: '<path d="M11 20A7 7 0 0 1 9.8 6.1C15.5 5 17 4.48 19 2c1 2 2 4.18 2 8 0 5.5-4.78 10-10 10z"/><path d="M2 21c0-3 1.85-5.36 5.08-6"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"/>',
  tap: '<path d="M18 11V6a2 2 0 0 0-4 0v5M14 10V4a2 2 0 0 0-4 0v6M10 10.5V6a2 2 0 0 0-4 0v8"/><path d="M18 8a2 2 0 1 1 4 0v6a8 8 0 0 1-8 8h-2c-2.8 0-4.5-.86-5.99-2.34l-3.6-3.6a2 2 0 0 1 2.83-2.82L7 15"/>',
  library: '<path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z M8 7h8M8 11h6"/>',
  calplus: '<rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18M12 14v4M10 16h4"/>',
  refresh: '<path d="M1 4v6h6M23 20v-6h-6"/><path d="M20.49 9A9 9 0 0 0 5.64 5.64L1 10m22 4-4.64 4.36A9 9 0 0 1 3.51 15"/>',
  info: '<circle cx="12" cy="12" r="10"/><path d="M12 16v-4M12 8h.01"/>'
};
export function icon(name, cls = '') {
  return `<svg class="ic ${cls}" viewBox="0 0 24 24" aria-hidden="true">${I[name] || ''}</svg>`;
}
export function checkIcon(on, color = 'var(--accent)') {
  return on
    ? `<svg class="ic ck" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="10.5" fill="${color}" stroke="none"/><path d="m7.5 12.5 3 3 6-6.5" stroke="#fff" stroke-width="2.4" fill="none"/></svg>`
    : `<svg class="ic ck off" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="10"/></svg>`;
}

export function section({ header = '', footer = '', body = '', cls = '', plain = false } = {}) {
  if (!body && !header) return '';
  return `<section class="sec ${cls}">${header ? `<h3 class="sec-h">${header}</h3>` : ''}${plain ? body : `<div class="card">${body}</div>`}${footer ? `<div class="sec-f">${footer}</div>` : ''}</section>`;
}

export function row(inner, { a = null, cls = '', disabled = false, chevron = false, label = '' } = {}) {
  return `<div class="row ${a ? 'tap' : ''} ${cls} ${disabled ? 'disabled' : ''}" ${a ? `data-a="${a}" role="button" tabindex="0"` : ''} ${label ? `aria-label="${esc(label)}"` : ''}>${inner}${chevron ? icon('chevron', 'chev') : ''}</div>`;
}

export function linkRow(label, iconName, a, { destructive = false, disabled = false, muted = false, small = false } = {}) {
  return row(`${iconName ? icon(iconName) : ''}<span>${esc(label)}</span>`, { a, cls: `link ${destructive ? 'destr' : ''} ${muted ? 'muted' : ''} ${small ? 'small' : ''}`, disabled });
}

export function badge(text, color = 'var(--gray)', iconName = null) {
  return `<span class="badge" style="--c:${color}">${iconName ? icon(iconName) : ''}${esc(text)}</span>`;
}

export function freshnessBadge(f) {
  switch (f.k) {
    case 'until': return badge(`aufbrauchen bis ${WEEKDAY_SHORT[f.d]}`, 'var(--orange)', 'clock');
    case 'soon': return badge(`aufbrauchen bis ${WEEKDAY_SHORT[f.d]}`, 'var(--orange)', 'alertc');
    case 'lastDay': return badge('heute aufbrauchen', 'var(--red)', 'alertc');
    case 'overdue': return badge(`Frist war ${WEEKDAY_SHORT[f.d]}`, 'var(--red)', 'alert');
    default: return '';
  }
}

export function progress(value, total, color = 'var(--accent)') {
  const pct = total > 0 ? Math.max(0, Math.min(1, value / total)) * 100 : 0;
  return `<div class="prog"><div style="width:${pct.toFixed(1)}%;background:${color}"></div></div>`;
}

export function goalBar(title, value, goal, unit = '', mode = 'target', digits = 0) {
  let color = 'var(--gray)';
  if (goal > 0) {
    const r = value / goal;
    if (mode === 'maximum') color = r > 1 ? 'var(--red)' : 'var(--green)';
    else if (mode === 'minimum') color = r >= 1 ? 'var(--green)' : r >= 0.8 ? 'var(--orange)' : 'var(--red)';
    else color = r < 0.85 ? 'var(--orange)' : r > 1.15 ? 'var(--red)' : 'var(--green)';
  }
  const prefix = mode === 'minimum' ? 'min. ' : mode === 'maximum' ? 'max. ' : '';
  return row(`<div class="goal"><div class="line"><span>${esc(title)}</span><span class="num" style="color:${color}">${Fmt.number(value, digits)} / ${prefix}${Fmt.number(goal, digits)}${esc(unit)}</span></div>${progress(Math.min(value, goal * 1.5), Math.max(goal * 1.5, 0.001), color)}</div>`);
}

export function seg(options, current, onSelect, cls = '') {
  return `<div class="seg ${cls}" role="tablist">${options.map(o =>
    `<button class="${o.value === current ? 'on' : ''}" data-a="${act(() => onSelect(o.value))}" role="tab" aria-selected="${o.value === current}">${esc(o.label)}</button>`).join('')}</div>`;
}

export function switchRow(label, on, onToggle, sub = '') {
  return row(`<div class="grow">${esc(label)}${sub ? `<div class="sub">${esc(sub)}</div>` : ''}</div><span class="switch ${on ? 'on' : ''}"><i></i></span>`,
    { a: act(() => onToggle(!on)), label });
}

export function stepper(labelHtml, onMinus, onPlus, { minusDisabled = false, plusDisabled = false } = {}) {
  return `<div class="stepper-row"><div class="grow">${labelHtml}</div><div class="stepper"><button ${minusDisabled ? 'disabled' : ''} data-a="${act(onMinus)}" aria-label="weniger">${icon('minus')}</button><button ${plusDisabled ? 'disabled' : ''} data-a="${act(onPlus)}" aria-label="mehr">${icon('plus')}</button></div></div>`;
}

export function itemRow(name, amountText) {
  return row(`<span class="grow">${esc(name)}</span><span class="muted num">${esc(amountText)}</span>`, { cls: 'small' });
}

export function macroLine(n) {
  return `<div class="cap num">${Fmt.number(n.kcal)} kcal · ${Fmt.number(n.protein)} g Protein</div>`;
}

export function navBtn(content, a, { label = '', bold = false, disabled = false } = {}) {
  return `<button class="navbtn ${bold ? 'bold' : ''}" ${disabled ? 'disabled' : ''} data-a="${a}" ${label ? `aria-label="${esc(label)}"` : ''}>${content}</button>`;
}

export function empty(text, iconName = 'info') {
  return `<div class="empty">${icon(iconName)}<p>${esc(text)}</p></div>`;
}

// ---------- Teilen / Dateien ----------
export async function shareText(text, title = 'Essenplan') {
  try {
    if (navigator.share) { await navigator.share({ title, text }); return; }
  } catch (e) { if (e.name === 'AbortError') return; }
  try { await navigator.clipboard.writeText(text); toast('In die Zwischenablage kopiert'); }
  catch { toast('Teilen ist hier nicht möglich'); }
}

export async function shareFile(name, text, mime) {
  const file = new File([text], name, { type: mime });
  try {
    if (navigator.canShare && navigator.canShare({ files: [file] })) { await navigator.share({ files: [file], title: name }); return; }
  } catch (e) { if (e.name === 'AbortError') return; }
  const url = URL.createObjectURL(file);
  const a = document.createElement('a');
  a.href = url; a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}
