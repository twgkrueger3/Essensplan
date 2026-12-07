// Nährwerte, Plan-Logik und Tracking (entspricht Nutrition.swift, PlanEngine.swift, Tracking.swift)
import {
  nameKey, zeroN, addN, scaleN, Fmt, WEEKDAY_SHORT, DEFAULT_COUPLINGS, couplingID, deCompare
} from './model.js';

export const couplingsOf = lib => lib.couplingsRaw || DEFAULT_COUPLINGS;
export const stepsFor = (lib, dish) => (lib.recipeStepsRaw || {})[nameKey(dish.name)] || [];
export const isYearRound = dish => dish.seasons.length === 2;

/** Seitenzahl aus der Excel-Notiz (z. B. „S.146“) → Quelle im Buch. */
export function bookSource(dish) {
  const m = dish.note && /S\.?\s*\d+/.exec(dish.note);
  if (!m) return null;
  return `Tim Spector, „Nahrung fürs Leben“, S. ${m[0].replace(/\D/g, '')}`;
}

// ---------------- Rechner ----------------

export class Calculator {
  constructor(library, learned) {
    this.library = library;
    this.learned = {};
    for (const e of [...(learned || [])].sort((a, b) => new Date(a.date) - new Date(b.date))) {
      this.learned[nameKey(e.dishName) + '|' + nameKey(e.ingredientName)] = e.amount;
    }
    const nutrients = {}, prices = {};
    const resolve = (key, depth) => {
      const ing = library.ingredients[key];
      if (ing) return [ing.per100, ing.pricePer100 ?? 0];
      const recipe = library.recipes[key];
      if (!recipe || depth >= 4) return [zeroN(), 0];
      if (nutrients[key] && prices[key] != null) return [nutrients[key], prices[key]];
      const total = recipeTotal(recipe);
      if (!(total > 0)) return [zeroN(), 0];
      let sum = zeroN(), price = 0;
      for (const c of recipe.components) {
        const [n, p] = resolve(c.key, depth + 1);
        sum = addN(sum, scaleN(n, c.amount / 100));
        price += p * c.amount / 100;
      }
      nutrients[key] = scaleN(sum, 100 / total);
      prices[key] = price * 100 / total;
      return [nutrients[key], prices[key]];
    };
    for (const key of Object.keys(library.recipes)) resolve(key, 0);
    this.recipePer100 = nutrients;
    this.recipePrice = prices;
  }

  per100(key) { return this.library.ingredients[key]?.per100 ?? this.recipePer100[key] ?? zeroN(); }
  pricePer100(key) {
    const ing = this.library.ingredients[key];
    if (ing && ing.pricePer100 != null) return ing.pricePer100;
    return this.recipePrice[key] ?? null;
  }
  displayName(key) { return this.library.ingredients[key]?.name ?? this.library.recipes[key]?.name ?? key; }
  learnedAmount(dishName, item) { return this.learned[nameKey(dishName) + '|' + item.key] ?? null; }

  /** Menge aus der Excel oder – falls dort leer – die in der App nachgetragene Menge. */
  amount(item, dishName) {
    if (item.amount != null) return item.amount;
    if (!dishName) return null;
    return this.learnedAmount(dishName, item);
  }

  nutrientsOf(items, dishName = null, factor = 1) {
    let sum = zeroN();
    for (const item of items) {
      const a = this.amount(item, dishName);
      if (!(a > 0)) continue;
      sum = addN(sum, scaleN(this.per100(item.key), a * factor / 100));
    }
    return sum;
  }
  dishNutrients(dish, factor = 1) { return this.nutrientsOf(dish.items, dish.name, factor); }

  cost(items, dishName = null, factor = 1) {
    let s = 0;
    for (const item of items) {
      const a = this.amount(item, dishName), p = this.pricePer100(item.key);
      if (a == null || p == null) continue;
      s += p * a * factor / 100;
    }
    return s;
  }

  /** Löst Rezepte in ihre gekauften Zutaten auf (anteilig zur Menge). */
  expand(key, amount, depth = 0) {
    const recipe = this.library.recipes[key];
    const total = recipe ? recipeTotal(recipe) : 0;
    if (!recipe || depth >= 4 || !(total > 0)) return [{ key, amount }];
    const f = amount / total;
    return recipe.components.flatMap(c => this.expand(c.key, c.amount * f, depth + 1));
  }

  componentKeys(key, depth = 0) {
    const recipe = this.library.recipes[key];
    if (!recipe || depth >= 4) return [key];
    return recipe.components.flatMap(c => this.componentKeys(c.key, depth + 1));
  }

