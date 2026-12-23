// Anmeldung: Benutzerkonten mit Passwort (scrypt), Sitzungs-Cookie, Rollen (Admin, Innendienst, Außendienst)
import crypto from 'node:crypto';
import { Router } from 'express';
import { get, inBetrieb, insert, run, audit, getSettings, slugNow } from './db.js';
import { findBetrieb, linkBase, pickBetrieb } from './betriebe.js';
import { admins, notify } from './services/notify.js';
import { mailConfig, mailReady, sendMail } from './services/mailer.js';
import { HttpError, bad } from './util.js';

export const ROLES = { admin: 'Admin', innendienst: 'Innendienst', aussendienst: 'Außendienst' };
// Je Betrieb ein eigenes Cookie: Eine Anmeldung gilt immer nur für einen Betrieb
const sessionCookie = () => `bk_session${slugNow() ? `_${slugNow()}` : ''}`;
const SESSION_DAYS = 30;
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');

export function hashPassword(pw) {
  const salt = crypto.randomBytes(16);
  return `scrypt$${salt.toString('hex')}$${crypto.scryptSync(pw, salt, 64).toString('hex')}`;
}
export function verifyPassword(pw, stored) {
  const [alg, salt, hash] = String(stored || '').split('$');
  if (alg !== 'scrypt' || !salt || !hash) return false;
  const h = crypto.scryptSync(pw, Buffer.from(salt, 'hex'), 64);
  return crypto.timingSafeEqual(h, Buffer.from(hash, 'hex'));
}
export const checkPassword = (pw) => { if (String(pw || '').length < 8) throw bad('Passwort muss mindestens 8 Zeichen haben'); };
export const publicUser = (u) => u && { id: u.id, name: u.name, email: u.email, role: u.role, role_label: u.role === 'kunde' ? 'Kunde' : ROLES[u.role] || u.role, phone: u.phone, see_ek: u.role === 'kunde' ? undefined : u.role === 'admin' || u.see_ek !== 0, own_only: u.role === 'kunde' ? undefined : u.role !== 'admin' && Boolean(u.own_only), company: u.company || undefined };

export function cookies(req) {
  return Object.fromEntries((req.get('cookie') || '').split(';').map((c) => c.trim().split('=')).filter((p) => p[0]).map(([k, ...v]) => { const raw = v.join('='); try { return [k, decodeURIComponent(raw)]; } catch { return [k, raw]; } }));
}
export function addCookie(req, res, name, value, maxAge) {
  const line = `${name}=${value}; HttpOnly; Path=/; SameSite=Lax; Max-Age=${maxAge}${req.secure ? '; Secure' : ''}`;
  const before = res.getHeader?.('Set-Cookie');
  res.setHeader('Set-Cookie', before ? [].concat(before, line) : line);
}
const setCookie = (req, res, value, maxAge) => addCookie(req, res, sessionCookie(), value, maxAge);

function startSession(req, res, user) {
  const token = crypto.randomBytes(32).toString('base64url');
  const expires = new Date(Date.now() + SESSION_DAYS * 864e5).toISOString();
  run('INSERT INTO sessions (token_hash, user_id, expires_at, user_agent) VALUES (?,?,?,?)', sha(token), user.id, expires, (req.get('user-agent') || '').slice(0, 200));
  run('UPDATE users SET last_login = CURRENT_TIMESTAMP WHERE id = ?', user.id);
  setCookie(req, res, token, SESSION_DAYS * 86400);
}

/** Middleware: hängt den angemeldeten Benutzer an req.user. */
export function loadUser(req, _res, next) {
  const token = cookies(req)[sessionCookie()];
  if (token) {
    const u = get(`SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ? AND s.expires_at > ? AND u.active = 1`, sha(token), new Date().toISOString());
    if (u) req.user = u;
  }
  next();
}
export function requireAuth(req, _res, next) {
  if (!req.user) return next(new HttpError(401, 'Bitte anmelden'));
  next();
}
/** Arbeitsbereich des Händlers: Kundenkonten haben hier nie Zugriff. */
export function requireStaff(req, _res, next) {
  if (!ROLES[req.user?.role]) return next(new HttpError(403, 'Kein Zugriff'));
  next();
}
export function requireAdmin(req, _res, next) {
  if (req.user?.role !== 'admin') return next(new HttpError(403, 'Nur für Administratoren'));
  next();
}

