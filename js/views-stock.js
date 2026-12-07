// Vorrat (Überhang aus Packungen) und eigenes Gericht (Version 5)
import { store } from './instance.js';
import { Cal, Fmt, WEEKDAY_LONG, uuid } from './model.js';
import { ui, VIEWS, act, render, push, pop, openModal, closeModal, toast, esc, icon, checkIcon, section, row, linkRow, badge, switchRow, stepper, navBtn, empty } from './ui.js';
import { searchField } from './views-week.js';

const daysText = d => d === 1 ? '1 Tag' : `${d} Tage`;

// ================= Vorrat =================

VIEWS.stock = pg => {
  const s = pg.s;
  const lib = store.library;
  if (!lib) return { title: 'Vorrat', body: empty('Keine Daten') };
  const prompts = store.stockPrompts();
  let body = '';

  if (prompts.length) {
    const x = prompts[0];
    const shelf = store.stockShelf(x);
    const answer = a => { const msg = store.stockAnswer(x.id, a); if (msg) toast(msg); };
    body += `<section class="sec"><div class="callout col">
      <div class="line top">${icon('clock')}<span class="grow"><b>${esc(x.name)} (${Fmt.amount(x.amount, x.pieces)})</b> ist über der Haltbarkeit. Gekauft ${Cal.dayLabel(new Date(x.boughtOn))}, hält ${daysText(shelf)}.</span></div>
      <div class="answer3">
        <button data-a="${act(() => answer('good'))}">Noch gut</button>
        <button data-a="${act(() => answer('used'))}">Verbraucht</button>
        <button class="destr" data-a="${act(() => answer('tossed'))}">Weggeworfen</button>
      </div>
      ${prompts.length > 1 ? `<div class="cap">Danach noch ${prompts.length - 1} weitere.</div>` : ''}
    </div></section>`;
  }

  // Wofür wird es diese Woche noch gebraucht?
  const e = store.engine(store.weekStart(store.activeWeekOffset()));
  const usedBy = key => {
    if (!e) return null;
    for (const entry of e.remaining) {
      const d = e.dishFor(entry);
      if (d && d.items.some(i => store.calc.componentKeys(i.key).includes(key))) return d.name;
    }
    return null;
  };

  const groups = [['Bald aufbrauchen', []], ['Kühlschrank', []], ['Vorratsschrank', []]];
  const items = [...store.stock].filter(x => x.amount > 0).sort((a, b) => new Date(a.boughtOn) - new Date(b.boughtOn));
  for (const x of items) {
    const left = store.stockLeft(x);
    const shelf = store.stockShelf(x);
    const g = left != null && left <= 2 ? 0 : (shelf != null && shelf < (lib.bulkShelfThreshold ?? 35) ? 1 : 2);
    groups[g][1].push(x);
  }

  for (const [title, list] of groups) {
    if (!list.length) continue;
    body += section({
      header: title,
      body: list.map(x => {
        const left = store.stockLeft(x);
        const shelf = store.stockShelf(x);
        let meta = `gekauft ${Cal.dayLabel(new Date(x.boughtOn))}`;
        if (left == null) meta += ' · Haltbarkeit unbekannt';
        else if (left < 0) meta += ' · über der Haltbarkeit';
        else if (shelf >= (lib.bulkShelfThreshold ?? 35)) meta += ' · lange haltbar';
        else meta += left === 0 ? ' · heute aufbrauchen' : ` · noch ${daysText(left)}`;
        const use = usedBy(x.key);
        const open = s.open === x.id;
        const step = store.stockStep(x);
        let html = row(`<div class="grow"><div class="line wrap"><span>${esc(x.name)}</span>${use ? badge(`passt zu: ${use}`, left != null && left <= 2 ? 'var(--guests)' : 'var(--accent)') : ''}</div><div class="cap">${esc(meta)}</div></div><b class="num">${Fmt.amount(x.amount, x.pieces)}</b>`,
          { a: act(() => { s.open = open ? null : x.id; render(); }) });
        if (open) {
          html += row(`<div class="stockedit"><button data-a="${act(() => store.stockAdjust(x.id, -step))}" aria-label="${Fmt.number(step)} weniger">${icon('minus')}</button><button data-a="${act(() => store.stockAdjust(x.id, step))}" aria-label="${Fmt.number(step)} mehr">${icon('plus')}</button><span class="grow"></span><button class="secondary small" data-a="${act(() => { store.stockEmpty(x.id); s.open = null; toast(`${x.name} als aufgebraucht markiert.`); })}">Aufgebraucht</button></div>`);
        }
        return html;
      }).join('')
    });
  }

  if (!items.length) {
    body += section({ body: row('<span class="muted">Der Vorrat ist leer. Nach „Einkauf erledigt“ kommt hier der Überhang aus Packungen dazu.</span>') });
  }
  body += section({
    body: linkRow('Zum Vorrat hinzufügen', 'plus', act(() => push('stockAdd', {}))),
    footer: 'Der Vorrat nimmt ab, wie geplant gegessen wird. Korrigiere nur, wenn etwas abweicht. Was über der Haltbarkeit ist, fragt die App einmal nach.'
  });
  return { title: 'Vorrat', body };
};

