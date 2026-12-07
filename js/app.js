// App-Hülle: Onboarding, Tabs, Navigationsleisten, Sheets, Aktionsblätter, Offline
import { store } from './instance.js';
import { ui, VIEWS, act, render, pop, closeModal, setRender, paint, resetHandlers, installEvents, esc, icon, navBtn } from './ui.js';
import './views-week.js';
import './offers.js';
import './views-stock.js';
import { excelInput, restoreInput, requestWakeLock } from './views-other.js';

const root = document.getElementById('app');

const TABS = [
  { id: 'week', label: 'Woche', icon: 'calendar' },
  { id: 'dishes', label: 'Rezepte', icon: 'book' },
  { id: 'stats', label: 'Statistik', icon: 'chart' }
];

function navBar(v, backLabel) {
  const left = backLabel ? navBtn(`${icon('back')}<span>${esc(backLabel)}</span>`, act(pop), { label: 'Zurück' }) : (v.left || '');
  return `<header class="nav"><div class="nav-l">${left}</div><div class="nav-t">${esc(v.title || '')}</div><div class="nav-r">${v.right || ''}</div></header>`;
}

function pageHTML(pg, backLabel) {
  const v = VIEWS[pg.view](pg);
  return `${navBar(v, backLabel)}${v.top ? `<div class="topbar">${v.top}</div>` : ''}<main class="scroll" data-page="${pg.uid}">${v.body || ''}<div class="endpad"></div></main>${v.bottom ? `<div class="bottombar">${v.bottom}</div>` : ''}`;
}

function onboarding() {
  return `<div class="screen onboarding" data-key="onboarding"><main class="scroll" data-page="onb"><div class="onb">
    <div class="logo">${icon('fork')}</div>
    <h1>Essenplan</h1>
    <p class="sub">Importiere deine beiden Excel-Pläne (Herbst/Winter und Frühling/Sommer). Lege sie dazu in die Dateien-App oder in iCloud Drive und wähle beide auf einmal aus.</p>
    ${store.isImporting
      ? '<div class="line center"><span class="spinner"></span><span class="muted">Lese Excel …</span></div>'
      : excelInput('Excel-Dateien auswählen', 'primary big wide filebtn')}
    ${store.importStatus ? `<p class="cap pre center">${esc(store.importStatus)}</p>` : ''}
    <div class="onb-alt">${restoreInput('Sicherung wiederherstellen', 'plainbtn accent filebtn')}</div>
  </div></main></div>`;
}

function buildApp() {
  if (!store.library) return onboarding() + overlays();
  const stack = ui.stacks[ui.tab];
  const pg = stack.length ? stack[stack.length - 1] : ui.roots[ui.tab];
  const backLabel = stack.length ? 'Zurück' : null;
  let html = `<div class="screen" data-key="tab-${ui.tab}">${pageHTML(pg, backLabel)}</div>`;
  html += `<nav class="tabbar">${TABS.map(t => `<button class="${t.id === ui.tab ? 'on' : ''}" data-a="${act(() => {
    if (ui.tab === t.id) ui.stacks[t.id] = []; else ui.tab = t.id;
    render();
  })}">${icon(t.icon)}<span>${t.label}</span></button>`).join('')}</nav>`;
  return html + overlays();
}

function overlays() {
  let html = '';
  ui.modals.forEach((m, i) => {
    const top = m.pages[m.pages.length - 1];
    const backLabel = m.pages.length > 1 ? 'Zurück' : null;
    const isTop = i === ui.modals.length - 1;
    html += `<div class="modal ${m.full ? 'full' : ''}" data-key="${m.uid}"><div class="backdrop" ${isTop && !m.full ? `data-a="${act(closeModal)}"` : ''}></div><div class="sheet">${pageHTML(top, backLabel)}</div></div>`;
  });
  if (ui.sheet) {
    const close = act(() => { ui.sheet = null; render(); });
    html += `<div class="asheet-layer" data-key="asheet"><div class="backdrop" data-a="${close}"></div><div class="asheet">
      <div class="asheet-group">${ui.sheet.title ? `<div class="asheet-title">${esc(ui.sheet.title)}</div>` : ''}${ui.sheet.actions.map(a =>
        `<button class="${a.destructive ? 'destr' : ''}" data-a="${act(() => { ui.sheet = null; a.fn(); render(); })}">${esc(a.label)}</button>`).join('')}</div>
      <div class="asheet-group"><button class="bold" data-a="${close}">Abbrechen</button></div></div></div>`;
  }
  if (ui.toast) html += `<div class="toast" data-key="toast">${esc(ui.toast)}</div>`;
  return html;
}

setRender(() => {
  resetHandlers();
  const html = buildApp();
  paint(root, html);
});
installEvents(root);
store.onChange(render);

// Tastatur: Enter in Textfeldern schließt die Tastatur
root.addEventListener('keydown', e => {
  if (e.key === 'Enter' && e.target.tagName === 'INPUT' && e.target.type !== 'file') e.target.blur();
});

// Neu zeichnen, wenn die App wieder in den Vordergrund kommt (neuer Tag, neue Woche)
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') {
    if (ui.modals.some(m => m.pages.some(p => p.view === 'cooking'))) requestWakeLock();
    render();
  }
});

render();

// Speicher dauerhaft anfordern (Safari löscht sonst ggf. Daten nach längerer Nichtnutzung)
if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});

// Offline-Betrieb
if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  window.addEventListener('load', () => navigator.serviceWorker.register('./sw.js').catch(() => {}));
}
