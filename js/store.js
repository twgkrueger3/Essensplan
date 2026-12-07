// Zentraler Zustand (entspricht AppStore.swift, AppStore+Tracking.swift, AppStore+Waste.swift)
import { Cal, Fmt, nameKey, seasonForDate, uuid, deCompare, PHASE } from './model.js';
import { Calculator, PlanEngine, newWeekState, phaseOf, WeekOps } from './engine.js';
import { parseExcel, mergeLibrary, emptyLibrary, importSummary } from './importer.js';

const LIB_KEY = 'essenplan.library.v1';
const USER_KEY = 'essenplan.user.v1';
const { remove, insert } = WeekOps;

export const WASTE_TIP = {
  shelfLife: { title: 'Haltbarkeit korrigieren', excel: 'Haltbarkeit' },
  earlier: { title: 'Früher einplanen', excel: 'Plan: früher kochen' },
  reduce: { title: 'Menge senken', excel: 'Menge ändern' }
};

function defaultUser() {
  return {
    weeks: {},
    guestProfiles: [
      { id: uuid(), name: 'Gast, normal', factor: 0.7, vegetarian: false, noFish: false, glutenFree: false },
      { id: uuid(), name: 'Gast, hungrig', factor: 1.0, vegetarian: false, noFish: false, glutenFree: false }
    ],
    rotationAnchor: null, seasonOverride: null, learnedAmounts: [], dishNotes: [], cookedWeights: {},
    waste: [], wasteTipsHandled: {}
  };
}

function normalizeWeek(s) {
  const d = newWeekState(s.startDate, s.season, s.weekNumber);
  return { ...d, ...s, choices: s.choices || {}, guests: s.guests || {}, feedback: s.feedback || {}, extraRest: s.extraRest || {}, checkedDates: s.checkedDates || {} };
}

export class Store {
  constructor() {
    this.library = null;
    this.user = defaultUser();
    this.importStatus = null;
    this.isImporting = false;
    this.listeners = new Set();
    this.saveError = null;
    try {
      const l = localStorage.getItem(LIB_KEY);
      if (l) this.library = JSON.parse(l);
      const u = localStorage.getItem(USER_KEY);
      if (u) this.user = { ...defaultUser(), ...JSON.parse(u) };
      for (const k of Object.keys(this.user.weeks)) this.user.weeks[k] = normalizeWeek(this.user.weeks[k]);
    } catch (e) {
      console.error(e);
    }
    this._calc = null;
  }

  onChange(fn) { this.listeners.add(fn); }
  changed() { this._calc = null; for (const fn of this.listeners) fn(); }

  saveUser() {
    try { localStorage.setItem(USER_KEY, JSON.stringify(this.user)); this.saveError = null; }
    catch (e) { this.saveError = 'Speichern fehlgeschlagen: ' + e.message; }
  }
  saveLibrary() {
    try {
      if (this.library) localStorage.setItem(LIB_KEY, JSON.stringify(this.library));
      else localStorage.removeItem(LIB_KEY);
    } catch (e) { this.saveError = 'Speichern fehlgeschlagen: ' + e.message; }
  }
  save() { this.saveUser(); this.changed(); }

  // ---------- Import ----------

  async importFiles(files) {
    this.isImporting = true;
    this.importStatus = null;
    this.changed();
    await new Promise(r => setTimeout(r, 50));
    const messages = [];
    for (const file of files) {
      try {
        const buf = await file.arrayBuffer();
        const res = parseExcel(buf, file.name);
        this.library = mergeLibrary(this.library || emptyLibrary(), res);
        messages.push(importSummary(res));
      } catch (e) {
        console.error(e);
        messages.push(`${file.name}: ${e.message}`);
      }
    }
    if (this.library) {
      if (!this.user.rotationAnchor) this.user.rotationAnchor = Cal.key(Cal.saturday(new Date()));
      this.refreshFutureWeeks();
      this.saveLibrary();
      this.saveUser();
    }
    this.importStatus = messages.join('\n');
    this.isImporting = false;
    this.changed();
  }

  /** Nach einem Import gelten neue Vorlagen ab der nächsten Woche. */
  refreshFutureWeeks() {
    const current = Cal.key(Cal.saturday(new Date()));
    for (const [key, s] of Object.entries(this.user.weeks)) {
      if (key > current && !Object.keys(s.choices).length) delete this.user.weeks[key];
    }
  }

