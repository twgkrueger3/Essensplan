// Weggeworfenes, Einstellungen, Gerichte/Rezepte, Anmerkungen, Statistik
import { store } from './instance.js';
import { WASTE_TIP } from './store.js';
import { Cal, Fmt, WEEKDAY_SHORT, SEASONS, SEASON_TITLE, NOTE_CATEGORIES, nameKey, uuid, deCompare, parseNumber } from './model.js';
import { stepsFor, bookSource, isYearRound } from './engine.js';
import {
  ui, VIEWS, act, render, push, pop, openModal, closeModal, actionSheet, toast, esc, icon, checkIcon, section, row,
  linkRow, badge, progress, goalBar, seg, switchRow, itemRow, macroLine, navBtn, empty, shareText, shareFile
} from './ui.js';
import { gearButton, hintBanner, recipeLinks, searchField } from './views-week.js';

const daysText = d => d === 1 ? '1 Tag' : `${d} Tage`;

// ================= Weggeworfen erfassen (Sheet) =================

function draftRow(d) {
  const days = d.boughtOn ? Cal.daysBetween(d.boughtOn, new Date()) : null;
  const parts = [];
  if (d.boughtAmount != null) parts.push(Fmt.amount(d.boughtAmount, d.pieces));
  if (d.boughtOn) parts.push('gekauft ' + Cal.dayLabel(d.boughtOn));
  if (!parts.length && d.shelfLifeDays != null) parts.push(`haltbar ${d.shelfLifeDays} Tage`);
  const meta = parts.length ? parts.join(' · ') : 'kein Kauf in den letzten Wochen';
  const over = days != null && d.shelfLifeDays != null && days > d.shelfLifeDays;
  return row(`<div class="grow"><div class="line wrap"><span>${esc(d.name)}</span>${over ? badge('über Haltbarkeit', 'var(--guests)') : ''}</div><div class="cap">${esc(meta)}</div></div>
    ${days != null ? `<span class="semi muted small">${days === 0 ? 'heute' : days === 1 ? 'vor 1 Tag' : `vor ${days} Tagen`}</span>` : ''}`,
    { a: act(() => push('wasteAmount', { draft: d })), chevron: true });
}

VIEWS.wastePick = pg => {
  const s = pg.s;
  if (s.saved) {
    return {
      title: 'Weggeworfen',
      left: navBtn('Fertig', act(closeModal)),
      body: `<div class="donebox pad2">${checkIcon(true)}<h2>Notiert</h2><p class="sub">${esc(s.saved)}</p>
        <button class="secondary big wide" data-a="${act(() => { s.search = ''; s.saved = null; render(); })}">Noch etwas erfassen</button>
        <button class="primary big wide" data-a="${act(closeModal)}">Fertig</button></div>`
    };
  }
  const candidates = store.wasteCandidates();
  let body = searchField(pg, 'Lebensmittel suchen');
  if (!(s.search || '').trim()) {
    body += section({
      header: `<span class="line"><span class="grow">Aus deinen Einkäufen</span><span class="nocase">älteste zuerst</span></span>`,
      body: (candidates.length ? '' : row('<span class="muted">Keine abgehakten Einkäufe aus den letzten Wochen. Über die Suche findest du alle Lebensmittel.</span>')) + candidates.map(draftRow).join(''),
      footer: 'Nicht dabei? Über die Suche findest du alle Lebensmittel aus der Excel. Das Kaufdatum trägst du dann selbst ein.'
    });
  } else {
    const results = store.wasteSearch(s.search, candidates);
    body += section({ header: 'Lebensmittel', body: results.length ? results.map(draftRow).join('') : row('<span class="muted">Nichts gefunden.</span>') });
  }
  return { title: 'Weggeworfen', left: navBtn('Abbrechen', act(closeModal)), body };
};

const stepFor = d => d.pieces ? 1 : ((d.boughtAmount ?? 200) >= 1000 ? 100 : (d.boughtAmount ?? 200) >= 200 ? 50 : 25);
const fractionLabel = f => ({ 0.25: '¼', 0.5: '½', 0.75: '¾' }[f] || 'alles');