  /** Kürzeste Haltbarkeit einer Zutat bzw. der Bestandteile eines Rezepts. */
  shelfLife(key) {
    const ing = this.library.ingredients[key];
    if (ing) return ing.shelfLifeDays ?? null;
    const vals = this.componentKeys(key).map(k => this.library.ingredients[k]?.shelfLifeDays).filter(v => v != null);
    return vals.length ? Math.min(...vals) : null;
  }

  isVegetarian(dish) {
    return !dish.items.flatMap(i => this.componentKeys(i.key)).some(k => this.library.ingredients[k]?.vegetarian === false);
  }
  containsFish(dish) {
    const fish = ['lachs', 'fisch', 'thunfisch', 'anchov', 'sardell', 'garnele', 'forelle'];
    return dish.items.some(i => fish.some(f => i.key.includes(f)));
  }
  containsGluten(dish) {
    return dish.items.flatMap(i => this.componentKeys(i.key)).some(k => this.library.ingredients[k]?.containsGluten === true);
  }

  /** Mengen-Text einer Planzeile. */
  amountText(item, dishName = null, factor = 1) {
    const pieces = this.library.ingredients[item.key]?.countsInPieces ?? false;
    const a = this.amount(item, dishName);
    if (a != null) return Fmt.amount(a * factor, pieces) + (item.amount == null ? ' (nachgetragen)' : '');
    return 'nach Bedarf';
  }
}

export const recipeTotal = r => r.components.reduce((s, c) => s + c.amount, 0);

// ---------------- Packungen ----------------

/** Rundet eine benötigte Menge auf ganze Packungen bzw. Stücke.
 *  Liefert {buy, label, extra, alts:[{label, buy, extra}], idx, packed}. */
export function packPlan(ing, need, choice = 0) {
  const pieces = ing?.countsInPieces ?? false;
  const pack = ing?.pack ?? null;
  const exact = { buy: need, label: Fmt.amount(need, pieces), extra: 0, alts: [], idx: 0, packed: false };
  if (!(need > 0) || !pack || pack.k === 'loose') return exact;
  if (pack.k === 'piece') {
    let n;
    if (pieces || !(pack.weight > 0)) n = Math.ceil(need - 1e-6);
    else {
      const x = need / pack.weight;
      n = Math.max(1, x - Math.floor(x) <= 0.1 ? Math.floor(x) : Math.ceil(x));
    }
    const buy = pieces || !(pack.weight > 0) ? n : n * pack.weight;
    return { buy, label: `${n} Stück`, extra: Math.max(0, buy - need), alts: [], idx: 0, packed: true, pieceWeight: pack.weight };
  }
  const sizes = pack.sizes.slice(0, 3);
  const combos = [];
  const walk = (i, counts) => {
    if (i === sizes.length) {
      const total = counts.reduce((a, n, k) => a + n * sizes[k], 0);
      if (total >= need - 1e-6 && total > 0) combos.push({ counts: [...counts], total, n: counts.reduce((a, b) => a + b, 0) });
      return;
    }
    const max = Math.min(40, Math.ceil(need / sizes[i]) + 1);
    for (let c = 0; c <= max; c++) { counts[i] = c; walk(i + 1, counts); }
  };
  walk(0, []);
  combos.sort((a, b) => (a.total - b.total) || (a.n - b.n));
  const seen = new Set(), alts = [];
  for (const c of combos) {
    const label = c.counts.map((n, k) => n ? `${n} × ${Fmt.amount(sizes[k], pieces)}` : '').filter(Boolean).reverse().join(' + ');
    if (seen.has(label)) continue;
    // keine überflüssige Packung, und bei gleicher Menge nur die Variante mit weniger Packungen
    if (c.counts.some((n, k) => n > 0 && c.total - sizes[k] >= need - 1e-6)) continue;
    if (alts.some(x => x.total === c.total)) continue;
    seen.add(label);
    alts.push({ label, buy: c.total, extra: c.total - need, total: c.total, n: c.n });
    if (alts.length >= 3) break;
  }
  if (!alts.length) return exact;
  const idx = Math.min(choice || 0, alts.length - 1);
  return { buy: alts[idx].buy, label: alts[idx].label, extra: alts[idx].extra, alts, idx, packed: true };
}

// ---------------- Wochenzustand ----------------

export function newWeekState(startKey, season, weekNumber) {
  return {
    startDate: startKey, season, weekNumber, choices: {}, cooked: [], guests: {}, checked: [], bulkShopping: false,
    phase: null, plannedAway: [], prepDone: [], snackEaten: [], feedback: {}, extraRest: {}, checkedDates: {},
    customDishes: {}, packChoice: {}, shopCommit: null
  };
}

