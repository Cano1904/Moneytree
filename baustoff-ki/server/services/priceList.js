// Preislisten der Lieferanten einlesen: Excel, CSV und DATANORM 4. Ergebnis ist immer der Nettopreis je einer Einheit.
import JSZip from 'jszip';
import { detectKind, excelRows } from './extract.js';
import { normalizeUnit, parseNum, round } from '../../shared/format.js';

export const MAX_ITEMS = 200000;
const isDatanorm = (name) => /(^|[\\/])(DATANORM|DATPREIS)[^\\/]*\.(\d{3}|RAB|WRG)$/i.test(name);

/** Mehrere Dateien oder ein ZIP → [{ name, buf }] */
export async function unpack(files) {
  const out = []; let size = 0;
  for (const f of files) {
    if (!/\.zip$/i.test(f.name)) { out.push(f); continue; }
    const zip = await JSZip.loadAsync(f.buf);
    for (const e of Object.values(zip.files).filter((x) => !x.dir && !/__MACOSX/.test(x.name)).slice(0, 50)) {
      const announced = e._data?.uncompressedSize || 0;
      if ((size += announced) > 300e6) throw new Error('Das ZIP ist zu groß');
      out.push({ name: e.name, buf: await e.async('nodebuffer') });
    }
  }
  return out;
}

// ---------- DATANORM ----------
// DATANORM 4 kommt aus der DOS-Welt (Zeichensatz 850), neuere Dateien meist in Windows-Kodierung
const CP850 = { 0x81: 'ü', 0x84: 'ä', 0x8e: 'Ä', 0x94: 'ö', 0x99: 'Ö', 0x9a: 'Ü', 0xe1: 'ß', 0xf8: '°', 0xfd: '²', 0xfc: '³', 0x9b: 'ø', 0x9d: 'Ø', 0x82: 'é', 0xab: '½', 0xac: '¼', 0xf1: '±', 0xe6: 'µ', 0x9e: '×', 0xd5: '€' };
export function decodeDatanorm(buf) {
  let dos = 0; let win = 0;
  for (const b of buf) { if ([0x81, 0x84, 0x94, 0x8e, 0x99, 0x9a].includes(b)) dos++; else if ([0xe4, 0xf6, 0xdf, 0xc4, 0xd6, 0xdc].includes(b)) win++; }
  if (dos <= win) { const s = new TextDecoder('utf-8').decode(buf); return s.includes('\ufffd') ? new TextDecoder('windows-1252').decode(buf) : s; }
  let s = '';
  for (let i = 0; i < buf.length; i++) s += buf[i] < 0x80 ? String.fromCharCode(buf[i]) : CP850[buf[i]] || '?';
  return s;
}
const PER = { 0: 1, 1: 10, 2: 100, 3: 1000 };
const cents = (v) => (/^\d+$/.test(v || '') ? Number(v) / 100 : null);
/** Rabattart 1 = Prozent mit zwei Nachkommastellen, 2 = Multiplikator mit drei. */
const applyDiscount = (price, kind, value) => {
  const v = Number(value);
  if (!value || !Number.isFinite(v) || v === 0) return price;
  if (kind === '1') return price * (1 - v / 10000);
  if (kind === '2') return price * (v / 1000);
  return NaN; // unbekannte Rabattart: lieber kein Preis als ein falscher
};