// ================= Zum Vorrat hinzufügen =================

VIEWS.stockAdd = pg => {
  const s = pg.s;
  if (s.draft) {
    const d = s.draft;
    const step = d.pieces ? 1 : 50;
    s.amount ??= d.pieces ? 1 : 500;
    let body = section({
      header: `Wie viel ${esc(d.name)}?`,
      body: `<div class="pad"><div class="gram"><button data-a="${act(() => { s.amount = Math.max(step, s.amount - step); render(); })}" aria-label="weniger">${icon('minus')}</button><div class="grow center"><b class="big num">${Fmt.amount(s.amount, d.pieces)}</b></div><button data-a="${act(() => { s.amount += step; render(); })}" aria-label="mehr">${icon('plus')}</button></div></div>`,
      footer: d.shelfLifeDays != null ? `Laut Excel haltbar: ${daysText(d.shelfLifeDays)}. Als Kaufdatum gilt heute.` : 'Als Kaufdatum gilt heute.'
    });
    body += section({ body: row('<b class="grow center accent">Hinzufügen</b>', { a: act(() => { store.addStock(d, s.amount); toast(`${d.name} im Vorrat.`); pop(); }) }) });
    return { title: d.name, left: navBtn(`${icon('back')}Zurück`, act(() => { s.draft = null; s.amount = null; render(); })), body };
  }
  let body = searchField(pg, 'Lebensmittel suchen');
  const results = store.wasteSearch(s.search || '', []);
  body += section({
    header: 'Lebensmittel',
    body: (s.search || '').trim()
      ? (results.length ? results.map(d => row(`<span class="grow">${esc(d.name)}</span>`, { a: act(() => { s.draft = d; render(); }), chevron: true })).join('') : row('<span class="muted">Nichts gefunden.</span>'))
      : row('<span class="muted">Suche ein Lebensmittel aus der Excel, z. B. Reis oder Mehl.</span>')
  });
  return { title: 'Zum Vorrat', body };
};

// ================= Eigenes Gericht =================