  // ---------- Wochen ----------

  get weekCount() {
    const nums = (this.library?.weeks || []).map(w => w.number);
    return Math.max(1, nums.length ? Math.max(...nums) : 5);
  }
  get importedSeasons() { return new Set((this.library?.weeks || []).map(w => w.season)); }

  weekStart(offset = 0, from = new Date()) { return Cal.add(Cal.saturday(from), 7 * offset); }

  weekNumber(start) {
    const count = this.weekCount;
    const anchor = Cal.fromKey(this.user.rotationAnchor) || this.weekStart();
    const diff = Cal.weeksBetween(anchor, start);
    return ((diff % count) + count) % count + 1;
  }

  season(start) {
    if (this.user.seasonOverride) return this.user.seasonOverride;
    const wanted = seasonForDate(start);
    const imported = this.importedSeasons;
    if (this.library && !imported.has(wanted) && imported.size) return [...imported][0];
    return wanted;
  }

  weekState(start) {
    const key = Cal.key(start);
    return this.user.weeks[key] || newWeekState(key, this.season(start), this.weekNumber(start));
  }

  get calc() {
    if (!this._calc) this._calc = new Calculator(this.library || emptyLibrary(), this.user.learnedAmounts);
    return this._calc;
  }

  engine(start) {
    if (!this.library) return null;
    return new PlanEngine(this.library, this.weekState(start), this.calc);
  }
  engineFor(state) { return new PlanEngine(this.library, state, this.calc); }

  /** Hält die Phase fest, bevor sich etwas ändert. Sonst würde z. B. „Auswärts“ beim Planen
   *  (eine Wahl ohne gespeicherte Phase) die Woche sofort in die Phase „Woche“ springen lassen. */
  freezePhase(before, after) {
    if (after.phase == null && phaseOf(after) !== phaseOf(before)) after.phase = phaseOf(before);
  }

  updateWeek(start, fn) {
    const before = this.weekState(start);
    const s = structuredClone(before);
    fn(s);
    this.freezePhase(before, s);
    this.user.weeks[Cal.key(start)] = s;
    this.save();
  }
  setWeek(start, state) {
    this.freezePhase(this.weekState(start), state);
    this.user.weeks[Cal.key(start)] = state;
    this.save();
  }

  setWeekTemplate(start, season, number) {
    this.updateWeek(start, s => {
      Object.assign(s, {
        season, weekNumber: number, choices: {}, cooked: [], checked: [], plannedAway: [], prepDone: [],
        phase: PHASE.plan, snackEaten: [], feedback: {}, extraRest: {}, checkedDates: {}
      });
    });
  }

  setPhase(start, phase) { this.updateWeek(start, s => { s.phase = phase; }); }

  setDinnerMode(start, day, mode) {
    this.updateWeek(start, s => {
      const c = s.choices[day];
      if (mode === 'home') {
        remove(s.plannedAway, day);
        if (c && c.t === 'out') delete s.choices[day];
        delete s.guests[day];
      } else if (mode === 'away') {
        if (c && c.t === 'pool') {
          for (const [d, o] of Object.entries(s.choices)) if (o.t === 'pool' && o.id === c.id) { delete s.choices[d]; remove(s.cooked, +d); }
        }
        insert(s.plannedAway, day);
        s.choices[day] = { t: 'out' };
        remove(s.cooked, day);
        delete s.guests[day];
      } else {
        remove(s.plannedAway, day);
        if (c && c.t === 'out') delete s.choices[day];
        if (!(s.guests[day] || []).length) s.guests[day] = [this.defaultGuest(1)];
      }
    });
  }

  setGuestCount(start, day, count) {
    this.updateWeek(start, s => {
      const list = s.guests[day] || [];
      while (list.length < count) list.push(this.defaultGuest(list.length + 1));
      while (list.length > Math.max(0, count)) list.pop();
      if (list.length) s.guests[day] = list; else delete s.guests[day];
    });
  }

  defaultGuest(n) {
    const p = this.user.guestProfiles[0];
    return { id: uuid(), name: `Gast ${n}`, factor: p?.factor ?? 0.7, profileID: p?.id ?? null, meals: ['dinner'] };
  }

