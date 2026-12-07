// Liest eine .xlsx-Datei: zuletzt von Excel berechnete Werte und Formeltexte (entspricht XLSXWorkbook.swift)
import { unzipSync } from 'https://cdn.jsdelivr.net/npm/fflate@0.8.2/esm/browser.js';
import { nameKey } from './model.js';

const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
function decode(s) {
  if (!s || s.indexOf('&') < 0) return s;
  return s.replace(/&(#x[0-9a-fA-F]+|#\d+|amp|lt|gt|quot|apos);/g, (m, e) => {
    if (e[0] === '#') return String.fromCodePoint(e[1] === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10));
    return ENT[e];
  });
}

function attrs(s) {
  const out = {};
  const re = /([\w:]+)\s*=\s*"([^"]*)"|([\w:]+)\s*=\s*'([^']*)'/g;
  let m;
  while ((m = re.exec(s))) out[m[1] || m[3]] = decode(m[2] ?? m[4]);
  return out;
}

function textRuns(inner) {
  // Phonetische Hilfen (rPh) überspringen, alle <t>-Teile zusammensetzen
  const clean = inner.replace(/<(?:\w+:)?rPh\b[\s\S]*?<\/(?:\w+:)?rPh>/g, '');
  let out = '';
  const re = /<(?:\w+:)?t\b[^>]*?(?:\/>|>([\s\S]*?)<\/(?:\w+:)?t>)/g;
  let m;
  while ((m = re.exec(clean))) out += decode(m[1] || '');
  return out;
}

export const Col = {
  index(letters) {
    let n = 0;
    for (const ch of letters.toUpperCase()) n = n * 26 + ch.charCodeAt(0) - 64;
    return n;
  },
  letters(index) {
    let n = index, s = '';
    while (n > 0) { const r = (n - 1) % 26; s = String.fromCharCode(65 + r) + s; n = Math.floor((n - 1) / 26); }
    return s;
  },
  offset(letters, delta) { return Col.letters(Col.index(letters) + delta); },
  /** Zerlegt "C5" oder "$C$5" in ["C", 5]. */
  split(ref) {
    const m = /^([A-Za-z]+)(\d+)$/.exec(ref.replaceAll('$', ''));
    return m ? [m[1].toUpperCase(), parseInt(m[2], 10)] : null;
  }
};

export class Sheet {
  constructor(name, cells) { this.name = name; this.cells = cells; }
  cell(col, row) { return this.cells.get(col + row); }
  /** Text der Zelle (Zahlen ohne „.0“), getrimmt; leer → null. */
  text(col, row) {
    const c = this.cell(col, row);
    if (!c) return null;
    if (c.text != null) { const t = c.text.trim(); return t ? t : null; }
    if (c.number != null) return Number.isInteger(c.number) ? String(c.number) : String(c.number);
    return null;
  }
  number(col, row) {
    const c = this.cell(col, row);
    if (!c) return null;
    if (c.number != null) return c.number;
    if (c.text != null) {
      const t = c.text.trim().replace(',', '.');
      if (/^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/.test(t)) return Number(t);
    }
    return null;
  }
  formula(col, row) {
    const f = this.cell(col, row)?.formula;
    return f ? f : null;
  }
}

function parseSheet(xml, shared) {
  const cells = new Map();
  const re = /<(?:\w+:)?c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/(?:\w+:)?c>)/g;
  let m;
  while ((m = re.exec(xml))) {
    const a = attrs(m[1]);
    const r = a.r;
    if (!r) continue;
    const inner = m[2] || '';
    let value = '', formula = '', inline = '';
    const v = /<(?:\w+:)?v\b[^>]*>([\s\S]*?)<\/(?:\w+:)?v>/.exec(inner);
    if (v) value = decode(v[1]);
    const f = /<(?:\w+:)?f\b[^>]*?(?:\/>|>([\s\S]*?)<\/(?:\w+:)?f>)/.exec(inner);
    if (f && f[1]) formula = decode(f[1]);
    const is = /<(?:\w+:)?is\b[^>]*>([\s\S]*?)<\/(?:\w+:)?is>/.exec(inner);
    if (is) inline = textRuns(is[1]);
    const cell = { text: null, number: null, formula: formula || null };
    switch (a.t || '') {
      case 's': {
        const i = parseInt(value.trim(), 10);
        if (Number.isInteger(i) && i >= 0 && i < shared.length) cell.text = shared[i];
        break;
      }
      case 'inlineStr': cell.text = inline; break;
      case 'str': cell.text = value; break;
      case 'b': cell.number = value === '' ? null : Number(value); break;
      case 'e': break;
      default:
        if (value !== '') {
          const n = Number(value.trim());
          if (!Number.isNaN(n)) cell.number = n;
        }
    }
    if (cell.text != null || cell.number != null || cell.formula != null) cells.set(r, cell);
  }
  return cells;
}

export class Workbook {
  constructor(buffer) {
    const files = unzipSync(new Uint8Array(buffer));
    const dec = new TextDecoder('utf-8');
    const read = p => (files[p] ? dec.decode(files[p]) : null);

    const shared = [];
    const ss = read('xl/sharedStrings.xml');
    if (ss) {
      const re = /<(?:\w+:)?si\b[^>]*?(?:\/>|>([\s\S]*?)<\/(?:\w+:)?si>)/g;
      let m;
      while ((m = re.exec(ss))) shared.push(textRuns(m[1] || ''));
    }
    const wb = read('xl/workbook.xml');
    const relsXml = read('xl/_rels/workbook.xml.rels');
    if (!wb || !relsXml) throw new Error('Die Datei ist keine gültige Excel-Datei (.xlsx).');

    const rels = {};
    for (const m of relsXml.matchAll(/<(?:\w+:)?Relationship\b([^>]*)>/g)) {
      const a = attrs(m[1]);
      if (a.Id && a.Target) rels[a.Id] = a.Target;
    }
    this.sheets = new Map();
    this.order = [];
    for (const m of wb.matchAll(/<(?:\w+:)?sheet\b([^>]*)>/g)) {
      const a = attrs(m[1]);
      if (!a.name) continue;
      const rid = a['r:id'] ?? Object.entries(a).find(([k]) => k.endsWith(':id'))?.[1];
      const target = rels[rid];
      if (!target) continue;
      const path = target.startsWith('/') ? target.slice(1) : 'xl/' + target;
      const xml = read(path);
      if (xml == null) continue;
      this.sheets.set(a.name, new Sheet(a.name, parseSheet(xml, shared)));
      this.order.push(a.name);
    }
  }

  /** Findet ein Blatt tolerant (Groß/Klein, Umlaute normalisiert, Teilstring als Rückfall). */
  sheet(wanted, fallbackContains) {
    const key = nameKey(wanted);
    const hit = this.order.find(n => nameKey(n) === key);
    if (hit) return this.sheets.get(hit);
    if (fallbackContains) {
      const part = nameKey(fallbackContains);
      const h2 = this.order.find(n => nameKey(n).includes(part));
      if (h2) return this.sheets.get(h2);
    }
    return null;
  }
}
