// Auftragsbörse: Kunden stellen LVs, Aufträge und Dienstleistungen öffentlich ein, Betriebe bieten ohne Konto.
// Öffentlich sind nur die public_*-Felder und die Positionen, nie Name, Kontakt oder genaue Adresse des Auftraggebers.
import crypto from 'node:crypto';
import { Router } from 'express';
import { all, get, insert, run, audit, getSettings, parseJsonCols } from '../db.js';
import { HttpError, bad, must, uid, sendFile, todayIso } from '../util.js';
import { requireAdmin, limitPerHour } from '../auth.js';
import { deliverToHouse, portalPositions, readPortalFile } from '../services/portal.js';
import { TENDER_KIND } from '../../shared/tender.js';

const MAX_PUBLIC_BIDS = 100;
const cut = (v, n) => String(v ?? '').trim().slice(0, n) || null;
const LIVE = `q.public_code IS NOT NULL AND q.public_blocked = 0 AND q.status = 'angefragt' AND q.deadline >= ? AND u.active = 1`;
const enabled = () => { if (!getSettings().portal_enabled) throw new HttpError(403, 'Die Auftragsbörse ist derzeit abgeschaltet'); };
const live = (code) => must(get(`SELECT q.* FROM portal_requests q JOIN users u ON u.id = q.user_id WHERE q.public_code = ? AND ${LIVE}`, String(code), todayIso()), 'Diese Ausschreibung');

export const publicTenders = Router();
publicTenders.get('/public/tenders', (req, res) => {
  enabled();
  const rows = all(`SELECT q.public_code code, q.public_kind kind, q.public_title title, q.public_region region, substr(q.public_text, 1, 220) text, q.deadline, q.published_at, q.user_id = ? own,
      (SELECT COUNT(*) FROM portal_positions p WHERE p.request_id = q.id AND p.pos_type != 'T') positions
    FROM portal_requests q JOIN users u ON u.id = q.user_id WHERE ${LIVE} ORDER BY q.published_at DESC LIMIT 500`, req.user?.id ?? 0, todayIso());
  // Umkreis ohne Kartendienst: Suche nach Wörtern in Titel, Ort und Beschreibung
  const words = String(req.query.q || '').toLowerCase().split(/\s+/).filter(Boolean);
  res.json(rows.filter((x) => (!TENDER_KIND[req.query.kind] || x.kind === req.query.kind) && words.every((w) => `${x.title} ${x.region} ${x.text || ''}`.toLowerCase().includes(w))).map((x) => ({ ...x, own: Boolean(x.own) })));
});
publicTenders.get('/public/tenders/:code', (req, res) => {
  enabled();
  const q = live(req.params.code);
  const own = req.user?.id === q.user_id;
  const staff = req.user && req.user.role !== 'kunde';
  const house = staff && get('SELECT project_id FROM portal_bids WHERE request_id = ? AND is_house = 1', q.id);
  res.json({
    code: q.public_code, kind: q.public_kind, title: q.public_title, region: q.public_region, text: q.public_text, deadline: q.deadline, desired_date: q.desired_date, published_at: q.published_at, has_file: Boolean(q.public_file && q.file_path),
    own, request_id: own ? q.id : undefined, project_id: house?.project_id ?? undefined, reports: req.user?.role === 'admin' ? q.public_reports : undefined,
    positions: portalPositions(q.id).map((p) => ({ id: p.id, oz: p.oz, title_path: p.title_path, short_text: p.short_text, long_text: p.long_text, qty: p.qty, unit: p.unit, pos_type: p.pos_type })),
  });
});
publicTenders.get('/public/tenders/:code/file', (req, res) => {
  enabled();
  const q = live(req.params.code);
  if (!q.public_file || !q.file_path) throw new HttpError(404, 'Keine Datei vorhanden');
  sendFile(res, readPortalFile(q.file_path), q.file_name, q.file_mime);
});
/** Angebot beginnen: liefert den geheimen Link, über den der Betrieb Preise einträgt und Rückfragen stellt. */
publicTenders.post('/public/tenders/:code/bid', (req, res) => {
  enabled();
  const q = live(req.params.code);
  if (req.user?.id === q.user_id) throw bad('Das ist Ihre eigene Ausschreibung');
  if (req.user && req.user.role !== 'kunde') throw bad('Bitte „Als LV übernehmen“ verwenden');
  const b = req.body || {};
  const f = { name: cut(b.name, 150), contact: cut(b.contact, 150), email: cut(b.email, 200)?.toLowerCase(), phone: cut(b.phone, 40) };
  if (!f.name || !f.contact) throw bad('Bitte Firma und Ansprechpartner angeben');
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(f.email || '')) throw bad('Bitte gültige E-Mail angeben');
  if (req.user) { const have = get('SELECT token FROM portal_bids WHERE request_id = ? AND bidder_user_id = ?', q.id, req.user.id); if (have) return res.json(have); }
  if (get('SELECT COUNT(*) n FROM portal_bids WHERE request_id = ? AND is_public = 1', q.id).n >= MAX_PUBLIC_BIDS) throw bad('Für diese Ausschreibung gibt es schon sehr viele Bewerber');
  limitPerHour(`gebot:${req.ip}`, 20);
  const token = crypto.randomBytes(24).toString('base64url');
  insert('portal_bids', { request_id: q.id, is_public: 1, bidder_user_id: req.user?.id ?? null, ...f, token });
  return res.json({ token });
});
publicTenders.post('/public/tenders/:code/report', (req, res) => {
  enabled();
  const q = live(req.params.code);
  limitPerHour(`meldung:${req.ip}`, 5);
  const reason = cut(req.body?.text, 500);
  if (!reason) throw bad('Bitte kurz beschreiben, was nicht stimmt');
  const list = JSON.parse(q.public_reports || '[]');
  if (list.length < 20) run('UPDATE portal_requests SET public_reports = ? WHERE id = ?', JSON.stringify([...list, { at: new Date().toISOString(), text: reason }]), q.id);
  res.json({ ok: true });
});