// Einfacher Schutz gegen Passwort-Raten: nach 5 Fehlversuchen 5 Minuten Sperre je E-Mail
const fails = new Map();
const locked = (key) => { const f = fails.get(key); if (f && Date.now() >= f.until) fails.delete(key); return Boolean(fails.get(key)?.count >= 5); };
const fail = (email) => { const f = fails.get(email) || { count: 0 }; f.count++; f.until = Date.now() + 5 * 60e3; fails.set(email, f); };

// Zähler je Stunde (neue Kundenkonten je Internetanschluss)
const hits = new Map();
const tooMany = (key, max) => { const h = hits.get(key); if (h && Date.now() >= h.until) hits.delete(key); return (hits.get(key)?.n || 0) >= max; };
const count = (key) => { const h = hits.get(key) || { n: 0, until: Date.now() + 3600e3 }; h.n++; hits.set(key, h); };

/** Bremse für öffentliche Formulare: höchstens max Aufrufe je Stunde und Schlüssel. */
export const limitPerHour = (key, max) => { if (tooMany(key, max)) throw new HttpError(429, 'Zu viele Anfragen – bitte später erneut versuchen'); count(key); };

// Nur Mitarbeiter zählen: Ein Kundenkonto darf nie dazu führen, dass jemand Administrator wird (oder nicht mehr werden kann)
// Weitere Betriebe richtet der Hauptbetrieb ein – dort gibt es keine offene Erst-Registrierung
const hasAccounts = () => Boolean(slugNow()) || Boolean(get("SELECT id FROM users WHERE password_hash IS NOT NULL AND role != 'kunde' LIMIT 1"));

export const authRouter = Router();

authRouter.get('/auth/status', (req, res) => {
  res.json({ user: publicUser(req.user) || null, firstUser: !hasAccounts(), company: getSettings().company_name, portal: Boolean(getSettings().portal_enabled), base: linkBase(), reset: mailReady() ? 'mail' : 'admin' });
});

function register(req, res) {
  const { name, email, password, role, code } = req.body || {};
  const mail = String(email || '').trim().toLowerCase();
  if (!String(name || '').trim()) throw bad('Bitte Namen angeben');
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(mail)) throw bad('Bitte gültige E-Mail angeben');
  checkPassword(password);
  const first = !hasAccounts();
  if (!first) {
    const key = `code:${req.ip}`;
    if (locked(key)) throw new HttpError(429, 'Zu viele Fehlversuche – bitte in 5 Minuten erneut versuchen');
    const want = String(getSettings().registration_code || '').toUpperCase();
    const given = String(code || '').trim().toUpperCase();
    if (given && given !== want) {
      const slug = findBetrieb(() => String(getSettings().registration_code || '').toUpperCase() === given);
      if (slug !== null && slug !== slugNow()) { pickBetrieb(req, res, slug); return inBetrieb(slug, () => register(req, res)); }
    }
    if (!want || given !== want) { fail(key); throw bad('Firmen-Zugangscode ist falsch – bitte beim Administrator erfragen'); }
    fails.delete(key);
  }
  if (get('SELECT id FROM users WHERE lower(email) = ?', mail)) throw bad('Für diese E-Mail gibt es bereits ein Konto');
  const r = first ? 'admin' : role === 'aussendienst' ? 'aussendienst' : 'innendienst';
  const id = insert('users', { name: String(name).trim(), email: mail, role: r, password_hash: hashPassword(password), active: 1 });
  const user = get('SELECT * FROM users WHERE id = ?', id);
  audit({ userId: id, entity: 'user', entityId: id, action: 'registriert', details: { role: r } });
  startSession(req, res, user);
  res.json({ user: publicUser(user) });
}
authRouter.post('/auth/register', register);