/** Aktuelle Phase. Wochen ohne Phase: mit Wahl = Woche, sonst Planen. */
export const phaseOf = s => s.phase ?? (Object.keys(s.choices).length ? 3 : 0);

const sameChoice = (a, b) => a && b && a.t === b.t && a.id === b.id && (a.part ?? 0) === (b.part ?? 0);
const has = (arr, v) => arr.includes(v);
const remove = (arr, v) => { const i = arr.indexOf(v); if (i >= 0) arr.splice(i, 1); };
const insert = (arr, v) => { if (!arr.includes(v)) arr.push(v); };
const clone = o => structuredClone(o);

// ---------------- Plan-Logik ----------------

export class PlanEngine {
  constructor(library, state, calc) {
    this.library = library;
    this.state = state;
    this.calc = calc;
    this.template = library.weeks.find(w => w.season === state.season && w.number === state.weekNumber)
      ?? library.weeks.find(w => w.number === state.weekNumber) ?? null;
  }

  with(state) { return new PlanEngine(this.library, state, this.calc); }

  get entries() { return this.template?.pool ?? []; }
  entry(id) { return this.entries.find(e => e.id === id) ?? null; }
  dish(id) {
    if (typeof id === 'string' && id.startsWith('custom:')) return this.customDish(id.slice(7));
    return this.library.dishes[id] ?? null;
  }

  /** Eigenes Gericht (nicht in der Excel) als Gericht mit Mengen pro Portion. */
  customDish(id) {
    const cd = (this.state.customDishes || {})[id];
    if (!cd) return null;
    const p = cd.portions > 0 ? cd.portions : 1;
    return {
      id: 'custom:' + id, name: cd.name, note: null, seasons: [], batchDays: 1, leftoverFactor: 0, custom: true,
      items: cd.items.map(i => ({ name: i.name, key: i.key, amount: i.amount / p }))
    };
  }
  dishFor(e) { return this.library.dishes[e.dishID] ?? null; }
  choice(day) { return this.state.choices[day] ?? null; }

  get usedEntryIDs() {
    const s = new Set();
    for (const c of Object.values(this.state.choices)) if (c.t === 'pool') s.add(c.id);
    return s;
  }

  /** Gerichte, deren Tage alle als „auswärts“ geplant sind. */
  get droppedEntryIDs() {
    const away = this.state.plannedAway;
    if (!away.length) return new Set();
    return new Set(this.entries.filter(e => {
      for (let k = 0; k < Math.max(1, e.days); k++) if (!away.includes(e.plannedDay + k)) return false;
      return true;
    }).map(e => e.id));
  }

  get remaining() {
    const used = this.usedEntryIDs, dropped = this.droppedEntryIDs;
    return this.entries.filter(e => !used.has(e.id) && !dropped.has(e.id));
  }

  plannedEntry(day) {
    return this.entries.find(e => day >= e.plannedDay && day < e.plannedDay + Math.max(1, e.days)) ?? null;
  }

  get freeDays() { const o = []; for (let d = 0; d < 7; d++) if (!this.choice(d)) o.push(d); return o; }

  startDay(e) {
    for (const [d, c] of Object.entries(this.state.choices)) if (c.t === 'pool' && c.id === e.id && (c.part ?? 0) === 0) return +d;
    return null;
  }

  deadline(dish) {
    let shelf = null;
    for (const item of dish.items) {
      const a = this.calc.amount(item, dish.name);
      if (!(a > 0)) continue;
      const s = this.calc.shelfLife(item.key);
      if (s != null) shelf = shelf == null ? s : Math.min(shelf, s);
    }
    if (shelf == null) return null;
    const last = Math.max(0, shelf - 1);
    return last < 6 ? last : null;
  }

  /** {k:'none'|'until'|'soon'|'lastDay'|'overdue', d} */
  freshness(dish, today) {
    const d = this.deadline(dish);
    if (d == null) return { k: 'none' };
    if (today == null) return { k: 'until', d };
    if (today > d) return { k: 'overdue', d };
    if (today === d) return { k: 'lastDay' };
    if (d - today <= 2) return { k: 'soon', d };
    return { k: 'until', d };
  }

