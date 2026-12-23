// Läuft die Server-Logik im Browser (Testversion)? Dort gibt es keine Mails, keine Mitteilungen aufs Handy und nur einen Betrieb.
export const TEST = import.meta.env?.VITE_TESTVERSION === '1';