VIEWS.wasteAmount = pg => {
  const d = pg.p.draft, s = pg.s;
  const step = stepFor(d);
  if (s.amount == null) {
    s.amount = (d.boughtAmount > 0) ? Math.max(step, Math.round(d.boughtAmount / 2 / step) * step) : (d.pieces ? 1 : 100);
    s.knowsBought = !!d.boughtOn;
    s.boughtOn = d.boughtOn || Cal.saturday(new Date());
  }
  const maxAmount = d.boughtAmount ?? 100000;
  const days = s.knowsBought ? Math.max(0, Cal.daysBetween(s.boughtOn, new Date())) : null;
  const isOver = days != null && d.shelfLifeDays != null && days > d.shelfLifeDays;

  let amountBody = `<div class="gram"><button data-a="${act(() => { s.amount = Math.max(0, s.amount - step); render(); })}" aria-label="${Fmt.number(step)} weniger">${icon('minus')}</button>
    <div class="grow center"><b class="big num">${Fmt.amount(s.amount, d.pieces)}</b></div>
    <button data-a="${act(() => { s.amount = Math.min(maxAmount, s.amount + step); render(); })}" aria-label="${Fmt.number(step)} mehr">${icon('plus')}</button></div>`;
  if (d.boughtAmount > 0) {
    amountBody += `<div class="quick">${[0.25, 0.5, 0.75, 1].map(f => {
      const v = d.pieces ? Math.max(1, Math.round(d.boughtAmount * f)) : Math.round(d.boughtAmount * f);
      return `<button class="${s.amount === v ? 'on' : ''}" data-a="${act(() => { s.amount = v; render(); })}">${fractionLabel(f)}</button>`;
    }).join('')}</div>`;
  }
  let body = section({ header: `Wie viel ${esc(d.name)}?`, body: `<div class="pad">${amountBody}</div>`, footer: d.boughtAmount != null ? `Gekauft: ${Fmt.amount(d.boughtAmount, d.pieces)}` : '' });

  let dateRows = row(`<span class="grow">Weggeworfen</span><span class="muted">Heute, ${Cal.dayLabel(new Date())}</span>`);
  if (!d.boughtOn) dateRows += switchRow('Kaufdatum bekannt', s.knowsBought, on => { s.knowsBought = on; render(); });
  if (s.knowsBought) {
    dateRows += row(`<span class="grow">Gekauft</span><input class="date" type="date" data-key="bought" max="${Cal.key(new Date())}" value="${Cal.key(s.boughtOn)}" data-ch="${act(v => { const dt = Cal.fromKey(v); if (dt && dt <= new Date()) { s.boughtOn = dt; } render(); })}">`);
  }
  if (days != null) dateRows += row(`<span class="grow">Nach dem Kauf</span><b class="${isOver ? 'guestc' : ''}">${daysText(days)}</b>`);
  const foot = [d.boughtOn ? 'Kaufdatum vom Einkaufszettel übernommen.' : '', d.shelfLifeDays != null ? `Laut Excel haltbar: ${d.shelfLifeDays} Tage.` : ''].filter(Boolean).join('<br>');
  body += section({ body: dateRows, footer: foot });

  const save = () => {
    const entry = {
      id: uuid(), ingredientKey: d.key, name: d.name, amount: s.amount, pieces: d.pieces, date: new Date().toISOString(),
      boughtOn: s.knowsBought ? s.boughtOn.toISOString() : null, shelfLifeDays: d.shelfLifeDays ?? null, pricePer100: d.pricePer100 ?? null
    };
    let text = `${Fmt.amount(s.amount, d.pieces)} ${d.name}`;
    if (days != null) text += `, ${daysText(days)} nach dem Kauf`;
    text += '.';
    const cost = store.wasteCost(entry);
    if (cost > 0) text += ` Etwa ${Fmt.euro(cost)} laut Preis in der Excel.`;
    const m = ui.modals[ui.modals.length - 1];
    m.pages.pop();
    m.pages[0].s.saved = text;
    store.addWaste(entry);
  };
  body += section({ body: row('<b class="grow center accent">Speichern</b>', { a: act(save), disabled: !(s.amount > 0) }) });
  return { title: d.name, body };
};

// ================= Weggeworfen: Auswertung =================