  /** Optionen für einen Tag; ist der Tag belegt, wird gerechnet, als wäre er frei. */
  options(day) {
    const base = this.clearing(day);
    const eng = this.with(base);
    const free = eng.freeDays;
    const rest = eng.remaining;
    const result = [];
    for (const e of rest) {
      const dish = this.dishFor(e);
      if (!dish) continue;
      let blocked = null;
      if (e.days === 2 && (day === 6 || base.choices[day + 1] != null)) {
        blocked = 'Braucht 2 freie Tage am Stück.';
      } else {
        let newFree = free.filter(d => d !== day);
        if (e.days === 2) newFree = newFree.filter(d => d !== day + 1);
        const newRest = rest.filter(x => x.id !== e.id);
        if (!PlanEngine.feasible(newFree, newRest)) {
          const blocker = newRest.find(x => x.days === 2);
          const b = blocker && this.dishFor(blocker);
          blocked = b ? `Danach passt „${b.name}“ (2 Tage) nicht mehr in die Woche.` : 'Danach geht die Woche nicht mehr auf.';
        }
      }
      result.push({ entry: e, dish, blocked, available: !blocked, deadline: this.deadline(dish), plannedThisDay: e.plannedDay === day });
    }
    return result.sort((a, b) => {
      if (a.available !== b.available) return a.available ? -1 : 1;
      const da = a.deadline ?? 99, db = b.deadline ?? 99;
      if (da !== db) return da - db;
      if (a.plannedThisDay !== b.plannedThisDay) return a.plannedThisDay ? -1 : 1;
      return deCompare(a.dish.name, b.dish.name);
    });
  }

  /** Lassen sich die übrigen Gerichte noch auf die freien Tage verteilen? */
  static feasible(freeDays, entries) {
    const days = [...freeDays].sort((a, b) => a - b);
    const freeSet = new Set(days);
    let singles = entries.filter(e => e.days === 1).length;
    let doubles = entries.filter(e => e.days >= 2).length;
    const filled = new Set();
    const search = (start, empty) => {
      let i = start;
      while (i < days.length && filled.has(days[i])) i++;
      if (i === days.length) return (singles === 0 && doubles === 0) || empty === 0;
      const day = days[i];
      if (singles > 0) {
        singles--; filled.add(day);
        if (search(i + 1, empty)) return true;
        singles++; filled.delete(day);
      }
      if (doubles > 0 && day < 6 && freeSet.has(day + 1) && !filled.has(day + 1)) {
        doubles--; filled.add(day); filled.add(day + 1);
        if (search(i + 1, empty)) return true;
        doubles++; filled.delete(day); filled.delete(day + 1);
      }
      return search(i + 1, empty + 1);
    };
    return search(0, 0);
  }

  // ----- Wahl ändern (liefert neuen Zustand) -----

  choosing(entry, day) {
    let s = this.clearing(day);
    if (entry.days === 2 && day < 6) s = this.with(s).clearing(day + 1);
    s.choices[day] = { t: 'pool', id: entry.id, part: 0 };
    if (entry.days === 2 && day < 6) s.choices[day + 1] = { t: 'pool', id: entry.id, part: 1 };
    return s;
  }
  choosingJoker(dish, day) { const s = this.clearing(day); s.choices[day] = { t: 'joker', id: dish.id }; return s; }
  choosingEatenOut(day) { const s = this.clearing(day); s.choices[day] = { t: 'out' }; return s; }

  /** Entfernt die Wahl eines Tages; bei Zwei-Tages-Gerichten beide Tage. */
  clearing(day) {
    const s = clone(this.state);
    const c = s.choices[day];
    if (c && c.t === 'pool') {
      for (const [d, o] of Object.entries(s.choices)) {
        if (o.t === 'pool' && o.id === c.id) { delete s.choices[d]; remove(s.cooked, +d); }
      }
    } else {
      delete s.choices[day];
      remove(s.cooked, day);
    }
    return s;
  }

  /** Zwei-Tages-Gericht schon am ersten Tag aufgegessen: zweiter Tag wird frei. */
  finishingEarly(day) {
    const s = clone(this.state);
    const c = s.choices[day];
    if (c && c.t === 'pool' && c.part === 1) delete s.choices[day];
    return s;
  }

  // ----- Tage, Portionen, Nährwerte -----

  /** {k:'open'} | {k:'cook', dish, entry, portions} | {k:'rest', dish, entry} | {k:'out'} */
  dinner(day) {
    const c = this.choice(day);
    if (!c) return { k: 'open' };
    if (c.t === 'out') return { k: 'out' };
    if (c.t === 'custom') {
      const d = this.customDish(c.id);
      if (!d) return { k: 'open' };
      return { k: 'cook', dish: d, entry: null, portions: this.state.customDishes[c.id].portions || 1 };
    }
    if (c.t === 'joker') {
      const d = this.dish(c.id);
      if (!d) return { k: 'open' };
      return { k: 'cook', dish: d, entry: null, portions: this.portions(day, 'dinner') + d.leftoverFactor };
    }
    const e = this.entry(c.id), d = e && this.dishFor(e);
    if (!e || !d) return { k: 'open' };
    if ((c.part ?? 0) === 0) return { k: 'cook', dish: d, entry: e, portions: this.cookPortions(e, day) };
    return { k: 'rest', dish: d, entry: e };
  }

