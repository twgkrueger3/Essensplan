// Tab „Woche“: Planen → Einkaufen → Vorbereiten → Woche, Tagesansicht, Gerichtswahl, Gäste, Feedback
import { store } from './instance.js';
import {
  Cal, Fmt, WEEKDAY_SHORT, WEEKDAY_LONG, SEASONS, SEASON_TITLE, PHASES, PHASE, MEAL_TITLE, MEALS,
  HUNGER_TITLES, nameKey, uuid, deCompare
} from './model.js';
import { phaseOf, stepsFor, bookSource } from './engine.js';
import {
  ui, VIEWS, act, render, push, pop, openModal, closeModal, actionSheet, toast, esc, icon, checkIcon, section, row,
  linkRow, badge, freshnessBadge, progress, goalBar, seg, switchRow, stepper, itemRow, macroLine, navBtn, empty, shareText
} from './ui.js';

export const gearButton = () => navBtn(icon('gear'), act(() => openModal('settings')), { label: 'Einstellungen' });
const startOf = key => Cal.fromKey(key);

function phaseBar(current, onSelect) {
  return `<div class="phasebar">${PHASES.map((t, i) =>
    `<button class="${i <= current ? 'done' : ''} ${i === current ? 'cur' : ''}" data-a="${act(() => onSelect(i))}" aria-label="${t}${i === current ? ', aktuell' : ''}"><i></i><span>${t}</span></button>`).join('')}</div>`;
}

export function nextStepBar(title, note, onTap, iconName = 'arrow') {
  return `<div class="nextstep">${note ? `<p>${esc(note)}</p>` : ''}<button class="primary big" data-a="${act(onTap)}">${esc(title)}${icon(iconName)}</button></div>`;
}

// ================= Woche (Wurzel) =================

VIEWS.weekRoot = pg => {
  const offset = ui.weekOffset ?? store.activeWeekOffset();
  const start = store.weekStart(offset);
  const e = store.engine(start);
  const prefix = offset === 0 ? 'Diese Woche' : offset === 1 ? 'Nächste Woche' : 'Woche';
  const left = navBtn(icon('calendar'), act(() => actionSheet('Woche wechseln', [
    { label: 'Diese Woche', fn: () => { ui.weekOffset = 0; } },
    { label: 'Nächste Woche', fn: () => { ui.weekOffset = 1; } },
    ...(ui.weekOffset != null ? [{ label: 'Automatisch', fn: () => { ui.weekOffset = null; } }] : [])
  ])), { label: 'Woche wechseln' });
  const base = { title: `${prefix} · ab ${Cal.shortDate(start)}`, left, right: gearButton() };
  if (!e) return { ...base, body: empty('Keine Daten', 'info') };
  const phase = phaseOf(e.state);
  const top = phaseBar(phase, p => store.setPhase(start, p));
  let content;
  if (phase === PHASE.plan) content = planPhase(start, e);
  else if (phase === PHASE.shop) content = shopPhase(start, e);
  else if (phase === PHASE.prep) content = prepPhase(start, e);
  else content = cookWeek(pg, start, e, offset === 0, () => {
    store.setPhase(store.weekStart(1), PHASE.plan);
    ui.weekOffset = null;
  });
  return { ...base, top, ...content };
};

// ----- Schritt 1: Planen -----

function planPhase(start, e) {
  const s = e.state;
  const rotation = store.weekNumber(start);
  const numbers = store.library.weeks.filter(w => w.season === s.season).map(w => w.number).sort((a, b) => a - b);
  const chips = numbers.map(n => {
    const sel = n === s.weekNumber;
    return `<button class="wchip ${sel ? 'sel' : ''} ${n === rotation && !sel ? 'due' : ''}" data-a="${act(() => { if (!sel) store.setWeekTemplate(start, s.season, n); })}" aria-label="Woche ${n}${n === rotation ? ', laut Reihenfolge dran' : ''}"><small>Woche</small><b>${n}</b><em>${n === rotation ? 'DRAN' : '&nbsp;'}</em></button>`;
  }).join('');
  const seasons = SEASONS.filter(x => store.importedSeasons.has(x));
  const seasonFooter = seasons.length > 1
    ? `<button class="inline-link" data-a="${act(() => actionSheet('Saison wechseln', seasons.map(x => ({ label: SEASON_TITLE[x], fn: () => store.setWeekTemplate(start, x, 1) }))))}">${esc(SEASON_TITLE[s.season])} · Saison wechseln</button>`
    : esc(SEASON_TITLE[s.season]);

  let body = section({
    body: `<div class="pad"><h2>${s.weekNumber === rotation ? `Woche ${rotation} ist dran` : `Woche ${s.weekNumber} gewählt`}</h2><div class="chips">${chips}</div>${s.weekNumber !== rotation ? `<p class="cap">Laut Reihenfolge wäre Woche ${rotation} dran.</p>` : ''}</div>`,
    footer: seasonFooter
  });

  const rows = [];
  for (let day = 0; day < 7; day++) {
    const mode = e.dinnerMode(day);
    const entry = e.plannedEntry(day);
    const dish = entry && e.dishFor(entry);
    let dishText = 'kein Gericht geplant';
    if (dish) dishText = (entry.days === 2 && day === entry.plannedDay + 1) ? `${dish.name} (2. Tag)` : dish.name;
    const n = e.dinnerGuestCount(day);
    rows.push(row(`<div class="col">
      <div class="line"><b class="dl">${WEEKDAY_SHORT[day]}</b><span class="grow medium ${mode === 'away' ? 'strike muted' : ''}">${esc(dishText)}</span></div>
      ${seg([{ label: 'Zuhause', value: 'home' }, { label: 'Auswärts', value: 'away' }, { label: 'Gäste', value: 'guests' }], mode, m => store.setDinnerMode(start, day, m))}
      ${mode === 'guests' ? stepper(`<span class="guests">${icon('users')} ${n} ${n === 1 ? 'Gast' : 'Gäste'}</span>`,
        () => store.setGuestCount(start, day, n - 1), () => store.setGuestCount(start, day, n + 1), { minusDisabled: n <= 1, plusDisabled: n >= 8 }) : ''}
    </div>`));
  }
  body += section({
    header: 'Abendessen – wer isst mit?', body: rows.join(''),
    footer: 'Frühstück und Mittag bleiben wie geplant. Auswärts streicht das geplante Gericht, Gäste erhöhen die Mengen.'
  });

  if (s.weekNumber === 1) {
    body += section({
      body: switchRow(`Großeinkauf: Haltbares für Woche 2–${store.weekCount}`, s.bulkShopping, on => store.updateWeek(start, x => { x.bulkShopping = on; })),
      footer: `Alles ab ${store.library.bulkShelfThreshold ?? 35} Tagen Haltbarkeit kommt schon diese Woche auf den Zettel.`
    });
  }

  const away = [], guests = [];
  for (let d = 0; d < 7; d++) {
    if (e.dinnerMode(d) === 'away') away.push(WEEKDAY_SHORT[d]);
    if (e.dinnerMode(d) === 'guests') guests.push(`${WEEKDAY_SHORT[d]} +${e.dinnerGuestCount(d)}`);
  }
  const parts = [];
  if (away.length) parts.push('Auswärts: ' + away.join(', '));
  if (guests.length) parts.push('Gäste: ' + guests.join(', '));
  const summary = parts.length ? parts.join(' · ') : 'Alle Abende zuhause';
  return { body, bottom: nextStepBar('Einkaufszettel erstellen', summary, () => store.setPhase(start, PHASE.shop)) };
}