VIEWS.customDish = pg => {
  const start = Cal.fromKey(pg.p.startKey), day = pg.p.day;
  const s = pg.s;
  s.name ??= ''; s.portions ??= 1; s.items ??= []; s.excel ??= true;
  const calc = store.calc;
  const title = 'Eigenes Gericht';

  if (s.done) {
    return {
      title, left: navBtn('Fertig', act(closeModal)),
      body: `<div class="donebox pad2">${checkIcon(true)}<h2>Gespeichert</h2><p class="sub">${esc(s.done)}</p>
        <button class="primary big wide" data-a="${act(() => { closeModal(); openModal('feedback', { startKey: pg.p.startKey, day }); })}">Weiter zum Feedback</button>
        <button class="secondary big wide" data-a="${act(closeModal)}">Fertig</button></div>`
    };
  }

  const stepFor = it => it.pieces ? 1 : it.amount >= 200 ? 50 : it.amount >= 50 ? 25 : 5;
  const addItem = d => {
    if (s.items.some(i => i.key === d.key)) return;
    s.items.push({ key: d.key, name: d.name, pieces: d.pieces, amount: d.amount ?? (d.pieces ? 1 : 100), stock: d.stock ?? 0 });
    s.search = '';
    render();
  };

  // Aus dem Vorrat
  const stockNow = store.stockNow();
  const chips = stockNow.map(x => {
    const inList = s.items.some(i => i.key === x.key);
    return `<button class="chip ${inList ? 'on' : ''}" data-a="${act(() => { if (inList) s.items = s.items.filter(i => i.key !== x.key); else addItem({ ...x, stock: x.amount }); render(); })}">${inList ? icon('check') : icon('plus')}${esc(x.name)} · ${Fmt.amount(x.amount, x.pieces)}</button>`;
  }).join('');

  let body = section({
    body: row(`<input class="field" type="text" placeholder="Name, z. B. Gemüsepfanne mit Ei" data-key="cname" value="${esc(s.name)}" data-in="${act(v => { s.name = v; render(); })}">`)
      + row(stepper(`Portionen <span class="muted num">${Fmt.number(s.portions)}</span>`,
        () => { s.portions = Math.max(1, s.portions - 1); render(); }, () => { s.portions = Math.min(12, s.portions + 1); render(); },
        { minusDisabled: s.portions <= 1 }))
  });
  if (chips) body += section({ header: 'Aus dem Vorrat', plain: true, body: `<div class="chipwrap">${chips}</div>` });

  // Zutaten
  let rows = s.items.map(it => {
    const step = stepFor(it);
    const fromStock = it.stock > 0 ? (it.amount >= it.stock ? 'Vorrat aufgebraucht' : `aus dem Vorrat, Rest ${Fmt.amount(it.stock - it.amount, it.pieces)}`) : 'nicht im Vorrat';
    return row(`<div class="grow"><div>${esc(it.name)}</div><div class="cap">${esc(fromStock)}</div></div>
      <div class="stockedit"><button data-a="${act(() => { it.amount = Math.max(step, it.amount - step); render(); })}" aria-label="${esc(it.name)} weniger">${icon('minus')}</button><b class="num amt">${Fmt.amount(it.amount, it.pieces)}</b><button data-a="${act(() => { it.amount += step; render(); })}" aria-label="${esc(it.name)} mehr">${icon('plus')}</button></div>
      <button class="iconbtn destr" data-a="${act(() => { s.items = s.items.filter(i => i !== it); render(); })}" aria-label="${esc(it.name)} entfernen">${icon('trash')}</button>`);
  }).join('');
  if (!s.items.length) rows = row('<span class="muted">Noch keine Zutaten. Tippe oben auf den Vorrat oder suche unten.</span>');
  body += section({ header: 'Zutaten · gesamt', body: rows });

  body += searchField(pg, 'Zutat aus der Excel suchen');
  if ((s.search || '').trim()) {
    const results = store.wasteSearch(s.search, []).filter(d => !s.items.some(i => i.key === d.key));
    body += section({ body: results.length ? results.slice(0, 12).map(d => {
      const st = stockNow.find(x => x.key === d.key);
      return row(`${icon('plus', 'accent')}<span class="grow">${esc(d.name)}</span>${st ? `<span class="cap">${Fmt.amount(st.amount, st.pieces)} im Vorrat</span>` : ''}`, { a: act(() => addItem({ ...d, stock: st?.amount ?? 0, amount: st ? st.amount : undefined })) });
    }).join('') : row('<span class="muted">Nichts gefunden.</span>') });
  }

  // Nährwerte deiner Portion
  const n = calc.nutrientsOf(s.items.map(i => ({ key: i.key, amount: i.amount })));
  const per = s.portions > 0 ? 1 / s.portions : 1;
  body += section({
    body: `<div class="pad"><div class="line base"><div class="stat"><b class="num">${Fmt.number(n.kcal * per)}</b><span>kcal deine Portion</span></div><div class="stat"><b class="num">${Fmt.number(n.protein * per)} g</b><span>Protein</span></div></div></div>`
  });
  body += section({ body: switchRow('Für die Excel vormerken', s.excel, on => { s.excel = on; render(); }, 'kommt auf „Änderungen für die Excel“ als neues Gericht') });

  const valid = s.name.trim() && s.items.length > 0;
  const save = () => {
    const name = s.name.trim();
    const { used } = store.saveCustomDish(start, day, { name, portions: s.portions, items: s.items.map(i => ({ key: i.key, name: i.name, amount: i.amount, pieces: i.pieces })), excel: s.excel });
    const usedText = s.items.filter(i => i.stock > 0).map(i => i.amount >= i.stock ? `${i.name} aufgebraucht` : `${i.name} −${Fmt.amount(Math.min(i.amount, i.stock), i.pieces)}`);
    s.done = `${name} zählt für ${WEEKDAY_LONG[day]}.${usedText.length ? ` Vorrat: ${usedText.join(', ')}.` : ''} Das geplante Gericht bleibt im Pool.${s.excel ? ' Auf der Liste für die Excel vorgemerkt.' : ''}`;
    render();
  };
  return {
    title,
    bottom: `<div class="nextstep"><button class="primary big" ${valid ? '' : 'disabled'} data-a="${act(save)}">Als gekocht speichern${icon('check')}</button></div>`,
    body
  };
};
