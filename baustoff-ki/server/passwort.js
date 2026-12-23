// Notfall-Helfer auf dem Server: node server/passwort.js name@firma.de → Link für ein neues Passwort
import './index.js';
import { get, inBetrieb } from './db.js';
import { findBetrieb, linkBase } from './betriebe.js';
import { resetLink } from './auth.js';

const mail = String(process.argv[2] || '').trim().toLowerCase();
const slug = mail ? findBetrieb(() => get('SELECT id FROM users WHERE lower(email) = ? AND active = 1', mail)) : null;
if (slug === null) { console.error('Aufruf: npm run passwort -- name@firma.de (Konto nicht gefunden)'); process.exit(1); }
console.log(inBetrieb(slug, () => `Diesen Pfad an die Adresse von Emca anhängen (gilt 2 Stunden):\n${linkBase()}${resetLink(get('SELECT id FROM users WHERE lower(email) = ?', mail).id, 2)}`));
process.exit(0);