  togglePrep(start, key) {
    this.updateWeek(start, s => { s.prepDone.includes(key) ? remove(s.prepDone, key) : insert(s.prepDone, key); });
  }

  /** Diese Woche – außer die nächste wurde schon angefangen. */
  activeWeekOffset() {
    const next = this.user.weeks[Cal.key(this.weekStart(1))];
    return next && next.phase != null ? 1 : 0;
  }

  // ---------- Einstellungen ----------

  setCurrentWeekNumber(number) {
    const count = this.weekCount;
    const start = this.weekStart();
    this.user.rotationAnchor = Cal.key(Cal.add(start, -7 * ((number - 1) % count)));
    for (const [key, s] of Object.entries(this.user.weeks)) {
      if (!Object.keys(s.choices).length && !Object.keys(s.guests).length) delete this.user.weeks[key];
    }
    const cur = this.user.weeks[Cal.key(start)];
    if (cur) cur.weekNumber = number;
    this.save();
  }

  setSeasonOverride(season) {
    this.user.seasonOverride = season || null;
    for (const [key, s] of Object.entries(this.user.weeks)) {
      if (!Object.keys(s.choices).length && !Object.keys(s.guests).length) delete this.user.weeks[key];
    }
    this.save();
  }

  saveGuestProfile(p) {
    const i = this.user.guestProfiles.findIndex(x => x.id === p.id);
    if (i >= 0) this.user.guestProfiles[i] = p; else this.user.guestProfiles.push(p);
    this.save();
  }
  deleteGuestProfile(id) { this.user.guestProfiles = this.user.guestProfiles.filter(p => p.id !== id); this.save(); }

  setLearnedAmount(dish, item, amount) {
    const key = nameKey(dish.name) + '|' + item.key;
    this.user.learnedAmounts = this.user.learnedAmounts.filter(e => nameKey(e.dishName) + '|' + nameKey(e.ingredientName) !== key);
    if (amount != null && amount > 0) {
      this.user.learnedAmounts.push({ id: uuid(), dishName: dish.name, ingredientName: item.name, amount, date: new Date().toISOString() });
    }
    this.save();
  }

  learnedAmountsCSV() {
    const lines = ['Gericht;Zutat;Menge (g bzw. Stück);Datum'];
    const sorted = [...this.user.learnedAmounts].sort((a, b) => deCompare(a.dishName, b.dishName) || deCompare(a.ingredientName, b.ingredientName));
    for (const e of sorted) {
      const d = new Date(e.date);
      lines.push(`${e.dishName};${e.ingredientName};${Fmt.number(e.amount, 1)};${String(d.getDate()).padStart(2, '0')}.${String(d.getMonth() + 1).padStart(2, '0')}.${d.getFullYear()}`);
    }
    return lines.join('\n');
  }

  mutateUser(fn) { fn(this.user); this.save(); }

  resetUsageData() {
    const profiles = this.user.guestProfiles;
    this.user = defaultUser();
    this.user.guestProfiles = profiles;
    this.user.rotationAnchor = Cal.key(this.weekStart());
    this.save();
  }

  deleteEverything() {
    this.library = null;
    this.user = defaultUser();
    localStorage.removeItem(LIB_KEY);
    localStorage.removeItem(USER_KEY);
    this.changed();
  }

  // ---------- Sicherung ----------

  backupJSON() {
    return JSON.stringify({ app: 'essenplan-web', version: 1, date: new Date().toISOString(), library: this.library, user: this.user });
  }

  /** Stellt eine Sicherung der Web-App wieder her oder übernimmt die user.json der iPhone-App. */
  restoreBackup(text) {
    const data = JSON.parse(text);
    if (data && data.app === 'essenplan-web') {
      if (data.library) this.library = data.library;
      this.user = { ...defaultUser(), ...data.user };
      for (const k of Object.keys(this.user.weeks)) this.user.weeks[k] = normalizeWeek(this.user.weeks[k]);
      this.saveLibrary();
      this.save();
      return 'Sicherung wiederhergestellt.';
    }
    if (data && data.weeks && data.guestProfiles) {
      this.user = convertSwiftUser(data);
      this.save();
      return `Daten der iPhone-App übernommen (${Object.keys(this.user.weeks).length} Wochen, ${this.user.waste.length} Einträge Weggeworfenes).`;
    }
    throw new Error('Unbekanntes Format. Erwartet wird eine Sicherung dieser App oder die user.json der iPhone-App.');
  }