VIEWS.wasteStats = pg => {
  const s = pg.s;
  s.period ??= 0; s.tab ??= 0;
  const since = s.period === 0 ? Cal.add(new Date(), -28) : s.period === 1 ? Cal.add(new Date(), -91) : null;
  const entries = store.wasteEntries(since);
  const grams = entries.filter(e => !e.pieces).reduce((a, e) => a + e.amount, 0);
  const pieces = entries.filter(e => e.pieces).reduce((a, e) => a + e.amount, 0);
  const cost = entries.reduce((a, e) => a + store.wasteCost(e), 0);
  const tile = (v, l) => `<div class="tile"><b class="num">${esc(v)}</b><span>${esc(l)}</span></div>`;

  let body = section({
    body: `<div class="pad col gap">${seg([{ label: '4 Wochen', value: 0 }, { label: '3 Monate', value: 1 }, { label: 'Alles', value: 2 }], s.period, v => { s.period = v; render(); })}
      <div class="tiles3">${tile(Fmt.number(grams / 1000, 2), pieces > 0 ? `kg + ${Fmt.number(pieces)} Stück` : 'kg')}${tile(Fmt.number(cost, 2), '€ laut Excel')}${tile(String(entries.length), 'Einträge')}</div>
      ${seg([{ label: 'Nach Lebensmittel', value: 0 }, { label: 'Verlauf', value: 1 }], s.tab, v => { s.tab = v; render(); })}</div>`
  });

  if (!entries.length) {
    body += section({ body: row('<span class="muted">Im Zeitraum nichts weggeworfen.</span>') + linkRow('Weggeworfen erfassen', 'plus', act(() => openModal('wastePick'))) });
  } else if (s.tab === 0) {
    const summaries = store.wasteSummaries(entries);
    const maxDays = Math.max(10, ...summaries.filter(x => x.averageDays != null).map(x => Math.max(x.averageDays, x.shelfLifeDays ?? 0)));
    body += section({
      header: `<span class="line"><span class="grow">Tage nach dem Kauf</span><span class="nocase legend"><i></i>Excel-Haltbarkeit</span></span>`,
      body: summaries.map(x => {
        const early = x.averageDays != null && x.shelfLifeDays != null && x.averageDays < x.shelfLifeDays;
        const late = x.averageDays != null && x.shelfLifeDays != null && x.averageDays > x.shelfLifeDays;
        const tint = early ? 'var(--guests)' : 'var(--accent)';
        let inner = `<div class="line base"><span class="grow">${esc(x.name)}</span><span class="cap">${x.count}× · ${Fmt.amount(x.totalAmount, x.pieces)} · ${Fmt.euro(x.totalCost)}</span></div>`;
        if (x.averageDays != null) {
          const w = Math.min(1, x.averageDays / maxDays) * 100;
          const m = x.shelfLifeDays != null ? Math.min(1, x.shelfLifeDays / maxDays) * 100 : null;
          inner += `<div class="line"><div class="wbar grow"><div style="width:${w.toFixed(1)}%;background:${tint}"></div>${m != null ? `<i style="left:${m.toFixed(1)}%"></i>` : ''}</div><span class="cap semi num" style="color:${tint};min-width:52px;text-align:right">Ø ${Fmt.number(x.averageDays, 1)} T</span></div>`;
          const note = early ? 'Verdirbt früher, als die Excel annimmt.' : late ? 'Lag länger, als es hält: im Plan zu spät verwendet oder zu viel gekauft.' : (x.shelfLifeDays == null ? 'Keine Haltbarkeit in der Excel.' : 'Passt zur Excel-Haltbarkeit.');
          inner += `<div class="cap ${early ? 'guestc' : ''}">${note}</div>`;
        } else inner += '<div class="cap">Kaufdatum unbekannt</div>';
        return row(`<div class="col">${inner}</div>`);
      }).join('')
    });
    const tips = store.wasteTips(entries);
    const color = k => k === 'shelfLife' ? 'var(--guests)' : k === 'earlier' ? 'var(--accent)' : 'var(--blue)';
    body += section({
      header: `${icon('bulb')} Vorschläge für den Plan`,
      body: tips.length ? tips.map(t => row(`<div class="col">${badge(WASTE_TIP[t.kind].title, color(t.kind))}<div class="small"><b>${esc(t.name)}:</b> ${esc(t.text)}</div>
        <div class="line"><button class="primary small" data-a="${act(() => store.addTipToExcelList(t))}">${icon('plus')}Zu „Änderungen für die Excel“</button><span class="grow"></span><button class="plainbtn muted small" data-a="${act(() => store.dismissTip(t))}">Ausblenden</button></div></div>`)).join('')
        : row('<span class="small muted">Noch keine Vorschläge. Sie erscheinen, sobald ein Lebensmittel mindestens zweimal weggeworfen wurde.</span>'),
      footer: 'Ab 2 Einträgen je Lebensmittel. Vorschläge auf der Sammelliste oder ausgeblendete erscheinen erst wieder, wenn neue Einträge dazukommen.'
    });
  } else {
    const groups = {};
    for (const e of entries) (groups[Cal.key(new Date(e.date))] ||= []).push(e);
    for (const key of Object.keys(groups).sort().reverse()) {
      body += section({
        header: Cal.dayLabel(Cal.fromKey(key)),
        body: groups[key].map(e => {
          const days = store.wasteDays(e), shelf = store.wasteShelfLife(e);
          const over = days != null && shelf != null && days > shelf;
          const parts = [];
          if (e.boughtOn) parts.push('gekauft ' + Cal.dayLabel(new Date(e.boughtOn)));
          const c = store.wasteCost(e);
          if (c > 0) parts.push(Fmt.euro(c));
          return row(`<div class="grow"><div>${esc(e.name)}</div><div class="cap">${esc(parts.length ? parts.join(' · ') : 'Kaufdatum unbekannt')}</div></div>
            <div class="right"><b class="num">${Fmt.amount(e.amount, e.pieces)}</b>${days != null ? `<div class="cap ${over ? 'semi guestc' : ''}">${days} Tage nach Kauf</div>` : ''}</div>
            <button class="iconbtn destr" data-a="${act(() => { if (confirm(`Eintrag „${e.name}“ löschen?`)) store.deleteWaste(e.id); })}" aria-label="Eintrag löschen">${icon('trash')}</button>`);
        }).join('')
      });
    }
  }
  return { title: 'Weggeworfen', right: navBtn(icon('plus'), act(() => openModal('wastePick')), { label: 'Erfassen' }), body };
};

// ================= Einstellungen (Sheet) =================

export function excelInput(label, cls = 'row link tap') {
  return `<label class="${cls}">${icon('download')}<span>${esc(label)}</span><input type="file" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" multiple hidden data-ch="${act(files => { if (files && files.length) store.importFiles([...files]); })}"></label>`;
}
export function restoreInput(label, cls = 'row link tap') {
  return `<label class="${cls}">${icon('upload')}<span>${esc(label)}</span><input type="file" accept=".json,application/json" hidden data-ch="${act(async (files, el) => {
    const f = files && files[0];
    if (!f) return;
    try {
      const text = await f.text();
      if (store.library && !confirm('Die aktuellen Daten werden durch die Sicherung ersetzt. Fortfahren?')) return;
      toast(store.restoreBackup(text));
    } catch (e) { alert(e.message); }
    el.value = '';
  })}"></label>`;
}

