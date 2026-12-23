// Preise aus eingelesenen Preislisten zu LV-Positionen finden. Ergebnis ist nur ein Vorschlag, der Benutzer übernimmt ihn.
import { all, get, slugNow } from '../db.js';
import { sameSizes, slug, textSimilarity } from '../../shared/format.js';
import { todayIso } from '../util.js';

const cache = new Map();
const words = (t) => [...new Set(slug(t || '').split(' ').filter((w) => w.length > 2))];
/** Wortverzeichnis über alle gültigen Listen; wird erst neu gebaut, wenn sich an den Listen etwas ändert. */
function index() {
  const state = JSON.stringify([get("SELECT COUNT(*) n, MAX(id) m, MIN(id) k FROM price_lists WHERE valid_until IS NULL OR valid_until >= ?", todayIso()), todayIso()]);
  const have = cache.get(slugNow());
  if (have?.state === state) return have;
  const items = all(`SELECT i.id, i.article_no, i.text, i.unit, i.price, l.supplier_id, s.name supplier_name, l.name list_name, COALESCE(l.valid_from, substr(l.created_at, 1, 10)) date
    FROM price_list_items i JOIN price_lists l ON l.id = i.list_id JOIN suppliers s ON s.id = l.supplier_id WHERE i.unit IS NOT NULL AND (l.valid_until IS NULL OR l.valid_until >= ?)`, todayIso());
  const byWord = new Map();
  items.forEach((x, n) => { for (const w of words(x.text)) { const l = byWord.get(w); if (l) l.push(n); else byWord.set(w, [n]); } });
  const next = { state, items, byWord };
  cache.set(slugNow(), next);
  return next;
}
/** Beste Treffer je Position: gleiche Einheit, gleiche Maße, ähnlicher Text – oder die Artikelnummer steht im LV-Text. */
export function matchPriceLists(p, limit = 1) {
  const ix = index();
  if (!ix.items.length || !p.unit) return [];
  const ws = words(p.short_text).map((w) => [w, ix.byWord.get(w)]).filter(([, l]) => l).sort((a, b) => a[1].length - b[1].length);
  const cand = new Map();
  // seltene Wörter zuerst: „Granit“ sagt mehr als „liefern“
  for (const [, l] of ws.slice(0, 6)) { if (l.length > 20000) continue; for (const n of l) cand.set(n, (cand.get(n) || 0) + 1); }
  const full = ` ${p.short_text} ${p.long_text || ''} `;
  return [...cand].sort((a, b) => b[1] - a[1]).slice(0, 400).map(([n]) => ix.items[n]).filter((x) => x.unit === p.unit).map((x) => {
    const byNo = x.article_no?.length >= 5 && full.includes(` ${x.article_no} `);
    return { ...x, score: byNo ? 1 : sameSizes(x.text, p.short_text) ? textSimilarity(x.text, p.short_text) : 0 };
  }).filter((x) => x.score >= 0.6).sort((a, b) => b.score - a.score || a.price - b.price).slice(0, limit);
}
