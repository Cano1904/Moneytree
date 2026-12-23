// Vollständige Adressen zum Weitergeben. Bei mehreren Betrieben steckt der Betrieb im Link (/b/kürzel/…).
let base = '';
export const setLinkBase = (b) => { base = b || ''; };
export const absUrl = (path) => `${location.origin}${path.startsWith('/b/') ? '' : base}${path}`;
export const mailto = (to, subject, body) => `mailto:${encodeURIComponent(to || '')}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