/** Einladung des Händlers: zeigt, für welche Firma das Kundenkonto angelegt wird. */
authRouter.get('/auth/invite/:code', (req, res) => {
  const c = get('SELECT name, contact, email, phone FROM customers WHERE portal_invite = ? AND portal_user_id IS NULL', req.params.code);
  if (!c) throw new HttpError(404, 'Diese Einladung ist nicht mehr gültig. Sie können sich trotzdem kostenlos registrieren.');
  res.json(c);
});

/** Kundenkonto: ohne Firmen-Zugangscode, dafür ohne jeden Zugriff auf den Arbeitsbereich des Händlers. */
authRouter.post('/auth/register-customer', (req, res) => {
  const { name, company, email, phone, password, invite } = req.body || {};
  if (!getSettings().portal_enabled || !hasAccounts()) throw new HttpError(403, 'Die Registrierung für Kunden ist derzeit nicht möglich');
  const mail = String(email || '').trim().toLowerCase();
  if (!String(name || '').trim()) throw bad('Bitte Namen angeben');
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(mail)) throw bad('Bitte gültige E-Mail angeben');
  checkPassword(password);
  const key = `kunde:${req.ip}`;
  if (tooMany(key, 10)) throw new HttpError(429, 'Zu viele neue Konten – bitte später erneut versuchen');
  if (get('SELECT id FROM users WHERE lower(email) = ?', mail)) throw bad('Für diese E-Mail gibt es bereits ein Konto');
  const cut = (v, n = 150) => (String(v || '').trim().slice(0, n) || null);
  const id = insert('users', { name: cut(name), company: cut(company), email: mail, phone: cut(phone, 40), role: 'kunde', password_hash: hashPassword(password), active: 1 });
  if (invite) run('UPDATE customers SET portal_user_id = ?, portal_invite = NULL WHERE portal_invite = ? AND portal_user_id IS NULL', id, String(invite));
  count(key);
  audit({ userId: id, entity: 'user', entityId: id, action: 'Kundenkonto registriert' });
  const user = get('SELECT * FROM users WHERE id = ?', id);
  startSession(req, res, user);
  res.json({ user: publicUser(user) });
});

authRouter.post('/auth/login', (req, res) => {
  const mail = String(req.body?.email || '').trim().toLowerCase();
  if (locked(mail)) throw new HttpError(429, 'Zu viele Fehlversuche – bitte in 5 Minuten erneut versuchen');
  const check = () => { const u = get('SELECT * FROM users WHERE lower(email) = ?', mail); return Boolean(u?.password_hash && verifyPassword(String(req.body?.password || ''), u.password_hash)); };
  // Das Konto kann zu einem anderen Betrieb gehören: Man meldet sich überall mit E-Mail und Passwort an
  const slug = findBetrieb(check);
  if (slug === null) { fail(mail); throw new HttpError(401, 'E-Mail oder Passwort falsch'); }
  if (slug !== slugNow()) pickBetrieb(req, res, slug);
  inBetrieb(slug, () => {
    const user = get('SELECT * FROM users WHERE lower(email) = ?', mail);
    if (!user.active) throw new HttpError(403, 'Konto ist deaktiviert – bitte Administrator ansprechen');
    fails.delete(mail);
    startSession(req, res, user);
    res.json({ user: publicUser(user) });
  });
});

// ---------- Passwort vergessen ----------
/** Einmal-Link zum Setzen eines neuen Passworts (nur der Pfad, ohne Adresse der App). */
export function resetLink(userId, hours) {
  const token = crypto.randomBytes(32).toString('base64url');
  run('DELETE FROM password_resets WHERE user_id = ?', userId);
  insert('password_resets', { token_hash: sha(token), user_id: userId, expires_at: new Date(Date.now() + hours * 3600e3).toISOString() });
  return `/passwort/${token}`;
}
const resetUser = (token) => get('SELECT u.*, r.token_hash FROM password_resets r JOIN users u ON u.id = r.user_id WHERE r.token_hash = ? AND r.expires_at > ? AND u.active = 1', sha(String(token || '')), new Date().toISOString());