// ----- Schritt 2: Einkaufen -----

function shopPhase(start, e) {
  const s = e.state;
  const { sections, fromStock, bulk } = store.shoppingPlan(start, e);
  const all = sections.flatMap(x => x.lines);
  const checkedCount = all.filter(l => s.checked.includes(l.key)).length;
  const total = all.reduce((a, l) => a + l.cost, 0);
  const hide = !!ui.hideChecked;
  const overhang = all.filter(l => !l.pieces).reduce((a, l) => a + (l.pack.extra || 0), 0);

  let body = section({
    body: `<div class="pad">
      <div class="line top"><div class="grow"><h2>Einkaufszettel</h2><div class="sub">Woche ${s.weekNumber}${bulk.length ? ' · Großeinkauf' : ''}</div></div>
      <div class="right"><div class="h3 num">${Fmt.euro(total)}</div><div class="cap">ganze Packungen</div></div></div>
      ${progress(checkedCount, Math.max(all.length, 1))}
      <div class="cap">${checkedCount} von ${all.length} erledigt · sortiert nach Laufweg · Vorrat ist abgezogen</div></div>`
      + switchRow('Abgehakte ausblenden', hide, on => { ui.hideChecked = on; render(); })
  });

  for (const sec of sections) {
    const lines = sec.lines.filter(l => !hide || !s.checked.includes(l.key));
    if (!lines.length) continue;
    body += section({
      header: esc(sec.category),
      body: lines.map(l => {
        const checked = s.checked.includes(l.key);
        const pk = l.pack;
        const info = [];
        if (l.amount > 0 && (pk.packed || l.inStock > 0)) info.push(`gebraucht ${Fmt.amount(l.amount, l.pieces)}`);
        if (l.inStock > 0) info.push(`${Fmt.amount(l.inStock, l.pieces)} im Vorrat`);
        if (pk.pieceWeight && !l.pieces) info.push(`Stück à ~${Fmt.number(pk.pieceWeight)} g`);
        const open = ui.packOpen === l.key && pk.alts.length > 1;
        let right = '';
        if (l.amount > 0) right += `<div class="num">${esc(pk.label)}</div>`;
        if (pk.extra > 0.5) right += `<div>${badge(`+${Fmt.amount(pk.extra, l.pieces)} → Vorrat`, 'var(--blue)')}</div>`;
        if (l.untracked) right += `<div class="cap">${l.amount > 0 ? '+ nach Bedarf' : 'nach Bedarf'}</div>`;
        if (pk.alts.length > 1 && !checked) right += `<button class="inline-link small" data-a="${act(() => { ui.packOpen = open ? null : l.key; render(); })}">${open ? 'fertig' : 'Packung ändern'}</button>`;
        let inner = `${checkIcon(checked)}<div class="grow"><div class="${checked ? 'strike muted' : ''}">${esc(l.name)}</div><div class="cap1">${esc([...l.sources].sort().join(', '))}</div>${info.length ? `<div class="cap">${esc(info.join(' · '))}</div>` : ''}`;
        if (open) inner += `<div class="quick packalts">${pk.alts.map((a, i) => `<button class="${i === pk.idx ? 'on' : ''}" data-a="${act(() => store.setPackChoice(start, l.key, i))}">${esc(a.label)}${a.extra > 0.5 ? ` (+${Fmt.amount(a.extra, l.pieces)})` : ''}</button>`).join('')}</div>`;
        inner += `</div><div class="right ${checked ? 'muted' : ''}">${right}</div>`;
        return row(inner, { a: act(() => store.toggleShoppingItem(start, l.key)), cls: 'top', label: l.name });
      }).join('')
    });
  }

  if (fromStock.length) {
    body += section({
      header: 'Schon im Vorrat · nicht kaufen',
      body: fromStock.map(l => row(`${icon('bag', 'accent')}<div class="grow"><div>${esc(l.name)}</div><div class="cap">gebraucht ${Fmt.amount(l.amount, l.pieces)} · ${Fmt.amount(l.inStock, l.pieces)} im Vorrat</div></div><span class="semi accent small">reicht</span>`)).join('')
    });
  }

  const shareList = () => {
    const out = [];
    for (const sec of sections) {
      const open = sec.lines.filter(l => !s.checked.includes(l.key));
      if (!open.length) continue;
      out.push(sec.category.toUpperCase());
      for (const l of open) out.push(`– ${l.name}: ${l.amount > 0 ? l.pack.label : 'nach Bedarf'}`);
      out.push('');
    }
    shareText(out.join('\n'), 'Einkaufszettel');
  };
  body += section({
    body: linkRow('Vorrat ansehen', 'bag', act(() => push('stock', {})))
      + linkRow('Liste teilen', 'share', act(shareList))
      + linkRow('Alle Haken entfernen', 'undo', act(() => { if (confirm('Alle Haken auf dem Einkaufszettel entfernen?')) store.updateWeek(start, x => { x.checked = []; x.checkedDates = {}; }); }), { destructive: true })
  });
  const hasPrep = e.prepTasks().length > 0;
  const note = overhang > 0.5 ? `Danach im Vorrat: ${Fmt.amount(overhang, false)} Überhang aus Packungen` : null;
  return { body, bottom: nextStepBar('Einkauf erledigt', note, () => store.setPhase(start, hasPrep ? PHASE.prep : PHASE.week), 'check') };
}