// ---------- Mitarbeiter des Händlers, der Emca betreibt ----------
const r = Router();
/** Ausschreibung übernehmen: Projekt und LV werden angelegt, kalkuliert wird wie immer. */
r.post('/tenders/:code/take', (req, res) => {
  const q = parseJsonCols(live(req.params.code));
  const have = get('SELECT project_id FROM portal_bids WHERE request_id = ? AND is_house = 1', q.id);
  if (have?.project_id) return res.json(have);
  if (have) throw bad('Diese Anfrage wurde schon bearbeitet');
  const s = getSettings();
  const bidId = insert('portal_bids', { request_id: q.id, is_house: 1, name: s.company_name, email: s.company_email || null, phone: s.company_phone || null });
  try {
    const project_id = deliverToHouse({ ...q, note: [q.note, q.public_text].filter(Boolean).join('\n\n') || null }, get('SELECT * FROM users WHERE id = ?', q.user_id), bidId);
    run('UPDATE projects SET owner_id = ? WHERE id = ?', uid(req), project_id);
    return res.json({ project_id });
  } catch (e) { run('DELETE FROM portal_bids WHERE id = ?', bidId); throw e; }
});
r.get('/tenders/reported', requireAdmin, (req, res) => res.json(all('SELECT public_code code, public_title title, public_reports reports FROM portal_requests WHERE public_reports IS NOT NULL AND public_code IS NOT NULL AND public_blocked = 0').map((x) => ({ ...x, reports: JSON.parse(x.reports) }))));
r.post('/tenders/:code/block', requireAdmin, (req, res) => {
  const q = must(get('SELECT id FROM portal_requests WHERE public_code = ?', req.params.code), 'Diese Ausschreibung');
  run('UPDATE portal_requests SET public_blocked = 1 WHERE id = ?', q.id);
  audit({ userId: uid(req), entity: 'portal', entityId: q.id, action: 'Ausschreibung gesperrt' });
  res.json({ ok: true });
});
export default r;