  /** Gericht, das an einem Tag gegessen wird: gewählt oder laut Excel-Plan (falls frei). */
  effectiveDish(day) {
    const di = this.dinner(day);
    if (di.k === 'cook' || di.k === 'rest') return di.dish;
    if (di.k === 'out') return null;
    const used = this.usedEntryIDs, dropped = this.droppedEntryIDs;
    const e = this.entries.find(x => !used.has(x.id) && !dropped.has(x.id) && day >= x.plannedDay && day < x.plannedDay + x.days);
    return e ? this.dishFor(e) : null;
  }

  portions(day, meal) {
    return 1 + (this.state.guests[day] || []).filter(g => g.meals.includes(meal)).reduce((s, g) => s + g.factor, 0);
  }

  cookPortions(e, startDay) {
    let p = 0;
    for (let k = 0; k < Math.max(1, e.days); k++) if (startDay + k <= 6) p += this.portions(startDay + k, 'dinner');
    return p + (this.dishFor(e)?.leftoverFactor ?? 0);
  }

  /** Geplante Reste vom Vortag (z. B. Pizza Samstag → Sonntag mittags ½ Portion). */
  leftover(day) {
    if (day <= 0) return null;
    const c = this.choice(day - 1);
    if (!c) return null;
    if (c.t === 'joker') {
      const d = this.dish(c.id);
      if (d && d.leftoverFactor > 0) return { dish: d, factor: d.leftoverFactor };
    } else if (c.t === 'pool') {
      const e = this.entry(c.id);
      const d = e && this.dishFor(e);
      if (e && (c.part ?? 0) === e.days - 1 && d && d.leftoverFactor > 0) return { dish: d, factor: d.leftoverFactor };
    }
    return null;
  }

  dayTemplate(day) {
    const t = this.template;
    if (!t || day >= t.days.length) return { breakfast: [], lunchTitle: null, lunch: [] };
    return t.days[day];
  }

  dayNutrients(day, previewDish = null, usePlanForOpen = false) {
    const t = this.dayTemplate(day);
    let sum = addN(this.calc.nutrientsOf(t.breakfast), this.calc.nutrientsOf(t.lunch));
    const lo = this.leftover(day);
    if (lo) sum = addN(sum, this.calc.dishNutrients(lo.dish, lo.factor));
    if (previewDish) {
      sum = addN(sum, this.calc.dishNutrients(previewDish));
    } else if (usePlanForOpen && this.effectiveDish(day)) {
      sum = addN(sum, this.calc.dishNutrients(this.effectiveDish(day)));
    } else {
      const di = this.dinner(day);
      if (di.k === 'cook' || di.k === 'rest') sum = addN(sum, this.calc.dishNutrients(di.dish));
    }
    return sum;
  }

  // ----- Einkauf -----