VIEWS.settings = pg => {
  const lib = store.library;
  let excel = excelInput('Excel importieren');
  if (store.isImporting) excel += row('<span class="spinner"></span><span class="muted">Lese Excel …</span>');
  if (store.importStatus) excel += row(`<span class="cap pre">${esc(store.importStatus)}</span>`);
  for (const info of [...(lib?.imports || [])].sort((a, b) => a.season < b.season ? -1 : 1)) {
    excel += row(`<div class="col"><span>${SEASON_TITLE[info.season]}</span><span class="cap">${esc(info.fileName)} · ${Cal.dateTime(new Date(info.date))}</span></div>`);
  }
  let body = section({ header: 'Excel', body: excel, footer: 'Neue Versionen ersetzen die Vorlagen ihrer Saison. Begonnene Wochen behalten ihre Wahl, Gäste und Haken.' });

  const ov = store.user.seasonOverride;
  body += section({
    header: 'Saison',
    body: [{ v: null, l: 'Automatisch (März–Aug. Frühling/Sommer)' }, ...SEASONS.map(x => ({ v: x, l: SEASON_TITLE[x] }))]
      .map(o => row(`<span class="grow">${esc(o.l)}</span>${(ov ?? null) === o.v ? icon('check', 'accent') : ''}`, { a: act(() => store.setSeasonOverride(o.v)) })).join('')
  });

  const cur = store.weekNumber(store.weekStart());
  const opts = Array.from({ length: store.weekCount }, (_, i) => i + 1).map(n => `<option value="${n}" ${n === cur ? 'selected' : ''}>Woche ${n}</option>`).join('');
  body += section({
    header: 'Rotation',
    body: row(`<span class="grow">Diese Woche ist</span><select class="select" data-ch="${act(v => store.setCurrentWeekNumber(+v))}">${opts}</select>`),
    footer: `Die Wochen laufen von Samstag bis Freitag und wiederholen sich nach Woche ${store.weekCount}.`
  });

  body += section({
    header: 'Gästeprofile',
    body: store.user.guestProfiles.map(p => row(`<span class="grow">${esc(p.name)}</span><span class="muted">Faktor ${Fmt.factor(p.factor)}</span>
      <button class="iconbtn destr" data-a="${act(() => { if (confirm(`Profil „${p.name}“ löschen?`)) store.deleteGuestProfile(p.id); })}" aria-label="Profil löschen">${icon('trash')}</button>`,
      { a: act(() => push('profileEditor', { profileID: p.id })), chevron: true })).join('')
      + linkRow('Neues Profil', 'plus', act(() => push('profileEditor', { profileID: null })))
  });

  body += section({
    header: 'Sicherung',
    body: linkRow('Sicherung exportieren', 'share', act(() => shareFile(`Essenplan-Sicherung-${Cal.key(new Date())}.json`, store.backupJSON(), 'application/json')))
      + restoreInput('Sicherung wiederherstellen'),
    footer: 'Die Daten liegen nur in dieser Web-App auf diesem Gerät. Exportiere ab und zu eine Sicherung, z. B. nach iCloud Drive. „Wiederherstellen“ übernimmt auch die user.json der bisherigen iPhone-App.'
  });

  body += section({
    header: 'Daten',
    body: linkRow('Nutzungsdaten zurücksetzen', null, act(() => { if (confirm('Wahl, Gäste, Haken und nachgetragene Mengen löschen?')) store.resetUsageData(); }), { destructive: true })
      + linkRow('Alles löschen (inkl. Vorlagen)', null, act(() => { if (confirm('Alle Vorlagen und Nutzungsdaten löschen?')) { store.deleteEverything(); ui.modals = []; render(); } }), { destructive: true }),
    footer: store.saveError ? `<span class="red">${esc(store.saveError)}</span>` : 'Alle Daten liegen nur auf diesem Gerät.'
  });
  return { title: 'Einstellungen', right: navBtn('Fertig', act(closeModal), { bold: true }), body };
};

VIEWS.profileEditor = pg => {
  const s = pg.s;
  if (!s.p) {
    const ex = store.user.guestProfiles.find(p => p.id === pg.p.profileID);
    s.p = ex ? { ...ex } : { id: uuid(), name: '', factor: 0.7, vegetarian: false, noFish: false, glutenFree: false };
  }
  const p = s.p;
  const body = section({
    body: row(`<input class="field" type="text" placeholder="Name" data-key="pname" value="${esc(p.name)}" data-in="${act(v => { p.name = v; render(); })}">`)
      + row(`<div class="stepper-row"><div class="grow">Portionsfaktor <span class="muted num">${Fmt.factor(p.factor)}</span></div><div class="stepper">
        <button ${p.factor <= 0.3 + 1e-9 ? 'disabled' : ''} data-a="${act(() => { p.factor = Math.max(0.3, Math.round((p.factor - 0.1) * 10) / 10); render(); })}">${icon('minus')}</button>
        <button ${p.factor >= 1.5 - 1e-9 ? 'disabled' : ''} data-a="${act(() => { p.factor = Math.min(1.5, Math.round((p.factor + 0.1) * 10) / 10); render(); })}">${icon('plus')}</button></div></div>`)
  }) + section({
    header: 'Besonderheiten',
    body: switchRow('Vegetarisch', p.vegetarian, on => { p.vegetarian = on; render(); }) + switchRow('Kein Fisch', p.noFish, on => { p.noFish = on; render(); }) + switchRow('Glutenfrei', p.glutenFree, on => { p.glutenFree = on; render(); })
  });
  return {
    title: p.name.trim() || 'Neues Profil',
    right: navBtn('Sichern', act(() => { store.saveGuestProfile({ ...p, name: p.name.trim() }); pop(); }), { bold: true, disabled: !p.name.trim() }),
    body
  };
};

