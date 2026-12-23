// Einfache Materialliste („80 m² Betonpflaster grau“, „Randstein 8/20/100 – 40 m“) → Positionen.
// Es werden nur Mengen übernommen, die wirklich dastehen; Unklares bleibt leer und wird markiert.
import { UNIT_REGEX_SRC, normalizeUnit, parseNum } from './format.js';

const NUM = '\\d{1,3}(?:\\.\\d{3})+(?:,\\d+)?|\\d+(?:[.,]\\d+)?';
const START = new RegExp(`^(?:ca\\.?\\s*)?(${NUM})\\s*(${UNIT_REGEX_SRC}|meter|tonnen?|säcke|stücke?|paletten?)(?![\\wäöüß²³])\\.?\\s*(.*)$`, 'i');
// Menge mitten im Text: nicht Teil einer Maßangabe wie 20/10/8
const ANY = new RegExp(`(?<![\\d/x×.,])(?:ca\\.?\\s*)?(${NUM})\\s*(${UNIT_REGEX_SRC}|meter|tonnen?|säcke|stücke?|paletten?)(?![\\wäöüß²³/])`, 'gi');
const COUNT = /^(\d{1,4})\s*(?:x\s+|×\s*|\s)(?=[A-Za-zÄÖÜäöü])(.+)$/;
const unit = (u) => ({ säcke: 'Sack', stücke: 'St', paletten: 'Pal', palette: 'Pal' }[u.toLowerCase()] || normalizeUnit(u));
const clean = (t) => t.replace(/^[\s,;:–\-]+|[\s,;:–\-(]+$/g, '').replace(/\s{2,}/g, ' ');

export function parseList(text) {
  const out = [];
  for (const raw of String(text || '').split(/\r?\n/)) {
    const line = raw.replace(/^\s*(?:[-–•*·▪]|\d{1,2}[.)](?=\s))\s*/, '').trim();
    if (line.length < 3 || !/[A-Za-zÄÖÜäöü]{3}/.test(line)) continue;
    const flags = [];
    let qty = null, u = null, rest = line;
    const s = line.match(START);
    if (s && clean(s[3]).length > 1) { qty = parseNum(s[1]); u = unit(s[2]); rest = s[3]; } else {
      const m = [...line.matchAll(ANY)].at(-1);
      if (m) { qty = parseNum(m[1]); u = unit(m[2]); rest = `${line.slice(0, m.index)} ${line.slice(m.index + m[0].length)}`; } else {
        const c = line.match(COUNT);
        if (c) { qty = Number(c[1]); u = 'St'; rest = c[2]; flags.push({ key: 'qty_from_text', severity: 'warn', msg: 'Einheit „Stück“ angenommen – bitte prüfen' }); }
      }
    }
    out.push({ oz: String((out.length + 1) * 10).padStart(4, '0'), short_text: clean(rest) || line, long_text: null, qty, unit: u, pos_type: 'N', flags });
  }
  return out;
}