  // ---------- Snacks, Feedback, Anmerkungen (Version 3) ----------

  toggleSnack(start, id) {
    this.updateWeek(start, s => { s.snackEaten.includes(id) ? remove(s.snackEaten, id) : insert(s.snackEaten, id); });
  }

  markCooked(start, day, on) {
    this.updateWeek(start, s => {
      if (on) insert(s.cooked, day);
      else {
        remove(s.cooked, day);
        delete s.feedback[day];
        if (day < 6) delete s.extraRest[day + 1];
      }
    });
  }

  saveFeedback(start, day, feedback, restForTomorrow) {
    this.updateWeek(start, s => {
      insert(s.cooked, day);
      s.feedback[day] = feedback;
      if (day < 6) { if (restForTomorrow) s.extraRest[day + 1] = restForTomorrow; else delete s.extraRest[day + 1]; }
    });
  }

  get cookedWeightOverrides() { return this.user.cookedWeights || {}; }

  setCookedWeight(dish, totalGrams, portions) {
    if (!(totalGrams > 0) || !(portions > 0)) return;
    this.mutateUser(u => { u.cookedWeights = { ...(u.cookedWeights || {}), [nameKey(dish.name)]: totalGrams / portions }; });
  }

  notesFor(dish) {
    const k = nameKey(dish.name);
    return this.user.dishNotes.filter(n => nameKey(n.dishName) === k).sort((a, b) => new Date(b.date) - new Date(a.date));
  }
  latestHint(dish) { return this.notesFor(dish).find(n => n.kind === 'nextTime') || null; }
  addNote(note) { this.mutateUser(u => u.dishNotes.push({ id: uuid(), date: new Date().toISOString(), done: false, category: null, ...note })); }
  deleteNote(id) { this.mutateUser(u => { u.dishNotes = u.dishNotes.filter(n => n.id !== id); }); }
  toggleNoteDone(id) { this.mutateUser(u => { const n = u.dishNotes.find(x => x.id === id); if (n) n.done = !n.done; }); }

  get openExcelNotes() {
    return this.user.dishNotes.filter(n => n.kind === 'excel' && !n.done)
      .sort((a, b) => deCompare(a.dishName, b.dishName) || (new Date(a.date) - new Date(b.date)));
  }

  excelNotesText() {
    const lines = ['Änderungen für die Excel'];
    for (const n of this.openExcelNotes) {
      const d = new Date(n.date);
      lines.push(`– ${n.dishName} · ${n.category || 'Sonstiges'}: ${n.text} (${String(d.getDate()).padStart(2, '0')}.${String(d.getMonth() + 1).padStart(2, '0')}.${d.getFullYear()})`);
    }
    return lines.join('\n');
  }

  feedbackSummary() {
    if (!this.library) return [];
    const map = {};
    for (const state of Object.values(this.user.weeks)) {
      const e = this.engineFor(state);
      for (const [day, fb] of Object.entries(state.feedback || {})) {
        const di = e.dinner(+day);
        if (di.k !== 'cook') continue;
        const s = map[di.dish.name] ||= { dishName: di.dish.name, ok: 0, hungry: 0, left: 0, leftGrams: [] };
        if (fb.fit === 'ok') s.ok++;
        else if (fb.fit === 'hungry') s.hungry++;
        else { s.left++; if (fb.leftoverGrams != null) s.leftGrams.push(Math.max(0, fb.leftoverGrams - (fb.plannedRestGrams || 0))); }
      }
    }
    return Object.values(map).map(s => ({
      ...s, count: s.ok + s.hungry + s.left,
      averageLeft: s.leftGrams.length ? s.leftGrams.reduce((a, b) => a + b, 0) / s.leftGrams.length : null
    })).sort((a, b) => b.count - a.count);
  }

  // ---------- Weggeworfenes (Version 4) ----------

  toggleShoppingItem(start, key) {
    this.updateWeek(start, s => {
      if (s.checked.includes(key)) { remove(s.checked, key); delete s.checkedDates[key]; }
      else { insert(s.checked, key); s.checkedDates[key] = new Date().toISOString(); }
    });
  }

