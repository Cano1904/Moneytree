// Anmeldung: Benutzerkonten mit Passwort (scrypt), Sitzungs-Cookie, Rollen (Admin, Innendienst, Außendienst)
import crypto from 'node:crypto';
import { Router } from 'express';
import { get, insert, run, audit, getSettings } from './db.js';
import { HttpError, bad } from './util.js';

export const ROLES = { admin: 'Admin', innendienst: 'Innendienst', aussendienst: 'Außendienst' };
const COOKIE = 'bk_session';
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
export const publicUser = (u) => u && { id: u.id, name: u.name, email: u.email, role: u.role, role_label: u.role === 'kunde' ? 'Kunde' : ROLES[u.role] || u.role, phone: u.phone, company: u.company || undefined };

function cookies(req) {
  return Object.fromEntries((req.get('cookie') || '').split(';').map((c) => c.trim().split('=')).filter((p) => p[0]).map(([k, ...v]) => [k, decodeURIComponent(v.join('='))]));
}
function setCookie(req, res, value, maxAge) {
  const secure = req.secure ? '; Secure' : '';
  res.setHeader('Set-Cookie', `${COOKIE}=${value}; HttpOnly; Path=/; SameSite=Lax; Max-Age=${maxAge}${secure}`);
}

function startSession(req, res, user) {
  const token = crypto.randomBytes(32).toString('base64url');
  const expires = new Date(Date.now() + SESSION_DAYS * 864e5).toISOString();
  run('INSERT INTO sessions (token_hash, user_id, expires_at, user_agent) VALUES (?,?,?,?)', sha(token), user.id, expires, (req.get('user-agent') || '').slice(0, 200));
  run('UPDATE users SET last_login = CURRENT_TIMESTAMP WHERE id = ?', user.id);
  setCookie(req, res, token, SESSION_DAYS * 86400);
}

/** Middleware: hängt den angemeldeten Benutzer an req.user. */
export function loadUser(req, _res, next) {
  const token = cookies(req)[COOKIE];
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
const hasAccounts = () => Boolean(get("SELECT id FROM users WHERE password_hash IS NOT NULL AND role != 'kunde' LIMIT 1"));

export const authRouter = Router();

authRouter.get('/auth/status', (req, res) => {
  res.json({ user: publicUser(req.user) || null, firstUser: !hasAccounts(), company: getSettings().company_name, portal: Boolean(getSettings().portal_enabled) });
});

authRouter.post('/auth/register', (req, res) => {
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
    if (!want || String(code || '').trim().toUpperCase() !== want) { fail(key); throw bad('Firmen-Zugangscode ist falsch – bitte beim Administrator erfragen'); }
    fails.delete(key);
  }
  if (get('SELECT id FROM users WHERE lower(email) = ?', mail)) throw bad('Für diese E-Mail gibt es bereits ein Konto');
  const r = first ? 'admin' : role === 'aussendienst' ? 'aussendienst' : 'innendienst';
  const id = insert('users', { name: String(name).trim(), email: mail, role: r, password_hash: hashPassword(password), active: 1 });
  const user = get('SELECT * FROM users WHERE id = ?', id);
  audit({ userId: id, entity: 'user', entityId: id, action: 'registriert', details: { role: r } });
  startSession(req, res, user);
  res.json({ user: publicUser(user) });
});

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
  const user = get('SELECT * FROM users WHERE lower(email) = ?', mail);
  if (!user || !user.password_hash || !verifyPassword(String(req.body?.password || ''), user.password_hash)) { fail(mail); throw new HttpError(401, 'E-Mail oder Passwort falsch'); }
  if (!user.active) throw new HttpError(403, 'Konto ist deaktiviert – bitte Administrator ansprechen');
  fails.delete(mail);
  startSession(req, res, user);
  res.json({ user: publicUser(user) });
});

authRouter.post('/auth/logout', (req, res) => {
  const token = cookies(req)[COOKIE];
  if (token) run('DELETE FROM sessions WHERE token_hash = ?', sha(token));
  setCookie(req, res, '', 0);
  res.json({ ok: true });
});

authRouter.post('/auth/password', requireAuth, (req, res) => {
  if (!verifyPassword(String(req.body?.current || ''), req.user.password_hash)) throw bad('Aktuelles Passwort ist falsch');
  checkPassword(req.body?.password);
  run('UPDATE users SET password_hash = ? WHERE id = ?', hashPassword(req.body.password), req.user.id);
  run('DELETE FROM sessions WHERE user_id = ? AND token_hash != ?', req.user.id, sha(cookies(req)[COOKIE])); // andere Geräte abmelden
  res.json({ ok: true });
});
