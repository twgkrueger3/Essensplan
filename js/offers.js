// ALDI-SÜD-Angebote: lädt data/angebote.json (wöchentlich per GitHub Action erzeugt),
// gleicht sie mit dem Einkaufszettel ab und zeigt sie als eigene Seite an.
import { Cal, Fmt, deCompare } from './model.js';
import { ui, VIEWS, act, render, push, esc, icon as uiIcon, section, row, empty, seg } from './ui.js';
import { store } from './instance.js';
import { phaseOf } from './engine.js';
import { PHASE } from './model.js';
import './views-week.js';

const TAG = '<path d="M20.59 13.41 13.42 20.58a2 2 0 0 1-2.83 0L2 12V2h10l8.59 8.59a2 2 0 0 1 0 2.82z"/><path d="M7 7h.01"/>';
const icon = (name, cls = '') => name === 'tag' ? `<svg class="ic ${cls}" viewBox="0 0 24 24" aria-hidden="true">${TAG}</svg>` : uiIcon(name, cls);
const badge = (text, color = 'var(--gray)', iconName = null) =>
  `<span class="badge" style="--c:${color}">${iconName ? icon(iconName) : ''}${esc(text)}</span>`;

// Eigene Styles, damit styles.css unverändert bleiben kann
if (typeof document !== 'undefined' && !document.getElementById('offers-css')) {
  const st = document.createElement('style');
  st.id = 'offers-css';
  st.textContent = '.offerseg{padding:4px 16px 10px}.oldp{font-size:12px;font-weight:400;margin-left:4px}.row .badge+.cap1{margin-top:2px}.sec-f a{color:var(--accent)}';
  document.head.appendChild(st);
}

const URL_DATA = './data/angebote.json';
const CACHE_KEY = 'essenplan.angebote.v1';
export const ALDI_URL = 'https://www.aldi-sued.de/angebote';

// Süßwaren & Co. tauchen in der Liste auf, werden aber nicht mit Zutaten abgeglichen
// („Milch Mäuse“ ist keine Milch).
const NO_MATCH_CATEGORY = /schokolade|pralinen|süßwaren|bonbons|kaugummi|gebäck|eis\b|desserts|wein|sekt|bier|spirituosen|erfrischungsgetränke|getränke|fruchtsäfte/i;
const STOP = new Set(('frisch frische frischer tk bio gehackt gerieben gemahlen ganz ganze klein kleine groß große rot rote roter grün grüne grüner gelb gelbe '
  + 'weiß weiße weißer schwarz schwarze fein feine grob natur light extra vergine dose glas packung stück scheiben würfel getrocknet geräuchert '
  + 'gekocht roh mehlig festkochend vorwiegend sorten versch oder und mit ohne für aus vom von der die das je bzw').split(' '));

/** Manche Prospekt-Artikel haben keine Warengruppe – grob nach dem Namen einordnen. */
function guessCategory(t) {
  if (/hähnchen|huhn|pute|geflügel|ente|gans/i.test(t)) return 'Geflügel frisch';
  if (/rind|schwein|lamm|kalb|gyros|ribs|hack|fleisch|bacon|schinken|braten|roastbeef|filet|wurst/i.test(t)) return 'Fleisch & Wurst';
  if (/lachs|fisch|forelle|garnele|thunfisch/i.test(t)) return 'Fisch frisch';
  if (/cola|fanta|sprite|limo|pils|bier|wasser|saft/i.test(t)) return 'Getränke';
  return null;
}

export const offers = { data: null, loading: false, error: null };

function setData(d) {
  if (!d || !Array.isArray(d.offers)) return false;
  for (const o of d.offers) {
    o._tokens = tokens(`${o.t} ${o.b || ''}`);
    if (!o.c) o.c = guessCategory(o.t);
  }
  offers.data = d;
  return true;
}

/** Erst den gespeicherten Stand zeigen, dann im Hintergrund aktualisieren. */
export async function loadOffers() {
  if (!offers.data) {
    try { setData(JSON.parse(localStorage.getItem(CACHE_KEY) || 'null')); } catch { /* egal */ }
  }
  if (offers.loading) return;
  offers.loading = true;
  try {
    const res = await fetch(URL_DATA, { cache: 'no-cache' });
    if (res.ok) {
      const d = await res.json();
      if (setData(d)) {
        offers.error = null;
        try { localStorage.setItem(CACHE_KEY, JSON.stringify(d, (k, v) => k === '_tokens' ? undefined : v)); } catch { /* voll */ }
      }
    } else if (!offers.data) offers.error = res.status === 404 ? 'Noch keine Angebotsdaten vorhanden.' : `Fehler ${res.status}`;
  } catch {
    if (!offers.data) offers.error = 'Offline – keine Angebotsdaten.';
  } finally {
    offers.loading = false;
    render();
  }
}

// ---------- Abgleich ----------

