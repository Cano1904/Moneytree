// Kundenportal aus Sicht des Händlers: Rückfragen am Projekt, Einladungen, Kundenkonten
import crypto from 'node:crypto';
import { Router } from 'express';
import { all, get, run, audit } from '../db.js';
import { bad, must, uid } from '../util.js';
import { requireAdmin, checkPassword, hashPassword } from '../auth.js';
import { addMessage, messagesOf } from '../services/portal.js';

const r = Router();
const bidOf = (id) => must(get('SELECT b.*, r.status request_status, r.awarded_bid_id, r.deadline, r.desired_date FROM portal_bids b JOIN portal_requests r ON r.id = b.request_id WHERE b.project_id = ?', id), 'Portal-Anfrage');
// Bewusst ohne Auskunft über andere Händler: weder Anzahl noch Namen oder Preise
const view = (b) => {
  const messages = messagesOf(b.id);
  return { deadline: b.deadline, desired_date: b.desired_date, published: b.status === 'abgegeben', submitted_at: b.submitted_at, open: b.request_status === 'angefragt', won: b.request_status === 'vergeben' && b.awarded_bid_id === b.id, messages, unread: messages.filter((m) => m.sender === 'kunde' && m.id > b.dealer_seen_msg).length };
};
r.get('/projects/:id/portal', (req, res) => res.json(view(bidOf(req.params.id))));
r.post('/projects/:id/portal/messages', (req, res) => {
  const b = bidOf(req.params.id);
  const text = String(req.body?.text || '').trim().slice(0, 2000);
  if (!text) throw bad('Bitte Text eingeben');
  addMessage(b.id, 'haendler', text);
  audit({ userId: uid(req), projectId: b.project_id, entity: 'project', entityId: b.project_id, action: 'Nachricht an den Kunden (Kundenportal)' });
  res.json(view(bidOf(req.params.id)));
});
r.post('/projects/:id/portal/seen', (req, res) => { const b = bidOf(req.params.id); run('UPDATE portal_bids SET dealer_seen_msg = COALESCE((SELECT MAX(id) FROM portal_messages WHERE bid_id = ?), 0) WHERE id = ?', b.id, b.id); res.json({ ok: true }); });

/** Einladungslink für einen bestehenden Kunden – nur so wird ein Portalkonto mit der vorhandenen Kundenakte verbunden. */
r.post('/customers/:id/invite', (req, res) => {
  const c = must(get('SELECT * FROM customers WHERE id = ?', req.params.id), 'Kunde');
  if (c.portal_user_id) throw bad('Dieser Kunde hat schon einen Zugang');
  const code = c.portal_invite || crypto.randomBytes(12).toString('base64url');
  if (!c.portal_invite) run('UPDATE customers SET portal_invite = ? WHERE id = ?', code, c.id);
  audit({ userId: uid(req), entity: 'customer', entityId: c.id, action: 'Einladung ins Kundenportal' });
  res.json({ code });
});

r.get('/portal-users', requireAdmin, (req, res) => res.json(all("SELECT u.id, u.name, u.company, u.email, u.active, u.last_login, u.created_at, c.id customer_id FROM users u LEFT JOIN customers c ON c.portal_user_id = u.id WHERE u.role = 'kunde' ORDER BY u.id DESC LIMIT 1000")));
r.patch('/portal-users/:id', requireAdmin, (req, res) => {
  const u = must(get("SELECT * FROM users WHERE id = ? AND role = 'kunde'", req.params.id), 'Kundenkonto');
  const { active, password } = req.body || {};
  if (password) { checkPassword(password); run('UPDATE users SET password_hash = ? WHERE id = ?', hashPassword(password), u.id); }
  if (active !== undefined) run('UPDATE users SET active = ? WHERE id = ?', active ? 1 : 0, u.id);
  if (password || active === 0) run('DELETE FROM sessions WHERE user_id = ?', u.id);
  audit({ userId: uid(req), entity: 'user', entityId: u.id, action: password ? 'Passwort eines Kundenkontos neu gesetzt' : active ? 'Kundenkonto freigegeben' : 'Kundenkonto gesperrt' });
  res.json({ ok: true });
});
export default r;