// ----- Schritt 3: Vorbereiten -----

function prepPhase(start, e) {
  const tasks = e.prepTasks();
  const open = tasks.filter(t => !e.state.prepDone.includes(t.key)).length;
  let body = section({ body: `<div class="pad"><h2>Vorbereiten</h2><div class="sub">Diese Dinge einmal für die ganze Woche machen.</div></div>` });
  if (!tasks.length) body += section({ body: row('<span class="muted">Diese Woche gibt es nichts vorzubereiten.</span>') });
  for (const t of tasks) {
    const done = e.state.prepDone.includes(t.key);
    body += section({
      body: row(`${checkIcon(done)}<div class="grow ${done ? 'muted' : ''}">
        <div class="line"><b class="grow ${done ? 'strike' : ''}">${esc(t.name)}</b>${t.amount > 0 ? `<span class="num semi muted">${Fmt.amount(t.amount, false)}</span>` : ''}</div>
        <div class="cap">Für ${esc(t.usedFor.join(', '))}</div>
        ${t.components.length ? `<div class="comps">${t.components.map(c => `<div class="line"><span class="grow">${esc(c.name)}</span><span class="num">${c.amount > 0 ? Fmt.amount(c.amount, c.pieces) : 'nach Bedarf'}</span></div>`).join('')}</div>` : ''}
      </div>`, { a: act(() => store.togglePrep(start, t.key)), cls: 'top', label: t.name })
    });
  }
  return {
    body,
    bottom: nextStepBar('Woche starten', open > 0 ? `Noch ${open} offen – du kannst auch später weitermachen.` : 'Alles vorbereitet.', () => store.setPhase(start, PHASE.week))
  };
}

// ----- Schritt 4: Woche -----

function extraText(x) {
  if (x.amount != null && x.amount > 0) return `${Fmt.amount(x.amount, x.pieces)} ${x.baseName} extra kochen – für ${x.followName}`;
  return `${x.baseName} extra kochen – für ${x.followName}`;
}

function couplingBadge(c) {
  switch (c.k) {
    case 'ideal': return badge(`heute ideal · Rest von ${c.source}`, 'var(--accent)', 'turn');
    case 'waiting': return badge(`erst nach einem Gericht mit ${c.base}`, 'var(--orange)', 'clock');
    case 'tooLate': return badge(`Rest von ${c.source} zu alt`, 'var(--orange)', 'alert');
    default: return '';
  }
}

export function hintBanner(note) {
  return row(`${icon('note')}<span><b>Hinweis vom letzten Mal:</b> ${esc(note.text)}</span>`, { cls: 'hint small' });
}

/** Dezente Links zu Rezept und Anmerkungen. */
export function recipeLinks(dish, portions = 1) {
  if (dish.custom) return '';
  const steps = stepsFor(store.library, dish);
  let out = '';
  if (steps.length) {
    out += row(`${icon('book')}<span class="grow">Rezept</span>`, { a: act(() => push('recipe', { dishID: dish.id, portions })), chevron: true, cls: 'link small' });
  } else {
    const src = bookSource(dish);
    if (src) out += row(`${icon('book')}<span>${esc(src)}</span>`, { cls: 'small muted' });
  }
  const count = store.notesFor(dish).length;
  out += row(`${icon('edit')}<span class="grow">${count > 0 ? `Anmerkungen (${count})` : 'Anmerkung'}</span>`, { a: act(() => push('notes', { dishID: dish.id })), chevron: true, cls: 'small muted' });
  return out;
}

/** „Als gekocht markieren“ öffnet das Feedback; danach zeigt die Zeile das Ergebnis. */
export function cookedRow(start, e, day) {
  const openFeedback = () => openModal('feedback', { startKey: Cal.key(start), day });
  if (e.state.cooked.includes(day)) {
    const fb = e.state.feedback[day];
    let summary = 'ohne Feedback';
    if (fb) {
      if (fb.fit === 'ok') summary = fb.plannedRestGrams > 0 ? 'Rest wie geplant' : 'Menge passte';
      else if (fb.fit === 'hungry') summary = `Hunger: ${HUNGER_TITLES[Math.min(2, fb.hungerLevel ?? 0)]}`;
      else summary = `${Fmt.amount(fb.leftoverGrams ?? 0, false)} übrig`;
    }
    return row(`${checkIcon(true)}<span class="grow accent">Gekocht</span><span class="muted small">${esc(summary)}</span>`,
      { a: act(() => actionSheet(null, [{ label: 'Feedback ändern', fn: openFeedback }, { label: 'Doch nicht gekocht', destructive: true, fn: () => store.markCooked(start, day, false) }])), chevron: true });
  }
  return linkRow('Als gekocht markieren', 'check', act(openFeedback));
}

/** Hinweis, wenn ein Gericht Vorrat aufbraucht. */
export function restBadge(dish) {
  const hits = store.stockHits(dish);
  return hits.length ? badge(`nutzt Rest: ${hits.slice(0, 2).join(', ')}`, 'var(--blue)', 'bag') : '';
}

/** Einstieg in den Vorrat, mit Abfrage bei abgelaufenen Lebensmitteln. */
export function stockEntrySection() {
  const prompts = store.stockPrompts();
  const count = store.stockNow().length;
  let body = row(`${icon('bag')}<span class="grow">Vorrat</span><span class="muted small">${count ? `${count} Lebensmittel` : 'leer'}</span>${prompts.length ? badge(`${prompts.length} abgelaufen`, 'var(--guests)', 'clock') : ''}`,
    { a: act(() => push('stock', {})), chevron: true, cls: 'link' });
  return section({ body });
}

export function wasteEntrySection() {
  return section({
    body: linkRow('Weggeworfen erfassen', 'trash', act(() => openModal('wastePick'))),
    footer: 'Verdorbenes notieren. Die Auswertung findest du unter Statistik.'
  });
}