  bulkWeeks(state) {
    if (!state.bulkShopping || state.weekNumber !== 1 || !this.library) return [];
    return this.library.weeks.filter(w => w.season === state.season && w.number !== 1);
  }

  /** Gekaufte Lebensmittel der letzten fünf Wochen, je Lebensmittel der jüngste Kauf, älteste zuerst. */
  wasteCandidates(now = new Date()) {
    if (!this.library) return [];
    const earliest = Cal.add(Cal.saturday(now), -35);
    const best = {};
    for (const [key, state] of Object.entries(this.user.weeks)) {
      const start = Cal.fromKey(key);
      if (!start || start > now || start < earliest) continue;
      const anyChecked = state.checked.length > 0;
      if (!anyChecked && !(phaseOf(state) > PHASE.shop)) continue;
      const engine = this.engineFor(state);
      for (const line of engine.shoppingList(this.bulkWeeks(state)).flatMap(s => s.lines)) {
        if (!(line.amount > 0)) continue;
        if (anyChecked && !state.checked.includes(line.key)) continue;
        const shelf = this.calc.shelfLife(line.key);
        if (shelf != null && shelf >= this.library.bulkShelfThreshold) continue;
        const bought = state.checkedDates[line.key] ? new Date(state.checkedDates[line.key]) : start;
        if (bought > now) continue;
        const old = best[line.key];
        if (old && old.boughtOn && old.boughtOn >= bought) continue;
        best[line.key] = { key: line.key, name: line.name, pieces: line.pieces, boughtAmount: line.amount, boughtOn: bought, shelfLifeDays: shelf, pricePer100: this.calc.pricePer100(line.key) };
      }
    }
    return Object.values(best).sort((a, b) => (a.boughtOn - b.boughtOn) || deCompare(a.name, b.name));
  }

  wasteSearch(text, candidates) {
    if (!this.library) return [];
    const t = text.trim().toLowerCase();
    if (!t) return [];
    const byKey = Object.fromEntries(candidates.map(c => [c.key, c]));
    return Object.values(this.library.ingredients)
      .filter(i => i.name.toLowerCase().includes(t))
      .sort((a, b) => deCompare(a.name, b.name))
      .slice(0, 40)
      .map(i => byKey[i.key] || { key: i.key, name: i.name, pieces: i.countsInPieces, boughtAmount: null, boughtOn: null, shelfLifeDays: this.calc.shelfLife(i.key), pricePer100: this.calc.pricePer100(i.key) });
  }

  addWaste(entry) { this.mutateUser(u => u.waste.push(entry)); }
  deleteWaste(id) { this.mutateUser(u => { u.waste = u.waste.filter(e => e.id !== id); }); }

  wasteShelfLife(e) { return this.calc.shelfLife(e.ingredientKey) ?? e.shelfLifeDays ?? null; }
  wasteCost(e) { return (this.calc.pricePer100(e.ingredientKey) ?? e.pricePer100 ?? 0) * e.amount / 100; }
  wasteDays(e) { return e.boughtOn ? Math.max(0, Cal.daysBetween(new Date(e.boughtOn), new Date(e.date))) : null; }

  wasteEntries(since) {
    return this.user.waste.filter(e => !since || new Date(e.date) >= since).sort((a, b) => new Date(b.date) - new Date(a.date));
  }

  wasteSummaries(entries) {
    const groups = {};
    for (const e of entries) (groups[e.ingredientKey] ||= []).push(e);
    return Object.entries(groups).map(([key, list]) => {
      const days = list.map(e => this.wasteDays(e)).filter(v => v != null);
      return {
        key, name: list[0]?.name ?? key, pieces: list[0]?.pieces ?? false,
        entries: [...list].sort((a, b) => new Date(b.date) - new Date(a.date)),
        shelfLifeDays: list[0] ? this.wasteShelfLife(list[0]) : null,
        totalAmount: list.reduce((s, e) => s + e.amount, 0),
        totalCost: list.reduce((s, e) => s + this.wasteCost(e), 0),
        averageDays: days.length ? days.reduce((a, b) => a + b, 0) / days.length : null,
        count: list.length
      };
    }).sort((a, b) => a.totalCost !== b.totalCost ? b.totalCost - a.totalCost : b.totalAmount - a.totalAmount);
  }