// ================= Gerichte =================

function seasonBadge(d) {
  if (isYearRound(d)) return badge('Stamm', 'var(--gray)');
  if (d.seasons.includes('herbstWinter')) return badge('Herbst/Winter', 'var(--orange)', 'leaf');
  return badge('Frühling/Sommer', 'var(--green)', 'sun');
}

VIEWS.dishesRoot = pg => {
  const s = pg.s;
  s.filter ??= 'all';
  const lib = store.library, calc = store.calc;
  const q = (s.search || '').trim().toLowerCase();
  const match = d => {
    const ok = s.filter === 'all' ? true : s.filter === 'stamm' ? isYearRound(d)
      : s.filter === 'hw' ? (d.seasons.length === 1 && d.seasons[0] === 'herbstWinter') : (d.seasons.length === 1 && d.seasons[0] === 'fruehlingSommer');
    if (!ok) return false;
    if (!q) return true;
    return d.name.toLowerCase().includes(q) || d.items.some(i => i.name.toLowerCase().includes(q));
  };
  const dishes = Object.values(lib.dishes).filter(match).sort((a, b) => deCompare(a.name, b.name));
  const filters = [['all', 'Alle'], ['stamm', 'Stamm'], ['hw', 'Herbst/Winter'], ['fs', 'Frühling/Sommer']];
  let body = searchField(pg, 'Gericht oder Zutat');
  body += section({
    body: row(`<span class="grow">Filter</span><select class="select" data-ch="${act(v => { s.filter = v; render(); })}">${filters.map(([v, l]) => `<option value="${v}" ${v === s.filter ? 'selected' : ''}>${l}</option>`).join('')}</select>`),
    footer: `${dishes.length} Gerichte. Stamm = in beiden Saisons gleich.`
  });
  body += section({
    body: dishes.map(d => row(`<div class="col"><span>${esc(d.name)}</span><div class="badges">${seasonBadge(d)}${d.batchDays === 2 ? badge('2 Tage', 'var(--blue)') : ''}${calc.isVegetarian(d) ? badge('vegetarisch', 'var(--green)') : ''}</div>${macroLine(calc.dishNutrients(d))}</div>`,
      { a: act(() => push('dishDetail', { dishID: d.id })), chevron: true })).join('') || row('<span class="muted">Nichts gefunden.</span>')
  });
  return { title: 'Gerichte', right: gearButton(), body };
};

VIEWS.dishDetail = pg => {
  const lib = store.library;
  const dish = lib?.dishes[pg.p.dishID];
  if (!dish) return { title: '', body: empty('Gericht nicht gefunden') };
  const calc = store.calc;
  const n = calc.dishNutrients(dish);
  const occ = [];
  for (const w of lib.weeks) for (const e of w.pool) if (e.dishID === dish.id) occ.push(`${w.season === 'herbstWinter' ? 'H/W' : 'F/S'} W${w.number} ${WEEKDAY_SHORT[e.plannedDay]}`);
  let body = section({
    body: row(`<div class="col"><div class="badges">${seasonBadge(dish)}${dish.batchDays === 2 ? badge('2 Tage, einmal kochen', 'var(--blue)') : ''}${dish.leftoverFactor > 0 ? badge('Reste für den Folgetag', 'var(--teal)') : ''}</div>
      ${dish.note ? `<div class="muted">Notiz: ${esc(dish.note)}</div>` : ''}<div class="sub">Im Excel-Plan: ${esc(occ.length ? occ.join(', ') : '–')}</div></div>`)
  });
  body += section({ body: recipeLinks(dish) });
  body += section({
    header: 'Zutaten für eine Portion',
    body: dish.items.map(item => {
      if (item.amount != null) return itemRow(calc.displayName(item.key), calc.amountText(item, dish.name));
      const cur = calc.learnedAmount(dish.name, item);
      const unit = lib.ingredients[item.key]?.countsInPieces ? 'Stück' : 'g';
      return row(`<span class="grow">${esc(calc.displayName(item.key))}</span><input class="amount" type="text" inputmode="decimal" placeholder="Menge" data-key="la-${esc(item.key)}" value="${cur != null ? esc(Fmt.number(cur, 1)) : ''}"
        data-ch="${act(v => store.setLearnedAmount(dish, item, parseNumber(v)))}"><span class="muted">${unit}</span>`, { cls: 'small' });
    }).join(''),
    footer: 'Zutaten ohne Menge kannst du nach dem Kochen nachtragen. Sie zählen sofort in Nährwerten und Einkauf und lassen sich unter Statistik für die Excel exportieren.'
  });
  body += section({
    header: 'Nährwerte pro Portion',
    body: itemRow('Kalorien', `${Fmt.number(n.kcal)} kcal`) + itemRow('Protein', `${Fmt.number(n.protein)} g`) + itemRow('Kohlenhydrate', `${Fmt.number(n.carbs)} g`)
      + itemRow('Fett', `${Fmt.number(n.fat)} g`) + itemRow('davon gesättigt', `${Fmt.number(n.saturated, 1)} g`) + itemRow('Ballaststoffe', `${Fmt.number(n.fiber, 1)} g`)
      + itemRow('Kosten', Fmt.euro(calc.cost(dish.items, dish.name)))
  });
  return { title: dish.name, body };
};