function cookWeek(pg, start, e, isCurrentWeek, onPlanNext) {
  const todayIndex = isCurrentWeek ? Cal.dayIndex(new Date()) : null;
  if (pg.s.weekKey !== Cal.key(start)) { pg.s.weekKey = Cal.key(start); pg.s.selectedDay = null; }
  let firstOpen = 0;
  for (let d = 0; d < 7; d++) if (!e.choice(d)) { firstOpen = d; break; }
  const day = pg.s.selectedDay ?? todayIndex ?? firstOpen;
  const select = d => { pg.s.selectedDay = d; render(); };

  // Tagesleiste
  const strip = `<div class="daystrip">${[0, 1, 2, 3, 4, 5, 6].map(d => {
    let st = '·';
    if (e.state.cooked.includes(d)) st = icon('check');
    else {
      const di = e.dinner(d);
      if (di.k === 'out') st = icon('walk');
      else if (di.k === 'cook' || di.k === 'rest') st = icon('fork');
    }
    return `<button class="${d === day ? 'sel' : ''} ${d === todayIndex ? 'today' : ''}" data-a="${act(() => select(d))}" aria-label="${WEEKDAY_LONG[d]}"><span>${WEEKDAY_SHORT[d]}</span><i>${st}</i></button>`;
  }).join('')}</div>`;
  let body = section({ body: `<div class="pad tight">${strip}</div>` });
  body += stockEntrySection();

  // Abendessen
  const di = e.dinner(day);
  let dinner = '';
  if (di.k === 'open') {
    const options = e.options(day);
    dinner += row(`<h3 class="h3">${day === todayIndex ? 'Was kochst du heute?' : 'Noch nicht gewählt'}</h3>`);
    if (!options.length) dinner += row('<span class="muted">Keine Gerichte mehr im Pool.</span>');
    for (const o of options) {
      const fr = e.freshness(o.dish, todayIndex), cp = e.couplingStatus(o.dish, day);
      const badges = [o.entry.days === 2 ? badge('2 Abende', 'var(--accent)', 'layers') : '', freshnessBadge(fr), couplingBadge(cp), restBadge(o.dish)].join('');
      dinner += row(`<div class="col"><b class="${o.available ? '' : 'muted'}">${esc(o.dish.name)}</b>${badges.trim() ? `<div class="badges">${badges}</div>` : ''}${o.blocked ? `<div class="cap red">${esc(o.blocked)}</div>` : ''}</div>`,
        { a: act(() => store.setWeek(start, e.choosing(o.entry, day))), disabled: !o.available, label: o.dish.name });
    }
    dinner += linkRow('Bibliothek, eigenes Gericht oder auswärts', 'more', act(() => openModal('dishPicker', { startKey: Cal.key(start), day })));
  } else if (di.k === 'cook') {
    const { dish, entry, portions } = di;
    const badges = [
      entry?.days === 2 ? badge('2 Abende', 'var(--accent)', 'layers') : '',
      dish.leftoverFactor > 0 ? badge('Rest eingeplant', 'var(--guests)', 'bag') : '',
      !entry ? (dish.custom ? badge('Eigenes Gericht', 'var(--purple)', 'edit') : badge('Bibliothek', 'var(--purple)')) : '',
      Math.abs(portions - 1) > 0.01 ? badge(`${Fmt.factor(portions)} Portionen`, 'var(--guests)', 'users') : ''
    ].join('');
    dinner += row(`<div class="col"><h3 class="h3">${esc(dish.name)}</h3>${badges ? `<div class="badges">${badges}</div>` : ''}<div class="cap">Zutaten &amp; Mengen ansehen</div></div>`,
      { a: act(() => push('day', { startKey: Cal.key(start), day })), chevron: true });
    for (const x of e.extraForFollow(dish, day)) dinner += row(`${icon('plus')}<span>${esc(extraText(x))}</span>`, { cls: 'accent small' });
    const hint = store.latestHint(dish);
    if (hint) dinner += hintBanner(hint);
    dinner += recipeLinks(dish, portions);
    dinner += cookedRow(start, e, day);
    if (!e.state.cooked.includes(day)) {
      dinner += linkRow('Anderes Gericht', 'swap', act(() => openModal('dishPicker', { startKey: Cal.key(start), day })));
      dinner += linkRow('Wahl zurücknehmen', 'undo', act(() => store.setWeek(start, e.clearing(day))), { destructive: true });
    }
  } else if (di.k === 'rest') {
    dinner += row(`<div class="col"><h3 class="h3">${esc(di.dish.name)}</h3><div class="sub">Zweiter Abend – am Vortag mitgekocht</div></div>`);
    dinner += linkRow('Wurde schon aufgegessen', 'check', act(() => store.setWeek(start, e.finishingEarly(day))));
  } else {
    dinner += row(`${icon('walk')}<b>Auswärts</b>`);
    dinner += linkRow('Doch zuhause essen', 'home', act(() => store.setDinnerMode(start, day, 'home')));
  }
  body += section({ header: `Abendessen · ${day === todayIndex ? 'heute' : WEEKDAY_LONG[day]}`, body: dinner });

  body += snackSection(start, day, e);

  const t = e.dayTemplate(day);
  const breakfast = t.breakfast.map(i => e.calc.displayName(i.key)).join(', ');
  body += section({ header: 'Frühstück', body: row(`<span class="small">${esc(breakfast || 'nichts geplant')}</span>`) });

  body += wasteEntrySection();

  const lines = [0, 1, 2, 3, 4, 5, 6].map(d => {
    const x = e.dinner(d);
    const cooked = e.state.cooked.includes(d);
    let text = '<span class="muted">offen</span>';
    if (x.k === 'cook' || x.k === 'rest') text = `<span class="${cooked ? 'strike muted' : ''}">${esc(x.dish.name)}</span>`;
    else if (x.k === 'out') text = '<span class="muted">Auswärts</span>';
    const g = e.dinnerGuestCount(d);
    return row(`<b class="dl ${d === todayIndex ? 'accent' : 'muted'}">${WEEKDAY_SHORT[d]}</b><span class="grow">${text}</span>${g > 0 ? `<span class="cap semi guestc">+${g}</span>` : ''}${cooked ? checkIcon(true) : ''}`, { a: act(() => select(d)) });
  }).join('');
  body += section({ header: 'Diese Woche', body: lines });

  if (isCurrentWeek && todayIndex != null && todayIndex >= 5) {
    body += section({ body: linkRow('Nächste Woche planen', 'calplus', act(onPlanNext)), footer: 'Startet für die nächste Woche wieder bei „Planen“.' });
  }
  return { body };
}