  /** Tage nach dem Kauf, an denen die Zutat laut Plan verwendet wurde. */
  useOffsets(e) {
    if (!this.library || !e.boughtOn) return [];
    const bought = new Date(e.boughtOn);
    const start = Cal.saturday(bought);
    const state = this.user.weeks[Cal.key(start)];
    if (!state) return [];
    const engine = this.engineFor(state);
    const key = e.ingredientKey;
    const uses = items => items.some(i => i.key === key || this.calc.componentKeys(i.key).includes(key));
    const out = [];
    for (let day = 0; day < 7; day++) {
      const offset = Cal.daysBetween(bought, Cal.add(start, day));
      if (offset < 0) continue;
      const t = engine.dayTemplate(day);
      let used = uses(t.breakfast) || uses(t.lunch);
      if (!used && state.cooked.includes(day)) {
        const dish = engine.cookedDish(day);
        if (dish) used = uses(dish.items);
      }
      if (used) out.push(offset);
    }
    return out;
  }

  wasteTips(entries, includeHandled = false) {
    const tips = [];
    for (const s of this.wasteSummaries(entries)) {
      if (s.count < 2) continue;
      const tip = this.tipFor(s);
      if (!tip) continue;
      const handled = this.user.wasteTipsHandled[tip.id];
      if (includeHandled || handled == null || tip.entryCount > handled) tips.push(tip);
    }
    return tips.sort((a, b) => b.cost - a.cost);
  }

  tipFor(s) {
    const amountText = v => Fmt.amount(v, s.pieces);
    const mk = (kind, text, excelText) => ({ kind, key: s.key, name: s.name, text, excelText, entryCount: s.count, cost: s.totalCost, id: kind + '|' + s.key });
    const shelf = s.shelfLifeDays, avg = s.averageDays;

    if (shelf != null && avg != null && avg <= shelf - 1) {
      const nw = Math.max(1, Math.floor(avg));
      return mk('shelfLife',
        `Im Schnitt nach ${Fmt.number(avg, 1)} Tagen verdorben, laut Excel hält es ${shelf} Tage. Haltbarkeit in der Excel auf ${nw} Tage setzen, dann markiert die App Gerichte damit früher als „bald kochen“.`,
        `Haltbarkeit (Einkauf-Hilfe) von ${shelf} auf ${nw} Tage ändern`);
    }

    if (shelf != null && avg != null && avg > shelf) {
      const withDays = s.entries.filter(e => this.wasteDays(e) != null);
      let late = 0, latestUse = null;
      for (const e of withDays) {
        const offsets = this.useOffsets(e);
        const m = offsets.length ? Math.max(...offsets) : null;
        if (m != null) latestUse = Math.max(latestUse ?? 0, m);
        if (m == null || m > shelf) late++;
      }
      if (late * 2 > withDays.length) {
        let text = `Lag im Schnitt ${Fmt.number(avg, 1)} Tage, haltbar sind ${shelf}. `;
        if (latestUse != null && latestUse > shelf) text += `Verwendet wird es im Plan erst am ${latestUse}. Tag nach dem Einkauf. `;
        else if (latestUse == null) text += 'Im Plan wurde es danach nicht mehr verwendet. ';
        text += 'Das Gericht damit früher in die Woche legen oder eine haltbarere Variante (TK, Dose) nehmen.';
        return mk('earlier', text, `Gericht mit ${s.name} früher in der Woche einplanen (hält ${shelf} Tage)`);
      }
    }

    const amounts = s.entries.map(e => e.amount).sort((a, b) => a - b);
    const median = amounts[Math.floor(amounts.length / 2)];
    const similar = s.entries.filter(e => Math.abs(e.amount - median) <= median * 0.5);
    const weeks = new Set(similar.map(e => Cal.key(Cal.saturday(new Date(e.boughtOn || e.date)))));
    if (median > 0 && similar.length >= 2 && weeks.size >= 2) {
      const rounded = s.pieces ? Math.max(1, Math.round(median)) : Math.max(10, Math.round(median / 10) * 10);
      return mk('reduce',
        `Bleibt regelmäßig übrig (${similar.length}× etwa ${amountText(rounded)}). Einkaufsmenge im Plan um etwa ${amountText(rounded)} senken.`,
        `Menge um etwa ${amountText(rounded)} pro Woche senken`);
    }
    return null;
  }