// ================= Rezept, Kochmodus, Anmerkungen =================

VIEWS.recipe = pg => {
  const dish = store.library?.dishes[pg.p.dishID];
  if (!dish) return { title: 'Rezept', body: empty('Gericht nicht gefunden') };
  const portions = pg.p.portions ?? 1;
  const steps = stepsFor(store.library, dish);
  const calc = store.calc;
  const minutes = steps.filter(s => !s.parallel).reduce((a, s) => a + (s.minutes || 0), 0);
  const src = bookSource(dish);
  const hint = store.latestHint(dish);
  let body = section({
    body: row(`<div class="col"><h2>${esc(dish.name)}</h2><div class="badges">${minutes > 0 ? badge(`ca. ${Fmt.number(minutes)} min`, 'var(--gray)', 'clock') : ''}${badge(`${steps.length} Schritte`, 'var(--gray)')}</div>${src ? `<div class="cap">Nach: ${esc(src)}</div>` : ''}</div>`)
      + (hint ? hintBanner(hint) : '')
  });
  body += section({ header: `Zutaten · ${Fmt.factor(portions)} Portionen`, body: dish.items.map(i => itemRow(calc.displayName(i.key), calc.amountText(i, dish.name, portions))).join('') });
  body += section({
    header: 'Zubereitung',
    body: steps.map(st => row(`<span class="stepno">${st.number}</span><div class="grow"><div>${esc(st.text)}</div><div class="badges">${st.minutes > 0 ? badge(`${Fmt.number(st.minutes)} min`, 'var(--accent)', 'clock') : ''}${st.parallel ? badge('währenddessen', 'var(--gray)') : ''}</div></div>`, { cls: 'top' })).join('')
  });
  body += section({
    body: linkRow('Kochmodus starten', 'play', act(() => openModal('cooking', { dishID: dish.id }, {}, { full: true, onClose: releaseWakeLock })))
      + row(`${icon('edit')}<span class="grow">Anmerkungen (${store.notesFor(dish).length})</span>`, { a: act(() => push('notes', { dishID: dish.id })), chevron: true, cls: 'link' })
  });
  return { title: 'Rezept', body };
};

let wakeLock = null;
export async function requestWakeLock() {
  try { if ('wakeLock' in navigator && !wakeLock) { wakeLock = await navigator.wakeLock.request('screen'); wakeLock.addEventListener('release', () => { wakeLock = null; }); } } catch { /* nicht unterstützt */ }
}
export function releaseWakeLock() { try { wakeLock?.release(); } catch { } wakeLock = null; }

/** Ein Schritt pro Bildschirm, große Schrift; der Bildschirm bleibt an (ohne Timer). */
VIEWS.cooking = pg => {
  const dish = store.library?.dishes[pg.p.dishID];
  const steps = dish ? stepsFor(store.library, dish) : [];
  const s = pg.s;
  s.index ??= 0;
  if (!s.lock) { s.lock = true; requestWakeLock(); }
  const st = steps[s.index];
  const body = `<div class="cook">
    <div class="segbar">${steps.map((_, i) => `<i class="${i <= s.index ? 'on' : ''}"></i>`).join('')}</div>
    ${st ? `<div class="semi accent">Schritt ${s.index + 1} von ${steps.length}${st.parallel ? ' · währenddessen' : ''}</div><p class="steptext">${esc(st.text)}</p>${st.minutes > 0 ? `<div>${badge(`${Fmt.number(st.minutes)} min`, 'var(--accent)', 'clock')}</div>` : ''}` : ''}
  </div>`;
  const bottom = `<div class="nextstep row2">
    <button class="secondary big" ${s.index === 0 ? 'disabled' : ''} data-a="${act(() => { s.index = Math.max(0, s.index - 1); render(); })}" aria-label="Vorheriger Schritt">${icon('back')}</button>
    ${s.index < steps.length - 1
      ? `<button class="primary big grow" data-a="${act(() => { s.index++; render(); })}">Weiter${icon('chevron')}</button>`
      : `<button class="primary big grow" data-a="${act(() => push('notes', { dishID: dish.id, finish: true }))}">Fertig</button>`}</div>`;
  return { title: dish?.name ?? '', left: navBtn(icon('x'), act(closeModal), { label: 'Kochmodus beenden' }), body, bottom };
};