/** Zwischenmahlzeiten eines Tages zum Abhaken. */
export function snackSection(start, day, e) {
  const snacks = e.snacks(day);
  const eaten = snacks.filter(s => e.isEaten(s));
  const total = snacks.reduce((a, s) => ({ kcal: a.kcal + s.nutrients.kcal, protein: a.protein + s.nutrients.protein }), { kcal: 0, protein: 0 });
  const eatenKcal = eaten.reduce((a, s) => a + s.nutrients.kcal, 0);
  let body = '';
  if (!snacks.length) body = row('<span class="muted">Nichts geplant</span>');
  else {
    body += row(`<div class="col"><div class="line base"><div class="stat"><b class="num">${Fmt.number(total.kcal)}</b><span>kcal</span></div><div class="stat"><b class="num">${Fmt.number(total.protein)} g</b><span>Protein</span></div><span class="grow"></span><span class="cap">${eaten.length} von ${snacks.length} gegessen</span></div>${progress(eatenKcal, Math.max(total.kcal, 1))}</div>`);
    for (const s of snacks) {
      const on = e.isEaten(s);
      const ob = s.origin === 'prepared' ? badge('vorbereitet', 'var(--accent)') : s.origin === 'rest' ? badge(s.originText, 'var(--guests)') : '';
      body += row(`${checkIcon(on)}<div class="grow"><div class="line wrap"><span class="${on ? 'strike muted' : ''}">${esc(s.name)}</span>${ob}</div><div class="cap">${s.nutrients.kcal > 0 ? `${Fmt.number(s.nutrients.kcal)} kcal · ${Fmt.number(s.nutrients.protein)} g Protein` : 'Nährwerte fehlen in der Excel'}</div></div><span class="num semi ${on ? 'muted' : ''}">${esc(s.amountText)}</span>`,
        { a: act(() => store.toggleSnack(start, s.id)), label: `${s.name}, ${s.amountText}${on ? ', gegessen' : ''}` });
    }
  }
  const pack = snacks.filter(s => s.origin !== 'rest');
  const footer = (day >= 2 && day <= 6 && pack.length) ? `${icon('bag')} Morgens einpacken: ${esc(pack.map(s => `${s.name} ${s.amountText}`).join(', '))}` : '';
  return section({ header: esc(e.dayTemplate(day).lunchTitle ?? 'Zwischenmahlzeiten'), body, footer });
}

// ================= Tagesansicht =================

VIEWS.day = pg => {
  const start = startOf(pg.p.startKey), day = pg.p.day;
  const e = store.engine(start);
  const date = Cal.add(start, day);
  const title = `${WEEKDAY_LONG[day]}, ${Cal.shortDate(date)}`;
  if (!e) return { title, body: empty('Keine Daten') };
  const todayIndex = Cal.key(store.weekStart()) === pg.p.startKey ? Cal.dayIndex(new Date()) : null;
  const t = e.dayTemplate(day);
  const picker = () => openModal('dishPicker', { startKey: pg.p.startKey, day });

  // Abendessen
  const di = e.dinner(day);
  let dinner = '';
  if (di.k === 'open') {
    dinner += row(`<div class="col"><b>Noch nicht gewählt</b><div class="sub">${e.remaining.length} Gerichte übrig im Pool</div></div>`);
    dinner += linkRow('Gericht wählen', 'tap', act(picker));
  } else if (di.k === 'cook') {
    const { dish, entry, portions } = di;
    const badges = [
      entry?.days === 2 ? badge('2 Tage', 'var(--blue)', 'layers') : '',
      !entry ? (dish.custom ? badge('Eigenes Gericht', 'var(--purple)', 'edit') : badge('Bibliothek', 'var(--purple)')) : '',
      dish.leftoverFactor > 0 ? badge('Rest eingeplant', 'var(--guests)') : '',
      !e.state.cooked.includes(day) ? freshnessBadge(e.freshness(dish, todayIndex)) : ''
    ].join('');
    dinner += row(`<div class="col"><h3 class="h3">${esc(dish.name)}</h3>${badges.trim() ? `<div class="badges">${badges}</div>` : ''}${Math.abs(portions - 1) > 0.01 ? `<div class="sub">Kochen für ${Fmt.factor(portions)} Portionen</div>` : ''}</div>`);
    const open = !!pg.s.showItems;
    dinner += row(`<span class="grow">Zutaten (${Fmt.factor(portions)} Portionen)</span>${icon(open ? 'back' : 'chevron', open ? 'chev rot' : 'chev')}`, { a: act(() => { pg.s.showItems = !open; render(); }), cls: 'link' });
    if (open) dinner += dish.items.map(i => itemRow(e.calc.displayName(i.key), e.calc.amountText(i, dish.name, portions))).join('');
    for (const x of e.extraForFollow(dish, day)) dinner += row(`${icon('plus')}<span>${esc(extraText(x))}</span>`, { cls: 'accent small' });
    const hint = store.latestHint(dish);
    if (hint) dinner += hintBanner(hint);
    dinner += recipeLinks(dish, portions);
    dinner += cookedRow(start, e, day);
    dinner += linkRow('Anderes Gericht wählen', 'swap', act(picker));
    if (!e.state.cooked.includes(day)) dinner += linkRow('Wahl zurücknehmen', 'undo', act(() => store.setWeek(start, e.clearing(day))), { destructive: true });
  } else if (di.k === 'rest') {
    dinner += row(`<div class="col"><h3 class="h3">${esc(di.dish.name)}</h3><div class="sub">Zweiter Tag – gestern mitgekocht</div></div>`);
    dinner += linkRow('Wurde schon gestern aufgegessen', 'check', act(() => store.setWeek(start, e.finishingEarly(day))));
  } else {
    dinner += row('<b>Auswärts essen</b>');
    dinner += linkRow('Doch ein Gericht wählen', 'tap', act(picker));
  }
  let body = section({ header: `Abendessen · Woche ${e.state.weekNumber} · ${SEASON_TITLE[e.state.season]}`, body: dinner });

  // Gäste
  const guests = e.state.guests[day] || [];
  let g = guests.map(x => row(`<div class="grow"><div>${esc(x.name)}</div><div class="cap">${MEALS.filter(m => x.meals.includes(m)).sort().map(m => MEAL_TITLE[m]).join(', ')}</div></div><span class="muted small">Faktor ${Fmt.factor(x.factor)}</span>
    <button class="iconbtn destr" data-a="${act(() => store.updateWeek(start, s => { const l = (s.guests[day] || []).filter(y => y.id !== x.id); if (l.length) s.guests[day] = l; else delete s.guests[day]; }))}" aria-label="${esc(x.name)} entfernen">${icon('trash')}</button>`,
    { a: act(() => openModal('guestEditor', { startKey: pg.p.startKey, day, guestID: x.id })) })).join('');
  const dish = e.effectiveDish(day);
  if (dish) {
    for (const x of guests) {
      const p = store.user.guestProfiles.find(pp => pp.id === x.profileID);
      if (!p) continue;
      const warn = [];
      if (p.vegetarian && !e.calc.isVegetarian(dish)) warn.push(`${x.name} isst vegetarisch – ${dish.name} enthält Fleisch oder Fisch.`);
      if (p.noFish && e.calc.containsFish(dish)) warn.push(`${x.name} isst keinen Fisch.`);
      if (p.glutenFree && e.calc.containsGluten(dish)) warn.push(`${x.name} isst glutenfrei – ${dish.name} enthält Gluten.`);
      g += warn.map(w => row(`${icon('alert')}<span>${esc(w)}</span>`, { cls: 'warn small' })).join('');
    }
  }
  g += linkRow('Gast hinzufügen', 'userplus', act(() => openModal('guestEditor', { startKey: pg.p.startKey, day, guestID: null })));
  body += section({ header: 'Gäste', body: g, footer: guests.length ? `Abendessen für ${Fmt.factor(e.portions(day, 'dinner'))} Portionen. Deine Nährwerte zählen nur deine Portion.` : '' });

  body += snackSection(start, day, e);

  body += section({
    header: 'Frühstück',
    body: t.breakfast.length ? t.breakfast.map(i => itemRow(e.calc.displayName(i.key), e.calc.amountText(i, null, e.portions(day, 'breakfast')))).join('') : row('<span class="muted">Nichts geplant</span>')
  });

  body += wasteEntrySection();

  const n = e.dayNutrients(day), goals = store.library.goals;
  const eaten = e.eatenNutrients(day, store.cookedWeightOverrides);
  body += section({
    header: 'Tagesbilanz laut Plan (deine Portion)',
    body: goalBar('Kalorien', n.kcal, goals.kcal, ' kcal') + goalBar('Protein', n.protein, goals.protein, ' g', 'minimum')
      + goalBar('Kohlenhydrate', n.carbs, goals.carbs, ' g') + goalBar('Fett', n.fat, goals.fat, ' g') + goalBar('Ballaststoffe', n.fiber, goals.fiberMin, ' g', 'minimum'),
    footer: `Gegessen bisher: ${Fmt.number(eaten.kcal)} kcal · ${Fmt.number(eaten.protein)} g Protein (Frühstück, abgehakte Snacks, gekochtes Abendessen).`
  });
  return { title, body };
};

