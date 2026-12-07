// Grundtypen, Namens-Schlüssel, Kalender und Formatierung (entspricht Models.swift / Nutrition.swift)

export const SEASONS = ['herbstWinter', 'fruehlingSommer'];
export const SEASON_TITLE = { herbstWinter: 'Herbst/Winter', fruehlingSommer: 'Frühling/Sommer' };

export function detectSeason(text) {
  const t = (text || '').toLowerCase();
  if (t.includes('herbst') || t.includes('winter')) return 'herbstWinter';
  if (t.includes('frühling') || t.includes('fruehling') || t.includes('sommer')) return 'fruehlingSommer';
  return null;
}

/** März bis August = Frühling/Sommer, sonst Herbst/Winter. */
export function seasonForDate(date) {
  const m = date.getMonth() + 1;
  return m >= 3 && m <= 8 ? 'fruehlingSommer' : 'herbstWinter';
}

export const MEAL_TITLE = { breakfast: 'Frühstück', lunch: 'Mittag/Snack', dinner: 'Abendessen' };
export const MEALS = ['breakfast', 'lunch', 'dinner'];

export const PHASES = ['Planen', 'Einkaufen', 'Vorbereiten', 'Woche'];
export const PHASE = { plan: 0, shop: 1, prep: 2, week: 3 };

export const WEEKDAY_SHORT = ['Sa', 'So', 'Mo', 'Di', 'Mi', 'Do', 'Fr'];
export const WEEKDAY_LONG = ['Samstag', 'Sonntag', 'Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag'];

export const HUNGER_TITLES = ['etwas', '½ Portion', '1 Portion oder mehr'];
export const NOTE_CATEGORIES = ['Menge ändern', 'Zutat ergänzen', 'Schritt ändern', 'Zeit anpassen', 'Sonstiges'];

/** Vereinheitlicht Namen: klein, ohne doppelte Leerzeichen, Unicode normalisiert. */
export function nameKey(s) {
  return String(s ?? '').normalize('NFC').toLowerCase().split(/[ \n\t ]+/).filter(Boolean).join(' ');
}

export function fnvHash(s) {
  let h = 0xcbf29ce484222325n;
  const mask = 0xffffffffffffffffn;
  for (const b of new TextEncoder().encode(s)) {
    h ^= BigInt(b);
    h = (h * 0x100000001b3n) & mask;
  }
  return h.toString(16);
}

export function makeDishID(name, items) {
  let text = nameKey(name);
  for (const item of items) {
    text += ';' + item.key + ':' + (item.amount != null ? item.amount.toFixed(2) : '-');
  }
  return nameKey(name).replaceAll(' ', '-') + '-' + fnvHash(text);
}

export function planItem(name, amount) {
  return { name, amount: amount ?? null, key: nameKey(name) };
}

export function uuid() {
  if (crypto.randomUUID) return crypto.randomUUID().toUpperCase();
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => {
    const r = Math.random() * 16 | 0;
    return (c === 'x' ? r : (r & 0x3 | 0x8)).toString(16);
  }).toUpperCase();
}

export const DEFAULT_GOALS = {
  kcal: 3050, protein: 130, carbs: 430, fat: 80, fiberMin: 30,
  saturatedMaxShare: 0.10, freeSugarMaxShare: 0.05, plantsPerWeek: 30, meatPerWeek: 300
};

export const DEFAULT_COUPLINGS = [
  { followName: 'bratkartoffeln', baseIngredient: 'kartoffeln', sourceNames: [], maxGap: 2 },
  { followName: 'fried rice', baseIngredient: 'reis', sourceNames: [], maxGap: 2 }
];
export const couplingID = c => c.followName + '|' + c.baseIngredient;

// ---------- Nährwerte ----------

export const N_KEYS = ['kcal', 'protein', 'carbs', 'sugar', 'fat', 'saturated', 'fiber', 'freeSugar'];
export const zeroN = () => ({ kcal: 0, protein: 0, carbs: 0, sugar: 0, fat: 0, saturated: 0, fiber: 0, freeSugar: 0 });
export function addN(a, b) { const r = zeroN(); for (const k of N_KEYS) r[k] = (a[k] || 0) + (b[k] || 0); return r; }
export function scaleN(a, f) { const r = zeroN(); for (const k of N_KEYS) r[k] = (a[k] || 0) * f; return r; }

// ---------- Kalender: Wochen laufen von Samstag (Tag 0) bis Freitag (Tag 6) ----------

const pad = n => String(n).padStart(2, '0');

export const Cal = {
  startOfDay(d) { return new Date(d.getFullYear(), d.getMonth(), d.getDate()); },
  /** 0 = Samstag … 6 = Freitag */
  dayIndex(d) { return (d.getDay() + 1) % 7; },
  saturday(d) { const s = Cal.startOfDay(d); return Cal.add(s, -Cal.dayIndex(d)); },
  key(d) { return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; },
  fromKey(k) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(k || '');
    return m ? new Date(+m[1], +m[2] - 1, +m[3]) : null;
  },
  add(d, days) { return new Date(d.getFullYear(), d.getMonth(), d.getDate() + days, d.getHours(), d.getMinutes(), d.getSeconds(), d.getMilliseconds()); },
  daysBetween(a, b) { return Math.round((Cal.startOfDay(b) - Cal.startOfDay(a)) / 86400000); },
  weeksBetween(a, b) { return Math.floor(Cal.daysBetween(a, b) / 7); },
  shortDate(d) { return d.toLocaleDateString('de-DE', { day: 'numeric', month: 'short' }); },
  /** z. B. „Sa 28.11.“ */
  dayLabel(d) { return WEEKDAY_SHORT[Cal.dayIndex(d)] + ' ' + d.getDate() + '.' + (d.getMonth() + 1) + '.'; },
  mediumDate(d) { return d.toLocaleDateString('de-DE', { day: 'numeric', month: 'short', year: 'numeric' }); },
  dateTime(d) { return d.toLocaleString('de-DE', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }); }
};

// ---------- Formatierung ----------

const nfCache = {};
export const Fmt = {
  number(v, digits = 0) {
    const f = nfCache[digits] || (nfCache[digits] = new Intl.NumberFormat('de-DE', { maximumFractionDigits: digits, minimumFractionDigits: 0 }));
    return f.format(Number.isFinite(v) ? v : 0);
  },
  euro(v) {
    return new Intl.NumberFormat('de-DE', { style: 'currency', currency: 'EUR' }).format(Number.isFinite(v) ? v : 0);
  },
  amount(v, pieces) {
    if (pieces) return `${Math.ceil(v)} Stück`;
    if (v >= 1000) return Fmt.number(v / 1000, 2) + ' kg';
    if (v < 10) return Fmt.number(v, 1) + ' g';
    return Fmt.number(Math.round(v / 5) * 5) + ' g';
  },
  factor(v) { return Fmt.number(v, 2); }
};

export function parseNumber(text) {
  if (text == null) return null;
  let t = String(text).trim();
  if (!t) return null;
  if (t.includes(',')) t = t.replaceAll('.', '').replace(',', '.');
  if (!/^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/.test(t)) return null;
  return Number(t);
}

export const deCompare = (a, b) => a.localeCompare(b, 'de');
