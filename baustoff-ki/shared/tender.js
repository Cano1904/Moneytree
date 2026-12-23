// Auftragsbörse: Arten von Ausschreibungen
export const TENDER_KIND = {
  auftrag: { label: 'Bauauftrag', hint: 'Material und Arbeit' },
  leistung: { label: 'Dienstleistung', hint: 'nur Arbeit, z. B. Pflege, Baggern, Transport' },
  material: { label: 'Materiallieferung', hint: 'nur Baustoffe' },
};
/** Telefonnummer oder E-Mail im öffentlichen Text? */
export const hasContact = (t) => /[^\s@]+@[^\s@]+\.\w{2,}|(?:\+|00|\b0)\d[\d\s/()-]{6,}\d/.test(String(t || ''));