// ================= Gericht wählen (Sheet) =================

VIEWS.dishPicker = pg => {
  const start = startOf(pg.p.startKey), day = pg.p.day;
  const e = store.engine(start);
  const title = `Abendessen ${WEEKDAY_LONG[day]}`;
  if (!e) return { title, body: empty('Keine Daten') };
  const todayIndex = Cal.key(store.weekStart()) === pg.p.startKey ? Cal.dayIndex(new Date()) : null;
  const options = e.options(day);
  let rows = '';
  if (!options.length) rows += row('<span class="muted">Der Pool dieser Woche ist aufgebraucht. Wähle ein Gericht aus der Bibliothek.</span>');
  for (const o of options) {
    const preview = e.dayNutrients(day, o.dish);
    const badges = [o.entry.days === 2 ? badge('2 Tage', 'var(--blue)', 'layers') : '', freshnessBadge(e.freshness(o.dish, todayIndex)), o.plannedThisDay ? badge('laut Excel heute', 'var(--gray)') : '', restBadge(o.dish)].join('');
    rows += row(`<div class="col"><b class="${o.available ? '' : 'muted'}">${esc(o.dish.name)}</b>${badges.trim() ? `<div class="badges">${badges}</div>` : ''}${o.blocked ? `<div class="cap red">${esc(o.blocked)}</div>` : `<div class="cap num">Tag gesamt: ${Fmt.number(preview.kcal)} kcal · ${Fmt.number(preview.protein)} g Protein</div>`}</div>`,
      { a: act(() => { store.setWeek(start, e.choosing(o.entry, day)); closeModal(); }), disabled: !o.available });
  }
  let body = section({ header: `Pool Woche ${e.state.weekNumber} · ${options.filter(o => o.available).length} wählbar`, body: rows, footer: 'Markierte Gerichte sollten wegen der Haltbarkeit bald gekocht werden (Einkauf am Samstag).' });
  body += section({
    header: 'Andere Möglichkeiten',
    body: row(`${icon('library')}<span class="grow">Gericht aus der Bibliothek</span>`, { a: act(() => push('libraryPicker', { startKey: pg.p.startKey, day, season: e.state.season })), chevron: true, cls: 'link' })
      + row(`${icon('edit')}<div class="grow"><div>Eigenes Gericht</div><div class="cap">steht nicht in der Excel, ausnahmsweise gekocht</div></div>`, { a: act(() => push('customDish', { startKey: pg.p.startKey, day })), chevron: true, cls: 'link' })
      + linkRow('Auswärts essen', 'walk', act(() => { store.setWeek(start, e.choosingEatenOut(day)); closeModal(); }))
  });
  return { title, left: navBtn('Abbrechen', act(closeModal)), body };
};

/** Joker: ein beliebiges Gericht aus der Bibliothek. */
VIEWS.libraryPicker = pg => {
  const search = pg.s.search || '';
  const lib = store.library, calc = store.calc;
  const q = search.trim().toLowerCase();
  const all = Object.values(lib.dishes).filter(d => !q || d.name.toLowerCase().includes(q)).sort((a, b) => deCompare(a.name, b.name));
  const inSeason = all.filter(d => d.seasons.includes(pg.p.season)), other = all.filter(d => !d.seasons.includes(pg.p.season));
  const rowFor = d => row(`<div class="col"><span>${esc(d.name)}</span>${macroLine(calc.dishNutrients(d))}</div>`, {
    a: act(() => { const e = store.engine(startOf(pg.p.startKey)); if (e) store.setWeek(startOf(pg.p.startKey), e.choosingJoker(d, pg.p.day)); closeModal(); })
  });
  let body = searchField(pg, 'Gericht suchen');
  body += section({ header: SEASON_TITLE[pg.p.season], body: inSeason.map(rowFor).join('') || row('<span class="muted">Nichts gefunden.</span>') });
  if (other.length) body += section({ header: 'Andere Saison', body: other.map(rowFor).join('') });
  return { title: 'Bibliothek', body };
};

