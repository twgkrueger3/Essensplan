// Liest eine Essenplan-Excel (Aufbau wie V12 ff.) und baut daraus Vorlagen (entspricht ExcelImporter.swift)
import { Workbook, Col } from './xlsx.js';
import {
  nameKey, detectSeason, makeDishID, planItem, WEEKDAY_LONG, DEFAULT_GOALS, zeroN, SEASON_TITLE
} from './model.js';

const FALLBACK_DAY_COLUMNS = ['C', 'K', 'S', 'AA', 'AI', 'AQ', 'AY'];

export function parseExcel(buffer, fileName) {
  const wb = new Workbook(buffer);
  const plan = wb.sheet('Plan');
  if (!plan) throw new Error('Das Blatt „Plan“ wurde nicht gefunden.');
  const nutrition = wb.sheet('Nährwerte', 'hrwerte');
  if (!nutrition) throw new Error('Das Blatt „Nährwerte“ wurde nicht gefunden.');
  const helper = wb.sheet('Einkauf-Hilfe', 'einkauf-hilfe');

  // Saison
  const b2 = plan.text('B', 2);
  const season = (b2 && detectSeason(b2)) || detectSeason(fileName);
  if (!season) throw new Error(`Saison von „${fileName}“ nicht erkannt. Trage im Blatt Plan in Zelle B2 „Herbst/Winter“ oder „Frühling/Sommer“ ein.`);

  // Einkauf-Hilfe: Ladenreihenfolge, Stück-Zutaten, Haltbarkeit, Großeinkauf-Schwelle
  const storeOrder = [];
  const pieceItems = new Set(['eier']);
  const shelfLife = {};
  let bulkThreshold = 35;
  if (helper) {
    let headerRow = 3;
    for (let r = 1; r <= 10; r++) {
      if ((helper.text('A', r) || '').toLowerCase().startsWith('bereiche')) { headerRow = r; break; }
    }
    for (let r = headerRow + 1; r <= headerRow + 20; r++) {
      const area = helper.text('A', r);
      if (!area || area.toLowerCase().startsWith('großeinkauf')) break;
      storeOrder.push(area);
      const piece = helper.text('B', r);
      if (piece) pieceItems.add(nameKey(piece));
    }
    let shelfStart = 21;
    for (let r = 1; r <= 60; r++) {
      const a = helper.text('A', r) || '';
      if (a.toLowerCase().includes('mindest-haltbarkeit')) {
        const n = helper.number('B', r);
        if (n != null) bulkThreshold = Math.trunc(n);
      }
      if (helper.text('A', r) === 'Lebensmittel' && (helper.text('B', r) || '').toLowerCase().includes('haltbar')) {
        shelfStart = r + 1;
      }
    }
    for (let r = shelfStart; r <= shelfStart + 400; r++) {
      const name = helper.text('A', r);
      if (!name) continue;
      const days = helper.number('B', r);
      if (days != null) shelfLife[nameKey(name)] = Math.trunc(days);
    }
  }

  // Nährwerte: Kopfzeile mit „Name“ und „Kalorien“ suchen
  let headerRow = 7;
  let columns = {};
  search: for (let r = 1; r <= 20; r++) {
    for (let c = 1; c <= 30; c++) {
      if (nameKey(nutrition.text(Col.letters(c), r) || '') !== 'name') continue;
      const found = {};
      let cc = c;
      while (true) {
        const head = nutrition.text(Col.letters(cc), r);
        if (head == null || !(cc < c + 25)) break;
        const key = nameKey(head);
        if (found[key] == null) found[key] = Col.letters(cc);
        cc++;
      }
      if (found['kalorien'] != null) { headerRow = r; columns = found; break search; }
    }
  }
  const col = (name, fb) => columns[name] ?? fb;
  const cName = col('name', 'D'), cPrice = col('preis', 'E'), cKcal = col('kalorien', 'F');
  const cProt = col('protein', 'G'), cCarb = col('carbs', 'H'), cSugar = col('zucker', 'I');
  const cFat = col('fett', 'J'), cSat = col('gesättigt', 'K'), cGluten = col('gluten', 'M');
  const cVeg = col('vegetarisch', 'N'), cPlant = col('pflanze', 'O'), cFiber = col('ballaststoffe', 'P');
  const cCat = col('kategorie', 'Q'), cFree = col('freier zucker', 'R');
  const cBasis = Object.entries(columns).find(([k]) => k.startsWith('bezug'))?.[1] ?? 'S';
  const cPack = Object.entries(columns).find(([k]) => k.startsWith('packung'))?.[1] ?? null;

  // Selbstgemachte Rezepte (zweite Tabelle mit „Einzel Name“)
  const recipes = {};
  let compCol = null;
  let amountCol = 'Y';
  for (let c = 1; c <= 60; c++) {
    const l = Col.letters(c);
    const head = nameKey(nutrition.text(l, headerRow) || '');
    if (head === 'einzel name') compCol = l;
    if (head === 'menge zubereitung') amountCol = l;
  }
  if (compCol) {
    const recipeCol = Col.offset(compCol, -1);
    let pending = [];
    for (let r = headerRow + 1; r <= headerRow + 300; r++) {
      const comp = nutrition.text(compCol, r);
      if (comp) pending.push({ name: comp, amount: nutrition.number(amountCol, r) ?? 0, key: nameKey(comp) });
      const recipeName = nutrition.text(recipeCol, r);
      if (recipeName) {
        recipes[nameKey(recipeName)] = { name: recipeName, key: nameKey(recipeName), components: pending };
        pending = [];
      }
    }
  }

  // Gekaufte Lebensmittel
  const ingredients = {};
  for (let r = headerRow + 1; r <= headerRow + 500; r++) {
    const name = nutrition.text(cName, r);
    if (!name) continue;
    const key = nameKey(name);
    if (recipes[key]) continue;
    const n = c => nutrition.number(c, r) ?? 0;
    const yesNo = c => {
      const v = nameKey(nutrition.text(c, r) || '');
      return v === 'ja' ? true : v === 'nein' ? false : null;
    };
    const per100 = {
      kcal: n(cKcal), protein: n(cProt), carbs: n(cCarb), sugar: n(cSugar),
      fat: n(cFat), saturated: n(cSat), fiber: n(cFiber), freeSugar: n(cFree)
    };
    const basis = nameKey(nutrition.text(cBasis, r) || '');
    const pieces = pieceItems.has(key) || basis.startsWith('pro box') || basis.startsWith('pro stück');
    ingredients[key] = {
      key, name, pricePer100: nutrition.number(cPrice, r), per100,
      category: nutrition.text(cCat, r) || 'Sonstiges', plantValue: nutrition.number(cPlant, r) ?? 0,
      vegetarian: yesNo(cVeg), containsGluten: yesNo(cGluten), shelfLifeDays: shelfLife[key] ?? null,
      countsInPieces: pieces, hasNutrition: per100.kcal > 0 || per100.protein > 0,
      pack: cPack ? parsePack(nutrition.text(cPack, r)) : null
    };
  }

  // Ziele aus der Zeile „Kalorien Ziel:“
  const goals = { ...DEFAULT_GOALS };
  for (let r = 1; r <= 10; r++) {
    if (!nameKey(plan.text('B', r) || '').startsWith('kalorien ziel')) continue;
    const f = plan.number('F', r), g = plan.number('G', r), h = plan.number('H', r), i = plan.number('I', r);
    if (f != null) goals.kcal = f;
    if (g != null) goals.protein = g;
    if (h != null) goals.carbs = h;
    if (i != null) goals.fat = i;
  }

  // Plan: Tagesspalten aus Zeile 1 („T1 D1“ … „T7 D1“)
  const dayColumns = [...FALLBACK_DAY_COLUMNS];
  for (let k = 1; k <= 7; k++) {
    for (let c = 1; c <= 80; c++) {
      if (plan.text(Col.letters(c), 1) === `T${k} D1`) { dayColumns[k - 1] = Col.letters(c); break; }
    }
  }

  // Zeilenbeschriftungen „W{n} Z{z}“
  const labelRows = {};
  for (let r = 1; r <= 600; r++) {
    const label = plan.text('A', r);
    if (!label) continue;
    const parts = label.toUpperCase().split(' ').filter(Boolean);
    if (parts.length !== 2 || !parts[0].startsWith('W') || !parts[1].startsWith('Z')) continue;
    const ws = parts[0].slice(1), zs = parts[1].slice(1);
    if (!/^\d+$/.test(ws) || !/^\d+$/.test(zs)) continue;
    const w = +ws, z = +zs;
    (labelRows[w] ||= {})[z] = r;
  }
  if (!Object.keys(labelRows).length) throw new Error('Im Blatt Plan wurden keine Wochen gefunden (Zeilenbeschriftungen wie „W1 Z1“ fehlen).');

  const weeks = [];
  const dishes = {};
  const referenced = new Set();

  const readItems = (colL, rows) => {
    const out = [];
    for (const r of rows) {
      const name = plan.text(colL, r);
      if (!name) continue;
      referenced.add(name);
      out.push(planItem(name, plan.number(Col.offset(colL, 1), r)));
    }
    return out;
  };
  const range = (a, b) => { const o = []; for (let i = a; i <= b; i++) o.push(i); return o; };

  for (const w of Object.keys(labelRows).map(Number).sort((a, b) => a - b)) {
    const z = labelRows[w];
    const firstDinner = z[1];
    if (firstDinner == null) continue;
    const header = firstDinner - 1;
    const dinnerRows = range(1, 10).map(i => z[i]).filter(v => v != null);
    const breakfastRows = range(11, 16).map(i => z[i]).filter(v => v != null);
    const lunchRows = range(17, 22).map(i => z[i]).filter(v => v != null);
    const lunchHeader = z[17] != null ? z[17] - 1 : null;

    const dayTemplates = [];
    const dinnerDishes = [];
    const leftover = {};

    dayColumns.forEach((colL, d) => {
      // Abendessen
      const items = readItems(colL, dinnerRows);
      let dishName = plan.text(colL, header);
      if (dishName == null && items.length) dishName = `Gericht ${WEEKDAY_LONG[d]}`;
      if (dishName != null) {
        dinnerDishes.push({
          id: makeDishID(dishName, items), name: dishName, note: plan.text(Col.offset(colL, 1), header),
          items, seasons: [season], batchDays: 1, leftoverFactor: 0
        });
      } else {
        dinnerDishes.push(null);
      }

      // Mittag: Zeilen, die per Formel auf das Abendessen vom Vortag zeigen, sind geplante Reste
      const lunch = [];
      for (const r of lunchRows) {
        const name = plan.text(colL, r);
        if (!name) continue;
        const amount = plan.number(Col.offset(colL, 1), r);
        if (d > 0) {
          const f = plan.formula(colL, r);
          const ref = f ? Col.split(f) : null;
          if (ref && ref[0] === dayColumns[d - 1] && dinnerRows.includes(ref[1])) {
            const base = plan.number(Col.offset(ref[0], 1), ref[1]) ?? 0;
            const factor = (base > 0 && (amount ?? 0) > 0) ? (amount ?? 0) / base : 0.5;
            leftover[d - 1] = Math.max(leftover[d - 1] ?? 0, factor);
            continue;
          }
        }
        referenced.add(name);
        lunch.push(planItem(name, amount));
      }
      let title = lunchHeader != null ? plan.text(colL, lunchHeader) : null;
      if (!lunch.length) title = null;
      dayTemplates.push({ breakfast: readItems(colL, breakfastRows), lunchTitle: title, lunch });
    });

    // Pool bilden; gleiche Gerichte an zwei Folgetagen = ein Zwei-Tages-Gericht
    const pool = [];
    let d = 0;
    while (d < 7) {
      const dish = dinnerDishes[d];
      if (!dish) { d++; continue; }
      let days = 1;
      if (d < 6 && dinnerDishes[d + 1] && dinnerDishes[d + 1].id === dish.id) days = 2;
      dish.batchDays = Math.max(dish.batchDays, days);
      const lf = leftover[d + days - 1];
      if (lf != null) dish.leftoverFactor = Math.max(dish.leftoverFactor, lf);
      const existing = dishes[dish.id];
      if (existing) {
        existing.batchDays = Math.max(existing.batchDays, dish.batchDays);
        existing.leftoverFactor = Math.max(existing.leftoverFactor, dish.leftoverFactor);
      } else {
        dishes[dish.id] = dish;
      }
      pool.push({ id: `${season}-w${w}-d${d}`, dishID: dish.id, plannedDay: d, days });
      d += days;
    }
    weeks.push({ season, number: w, days: dayTemplates, pool });
  }

  // Zutaten aus Plan oder Rezepten, die nicht in den Nährwerten stehen
  for (const r of Object.values(recipes)) for (const c of r.components) referenced.add(c.name);
  for (const name of referenced) {
    const key = nameKey(name);
    if (!ingredients[key] && !recipes[key]) {
      ingredients[key] = {
        key, name, pricePer100: null, per100: zeroN(), category: 'Nicht in Nährwerte', plantValue: 0,
        vegetarian: null, containsGluten: null, shelfLifeDays: shelfLife[key] ?? null,
        countsInPieces: pieceItems.has(key), hasNutrition: false
      };
    }
  }

  return {
    season, fileName, ingredients, recipes, goals, storeOrder, bulkThreshold, weeks, dishes,
    couplings: readCouplings(wb), recipeSteps: readRecipeSteps(wb)
  };
}