export function parseDatanorm(files) {
  const articles = new Map(); const prices = new Map(); const discounts = new Map(); const groups = new Map();
  const info = { valid_from: null, supplier: null, version: null };
  const warnings = [];
  const setInfo = (l) => {
    if (l[1] === ';') { info.version = 5; return; }
    info.version = Number(l.slice(123, 125)) || info.version;
    const d = l.slice(2, 8);
    if (/^\d{6}$/.test(d) && !info.valid_from) info.valid_from = `20${d.slice(4)}-${d.slice(2, 4)}-${d.slice(0, 2)}`;
    info.supplier ||= l.slice(8, 48).trim() || null;
  };
  // Rabatte und Warengruppen zuerst, dann Artikel, zuletzt Preisänderungen
  const rank = (n) => (/\.(RAB|WRG)$/i.test(n) ? 0 : /DATPREIS/i.test(n) ? 2 : 1);
  for (const f of [...files].sort((a, b) => rank(a.name) - rank(b.name) || a.name.localeCompare(b.name))) {
    for (const l of decodeDatanorm(f.buf).split(/\r?\n/)) {
      const c = l.split(';').map((x) => x.trim());
      if (l[0] === 'V') setInfo(l);
      else if (info.version && info.version !== 4) break;
      else if (c[0] === 'R') discounts.set(c[2], { kind: c[3], value: c[4] });
      else if (c[0] === 'S') { if (c[2] && c[3]) groups.set(c[2], c[3]); } else if (c[0] === 'A') {
        if (c[1] === 'L') { articles.delete(c[2]); continue; }
        if (!articles.has(c[2]) && articles.size >= MAX_ITEMS) { if (!warnings.length) warnings.push(`Nur die ersten ${MAX_ITEMS.toLocaleString('de-DE')} Artikel übernommen`); continue; }
        articles.set(c[2], { no: c[2], text: [c[4], c[5]].filter(Boolean).join(' '), kind: c[6], per: PER[c[7]], unit: c[8], price: cents(c[9]), group: c[10], main: c[11] });
      } else if (c[0] === 'P') {
        for (let i = 2; i + 2 < c.length && c[i]; i += 9) {
          const p = { kind: c[i + 1], price: cents(c[i + 2]), off: [[c[i + 3], c[i + 4]], [c[i + 5], c[i + 6]], [c[i + 7], c[i + 8]]].filter(([k]) => k) };
          const all = prices.get(c[i]) || {}; all[p.kind] = p; prices.set(c[i], all);
        }
      }
    }
  }
  if (info.version && info.version !== 4) throw new Error(`Das ist DATANORM ${info.version}. Emca liest bisher DATANORM 4 – bitte beim Lieferanten Version 4 oder eine Excel-Liste anfordern.`);
  const items = []; let gross = 0; let broken = 0;
  for (const a of articles.values()) {
    const own = prices.get(a.no);
    let price = null; let list = false;
    const fromGroup = (x) => { const d = discounts.get(a.group); if (!d || !Number(d.value)) list = true; return d ? applyDiscount(x, d.kind, d.value) : x; };
    if (own?.['2']) price = own['2'].price;
    else if (own?.['1']) { const off = own['1'].off.filter(([, v]) => Number(v)); price = off.length ? off.reduce((x, [k, v]) => applyDiscount(x, k, v), own['1'].price) : fromGroup(own['1'].price); } else if (a.kind === '2') price = a.price;
    else if (a.kind === '1' && a.price !== null) price = fromGroup(a.price);
    if (!(price > 0) || !a.per || !a.text) { broken++; continue; }
    if (list) gross++;
    items.push({ article_no: a.no, text: a.text, unit: normalizeUnit(a.unit), price: round(price / a.per, 4), group_name: groups.get(a.main) || null });
  }
  if (gross) warnings.push(`${gross.toLocaleString('de-DE')} Artikel haben nur einen Listenpreis ohne Ihren Rabatt. Mit der Datei DATANORM.RAB wird daraus Ihr Einkaufspreis.`);
  if (broken) warnings.push(`${broken.toLocaleString('de-DE')} Artikel ohne lesbaren Preis übersprungen`);
  return { format: 'datanorm', items, info, warnings };
}