authRouter.post('/auth/forgot', (req, res) => {
  limitPerHour(`vergessen:${req.ip}`, 10);
  const mail = String(req.body?.email || '').trim().toLowerCase();
  const slug = mail && findBetrieb(() => get('SELECT id FROM users WHERE lower(email) = ? AND active = 1', mail));
  const byMail = mailReady();
  if (mail && slug !== null) inBetrieb(slug, () => {
    const u = get('SELECT * FROM users WHERE lower(email) = ?', mail);
    if (byMail) {
      const link = `${mailConfig().origin}${linkBase()}${resetLink(u.id, 2)}`;
      sendMail({ to: u.email, subject: 'Emca: neues Passwort setzen', text: `Guten Tag ${u.name},\n\nüber diesen Link setzen Sie ein neues Passwort. Er gilt zwei Stunden:\n${link}\n\nSie haben das nicht angefordert? Dann können Sie diese Mail ignorieren.\n\n${getSettings().company_name}` }).catch((e) => console.error(e.message));
    } else notify(admins().filter((id) => id !== u.id), { kind: 'passwort', title: `${u.name} hat das Passwort vergessen`, text: 'In den Einstellungen einen Link für ein neues Passwort erstellen und weitergeben.', url: '/einstellungen', key: `passwort:${u.id}:${new Date().toISOString().slice(0, 13)}` });
  });
  // Immer dieselbe Antwort: verrät nicht, ob es das Konto gibt
  res.json({ ok: true, by: byMail ? 'mail' : 'admin' });
});
const expired = () => new HttpError(404, 'Dieser Link ist abgelaufen oder wurde schon benutzt. Bitte einen neuen anfordern.');
/** Der Link kann zu einem anderen Betrieb gehören als dem zuletzt geöffneten. */
function withReset(token, fn) {
  const slug = findBetrieb(() => resetUser(token));
  if (slug === null) throw expired();
  return inBetrieb(slug, () => fn(resetUser(token), slug));
}
authRouter.get('/auth/reset/:token', (req, res) => withReset(req.params.token, (u) => res.json({ name: u.name, email: u.email, first: !u.password_hash, company: getSettings().company_name })));
authRouter.post('/auth/reset', (req, res) => {
  limitPerHour(`reset:${req.ip}`, 30);
  withReset(req.body?.token, (u, slug) => {
    checkPassword(req.body.password);
    if ((cookies(req).bk_betrieb || '') !== slug) pickBetrieb(req, res, slug);
    run('UPDATE users SET password_hash = ? WHERE id = ?', hashPassword(req.body.password), u.id);
    run('DELETE FROM password_resets WHERE user_id = ?', u.id);
    run('DELETE FROM sessions WHERE user_id = ?', u.id);
    fails.delete(String(u.email || '').toLowerCase());
    audit({ userId: u.id, entity: 'user', entityId: u.id, action: 'Passwort über Link neu gesetzt' });
    startSession(req, res, u);
    res.json({ user: publicUser(u) });
  });
});

authRouter.post('/auth/logout', (req, res) => {
  const token = cookies(req)[sessionCookie()];
  if (token) run('DELETE FROM sessions WHERE token_hash = ?', sha(token));
  setCookie(req, res, '', 0);
  res.json({ ok: true });
});

authRouter.post('/auth/password', requireAuth, (req, res) => {
  if (!verifyPassword(String(req.body?.current || ''), req.user.password_hash)) throw bad('Aktuelles Passwort ist falsch');
  checkPassword(req.body?.password);
  run('UPDATE users SET password_hash = ? WHERE id = ?', hashPassword(req.body.password), req.user.id);
  run('DELETE FROM sessions WHERE user_id = ? AND token_hash != ?', req.user.id, sha(cookies(req)[sessionCookie()])); // andere Geräte abmelden
  res.json({ ok: true });
});