const fold = s => s.toLowerCase().normalize('NFC');
function stem(w) {
  if (w.length > 5) return w.replace(/(en|n|e|s)$/, '');
  return w;
}
export function tokens(text) {
  return fold(text).split(/[^a-zäöüß]+/).filter(w => w.length >= 3 && !STOP.has(w));
}

/** Passt ein Zutaten-Wort zu einem Wort aus dem Angebot? Auch Wortbestandteile („Lachs“ ↔ „Lachsfilet“). */
function wordMatch(ing, off) {
  if (ing === off || stem(ing) === stem(off)) return true;
  return rawMatch(ing, off) || rawMatch(stem(ing), stem(off));
}
// Im Deutschen bestimmt der letzte Wortteil, was etwas ist: „Hirtenkäse“ ist Käse, „Apfelsaft“ kein Apfel.
// Vorne passende Wörter zählen deshalb nur mit einer Form-Endung wie „Lachsfilet“.
const FORM_ENDINGS = /^(filet|filets|steak|steaks|würfel|scheiben|stücke|brust|brüste|keule|keulen|schenkel|flügel|portion|portionen|kerne|sticks|streifen|hack|geschnetzeltes)$/;
function rawMatch(ing, off) {
  if (ing.length >= 4 && off.endsWith(ing) && off.length - ing.length >= 3) return true;
  return ing.length >= 4 && off.startsWith(ing) && FORM_ENDINGS.test(off.slice(ing.length));
}

/** Angebote, die zwischen heute und dem Ende der Einkaufswoche gelten. */
export function activeOffers(weekStart = null) {
  const d = offers.data;
  if (!d) return [];
  const today = Cal.key(new Date());
  const until = weekStart ? Cal.key(Cal.add(weekStart, 6)) : null;
  return d.offers.filter(o => o.to >= today && (!until || o.from <= until));
}

/** Liefert die passenden Angebote für einen Zutatennamen. */
export function matchOffers(name, list) {
  const words = tokens(name);
  if (!words.length) return [];
  return list.filter(o => !(o.c && NO_MATCH_CATEGORY.test(o.c))
    && words.some(w => o._tokens.some(t => wordMatch(w, t))));
}

// ---------- Darstellung ----------

const shortDay = key => { const d = Cal.fromKey(key); return `${['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'][d.getDay()]}. ${d.getDate()}.${d.getMonth() + 1}.`; };

export function offerPrice(o) {
  return `${Fmt.euro(o.p)}${o.r ? ` <span class="muted strike oldp">${Fmt.euro(o.r)}</span>` : ''}`;
}
export function offerWhen(o) {
  const today = Cal.key(new Date());
  return o.from > today ? `ab ${shortDay(o.from)}` : `bis ${shortDay(o.to)}`;
}

export function offerBadge(list) {
  if (!list.length) return '';
  const best = list.reduce((a, b) => ((b.d || 0) > (a.d || 0) ? b : a));
  return badge(list.length > 1 ? `${list.length} Angebote` : (best.d ? `Angebot −${best.d} %` : 'Angebot'), 'var(--orange)', 'tag');
}

function offerRow(o, matchedBy = null) {
  const meta = [o.b, o.s].filter(Boolean).join(' · ');
  return row(`<div class="grow"><div class="medium">${esc(o.t)}</div>${meta ? `<div class="cap1">${esc(meta)}</div>` : ''}
    <div class="badges" style="margin-top:4px">${o.d ? badge(`−${o.d} %`, 'var(--red)') : ''}${badge(offerWhen(o), o.from > Cal.key(new Date()) ? 'var(--blue)' : 'var(--gray)')}${matchedBy ? badge(matchedBy, 'var(--orange)', 'tag') : ''}</div></div>
    <div class="right"><div class="num semi">${offerPrice(o)}</div>${o.bp ? `<div class="cap">${esc(o.bp)}</div>` : ''}</div>`, { cls: 'top' });
}

function standLine() {
  const d = offers.data;
  if (!d) return '';
  const at = new Date(d.fetchedAt);
  return `Stand: ${Cal.dateTime(at)} · Quelle: ALDI-SÜD-Prospekt. Preise und Verfügbarkeit ohne Gewähr – bitte vor dem Einkauf auf <a href="${ALDI_URL}" target="_blank" rel="noopener">aldi-sued.de</a> prüfen.`;
}