  shoppingList(bulkWeeks = []) {
    const lines = {};
    const lib = this.library, calc = this.calc;
    const add = (item, dishName, factor, source, onlyDurable = false) => {
      const amount = calc.amount(item, dishName);
      const parts = amount != null
        ? calc.expand(item.key, amount * factor)
        : calc.componentKeys(item.key).map(k => ({ key: k, amount: null }));
      for (const part of parts) {
        if (onlyDurable) {
          const shelf = calc.shelfLife(part.key);
          if (shelf == null || shelf < lib.bulkShelfThreshold) continue;
        }
        const ing = lib.ingredients[part.key];
        const line = lines[part.key] ||= {
          key: part.key, name: ing?.name ?? calc.displayName(part.key), category: ing?.category ?? 'Sonstiges',
          amount: 0, untracked: false, pieces: ing?.countsInPieces ?? false, cost: 0, sources: new Set()
        };
        if (part.amount != null) {
          line.amount += part.amount;
          const p = calc.pricePer100(part.key);
          if (p != null) line.cost += p * part.amount / 100;
        } else {
          line.untracked = true;
        }
        line.sources.add(source);
      }
    };

    for (let day = 0; day < 7; day++) {
      const t = this.dayTemplate(day);
      for (const item of t.breakfast) add(item, null, this.portions(day, 'breakfast'), 'Frühstück');
      for (const item of t.lunch) add(item, null, this.portions(day, 'lunch'), t.lunchTitle ?? 'Mittag');
    }
    const dropped = this.droppedEntryIDs;
    for (const e of this.entries) {
      if (dropped.has(e.id)) continue;
      const d = this.dishFor(e);
      if (!d) continue;
      const f = this.cookPortions(e, this.startDay(e) ?? e.plannedDay);
      for (const item of d.items) add(item, d.name, f, d.name);
    }
    for (const [day, c] of Object.entries(this.state.choices)) {
      if (c.t !== 'joker') continue;
      const d = this.dish(c.id);
      if (!d) continue;
      const f = this.portions(+day, 'dinner') + d.leftoverFactor;
      for (const item of d.items) add(item, d.name, f, d.name);
    }
    for (const week of bulkWeeks) {
      for (const t of week.days) for (const item of [...t.breakfast, ...t.lunch]) add(item, null, 1, `Vorrat W${week.number}`, true);
      for (const e of week.pool) {
        const d = this.dishFor(e);
        if (!d) continue;
        for (const item of d.items) add(item, d.name, e.days + d.leftoverFactor, `Vorrat W${week.number}`, true);
      }
    }

    const order = lib.storeOrder;
    const groups = {};
    for (const l of Object.values(lines)) if (l.amount > 0 || l.untracked) (groups[l.category] ||= []).push(l);
    return Object.entries(groups).map(([category, ls]) => ({ category, lines: ls.sort((a, b) => deCompare(a.name, b.name)) }))
      .sort((a, b) => {
        const ia = order.indexOf(a.category), ib = order.indexOf(b.category);
        const xa = ia < 0 ? 99 : ia, xb = ib < 0 ? 99 : ib;
        return xa !== xb ? xa - xb : (a.category < b.category ? -1 : a.category > b.category ? 1 : 0);
      });
  }

  // ----- Wochenstatistik -----

  weekStats() {
    const days = [];
    const plants = {};
    let meat = 0;
    const lib = this.library, calc = this.calc;
    const collect = (items, dishName, factor) => {
      for (const item of items) {
        const amount = calc.amount(item, dishName);
        const parts = amount != null ? calc.expand(item.key, amount * factor) : calc.componentKeys(item.key).map(k => ({ key: k, amount: 0 }));
        for (const p of parts) {
          const ing = lib.ingredients[p.key];
          if (!ing) continue;
          if (ing.plantValue > 0) plants[ing.name] = ing.plantValue;
          if (ing.category === 'Fleisch & Fisch') meat += p.amount;
        }
      }
    };
    for (let day = 0; day < 7; day++) {
      days.push(this.dayNutrients(day, null, true));
      const t = this.dayTemplate(day);
      collect(t.breakfast, null, 1);
      collect(t.lunch, null, 1);
      const lo = this.leftover(day);
      if (lo) collect(lo.dish.items, lo.dish.name, lo.factor);
      const d = this.effectiveDish(day);
      if (d) collect(d.items, d.name, 1);
    }
    const total = days.reduce(addN, zeroN());
    return {
      days, average: scaleN(total, 1 / 7),
      plantPoints: Object.values(plants).reduce((a, b) => a + b, 0),
      plantNames: Object.keys(plants).sort(deCompare), meatGrams: meat
    };
  }

  // ----- Planen -----

  dinnerMode(day) {
    const c = this.choice(day);
    if (c && c.t === 'out') return 'away';
    if ((this.state.guests[day] || []).some(g => g.meals.includes('dinner'))) return 'guests';
    return 'home';
  }
  dinnerGuestCount(day) { return (this.state.guests[day] || []).filter(g => g.meals.includes('dinner')).length; }

  // ----- Vorbereiten -----

  prepTasks() {
    const amounts = {}, uses = {};
    const lib = this.library, calc = this.calc;
    const collect = (items, dishName, factor, label) => {
      for (const item of items) {
        if (!lib.recipes[item.key]) continue;
        const a = calc.amount(item, dishName) ?? 0;
        amounts[item.key] = (amounts[item.key] ?? 0) + a * factor;
        (uses[item.key] ||= new Set()).add(label);
      }
    };
    for (let day = 0; day < 7; day++) {
      const t = this.dayTemplate(day);
      collect(t.breakfast, null, this.portions(day, 'breakfast'), 'Frühstück');
      collect(t.lunch, null, this.portions(day, 'lunch'), t.lunchTitle ?? 'Mittag');
    }
    const dropped = this.droppedEntryIDs;
    for (const e of this.entries) {
      if (dropped.has(e.id)) continue;
      const d = this.dishFor(e);
      if (!d) continue;
      collect(d.items, d.name, this.cookPortions(e, this.startDay(e) ?? e.plannedDay), d.name);
    }
    return Object.keys(amounts).map(key => {
      const recipe = lib.recipes[key];
      if (!recipe) return null;
      const total = amounts[key] ?? 0;
      const rt = recipeTotal(recipe);
      const f = (total > 0 && rt > 0) ? total / rt : 1;
      return {
        key, name: recipe.name, amount: total, usedFor: [...(uses[key] || [])].sort(deCompare),
        components: recipe.components.map(c => ({ name: calc.displayName(c.key), amount: c.amount * f, pieces: lib.ingredients[c.key]?.countsInPieces ?? false }))
      };
    }).filter(Boolean).sort((a, b) => deCompare(a.name, b.name));
  }

