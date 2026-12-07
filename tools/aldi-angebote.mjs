// Holt die Lebensmittel-Angebote aus den digitalen ALDI-SÜD-Prospekten (aktuelle und nächste Woche)
// und schreibt sie kompakt nach data/angebote.json. Läuft per GitHub Action (Node 20, ohne Abhängigkeiten).
// Quelle laut https://www.aldi-sued.de/llms.txt: prospekt.aldi-sued.de/<slug>/spreads.json und
// prospekt.aldi-sued.de/<slug>/page/<seiten>/hotspots_data.json
// Übernommen werden nur Name, Marke, Packungsgröße, Preise, Rabatt, Startdatum und Warengruppe –
// keine Bilder oder Beschreibungstexte.

const BASE = 'https://prospekt.aldi-sued.de';
const SUFFIXES = ['op-mp', 'op', 'vop'];
const NONFOOD = /textil|schuh|spielwar|haushalt|sport|camping|freizeit|kosmetik|körperpflege|wasch|putz|reinigung|pflanze|blume|auto|motorrad|fahrrad|heimwerk|elektronik|audio|video|batterie|schreibwar|büro|papeterie|garten|werkzeug|möbel|tierbedarf|tiernahrung|deko|leuchte|lampe|bekleidung|wäsche|koffer|taschen|baby-ausstattung/i;

/** ISO-Kalenderwoche und Wochenjahr eines Datums (UTC). */
export function isoWeek(date) {
  const d = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  const day = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - day);
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  return { week: Math.ceil(((d - yearStart) / 86400000 + 1) / 7), year: d.getUTCFullYear() };
}

function mondayOf(date) {
  const d = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() || 7) - 1));
  return d;
}
const iso = d => d.toISOString().slice(0, 10);
const addDays = (d, n) => new Date(d.getTime() + n * 86400000);

/** „7.12.“ → Datum im passenden Jahr (nahe am Montag der Prospektwoche). */
function parseDayMonth(text, monday) {
  const m = /(\d{1,2})\.(\d{1,2})\./.exec(text || '');
  if (!m) return null;
  let best = null;
  for (const y of [monday.getUTCFullYear() - 1, monday.getUTCFullYear(), monday.getUTCFullYear() + 1]) {
    const d = new Date(Date.UTC(y, +m[2] - 1, +m[1]));
    if (!best || Math.abs(d - monday) < Math.abs(best - monday)) best = d;
  }
  return best;
}

const num = v => {
  if (v == null || v === '') return null;
  const n = Number(String(v).replace(',', '.'));
  return Number.isFinite(n) ? n : null;
};

function isFood(p) {
  const type = p.productType || '';
  if (type) return !NONFOOD.test(type.split(' - ')[0]);
  if (NONFOOD.test(p.title || '') || /zubehör|maske|masskara|set\b/i.test(p.title || '')) return false;
  const text = [p.customLabel2, p.customLabel9, p.description].join(' ');
  return /\d\s*(-|\s)?(g|kg|ml|l)\b|-g-|-l-|kg-Preis|l-Preis|Vom (Rind|Schwein|Kalb|Lamm)|Ursprung:/i.test(text);
}

/**
 * Sammelt die Angebote. fetchJson(url) liefert das geparste JSON oder null (z. B. bei 404).
 * weeksAhead: 0 = nur aktuelle Woche, 1 = auch nächste Woche.
 */
export async function collectOffers(fetchJson, now = new Date(), weeksAhead = 1) {
  const weeks = [];
  const offers = new Map();
  for (let k = 0; k <= weeksAhead; k++) {
    const monday = addDays(mondayOf(now), 7 * k);
    const { week, year } = isoWeek(monday);
    const tag = `kw${String(week).padStart(2, '0')}-${String(year).slice(-2)}`;
    let slug = null, spreads = null;
    for (const suffix of SUFFIXES) {
      const s = `${tag}-${suffix}`;
      const data = await fetchJson(`${BASE}/${s}/spreads.json`);
      if (Array.isArray(data) && data.length) { slug = s; spreads = data; break; }
    }
    if (!slug) continue;
    weeks.push({ slug, kw: week, year, monday: iso(monday), url: `${BASE}/${slug}/` });
    const saturday = addDays(monday, 5);
    for (const spread of spreads) {
      const range = (spread.originalPageNumbers || []).join('-');
      if (!range) continue;
      const hotspots = await fetchJson(`${BASE}/${slug}/page/${range}/hotspots_data.json`);
      if (!Array.isArray(hotspots)) continue;
      for (const h of hotspots) {
        for (const p of h.products || []) {
          const regular = num(p.price), sale = num(p.discountedPrice);
          const price = sale ?? regular;
          if (price == null || p.removedFromFeed || !p.title || !isFood(p)) continue;
          const id = `${p.webshopIdentifier || p.id}@${slug}`;
          if (offers.has(id)) continue;
          const from = parseDayMonth(p.customLabel1, monday) || monday;
          offers.set(id, {
            id,
            t: String(p.title).trim(),
            b: p.brand ? String(p.brand).trim() : null,
            s: p.customLabel2 ? String(p.customLabel2).trim() : null,
            p: price,
            r: sale != null && regular != null && regular > sale ? regular : null,
            d: num(p.customLabel0),
            bp: p.customLabel9 ? String(p.customLabel9).trim() : null,
            c: p.productType ? String(p.productType).split(' - ')[0] : null,
            from: iso(from),
            to: iso(saturday < from ? addDays(from, 5) : saturday),
            w: slug
          });
        }
      }
    }
  }
  return {
    source: 'ALDI SÜD, digitaler Prospekt (prospekt.aldi-sued.de)',
    fetchedAt: new Date().toISOString(),
    weeks,
    offers: [...offers.values()].sort((a, b) => a.from.localeCompare(b.from) || a.t.localeCompare(b.t, 'de'))
  };
}

// ---------- Aufruf von der Kommandozeile: node tools/aldi-angebote.mjs data/angebote.json ----------
if (typeof process !== 'undefined' && process.argv?.[1]?.endsWith('aldi-angebote.mjs')) {
  const { writeFile, mkdir } = await import('node:fs/promises');
  const { dirname } = await import('node:path');
  const out = process.argv[2] || 'data/angebote.json';
  const fetchJson = async url => {
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const res = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0 (Essenplan-Web; privater Abruf einmal pro Woche)', Accept: 'application/json' } });
        if (res.status === 404) return null;
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return await res.json();
      } catch (e) {
        if (attempt === 2) { console.warn(`Fehler bei ${url}: ${e.message}`); return null; }
        await new Promise(r => setTimeout(r, 1500 * (attempt + 1)));
      }
    }
  };
  const data = await collectOffers(fetchJson, new Date(), 1);
  if (!data.offers.length) {
    console.error('Keine Angebote gefunden – Datei bleibt unverändert.');
    process.exit(1);
  }
  await mkdir(dirname(out), { recursive: true });
  await writeFile(out, JSON.stringify(data, null, 0) + '\n');
  console.log(`${data.offers.length} Angebote aus ${data.weeks.map(w => w.slug).join(', ')} → ${out}`);
}