export function searchField(pg, placeholder) {
  return `<div class="searchbar">${icon('search')}<input type="search" data-key="search-${pg.uid}" placeholder="${esc(placeholder)}" value="${esc(pg.s.search || '')}" data-in="${act(v => { pg.s.search = v; render(); })}" autocomplete="off" autocorrect="off" spellcheck="false"></div>`;
}

// ================= Gast bearbeiten (Sheet) =================

VIEWS.guestEditor = pg => {
  const start = startOf(pg.p.startKey), day = pg.p.day;
  const s = pg.s;
  if (!s.loaded) {
    s.loaded = true;
    const g = pg.p.guestID ? (store.weekState(start).guests[day] || []).find(x => x.id === pg.p.guestID) : null;
    Object.assign(s, g
      ? { name: g.name, factor: g.factor, profileID: g.profileID, breakfast: g.meals.includes('breakfast'), lunch: g.meals.includes('lunch'), dinner: g.meals.includes('dinner'), saveAsProfile: false }
      : { name: '', factor: 0.7, profileID: null, breakfast: false, lunch: false, dinner: true, saveAsProfile: false });
  }
  const isNew = !pg.p.guestID;
  const valid = s.name.trim() && (s.dinner || s.lunch || s.breakfast);
  const save = () => {
    const meals = [];
    if (s.breakfast) meals.push('breakfast');
    if (s.lunch) meals.push('lunch');
    if (s.dinner) meals.push('dinner');
    const name = s.name.trim();
    let pid = s.profileID;
    if (s.saveAsProfile && !pid) {
      const p = { id: uuid(), name, factor: s.factor, vegetarian: false, noFish: false, glutenFree: false };
      store.saveGuestProfile(p);
      pid = p.id;
    }
    const entry = { id: pg.p.guestID || uuid(), name, factor: s.factor, profileID: pid, meals };
    store.updateWeek(start, w => {
      const list = w.guests[day] || [];
      const i = list.findIndex(x => x.id === entry.id);
      if (i >= 0) list[i] = entry; else list.push(entry);
      w.guests[day] = list;
    });
    closeModal();
  };
  let body = '';
  if (isNew && store.user.guestProfiles.length) {
    body += section({
      header: 'Aus Profil',
      body: store.user.guestProfiles.map(p => row(`<span class="grow">${esc(p.name)}</span><span class="muted">Faktor ${Fmt.factor(p.factor)}</span>${s.profileID === p.id ? icon('check', 'accent') : ''}`,
        { a: act(() => { s.name = p.name; s.factor = p.factor; s.profileID = p.id; render(); }) })).join('')
    });
  }
  body += section({
    body: row(`<input class="field" type="text" placeholder="Name" data-key="gname" value="${esc(s.name)}" data-in="${act(v => { s.name = v; render(); })}">`)
      + row(stepper(`Portionsfaktor <span class="muted num">${Fmt.factor(s.factor)}</span>`,
        () => { s.factor = Math.max(0.3, Math.round((s.factor - 0.1) * 10) / 10); render(); },
        () => { s.factor = Math.min(1.5, Math.round((s.factor + 0.1) * 10) / 10); render(); },
        { minusDisabled: s.factor <= 0.3 + 1e-9, plusDisabled: s.factor >= 1.5 - 1e-9 })),
    footer: `1,0 entspricht deiner Portion (ca. ${Fmt.number(store.library?.goals.kcal ?? 3050)} kcal am Tag). 0,7 passt für die meisten Gäste.`
  });
  body += section({
    header: 'Isst mit',
    body: switchRow('Abendessen', s.dinner, on => { s.dinner = on; render(); }) + switchRow('Mittag/Snack', s.lunch, on => { s.lunch = on; render(); }) + switchRow('Frühstück', s.breakfast, on => { s.breakfast = on; render(); })
  });
  if (isNew && !s.profileID) body += section({ body: switchRow('Als Profil speichern', s.saveAsProfile, on => { s.saveAsProfile = on; render(); }) });
  return {
    title: isNew ? 'Gast hinzufügen' : 'Gast bearbeiten',
    left: navBtn('Abbrechen', act(closeModal)),
    right: navBtn('Sichern', act(save), { bold: true, disabled: !valid }),
    body
  };
};

// ================= Feedback nach dem Kochen (Sheet) =================

const round50 = v => Math.round(v / 50) * 50;

function gramStepper(value, maxValue, onChange) {
  return `<div class="gram"><button data-a="${act(() => onChange(Math.max(0, value - 50)))}" aria-label="50 g weniger">${icon('minus')}</button><div class="grow center"><b class="big num">${Fmt.number(value)}</b> <span class="muted">g</span></div><button data-a="${act(() => onChange(value + 50))}" aria-label="50 g mehr">${icon('plus')}</button></div>`;
}

