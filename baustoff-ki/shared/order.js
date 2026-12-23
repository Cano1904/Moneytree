// Auftragsabwicklung: Bestellungen je Lieferant, Lieferungen, Mängel, Verlustgründe
export const ORDER_STATUS = {
  vorbereitet: { label: 'Noch nicht bestellt', color: 'gray' },
  bestellt: { label: 'Bestellt', color: 'yellow' },
  unterwegs: { label: 'Unterwegs', color: 'blue' },
  teilweise: { label: 'Teilweise geliefert', color: 'yellow' },
  geliefert: { label: 'Geliefert', color: 'green' },
};
/** Ware aus dem eigenen Lager wird nicht bestellt, sondern eingeplant. */
export const orderLabel = (o) => (!o.supplier_id && o.status === 'bestellt' ? 'Eingeplant' : ORDER_STATUS[o.status].label);
export const DELIVERY_ISSUES = [
  { id: 'spaeter', label: 'Kommt noch' },
  { id: 'fehlt', label: 'Fehlt' },
  { id: 'beschaedigt', label: 'Beschädigt' },
  { id: 'falsch', label: 'Falsche Ware' },
];
export const issueLabel = (id) => DELIVERY_ISSUES.find((i) => i.id === id)?.label || '';
export const SOLUTIONS = { nachlieferung: 'Wird nachgeliefert', gutschrift: 'Gutschrift, kommt nicht mehr' };

const EPS = 1e-6;
/** Menge, die noch auf der Baustelle ankommen muss. */
export const openQty = (i) => { const x = Math.round((i.qty - (i.delivered || 0) - (i.credited || 0)) * 1e4) / 1e4; return x > EPS ? x : 0; };
/** Status einer Bestellung nach einer Lieferung oder Gutschrift. */
export const statusAfter = (items) => (items.every((i) => !openQty(i)) ? 'geliefert' : 'teilweise');

/** Stand eines Auftrags in einem Satz, dazu der nächste Schritt. */
export function orderProgress(orders, openIssues = 0) {
  const n = (s) => orders.filter((o) => o.status === s).length;
  const done = n('geliefert');
  const x = { total: orders.length, done, issues: openIssues };
  if (!orders.length) return { ...x, label: 'Material noch nicht bestellt', color: 'yellow', step: 'bestellen' };
  if (n('vorbereitet')) return { ...x, label: n('vorbereitet') === orders.length ? 'Material noch nicht bestellt' : `${n('vorbereitet')} von ${orders.length} Bestellungen offen`, color: 'yellow', step: 'bestellen' };
  if (openIssues) return { ...x, label: openIssues === 1 ? '1 Mangel klären' : `${openIssues} Mängel klären`, color: 'red', step: 'mangel' };
  if (done === orders.length) return { ...x, label: 'Alles geliefert', color: 'green', step: null };
  if (n('unterwegs')) return { ...x, label: 'Lieferung unterwegs', color: 'blue', step: 'liefern' };
  return { ...x, label: done || n('teilweise') ? `${done} von ${orders.length} geliefert` : 'Bestellt', color: 'blue', step: 'liefern' };
}

export const LOST_REASONS = [
  { id: 'preis', label: 'Zu teuer' },
  { id: 'anderer', label: 'Anderer Händler' },
  { id: 'termin', label: 'Liefertermin passte nicht' },
  { id: 'entfallen', label: 'Bauvorhaben entfällt' },
  { id: 'keine_antwort', label: 'Keine Rückmeldung' },
  { id: 'sonstiges', label: 'Sonstiges' },
];
export const lostLabel = (id) => LOST_REASONS.find((r) => r.id === id)?.label || 'Grund nicht eingetragen';