/** Seite „Angebote“. p.lines: Namen der Einkaufszettel-Positionen (optional), p.startKey: Einkaufswoche. */
VIEWS.offers = pg => {
  if (!offers.data && !offers.loading && !offers.error) loadOffers();
  const s = pg.s;
  const title = 'ALDI-Angebote';
  if (!offers.data) {
    return { title, body: empty(offers.loading ? 'Angebote werden geladen …' : (offers.error || 'Keine Angebotsdaten.'), 'info')
      + section({ body: row(`<a class="grow" href="${ALDI_URL}" target="_blank" rel="noopener">Angebote auf aldi-sued.de öffnen</a>`) }) };
  }
  const start = pg.p.startKey ? Cal.fromKey(pg.p.startKey) : null;
  const list = activeOffers(start);
  const names = pg.p.lines || [];
  const matched = new Map();
  for (const n of names) for (const o of matchOffers(n, list)) {
    if (!matched.has(o.id)) matched.set(o.id, n);
  }
  const mode = s.mode || (matched.size ? 'match' : 'all');
  const q = fold((s.search || '').trim());

  let body = '';
  if (names.length) {
    body += `<div class="offerseg">${seg([{ label: `Für meinen Zettel (${matched.size})`, value: 'match' }, { label: `Alle (${list.length})`, value: 'all' }], mode, m => { s.mode = m; render(); })}</div>`;
  }
  body += `<div class="searchbar">${icon('search')}<input type="search" data-key="search-${pg.uid}" placeholder="Angebot suchen" value="${esc(s.search || '')}" data-in="${act(v => { s.search = v; render(); })}" autocomplete="off" autocorrect="off" spellcheck="false"></div>`;

  let shown = (mode === 'match' && names.length) ? list.filter(o => matched.has(o.id)) : list;
  if (q) shown = shown.filter(o => fold(`${o.t} ${o.b || ''} ${o.c || ''}`).includes(q));

  if (!shown.length) {
    body += empty(mode === 'match' && !q ? 'Keine Zutat vom Einkaufszettel ist gerade im Angebot.' : 'Nichts gefunden.', 'info');
  } else if (mode === 'match' && names.length) {
    const byLine = new Map();
    for (const o of shown) { const n = matched.get(o.id); (byLine.get(n) || byLine.set(n, []).get(n)).push(o); }
    for (const [n, os] of [...byLine].sort((a, b) => deCompare(a[0], b[0]))) {
      body += section({ header: esc(n), body: os.map(o => offerRow(o)).join('') });
    }
  } else {
    const byCat = new Map();
    for (const o of shown) { const c = o.c || 'Sonstiges'; (byCat.get(c) || byCat.set(c, []).get(c)).push(o); }
    for (const [c, os] of [...byCat].sort((a, b) => deCompare(a[0], b[0]))) {
      body += section({ header: esc(c), body: os.map(o => offerRow(o, matched.has(o.id) ? matched.get(o.id) : null)).join('') });
    }
  }
  body += `<div class="sec-f" style="padding:0 20px 24px">${standLine()}</div>`;
  return { title, body };
};

/** Zeile für den Einkaufszettel, die zur Angebotsseite führt. */
export function offersLink(startKey, lineNames) {
  if (!offers.data && !offers.loading && !offers.error) loadOffers();
  const list = activeOffers(Cal.fromKey(startKey));
  const n = new Set(lineNames.flatMap(nm => matchOffers(nm, list).map(o => o.id))).size;
  const label = offers.data ? (n ? `${n} passende ALDI-Angebote` : 'ALDI-Angebote ansehen') : 'ALDI-Angebote';
  return row(`${icon('tag')}<span class="grow">${esc(label)}</span>${n ? badge(String(n), 'var(--orange)') : ''}`, {
    a: act(() => push('offers', { startKey, lines: lineNames })), cls: 'link', chevron: true
  });
}

// ---------- Einbindung in den Einkaufszettel ----------
// Ergänzt die fertige Seite „Woche“ in der Phase Einkaufen um die Angebotszeile und die Etiketten,
// ohne views-week.js zu ändern.
const baseWeekRoot = VIEWS.weekRoot;
VIEWS.weekRoot = pg => {
  const r = baseWeekRoot(pg);
  try {
    const start = store.weekStart(ui.weekOffset ?? store.activeWeekOffset());
    const e = store.engine(start);
    if (!e || phaseOf(e.state) !== PHASE.shop || typeof r.body !== 'string') return r;
    const lines = e.shoppingList(store.bulkWeeks(e.state)).flatMap(x => x.lines);
    const open = lines.filter(l => !e.state.checked.includes(l.key));
    let body = r.body;
    const deals = offers.data ? activeOffers(start) : [];
    if (deals.length) {
      for (const l of open) {
        const b = offerBadge(matchOffers(l.name, deals));
        if (b) body = body.split(`<div class="">${esc(l.name)}</div><div class="cap1">`).join(`<div class="">${esc(l.name)}</div>${b}<div class="cap1">`);
      }
    }
    const cut = body.indexOf('</section>');
    if (cut >= 0) body = body.slice(0, cut + 10) + section({ body: offersLink(Cal.key(start), open.map(l => l.name)) }) + body.slice(cut + 10);
    return { ...r, body };
  } catch (err) {
    console.warn('Angebote:', err);
    return r;
  }
};