/** Optionales Blatt „App_Rezeptschritte“: Gericht · Schritt · Text · Dauer (min) · Parallel. */
function readRecipeSteps(wb) {
  const sheet = wb.sheet('App_Rezeptschritte', 'rezeptschritt');
  if (!sheet) return null;
  let cDish, cNo, cText, cMin, cPar;
  for (let c = 1; c <= 20; c++) {
    const l = Col.letters(c);
    const head = nameKey(sheet.text(l, 1) || '');
    if (head.startsWith('gericht')) cDish = l;
    else if (head.startsWith('schritt') || head.startsWith('nr')) cNo = l;
    else if (head.startsWith('text') || head.startsWith('beschreibung')) cText = l;
    else if (head.startsWith('dauer') || head.startsWith('zeit')) cMin = l;
    else if (head.startsWith('parallel') || head.startsWith('währenddessen')) cPar = l;
  }
  if (!cDish || !cText) return null;
  const result = {};
  for (let r = 2; r <= 2000; r++) {
    const dish = sheet.text(cDish, r), text = sheet.text(cText, r);
    if (!dish || !text) continue;
    const key = nameKey(dish);
    const no = cNo ? sheet.number(cNo, r) : null;
    const number = no != null ? Math.trunc(no) : ((result[key]?.length ?? 0) + 1);
    const minutes = cMin ? sheet.number(cMin, r) : null;
    const parText = cPar ? nameKey(sheet.text(cPar, r) || '') : '';
    const parallel = !!parText && !['nein', '0', 'false'].includes(parText);
    (result[key] ||= []).push({ number, text, minutes, parallel });
  }
  for (const k of Object.keys(result)) result[k].sort((a, b) => a.number - b.number);
  return result;
}

