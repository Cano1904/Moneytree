// Mehrere Betriebe in einer Installation: Jeder Betrieb hat eine eigene Datenbank und Dateiablage.
// Welcher Betrieb gemeint ist, steht in einem Cookie. Gesetzt wird es beim Anmelden oder über den Link /b/<kürzel>.
import { Router } from 'express';
import { all, get, inBetrieb, inMain, insert, run, audit, setSettings, slugNow } from './db.js';
import { HttpError, bad, must, uid } from './util.js';
import { addCookie, cookies, requireAdmin, resetLink } from './auth.js';

const COOKIE = 'bk_betrieb';
export const linkBase = () => (slugNow() ? `/b/${slugNow()}` : '');
export const activeSlugs = () => inMain(() => all('SELECT slug FROM betriebe WHERE active = 1').map((b) => b.slug));
const isActive = (slug) => slug === '' || Boolean(inMain(() => get('SELECT slug FROM betriebe WHERE slug = ? AND active = 1', slug)));
export const pickBetrieb = (req, res, slug) => addCookie(req, res, COOKIE, slug, slug ? 365 * 86400 : 0);

/** Sucht in allen Betrieben (den aktuellen zuerst) und liefert das Kürzel des ersten Treffers oder null. */
export function findBetrieb(hit) {
  const now = slugNow();
  for (const s of [now, ...['', ...activeSlugs()].filter((x) => x !== now)]) if (inBetrieb(s, hit)) return s;
  return null;
}

/** Alle weiteren Schritte einer Anfrage laufen mit der Datenbank des richtigen Betriebs. */
export function chooseBetrieb(req, _res, next) {
  let slug = cookies(req)[COOKIE] || '';
  if (!isActive(slug)) slug = '';
  // Preisanfragen und Einladungen kommen über geheime Links – die gehören immer zu genau einem Betrieb
  const token = req.path.match(/^\/api\/public\/bid\/([\w-]{20,60})/i)?.[1];
  if (token) slug = inBetrieb(slug, () => findBetrieb(() => get('SELECT id FROM portal_bids WHERE token = ?', token))) ?? slug;
  inBetrieb(slug, () => next());
}

/** Adresse eines Betriebs: merkt sich den Betrieb und leitet auf die gewünschte Seite weiter. */
export function openBetrieb(req, res) {
  const slug = String(req.params.slug).toLowerCase();
  if (!isActive(slug)) return res.redirect('/');
  pickBetrieb(req, res, slug);
  const rest = [].concat(req.params.rest || []).map(encodeURIComponent).join('/');
  const query = req.url.includes('?') ? req.url.slice(req.url.indexOf('?')) : '';
  return res.redirect(`/${rest}${query}`);
}

// ---------- Verwaltung (nur Administratoren des Hauptbetriebs) ----------
const r = Router();
const requireMain = (req, _res, next) => (slugNow() ? next(new HttpError(403, 'Nur im Hauptbetrieb möglich')) : next());
const slugOf = (name) => name.toLowerCase().replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 30).replace(/-+$/, '');

r.get('/betriebe', requireAdmin, requireMain, (req, res) => res.json(all('SELECT * FROM betriebe ORDER BY name').map((b) => ({
  ...b, link: `/b/${b.slug}`, ...inBetrieb(b.slug, () => ({ users: get("SELECT COUNT(*) n FROM users WHERE role != 'kunde' AND active = 1").n, last: get('SELECT MAX(last_login) t FROM users').t })),
}))));
r.post('/betriebe', requireAdmin, requireMain, (req, res) => {
  const name = String(req.body?.name || '').trim().slice(0, 120);
  const admin = String(req.body?.admin_name || '').trim().slice(0, 150);
  const mail = String(req.body?.email || '').trim().toLowerCase();
  if (!name || !admin) throw bad('Bitte Firma und Ansprechpartner angeben');
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(mail)) throw bad('Bitte gültige E-Mail angeben');
  const base = slugOf(name);
  if (base.length < 2) throw bad('Der Firmenname braucht mindestens zwei Buchstaben');
  let slug = base;
  for (let i = 2; get('SELECT slug FROM betriebe WHERE slug = ?', slug); i++) slug = `${base}-${i}`;
  insert('betriebe', { slug, name });
  audit({ userId: uid(req), entity: 'betrieb', action: 'Betrieb angelegt', details: { slug, name } });
  const link = inBetrieb(slug, () => {
    setSettings({ company_name: name, company_email: mail });
    const id = insert('users', { name: admin, email: mail, role: 'admin', active: 1 });
    return resetLink(id, 14 * 24);
  });
  res.json({ slug, name, link: `/b/${slug}${link}` });
});
r.patch('/betriebe/:slug', requireAdmin, requireMain, (req, res) => {
  const b = must(get('SELECT * FROM betriebe WHERE slug = ?', req.params.slug), 'Betrieb');
  if (req.body?.active !== undefined) run('UPDATE betriebe SET active = ? WHERE slug = ?', req.body.active ? 1 : 0, b.slug);
  audit({ userId: uid(req), entity: 'betrieb', action: req.body.active ? 'Betrieb freigegeben' : 'Betrieb gesperrt', details: { slug: b.slug } });
  res.json({ ok: true });
});
/** Neuer Einrichtungslink, falls der erste abgelaufen ist oder verloren ging. */
r.post('/betriebe/:slug/link', requireAdmin, requireMain, (req, res) => {
  const b = must(get('SELECT * FROM betriebe WHERE slug = ?', req.params.slug), 'Betrieb');
  const link = inBetrieb(b.slug, () => {
    const u = must(get("SELECT id, last_login FROM users WHERE role = 'admin' ORDER BY id LIMIT 1"), 'Administrator');
    if (u.last_login) throw bad('Der Betrieb ist schon eingerichtet. Neue Passwörter vergibt dort der eigene Administrator.');
    return resetLink(u.id, 14 * 24);
  });
  audit({ userId: uid(req), entity: 'betrieb', action: 'Einrichtungslink erstellt', details: { slug: b.slug } });
  res.json({ link: `/b/${b.slug}${link}` });
});
export default r;