  // ----- Kopplungen -----

  couplingFor(dish) {
    const name = nameKey(dish.name);
    return couplingsOf(this.library).find(c => name.includes(c.followName)) ?? null;
  }

  isSource(dish, c) {
    const name = nameKey(dish.name);
    if (name.includes(c.followName)) return false;
    if (c.sourceNames.length) return c.sourceNames.some(s => name.includes(s));
    return dish.items.some(i => i.key === c.baseIngredient || this.calc.componentKeys(i.key).includes(c.baseIngredient));
  }

  cookedDish(day) { const di = this.dinner(day); return di.k === 'cook' ? di.dish : null; }

  /** {k:'none'} | {k:'ideal', source} | {k:'waiting', base} | {k:'tooLate', source} */
  couplingStatus(dish, day) {
    const c = this.couplingFor(dish);
    if (!c) return { k: 'none' };
    let latest = null;
    for (let d = day - 1; d >= 0; d--) {
      const src = this.cookedDish(d);
      if (src && this.isSource(src, c)) { latest = { day: d, name: src.name }; break; }
    }
    if (latest) return day - latest.day <= c.maxGap ? { k: 'ideal', source: latest.name } : { k: 'tooLate', source: latest.name };
    const any = this.entries.some(e => { const d = this.dishFor(e); return d ? this.isSource(d, c) : false; });
    return any ? { k: 'waiting', base: this.calc.displayName(c.baseIngredient) } : { k: 'none' };
  }

  /** Hinweis beim Kochen: Basis für ein späteres Folgegericht gleich mitkochen. */
  extraForFollow(dish, day) {
    const result = [];
    for (const c of couplingsOf(this.library)) {
      if (!this.isSource(dish, c)) continue;
      let follow = null;
      for (const e of this.remaining) {
        const d = this.dishFor(e);
        if (d && this.couplingFor(d) && couplingID(this.couplingFor(d)) === couplingID(c)) { follow = { dish: d, day: day + 1 }; break; }
      }
      if (!follow) {
        for (let d = day + 1; d < 7 && d <= day + c.maxGap; d++) {
          const f = this.cookedDish(d);
          if (f && this.couplingFor(f) && couplingID(this.couplingFor(f)) === couplingID(c)) { follow = { dish: f, day: d }; break; }
        }
      }
      if (!follow) continue;
      const item = follow.dish.items.find(i => i.key === c.baseIngredient);
      const base = item ? this.calc.amount(item, follow.dish.name) : null;
      const amount = base != null ? base * this.portions(Math.min(6, follow.day), 'dinner') : null;
      result.push({
        followName: follow.dish.name, baseName: this.calc.displayName(c.baseIngredient), amount,
        pieces: this.library.ingredients[c.baseIngredient]?.countsInPieces ?? false
      });
    }
    return result;
  }

  // ----- Zwischenmahlzeiten (Version 3) -----

  snacks(day) {
    const out = [];
    const lo = this.leftover(day);
    const restLabel = `Rest von ${WEEKDAY_SHORT[Math.max(0, day - 1)]}`;
    if (lo) {
      out.push({ id: `${day}|rest`, name: lo.dish.name, amountText: `${Fmt.factor(lo.factor)} Portion`,
        nutrients: this.calc.dishNutrients(lo.dish, lo.factor), origin: 'rest', originText: restLabel });
    }
    const extra = this.state.extraRest[day];
    const ed = extra && this.dish(extra.dishID);
    if (extra && ed) {
      out.push({ id: `${day}|extra`, name: extra.dishName, amountText: Fmt.amount(extra.grams, false),
        nutrients: this.calc.dishNutrients(ed, extra.portionShare), origin: 'rest', originText: restLabel });
    }
    const t = this.dayTemplate(day);
    const factor = this.portions(day, 'lunch');
    for (const item of t.lunch) {
      const prepared = !!this.library.recipes[item.key];
      out.push({ id: `${day}|${item.key}`, name: this.calc.displayName(item.key), amountText: this.calc.amountText(item, null, factor),
        nutrients: this.calc.nutrientsOf([item]), origin: prepared ? 'prepared' : 'plan' });
    }
    return out;
  }