/** Optionales Blatt „App_Kopplungen“: Folgegericht · Basiszutat · Mitkochen bei · Abstand max. */
function readCouplings(wb) {
  const sheet = wb.sheet('App_Kopplungen', 'kopplung');
  if (!sheet) return null;
  let cFollow, cBase, cSources, cGap;
  for (let c = 1; c <= 20; c++) {
    const l = Col.letters(c);
    const head = nameKey(sheet.text(l, 1) || '');
    if (head.startsWith('folgegericht')) cFollow = l;
    else if (head.startsWith('basiszutat') || head.startsWith('komponente') || head.startsWith('zutat')) cBase = l;
    else if (head.startsWith('mitkochen')) cSources = l;
    else if (head.startsWith('abstand')) cGap = l;
  }
  if (!cFollow || !cBase) return null;
  const result = [];
  for (let r = 2; r <= 200; r++) {
    const follow = sheet.text(cFollow, r), base = sheet.text(cBase, r);
    if (!follow || !base) continue;
    const src = cSources ? sheet.text(cSources, r) : null;
    const sources = src ? src.split(';').map(nameKey).filter(Boolean) : [];
    const gap = cGap ? sheet.number(cGap, r) : null;
    result.push({ followName: nameKey(follow), baseIngredient: nameKey(base), sourceNames: sources, maxGap: Math.max(1, gap != null ? Math.trunc(gap) : 2) });
  }
  return result;
}