VIEWS.notes = pg => {
  const dish = store.library?.dishes[pg.p.dishID];
  if (!dish) return { title: 'Anmerkungen', body: empty('Gericht nicht gefunden') };
  const s = pg.s;
  s.kind ??= 'nextTime'; s.category ??= NOTE_CATEGORIES[0]; s.text ??= '';
  const add = () => {
    const t = s.text.trim();
    if (!t) return;
    s.text = '';
    store.addNote({ dishName: dish.name, kind: s.kind, category: s.kind === 'excel' ? s.category : null, text: t });
  };
  let form = `<div class="pad col gap">${seg([{ label: 'Fürs nächste Mal', value: 'nextTime' }, { label: 'Änderung für Excel', value: 'excel' }], s.kind, v => { s.kind = v; render(); })}</div>`;
  if (s.kind === 'excel') form += row(`<span class="grow">Kategorie</span><select class="select" data-ch="${act(v => { s.category = v; })}">${NOTE_CATEGORIES.map(c => `<option ${c === s.category ? 'selected' : ''}>${c}</option>`).join('')}</select>`);
  form += row(`<textarea class="field" rows="3" data-key="notetext" placeholder="${s.kind === 'excel' ? 'z. B. Cashewkerne 130 g → 80 g' : 'z. B. Spinat erst am Ende zugeben'}" data-in="${act(v => { const was = !!s.text.trim(); s.text = v; if (was !== !!v.trim()) render(); })}">${esc(s.text)}</textarea>`);
  form += row('<span class="accent semi">Hinzufügen</span>', { a: act(add), disabled: !s.text.trim() });
  let body = section({ header: 'Neue Anmerkung', body: form, footer: s.kind === 'excel' ? 'Kommt auf die Sammelliste unter Statistik, die du beim Überarbeiten der Excel abarbeitest.' : 'Erscheint, wenn du das Gericht wieder kochst.' });
  const notes = store.notesFor(dish);
  if (notes.length) body += section({ header: 'Gespeichert', body: notes.map(n => noteRow(n, true)).join('') });
  if (pg.p.finish) body += section({ body: linkRow('Zurück zum Tag', 'check', act(closeModal)), footer: 'Danach „Gekocht“ antippen, um das Feedback zur Menge zu geben.' });
  return { title: 'Anmerkungen', body };
};

export function noteRow(n, deletable = false) {
  const meta = [n.category, Cal.mediumDate(new Date(n.date)), n.done ? 'in Excel übernommen' : null].filter(Boolean).join(' · ');
  return row(`${badge(n.kind === 'excel' ? 'Excel' : 'Nächstes Mal', n.kind === 'excel' ? 'var(--blue)' : 'var(--brown)')}
    <div class="grow"><div class="${n.done ? 'strike' : ''}">${esc(n.text)}</div><div class="cap">${esc(meta)}</div></div>
    ${n.kind === 'excel' ? `<button class="iconbtn" data-a="${act(() => store.toggleNoteDone(n.id))}" aria-label="${n.done ? 'Als offen markieren' : 'Als übernommen markieren'}">${checkIcon(n.done)}</button>` : ''}
    ${deletable ? `<button class="iconbtn destr" data-a="${act(() => { if (confirm('Anmerkung löschen?')) store.deleteNote(n.id); })}" aria-label="Anmerkung löschen">${icon('trash')}</button>` : ''}`, { cls: 'top' });
}

// ================= Statistik =================