  addTipToExcelList(tip) {
    this.mutateUser(u => {
      u.dishNotes.push({ id: uuid(), dishName: tip.name, kind: 'excel', category: WASTE_TIP[tip.kind].excel, text: tip.excelText, date: new Date().toISOString(), done: false });
      u.wasteTipsHandled[tip.id] = tip.entryCount;
    });
  }
  dismissTip(tip) { this.mutateUser(u => { u.wasteTipsHandled[tip.id] = tip.entryCount; }); }
}

// ---------- Übernahme der Daten aus der iPhone-App (Swift JSONEncoder) ----------

/** Swift kodiert [Int: X] als flaches Array [k, v, k, v …]. */
function intDict(v) {
  if (!v) return {};
  if (Array.isArray(v)) { const o = {}; for (let i = 0; i + 1 < v.length; i += 2) o[v[i]] = v[i + 1]; return o; }
  return v;
}
function swiftDate(v) {
  if (v == null) return null;
  if (typeof v === 'number') return new Date((v + 978307200) * 1000).toISOString();
  return new Date(v).toISOString();
}

function convertSwiftUser(u) {
  const out = defaultUser();
  if (Array.isArray(u.guestProfiles) && u.guestProfiles.length) {
    out.guestProfiles = u.guestProfiles.map(p => ({ id: p.id, name: p.name, factor: p.factor ?? 0.7, vegetarian: !!p.vegetarian, noFish: !!p.noFish, glutenFree: !!p.glutenFree }));
  }
  out.rotationAnchor = u.rotationAnchor ?? null;
  out.seasonOverride = u.seasonOverride ?? null;
  out.learnedAmounts = (u.learnedAmounts || []).map(e => ({ ...e, date: swiftDate(e.date) }));
  out.dishNotes = (u.dishNotesRaw || []).map(n => ({ ...n, category: n.category ?? null, date: swiftDate(n.date), done: !!n.done }));
  out.cookedWeights = u.cookedWeightsRaw || {};
  out.waste = (u.wasteRaw || []).map(e => ({ ...e, date: swiftDate(e.date), boughtOn: swiftDate(e.boughtOn), shelfLifeDays: e.shelfLifeDays ?? null, pricePer100: e.pricePer100 ?? null }));
  out.wasteTipsHandled = u.wasteTipsHandledRaw || {};
  for (const [key, s] of Object.entries(u.weeks || {})) {
    const choices = {};
    for (const [d, c] of Object.entries(intDict(s.choices))) {
      if (c.pool) choices[d] = { t: 'pool', id: c.pool.entryID, part: c.pool.part ?? 0 };
      else if (c.joker) choices[d] = { t: 'joker', id: c.joker.dishID };
      else if (c.eatenOut) choices[d] = { t: 'out' };
    }
    const guests = {};
    for (const [d, list] of Object.entries(intDict(s.guests))) {
      guests[d] = list.map(g => ({ id: g.id, name: g.name, factor: g.factor, profileID: g.profileID ?? null, meals: g.meals || ['dinner'] }));
    }
    const feedback = {};
    for (const [d, fb] of Object.entries(intDict(s.feedbackRaw))) {
      feedback[d] = { fit: fb.fit, hungerLevel: fb.hungerLevel ?? null, leftoverGrams: fb.leftoverGrams ?? null, plannedRestGrams: fb.plannedRestGrams ?? 0, date: swiftDate(fb.date) };
    }
    const checkedDates = {};
    for (const [k, v] of Object.entries(s.checkedDatesRaw || {})) checkedDates[k] = swiftDate(v);
    out.weeks[key] = normalizeWeek({
      startDate: s.startDate, season: s.season, weekNumber: s.weekNumber, choices, cooked: s.cooked || [], guests,
      checked: s.checked || [], bulkShopping: !!s.bulkShopping, phase: s.phaseRaw ?? null, plannedAway: s.plannedAwayRaw || [],
      prepDone: s.prepDoneRaw || [], snackEaten: s.snackEatenRaw || [], feedback, extraRest: intDict(s.extraRestRaw), checkedDates
    });
  }
  return out;
}