// ---------- Excel / CSV ----------
export const COLUMNS = { article_no: 'Artikelnummer', text: 'Bezeichnung', text2: 'Bezeichnung 2', unit: 'Einheit', price: 'Preis', per: 'Preis gilt für … Einheiten', discount: 'Rabatt %', group: 'Warengruppe' };
const GUESS = [
  ['per', /^(preiseinheit|pe|preis\s?pro|je menge|preis-?me)$/], ['article_no', /(art(ikel)?\.?\s?-?(nr|nummer|no)|^nr\.?$|bestell-?nr|material-?nr|^sku$)/],
  ['price', /(netto|einkauf|^ek\b|^ek-|ihr preis|einzelpreis|^preis|^ep\b|€)/], ['discount', /^rabatt/], ['unit', /^(einheit|me|eh|vpe-einheit|mengeneinheit|basis-?me)\.?$/],
  ['group', /(warengruppe|^wg|kategorie|gruppe)/], ['text', /(bezeichnung|artikel|beschreibung|produkt|text|material)/],
];
function guess(cells) {
  const map = {};
  // Nettopreis geht vor Listenpreis
  cells.forEach((c, i) => {
    const s = String(c ?? '').toLowerCase().replace(/\s+/g, ' ').trim();
    if (!s || s.length > 60) return;
    for (const [k, re] of GUESS) {
      if (!re.test(s)) continue;
      if (map[k] === undefined) map[k] = i;
      else if (k === 'price' && /(netto|ihr preis|einkauf|^ek)/.test(s) && !/(netto|ihr preis|einkauf|^ek)/.test(String(cells[map.price]).toLowerCase())) map[k] = i;
      else if (k === 'text' && map.text2 === undefined) map.text2 = i;
      else continue;
      return;
    }
  });
  return map;
}
/** choice: { sheet, map } aus der Vorschau; ohne Angabe rät Emca die Spalten anhand der Überschriften. */
export async function parseTablePrices(file, choice = {}) {
  const kind = detectKind(file.name, '');
  if (!['excel', 'csv'].includes(kind)) throw new Error('Bitte eine Excel-, CSV- oder DATANORM-Datei auswählen');
  const sheets = (await excelRows(file.buf, kind)).filter((s) => s.rows.length);
  if (!sheets.length) throw new Error('Die Datei ist leer');
  let best = null;
  sheets.forEach((sh, si) => sh.rows.slice(0, 40).forEach((row, ri) => {
    const map = guess(row.cells);
    const score = (map.price !== undefined ? 3 : 0) + (map.text !== undefined ? 3 : 0) + (map.article_no !== undefined ? 1 : 0) + (map.unit !== undefined ? 1 : 0);
    if (score > (best?.score ?? 0)) best = { score, si, ri, map };
  }));
  best ||= { si: 0, ri: 0, map: {} };
  if (choice.map) best.map = Object.fromEntries(Object.entries(choice.map).filter(([k, v]) => COLUMNS[k] && v !== '' && v !== null && Number.isInteger(Number(v))).map(([k, v]) => [k, Number(v)]));
  const sh = sheets[best.si]; const { map } = best;
  const width = Math.max(...sh.rows.slice(0, 200).map((x) => x.cells.length));
  const columns = Array.from({ length: Math.min(width, 60) }, (_, i) => ({ i, label: String(sh.rows[best.ri]?.cells[i] ?? '').trim().slice(0, 60) || `Spalte ${i + 1}` }));
  const warnings = []; const items = []; let skipped = 0; let noUnit = 0;
  if (map.text !== undefined && map.price !== undefined) {
    for (const row of sh.rows.slice(best.ri + 1)) {
      const v = (k) => (map[k] === undefined ? null : row.cells[map[k]]);
      const text = [v('text'), v('text2')].map((x) => String(x ?? '').trim()).filter(Boolean).join(' ').slice(0, 500);
      const raw = v('price');
      const price = typeof raw === 'number' ? raw : parseNum(String(raw ?? '').replace(/€|eur/gi, '').trim());
      if (!text && (raw === null || raw === '')) continue;
      if (!text || !(price > 0)) { skipped++; continue; }
      const per = parseNum(v('per')) || 1; let off = parseNum(v('discount')) || 0; if (off > 0 && off < 1) off *= 100; // Excel speichert 15 % als 0,15
      const unit = normalizeUnit(String(v('unit') ?? '').trim()) || null;
      if (!unit) noUnit++;
      if (items.length >= MAX_ITEMS) { warnings.push(`Nur die ersten ${MAX_ITEMS.toLocaleString('de-DE')} Zeilen übernommen`); break; }
      items.push({ article_no: String(v('article_no') ?? '').trim().slice(0, 60) || null, text, unit, price: round((price / per) * (1 - (off > 0 && off < 100 ? off : 0) / 100), 4), group_name: String(v('group') ?? '').trim().slice(0, 80) || null });
    }
  }
  if (skipped) warnings.push(`${skipped} ${skipped === 1 ? 'Zeile' : 'Zeilen'} ohne Text oder Preis übersprungen`);
  if (noUnit) warnings.push(`${noUnit} Artikel ohne Einheit. Dafür kann Emca keinen Preis vorschlagen.`);
  return { format: kind === 'csv' ? 'csv' : 'excel', items, info: {}, warnings, columns, map };
}

export async function readPriceList(files, choice) {
  const list = await unpack(files);
  const dn = list.filter((f) => isDatanorm(f.name) || /^V[ ;]/.test(f.buf.subarray(0, 2).toString('latin1')));
  if (dn.length) {
    const res = parseDatanorm(dn);
    if (!res.items.length) throw new Error(dn.some((f) => /DATANORM/i.test(f.name) && /\.\d{3}$/.test(f.name)) ? 'In der DATANORM-Datei stehen keine Artikel mit Preis' : 'Bitte auch die Artikeldatei DATANORM.001 auswählen');
    return res;
  }
  const f = list.find((x) => ['excel', 'csv'].includes(detectKind(x.name, '')));
  if (!f) throw new Error('Bitte eine Excel-, CSV- oder DATANORM-Datei auswählen');
  return parseTablePrices(f, choice);
}