VIEWS.feedback = pg => {
  const start = startOf(pg.p.startKey), day = pg.p.day;
  const s = pg.s;
  s.step ??= 'ask'; s.fit ??= 'ok'; s.hungerLevel ??= 0; s.grams ??= -1; s.restForTomorrow ??= true;
  const e = store.engine(start);
  const di = e && e.dinner(day);
  if (!e || di.k !== 'cook') return { title: '', left: navBtn('Schließen', act(closeModal)), body: empty('Kein Gericht', 'fork') };
  const dish = di.dish;
  const overrides = store.cookedWeightOverrides;
  const planned = e.plannedRestGrams(day, overrides);
  const hasPlanned = planned >= 20;
  const portions = e.cookingPortions(day) ?? { total: 1, tonight: 1 };
  const cooked = e.portionWeight(dish, overrides) * portions.total;
  const current = s.grams >= 0 ? s.grams : (hasPlanned ? round50(planned) : 150);
  const setGrams = v => { s.grams = v; render(); };

  const save = (value) => {
    const fb = { fit: s.fit, plannedRestGrams: hasPlanned ? planned : 0, hungerLevel: s.fit === 'hungry' ? s.hungerLevel : null, leftoverGrams: value, date: new Date().toISOString() };
    let rest = null;
    if (s.fit === 'left' && value != null && s.restForTomorrow && day < 6) {
      const excess = Math.max(0, value - (hasPlanned ? planned : 0));
      const weight = e.portionWeight(dish, overrides);
      if (excess > 0) rest = { dishID: dish.id, dishName: dish.name, grams: excess, portionShare: weight > 0 ? excess / weight : 0 };
    }
    if (s.grams < 0 && value != null) s.grams = value;
    s.step = 'done';
    store.saveFeedback(start, day, fb, rest);
  };
  const saveBtn = fn => `<button class="primary big wide" data-a="${act(fn)}">Speichern</button>`;
  const tile = (title, subtitle, tint, fn) => `<button class="fittile" style="--c:${tint}" data-a="${act(fn)}"><b>${esc(title)}</b><span>${esc(subtitle)}</span></button>`;

  let html = '';
  if (s.step === 'ask') {
    html += `<div class="sub">Gekocht · ${esc(dish.name)}</div><h2>Wie hat die Menge gepasst?</h2>`;
    if (hasPlanned) html += `<div class="callout">${icon('bag')}<span><b>Rest eingeplant:</b> ca. ${Fmt.amount(planned, false)}. Dieser Teil soll übrig bleiben.</span></div>`;
    html += `<div class="tiles">${tile('Hunger', hasPlanned ? 'Rest teils mitgegessen' : 'zu wenig', 'var(--guests)', () => { s.fit = 'hungry'; s.grams = -1; s.step = 'hungry'; render(); })}
      ${tile(hasPlanned ? 'Wie geplant' : 'Passt', hasPlanned ? 'Rest passt' : 'alles gegessen', 'var(--accent)', () => { s.fit = 'ok'; save(hasPlanned ? planned : 0); })}
      ${tile(hasPlanned ? 'Mehr übrig' : 'Übrig', hasPlanned ? 'als eingeplant' : 'Rest bleibt', 'var(--gray)', () => { s.fit = 'left'; s.grams = -1; s.step = 'left'; render(); })}</div>`;
    html += `<button class="plainbtn muted" data-a="${act(() => { store.markCooked(start, day, true); closeModal(); })}">Überspringen</button>`;
  } else if (s.step === 'hungry') {
    html += `<div class="sub semi guestc">Noch Hunger</div><h2>Wie viel mehr hätte gepasst?</h2>`;
    html += HUNGER_TITLES.map((t, i) => `<button class="choice ${s.hungerLevel === i ? 'on' : ''}" data-a="${act(() => { s.hungerLevel = i; render(); })}"><b>${t}</b><span class="radio"></span></button>`).join('');
    if (hasPlanned) html += `<p class="sub">Vom eingeplanten Rest (${Fmt.amount(planned, false)}) ist noch übrig:</p>` + gramStepper(current, cooked, setGrams);
    html += saveBtn(() => save(hasPlanned ? current : null));
  } else if (s.step === 'left') {
    const measured = overrides[nameKey(dish.name)] != null;
    const excess = Math.max(0, current - (hasPlanned ? planned : 0));
    const weigh = () => {
      const v = prompt(`Fertiges Gericht gewogen\n\nGesamtgewicht in g, ohne Topf. Die App rechnet bei ${dish.name} künftig mit diesem Wert statt mit der Schätzung.`, '');
      const n = v ? Number(v.replace(',', '.')) : NaN;
      if (n > 0) store.setCookedWeight(dish, n, portions.total);
    };
    html += `<div class="sub semi accent">${hasPlanned ? 'Mehr übrig als eingeplant' : 'Übrig'}</div><h2>Wie viel ist übrig?</h2>`;
    html += `<p class="cap">gekocht ${measured ? '' : 'ca. '}${Fmt.amount(cooked, false)} <button class="inline-link" data-a="${act(weigh)}">· ${measured ? 'neu wiegen' : 'gewogen?'}</button></p>`;
    html += gramStepper(current, Math.max(cooked, current), setGrams);
    const quick = hasPlanned ? [round50(planned), round50(planned) + 100, round50(planned) + 200] : [50, 100, 250, 500];
    html += `<div class="quick">${quick.map(v => `<button class="${current === v ? 'on' : ''}" data-a="${act(() => setGrams(v))}">${Fmt.number(v)} g</button>`).join('')}</div>`;
    if (hasPlanned) html += `<p class="cap semi ${excess > 30 ? 'guestc' : ''}">${excess > 30 ? `${Fmt.number(excess)} g mehr übrig als eingeplant.` : 'Passt zum eingeplanten Rest.'}</p>`;
    else if (cooked > 0) html += `<p class="cap">Etwa ${Fmt.number(Math.min(100, current / cooked * 100))} % der gekochten Menge.</p>`;
    if (day < 6 && excess > 0) html += `<div class="card">${switchRow(`Als Rest für ${WEEKDAY_LONG[day + 1]} Mittag`, s.restForTomorrow, on => { s.restForTomorrow = on; render(); }, 'Erscheint dort bei den Zwischenmahlzeiten')}</div>`;
    html += saveBtn(() => save(current));
  } else {
    let text;
    if (s.fit === 'ok') text = hasPlanned ? 'Rest wie eingeplant.' : 'Alles aufgegessen – die Menge hat gepasst.';
    else if (s.fit === 'hungry') { text = `Notiert: ${HUNGER_TITLES[s.hungerLevel]} mehr hätte gepasst.`; if (hasPlanned) text += ` ${Fmt.amount(current, false)} vom Rest sind noch da.`; }
    else {
      const excess = Math.max(0, current - (hasPlanned ? planned : 0));
      text = `${Fmt.amount(current, false)} übrig`;
      if (s.restForTomorrow && day < 6 && excess > 0) text += ` – eingeplant für ${WEEKDAY_LONG[day + 1]} Mittag`;
      text += '.';
    }
    html += `<div class="donebox">${checkIcon(true)}<h2>Gespeichert</h2><p class="sub">${esc(text)}</p><button class="primary big wide" data-a="${act(closeModal)}">Fertig</button></div>`;
  }
  const inStep2 = s.step === 'hungry' || s.step === 'left';
  return {
    title: inStep2 ? 'Schritt 2 von 2' : '',
    left: inStep2 ? navBtn(`${icon('back')}Zurück`, act(() => { s.step = 'ask'; render(); })) : navBtn('Schließen', act(closeModal)),
    body: `<div class="pad2">${html}</div>`
  };
};