VIEWS.statsRoot = pg => {
  const s = pg.s;
  s.offset ??= 0; s.eatenMode ??= true;
  const start = store.weekStart(s.offset);
  const e = store.engine(start);
  if (!e) return { title: 'Statistik', right: gearButton(), body: empty('Keine Daten') };
  const stats = e.weekStats(), g = store.library.goals;
  const lastDay = s.offset < 0 ? 6 : s.offset === 0 ? Cal.dayIndex(new Date()) : -1;
  const eaten = e.eatenStats(lastDay, store.cookedWeightOverrides);
  const useEaten = s.eatenMode && s.offset <= 0;
  const avg = useEaten ? eaten.average : stats.average;
  const dayValues = useEaten ? eaten.days : stats.days;
  const satShare = avg.kcal > 0 ? avg.saturated * 9 / avg.kcal * 100 : 0;
  const freeShare = avg.kcal > 0 ? avg.freeSugar * 4 / avg.kcal * 100 : 0;

  let body = section({
    body: `<div class="pad col gap">${seg([{ label: 'Letzte', value: -1 }, { label: 'Diese', value: 0 }, { label: 'Nächste', value: 1 }], s.offset, v => { s.offset = v; render(); })}
      ${s.offset <= 0 ? seg([{ label: 'Gegessen', value: true }, { label: 'Laut Plan', value: false }], s.eatenMode, v => { s.eatenMode = v; render(); }) : ''}</div>`,
    footer: useEaten
      ? `Woche ${e.state.weekNumber} · ${SEASON_TITLE[e.state.season]}. Gezählt werden ${eaten.count} Tage: Frühstück wie geplant, nur abgehakte Zwischenmahlzeiten, gekochtes Abendessen abzüglich gemeldeter Reste.`
      : `Woche ${e.state.weekNumber} · ${SEASON_TITLE[e.state.season]}. Offene Tage zählen mit dem Gericht laut Excel-Plan.`
  });
  body += section({
    header: 'Ø pro Tag',
    body: goalBar('Kalorien', avg.kcal, g.kcal, ' kcal') + goalBar('Protein', avg.protein, g.protein, ' g', 'minimum') + goalBar('Kohlenhydrate', avg.carbs, g.carbs, ' g')
      + goalBar('Fett', avg.fat, g.fat, ' g') + goalBar('Ballaststoffe', avg.fiber, g.fiberMin, ' g', 'minimum')
      + goalBar('Gesättigte Fettsäuren', satShare, g.saturatedMaxShare * 100, ' % kcal', 'maximum', 1) + goalBar('Freier Zucker', freeShare, g.freeSugarMaxShare * 100, ' % kcal', 'maximum', 1)
  });
  const open = !!s.showPlants;
  body += section({
    header: 'Woche',
    body: goalBar('Verschiedene Pflanzen', stats.plantPoints, g.plantsPerWeek, '', 'minimum', 1) + goalBar('Fleisch und Fisch', stats.meatGrams, g.meatPerWeek, ' g', 'maximum')
      + row(`<span class="grow">Pflanzen dieser Woche (${stats.plantNames.length})</span>${icon('chevron', open ? 'chev rot90' : 'chev')}`, { a: act(() => { s.showPlants = !open; render(); }), cls: 'link' })
      + (open ? row(`<span class="cap">${esc(stats.plantNames.join(', '))}</span>`) : ''),
    footer: 'Pflanzen gewichtet wie in der Excel-Spalte „Pflanze“ (Kräuter 0,25, Saatenmischung 3).'
  });
  const WL = ['Samstag', 'Sonntag', 'Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag'];
  body += section({ header: 'Tage', body: dayValues.map((n, d) => row(`<span class="grow">${WL[d]}</span><span class="muted num">${Fmt.number(n.kcal)} kcal · ${Fmt.number(n.protein)} g P</span>`, { cls: 'small' })).join('') });

  // Weggeworfenes
  const recent = store.wasteEntries(Cal.add(new Date(), -28));
  const cost = recent.reduce((a, x) => a + store.wasteCost(x), 0);
  const tips = store.wasteTips(recent);
  body += section({
    header: 'Lebensmittel',
    body: row(`${icon('trash')}<span class="grow">Weggeworfen</span><span class="muted">${recent.length ? `${recent.length}× · ${Fmt.euro(cost)}` : 'nichts'}</span>`, { a: act(() => push('wasteStats')), chevron: true })
      + (tips.length ? row(`<span class="small guestc">${tips.length === 1 ? '1 Vorschlag für den Plan' : `${tips.length} Vorschläge für den Plan`}</span>`) : ''),
    footer: 'Letzte 4 Wochen. Erfassen kannst du im Tag unter „Weggeworfen erfassen“ oder in der Auswertung.'
  });

  // Feedback
  const summary = store.feedbackSummary();
  body += section({
    header: 'Feedback zu den Mengen',
    body: summary.length ? summary.map(x => {
      let hint = null;
      if (x.count >= 2) { if (x.left / x.count > 0.5) hint = 'Menge in der Excel senken?'; else if (x.hungry / x.count > 0.5) hint = 'Menge in der Excel erhöhen?'; }
      return row(`<div class="col"><div class="line"><span class="grow">${esc(x.dishName)}</span><span class="cap">${x.count}× gekocht</span></div>
        <div class="badges">${x.ok > 0 ? badge(`${x.ok}× passt`, 'var(--accent)') : ''}${x.hungry > 0 ? badge(`${x.hungry}× Hunger`, 'var(--guests)') : ''}${x.left > 0 ? badge(`${x.left}× übrig${x.averageLeft != null ? ` · Ø ${Fmt.number(x.averageLeft)} g` : ''}`, 'var(--gray)') : ''}</div>
        ${hint ? `<div class="cap guestc">${hint}</div>` : ''}</div>`);
    }).join('') : row('<span class="muted">Noch kein Feedback. Nach „Als gekocht markieren“ fragt die App, ob die Menge gepasst hat.</span>'),
    footer: summary.length ? 'Über alle Wochen. Ein Hinweis erscheint, wenn ein Gericht mindestens zweimal und mehrheitlich nicht gepasst hat.' : ''
  });

  // Änderungen für die Excel
  const openNotes = store.openExcelNotes;
  body += section({
    header: 'Änderungen für die Excel',
    body: openNotes.length
      ? openNotes.map(n => `<div class="notegroup"><div class="cap semi pad-x">${esc(n.dishName)}</div>${noteRow(n)}</div>`).join('') + linkRow('Liste teilen', 'share', act(() => shareText(store.excelNotesText(), 'Änderungen für die Excel')))
      : row('<span class="muted">Keine offenen Änderungen.</span>'),
    footer: 'Aus den Anmerkungen zu den Gerichten. Abhaken, sobald die Änderung in der Excel steht.'
  });

  // Rückfluss
  const la = store.user.learnedAmounts;
  body += section({
    header: 'Rückfluss nach Excel',
    body: la.length ? row(`<span>${la.length} nachgetragene Mengen</span>`) + linkRow('Als CSV exportieren', 'share', act(() => shareFile('Essenplan-Mengen.csv', store.learnedAmountsCSV(), 'text/csv'))) : row('<span class="muted">Noch keine nachgetragenen Mengen.</span>'),
    footer: 'Übertrage die Mengen in die Excel und importiere danach die neue Version.'
  });
  return { title: 'Statistik', right: gearButton(), body };
};