/** Spalte „Packung (g/Stück)“: „500“ oder „500; 1000“ = Packungsgrößen, „lose“ = genaue Menge,
 *  „Stück 60“ = einzeln kaufen, ein Stück wiegt etwa 60 g. Leer = wie bisher die genaue Menge. */
export function parsePack(text) {
  const t = nameKey(text || '');
  if (!t) return null;
  if (t.startsWith('lose')) return { k: 'loose' };
  const piece = /st(ü|u)ck|einzeln/.exec(t);
  if (piece) {
    const n = /(\d+(?:[.,]\d+)?)/.exec(t);
    return { k: 'piece', weight: n ? Number(n[1].replace(',', '.')) : null };
  }
  const sizes = t.split(/[;\/+]|\s+und\s+/).map(x => Number(x.replace(/[^\d.,]/g, '').replace(',', '.'))).filter(v => v > 0);
  return sizes.length ? { k: 'sizes', sizes: [...new Set(sizes)].sort((a, b) => a - b) } : null;
}

export function emptyLibrary() {
  return {
    ingredients: {}, recipes: {}, dishes: {}, weeks: [], goals: { ...DEFAULT_GOALS }, storeOrder: [],
    bulkShelfThreshold: 35, imports: [], couplingsRaw: null, recipeStepsRaw: null
  };
}

