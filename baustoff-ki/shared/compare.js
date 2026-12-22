// Angebotsvergleich: rechnet Händlerangebote fair gegeneinander. Fehlende Preise werden nie geschätzt oder als 0 gezählt.
import { countsInTotal, isPriceable } from './pricing.js';
import { round, slug, sameSizes, textSimilarity } from './format.js';

const has = (v) => v !== null && v !== undefined && Number.isFinite(Number(v));

/**
 * positions: [{ id, qty, pos_type, … }] · bids: [{ id, name, freight, extra_net, items: { [positionId]: { price, qty, note } } }] (nur abgegebene)
 * Liefert je Position die Preise + günstigsten, je Händler Summen, dazu die Vergleichssumme und den günstigsten Mix.
 */
export function compareBids(positions, bids) {
  const rows = positions.filter(isPriceable).map((p) => {
    const counts = countsInTotal(p) && has(p.qty);
    const cells = Object.fromEntries(bids.map((b) => {
      const i = b.items?.[p.id];
      const price = has(i?.price) ? Number(i.price) : null;
      return [b.id, { price, total: price !== null && has(p.qty) ? round(price * p.qty) : null, note: i?.note || null, qty: has(i?.qty) ? Number(i.qty) : null }];
    }));
    const prices = Object.values(cells).map((c) => c.price).filter((x) => x !== null);
    const min = prices.length ? Math.min(...prices) : null;
    const max = prices.length ? Math.max(...prices) : null;
    return { position: p, counts, cells, min, max, spread: min > 0 && prices.length > 1 ? round(((max - min) / min) * 100, 0) : null };
  });
  const counted = rows.filter((r) => r.counts);
  const common = counted.filter((r) => bids.length > 0 && bids.every((b) => r.cells[b.id].price !== null));
  const sum = (list, id) => round(list.reduce((a, r) => a + (r.cells[id].total ?? 0), 0));
  const totals = bids.map((b) => {
    const goods = sum(counted, b.id);
    const freight = Number(b.freight) || 0, extra = Number(b.extra_net) || 0;
    const missing = rows.filter((r) => r.cells[b.id].price === null).length;
    const missingCounted = counted.filter((r) => r.cells[b.id].price === null).length;
    return { id: b.id, name: b.name, goods, freight, extra, sum: round(goods + freight + extra), missing, complete: missingCounted === 0, common: sum(common, b.id), cheapest: rows.filter((r) => r.min !== null && r.cells[b.id].price === r.min).length };
  });
  const complete = totals.filter((t) => t.complete);
  const best = complete.length ? complete.reduce((a, t) => (t.sum < a.sum ? t : a)) : null;
  // Günstigster Mix: jede Position beim günstigsten Händler. Bei Gleichstand der insgesamt günstigere, damit weniger Lieferungen anfallen.
  const order = [...totals].sort((a, b) => a.sum - b.sum).map((t) => t.id);
  let mix = null;
  if (bids.length > 1 && counted.length && counted.every((r) => r.min !== null)) {
    const pick = Object.fromEntries(counted.map((r) => [r.position.id, order.find((id) => r.cells[id].price === r.min)]));
    const used = [...new Set(Object.values(pick))];
    const goods = round(counted.reduce((a, r) => a + r.cells[pick[r.position.id]].total, 0));
    const freight = round(totals.filter((t) => used.includes(t.id)).reduce((a, t) => a + t.freight + t.extra, 0));
    const total = round(goods + freight);
    mix = { pick, dealers: used, goods, freight, sum: total, saving: best ? round(best.sum - total) : null };
  }
  return { rows, totals, best: best?.id ?? null, mix, commonCount: common.length, countedCount: counted.length, noQty: rows.filter((r) => countsInTotal(r.position) && !has(r.position.qty)).length };
}

/** Richtwerte aus eigenen früheren Angeboten: gleiche Einheit, gleiche Maße, ähnlicher Text. history: [{ text, unit, price, date, dealer }] */
export function knownPrices(positions, history) {
  const out = {};
  for (const p of positions) {
    if (!isPriceable(p) || !p.unit) continue;
    const hits = history.filter((h) => h.unit === p.unit && (slug(h.text) === slug(p.short_text) || (sameSizes(h.text, p.short_text) && textSimilarity(h.text || '', p.short_text || '') >= 0.75)));
    if (!hits.length) continue;
    const prices = hits.map((h) => h.price);
    out[p.id] = { min: Math.min(...prices), max: Math.max(...prices), count: hits.length, date: hits.map((h) => h.date).sort().at(-1) };
  }
  return out;
}

/** Status eines Händlers aus Kundensicht */
export const BID_STATUS = {
  offen: { label: 'noch nicht geöffnet', color: 'gray' }, zugestellt: { label: 'zugestellt', color: 'blue' }, angesehen: { label: 'in Bearbeitung', color: 'yellow' },
  abgegeben: { label: 'Angebot da', color: 'green' }, abgesagt: { label: 'abgesagt', color: 'red' },
};
export const REQUEST_STATUS = { entwurf: { label: 'Entwurf', color: 'gray' }, angefragt: { label: 'Bei Händlern', color: 'blue' }, vergeben: { label: 'Vergeben', color: 'green' }, beendet: { label: 'Beendet', color: 'gray' } };