  isEaten(snack) { return this.state.snackEaten.includes(snack.id); }

  eatenSnackNutrients(day) {
    return this.snacks(day).filter(s => this.isEaten(s)).reduce((a, s) => addN(a, s.nutrients), zeroN());
  }

  /** Garfaktor (gegart ÷ roh) – Richtwerte. */
  cookFactor(key, dishName) {
    const dish = nameKey(dishName);
    const hasW = words => words.some(w => key.includes(w));
    if (hasW(['reis'])) return 2.7;
    if (hasW(['nudel', 'pasta', 'spaghetti', 'bulgur', 'couscous', 'cous-cous', 'linsen', 'quinoa', 'graupen'])) return 2.4;
    if (hasW(['kartoffel'])) return ['brat', 'pommes', 'puffer', 'gratin', 'ofen'].some(w => dish.includes(w)) ? 0.75 : 1.0;
    if (hasW(['passierte', 'tomaten gehackt', 'kokosmilch', 'sahne', 'milch', 'brühe'])) return 0.85;
    const category = this.library.ingredients[key]?.category ?? '';
    if (category === 'Fleisch & Fisch') return 0.75;
    if (category.includes('Gemüse')) return 0.85;
    return 1.0;
  }

  /** Geschätztes Gewicht einer fertigen Portion; ein gewogener Wert hat Vorrang. */
  portionWeight(dish, overrides = {}) {
    const w = overrides[nameKey(dish.name)];
    if (w > 0) return w;
    let sum = 0;
    for (const item of dish.items) {
      const a = this.calc.amount(item, dish.name);
      if (!(a > 0)) continue;
      const pieces = this.library.ingredients[item.key]?.countsInPieces ?? false;
      sum += (pieces ? a * 60 : a) * this.cookFactor(item.key, dish.name);
    }
    return sum;
  }

  cookingPortions(day) {
    const di = this.dinner(day);
    if (di.k !== 'cook') return null;
    return { total: di.portions, tonight: this.portions(day, 'dinner') };
  }

  plannedRestGrams(day, overrides = {}) {
    const di = this.dinner(day), p = this.cookingPortions(day);
    if (di.k !== 'cook' || !p) return 0;
    return Math.max(0, p.total - p.tonight) * this.portionWeight(di.dish, overrides);
  }

  eatenDinnerShare(day, overrides = {}) {
    const fb = this.state.feedback[day];
    const di = this.dinner(day), p = this.cookingPortions(day);
    if (!fb || fb.fit !== 'left' || fb.leftoverGrams == null || di.k !== 'cook' || !p) return 1;
    const tonightWeight = p.tonight * this.portionWeight(di.dish, overrides);
    if (!(tonightWeight > 0)) return 1;
    const excess = Math.max(0, fb.leftoverGrams - (fb.plannedRestGrams || 0));
    return Math.min(1, Math.max(0, 1 - excess / tonightWeight));
  }

  /** Frühstück wie geplant, Zwischenmahlzeiten nur abgehakt, Abendessen nur gekocht (abzüglich Rest). */
  eatenNutrients(day, overrides = {}) {
    let sum = this.calc.nutrientsOf(this.dayTemplate(day).breakfast);
    sum = addN(sum, this.eatenSnackNutrients(day));
    const di = this.dinner(day);
    if (di.k === 'cook') {
      if (this.state.cooked.includes(day)) sum = addN(sum, this.calc.dishNutrients(di.dish, this.eatenDinnerShare(day, overrides)));
    } else if (di.k === 'rest') {
      const s = this.startDay(di.entry);
      if (s != null && this.state.cooked.includes(s)) sum = addN(sum, this.calc.dishNutrients(di.dish));
    }
    return sum;
  }

  eatenStats(lastDay, overrides = {}) {
    const count = Math.max(0, Math.min(6, lastDay) + 1);
    const days = [];
    for (let d = 0; d < 7; d++) days.push(d < count ? this.eatenNutrients(d, overrides) : zeroN());
    const total = days.slice(0, count).reduce(addN, zeroN());
    return { days, average: count > 0 ? scaleN(total, 1 / count) : zeroN(), count };
  }
}

export const WeekOps = { has, remove, insert, clone, sameChoice };