/** Übernimmt eine importierte Saison; gleiche Gerichte beider Saisons werden ganzjährig. */
export function mergeLibrary(lib, res) {
  lib.ingredients = res.ingredients;
  lib.recipes = res.recipes;
  lib.goals = res.goals;
  if (res.storeOrder.length) lib.storeOrder = res.storeOrder;
  lib.bulkShelfThreshold = res.bulkThreshold;
  if (res.couplings) lib.couplingsRaw = res.couplings;
  if (res.recipeSteps) lib.recipeStepsRaw = { ...(lib.recipeStepsRaw || {}), ...res.recipeSteps };

  lib.weeks = lib.weeks.filter(w => w.season !== res.season).concat(res.weeks);
  lib.weeks.sort((a, b) => a.season < b.season ? -1 : a.season > b.season ? 1 : a.number - b.number);

  const merged = { ...lib.dishes };
  for (const [id, dish] of Object.entries(res.dishes)) {
    const ex = merged[id];
    if (ex) {
      merged[id] = { ...ex, batchDays: Math.max(ex.batchDays, dish.batchDays), leftoverFactor: Math.max(ex.leftoverFactor, dish.leftoverFactor) };
    } else {
      merged[id] = dish;
    }
  }
  const seasonsByDish = {};
  for (const w of lib.weeks) for (const e of w.pool) (seasonsByDish[e.dishID] ||= new Set()).add(w.season);
  lib.dishes = {};
  for (const [id, dish] of Object.entries(merged)) {
    const s = seasonsByDish[id];
    if (!s) continue;
    lib.dishes[id] = { ...dish, seasons: [...s] };
  }
  lib.imports = lib.imports.filter(i => i.season !== res.season);
  lib.imports.push({ fileName: res.fileName, season: res.season, date: new Date().toISOString() });
  return lib;
}

export function importSummary(res) {
  const dishCount = new Set(res.weeks.flatMap(w => w.pool.map(p => p.dishID))).size;
  return `${SEASON_TITLE[res.season]}: ${res.weeks.length} Wochen, ${dishCount} Gerichte, ${Object.keys(res.ingredients).length} Zutaten`;
}
