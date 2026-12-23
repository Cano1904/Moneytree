// Kundenportal: eigene LVs erfassen, prüfen, an Händler schicken, Angebote vergleichen, zusagen.
// Jede Abfrage ist an den angemeldeten Kunden gebunden; Händler ohne Konto arbeiten über einen geheimen Link.
import crypto from 'node:crypto';
import { Router } from 'express';
import multer from 'multer';
import ExcelJS from 'exceljs';
import { all, get, insert, update, run, tx, audit, parseJsonCols, getSettings, keepScope } from '../db.js';
import { HttpError, bad, must, readDocument, sendFile, todayIso } from '../util.js';
import { verifyPassword } from '../auth.js';
import { fixName } from './projects.js';
import { analyzeLv } from '../services/lvImport.js';
import { aiStatus } from '../services/ai.js';
import { mimeFor } from '../services/extract.js';
import { addMessage, addPortalPositions, bidArrived, bidStatus, checkPortal, closeHouseProject, deliverToHouse, dropPortalFile, messagesOf, portalPositions, readPortalFile, storePortalFile } from '../services/portal.js';
import { compareBids, knownPrices } from '../../shared/compare.js';
import { classify } from '../../shared/groups.js';
import { normalizeUnit } from '../../shared/format.js';
import { parseList } from '../../shared/listParser.js';
import { TENDER_KIND } from '../../shared/tender.js';

import { notify } from '../services/notify.js';
import { openQty } from '../../shared/order.js';

const AI_PER_CUSTOMER = 10, AI_PER_DAY = 60; // KI-Auswertungen laufen über den Zugang des Händlers
const MAX_POSITIONS = 3000;
const files = multer({ storage: multer.memoryStorage(), limits: { fileSize: 25 * 1024 * 1024 } });
const upload = { single: (n) => keepScope(files.single(n)) };
const txt = (v, n = 300) => { const s = String(v ?? '').trim().slice(0, n); return s || null; };
const isoDate = (v) => { if (!v) return null; if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) throw bad('Ungültiges Datum'); return v; };
const number = (v, what, { min = 0, max = 1e9 } = {}) => {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  if (!Number.isFinite(n) || n < min || n > max) throw bad(`${what}: ungültige Zahl`);
  return n;
};
const message = (v) => { const t = txt(v, 2000); if (!t) throw bad('Bitte Text eingeben'); return t; };

const r = Router();
r.use((req, res, next) => {
  if (req.user.role !== 'kunde') return next(new HttpError(403, 'Dieser Bereich ist für Kunden'));
  if (!getSettings().portal_enabled) return next(new HttpError(403, 'Der Kundenbereich ist derzeit abgeschaltet'));
  next();
});

const ownRequest = (req, id = req.params.id) => must(parseJsonCols(get('SELECT * FROM portal_requests WHERE id = ? AND user_id = ?', id, req.user.id)), 'LV');
const ownBid = (req) => must(get('SELECT b.*, r.status request_status FROM portal_bids b JOIN portal_requests r ON r.id = b.request_id WHERE b.id = ? AND r.user_id = ?', req.params.id, req.user.id), 'Händler');
const draft = (q) => { if (q.status !== 'entwurf') throw bad('Das LV ist schon bei Händlern. Für Änderungen bitte „Nochmal anfragen“ verwenden – sonst passen die Preise nicht mehr zu den Mengen.'); return q; };
const open = (q) => { if (['vergeben', 'beendet'].includes(q.status ?? q.request_status)) throw bad('Diese Anfrage ist abgeschlossen'); return q; };

const itemsOf = (bidId) => Object.fromEntries(all('SELECT position_id, price, qty, note FROM portal_bid_items WHERE bid_id = ?', bidId).map((i) => [i.position_id, { price: i.price, qty: i.qty, note: i.note }]));
/** Sicht des Kunden: Preise erst, wenn der Händler sie abgegeben hat. */
function bidView(b) {
  const status = bidStatus(b);
  const messages = messagesOf(b.id);
  return {
    id: b.id, dealer_id: b.dealer_id, is_house: Boolean(b.is_house), is_public: Boolean(b.is_public), name: b.name, email: b.email, phone: b.phone, contact: b.contact, token: b.is_public ? null : b.token, status, created_at: b.created_at, viewed_at: b.viewed_at,
    messages, unread: messages.filter((m) => m.sender === 'haendler' && m.id > b.customer_seen_msg).length,
    ...(status === 'abgegeben' ? { freight: b.freight, extra_net: b.extra_net, delivery_time: b.delivery_time, valid_until: b.valid_until, note: b.note, submitted_at: b.submitted_at, has_pdf: Boolean(b.offer_document_id), items: itemsOf(b.id) } : status === 'abgesagt' ? { note: b.note } : {}),
  };
}
// Bewerber aus der Auftragsbörse erscheinen erst, wenn sie ein Angebot abgegeben oder etwas gefragt haben
const bidsOf = (id) => all('SELECT * FROM portal_bids WHERE request_id = ? ORDER BY is_house DESC, id', id).map(bidView).filter((b) => !b.is_public || b.status === 'abgegeben' || b.messages.length);

/** Lieferstand nach der Zusage an den Betreiber. Lieferanten und Einkaufspreise bleiben beim Händler. */
function deliveriesOf(q) {
  const b = q.status === 'vergeben' && get('SELECT project_id FROM portal_bids WHERE id = ? AND is_house = 1', q.awarded_bid_id);
  if (!b?.project_id) return null;
  return all("SELECT id, status, delivery_date, delivered_at FROM orders WHERE project_id = ? AND status != 'vorbereitet' ORDER BY COALESCE(delivery_date, '9999'), id", b.project_id).map((o) => ({
    ...o,
    items: all('SELECT i.text, i.qty, i.unit, i.credited, COALESCE((SELECT SUM(d.qty) FROM delivery_items d WHERE d.order_item_id = i.id), 0) delivered FROM order_items i WHERE i.order_id = ? ORDER BY i.sort, i.id', o.id).map((i) => ({ text: i.text, qty: i.qty, unit: i.unit, open: openQty(i) })),
    slips: all('SELECT id, number, created_at FROM deliveries WHERE order_id = ? AND document_id IS NOT NULL ORDER BY id', o.id),
  }));
}
function detail(req, id) {
  const q = ownRequest(req, id);
  const { file_path: file, meta, public_reports: _reports, ...rest } = q;
  const positions = portalPositions(q.id).map(({ layout, request_id: _r, ...p }) => p);
  const history = all(`SELECT p.short_text text, p.unit, i.price, b.submitted_at date FROM portal_bid_items i JOIN portal_bids b ON b.id = i.bid_id JOIN portal_positions p ON p.id = i.position_id JOIN portal_requests r ON r.id = b.request_id
    WHERE r.user_id = ? AND r.id != ? AND b.status = 'abgegeben' AND i.price IS NOT NULL ORDER BY b.submitted_at DESC LIMIT 3000`, req.user.id, q.id);
  return { ...rest, has_file: Boolean(file), positions, bids: bidsOf(q.id), known: knownPrices(positions, history), deliveries: deliveriesOf(q), house: getSettings().company_name };
}

// ---------- Übersicht & Konto ----------
r.get('/overview', (req, res) => {
  const list = all('SELECT id, name, site, status, deadline, awarded_bid_id, created_at, updated_at, seen_at, public_code, public_blocked FROM portal_requests WHERE user_id = ? ORDER BY updated_at DESC, id DESC LIMIT 200', req.user.id);
  for (const q of list) {
    q.positions = get("SELECT COUNT(*) n FROM portal_positions WHERE request_id = ? AND pos_type != 'T'", q.id).n;
    const bids = bidsOf(q.id);
    const given = bids.filter((b) => b.status === 'abgegeben');
    q.dealers = bids.length;
    q.submitted = given.length;
    q.waiting = bids.filter((b) => !['abgegeben', 'abgesagt'].includes(b.status)).length;
    q.unread = bids.reduce((a, b) => a + b.unread, 0);
    q.fresh = given.filter((b) => !q.seen_at || b.submitted_at > q.seen_at).length;
    if (given.length) {
      const cmp = compareBids(portalPositions(q.id), given);
      const award = cmp.totals.find((t) => t.id === q.awarded_bid_id);
      q.best = award ? { sum: award.sum, name: award.name } : cmp.best ? { sum: cmp.totals.find((t) => t.id === cmp.best).sum, name: cmp.totals.find((t) => t.id === cmp.best).name } : null;
    }
  }
  res.json({ requests: list, house: getSettings().company_name, ai: aiStatus().enabled, dealers: get('SELECT COUNT(*) n FROM portal_dealers WHERE user_id = ?', req.user.id).n });
});
r.patch('/me', (req, res) => {
  const b = req.body || {};
  if ('name' in b && !txt(b.name)) throw bad('Bitte Namen angeben');
  update('users', req.user.id, { ...('name' in b ? { name: txt(b.name, 150) } : {}), ...('company' in b ? { company: txt(b.company, 150) } : {}), ...('phone' in b ? { phone: txt(b.phone, 40) } : {}) });
  res.json({ ok: true });
});
/** Konto samt LVs, Adressen und Angeboten löschen. Bereits an den Händler übergebene Anfragen bleiben dort als Vorgang. */
r.delete('/me', (req, res) => {
  if (!verifyPassword(String(req.body?.password || ''), req.user.password_hash)) throw bad('Passwort ist falsch');
  const files = all('SELECT file_path FROM portal_requests WHERE user_id = ?', req.user.id).map((x) => x.file_path);
  tx(() => { run('UPDATE customers SET portal_user_id = NULL WHERE portal_user_id = ?', req.user.id); run('UPDATE portal_bids SET bidder_user_id = NULL WHERE bidder_user_id = ?', req.user.id); run('DELETE FROM users WHERE id = ?', req.user.id); });
  files.forEach(dropPortalFile);
  res.json({ ok: true });
});

// ---------- LV anlegen ----------
const aiToday = (user) => get(`SELECT COUNT(*) n FROM audit_logs WHERE entity = 'portal_ki' AND ts >= date('now') ${user ? 'AND user_id = ?' : ''}`, ...(user ? [user] : [])).n;
r.post('/requests', upload.single('file'), async (req, res) => {
  const b = req.body || {};
  if (get('SELECT COUNT(*) n FROM portal_requests WHERE user_id = ?', req.user.id).n >= 500) throw bad('Bitte zuerst alte LVs löschen');
  const text = String(b.text || '').slice(0, 100000);
  const base = { user_id: req.user.id, name: txt(b.name, 200) || 'Neues LV', site: txt(b.site), status: 'entwurf' };
  let result = { positions: [], info: {}, format: 'manuell' };
  // Auftrag ohne LV: eine Pauschalposition mit der Beschreibung (ohne den internen Namen, der Privates verraten kann)
  const job = String(b.job || '').trim().slice(0, 10000);
  if (job) result.positions = [{ oz: '0010', short_text: 'Leistung komplett wie beschrieben', long_text: job, qty: 1, unit: 'psch', pos_type: 'N', group_name: null }];
  const warnings = [];
  if (req.file || text.trim()) {
    const wanted = aiStatus().enabled;
    const ai = wanted && aiToday(req.user.id) < AI_PER_CUSTOMER && aiToday() < AI_PER_DAY;
    if (wanted && !ai) warnings.push('Das Tageslimit für die KI ist erreicht. Das LV wurde ohne KI gelesen, bitte genau prüfen.');
    if (req.file) {
      const filename = fixName(req.file);
      const mime = req.file.mimetype && req.file.mimetype !== 'application/octet-stream' ? req.file.mimetype : mimeFor(filename);
      if (ai) audit({ userId: req.user.id, entity: 'portal_ki', action: 'LV-Auswertung' });
      try { result = await analyzeLv({ buf: req.file.buffer, filename, mime, mode: 'galabau', useAi: ai }); } catch (e) { throw bad(`Die Datei konnte nicht gelesen werden: ${e.message}`); }
      Object.assign(base, { file_path: storePortalFile(req.file.buffer, filename), file_name: filename, file_mime: mime });
    } else {
      result = await analyzeLv({ buf: Buffer.from(text), filename: 'liste.txt', mime: 'text/plain', mode: 'galabau', useAi: false });
      const list = parseList(text);
      if (list.length > result.positions.length) result = { positions: list, info: { method: 'liste' }, format: 'text' };
    }
    warnings.push(...(result.info?.warnings || []));
  }
  if (result.positions.length > MAX_POSITIONS) throw bad(`Das LV hat mehr als ${MAX_POSITIONS} Positionen – bitte aufteilen`);
  const id = insert('portal_requests', { ...base, format: result.format, parse_method: result.info?.method || null, meta: result.meta || {} });
  addPortalPositions(id, result.positions.map((p) => ({ ...p, group_name: p.group_name ?? classify(p.short_text || '', 'galabau', p.long_text || '').group })));
  res.json({ id, count: result.positions.length, warnings });
});
r.get('/requests/:id', (req, res) => res.json(detail(req, req.params.id)));
r.patch('/requests/:id', (req, res) => {
  const q = open(ownRequest(req));
  const b = req.body || {};
  const set = {};
  if ('name' in b) { set.name = txt(b.name, 200); if (!set.name) throw bad('Bitte einen Namen angeben'); }
  for (const k of ['site', 'note']) if (k in b) set[k] = txt(b[k], k === 'note' ? 3000 : 300);
  for (const k of ['deadline', 'desired_date']) if (k in b) set[k] = isoDate(b[k]);
  update('portal_requests', q.id, set);
  if ('deadline' in set) run('UPDATE projects SET due_date = ? WHERE id = (SELECT project_id FROM portal_bids WHERE request_id = ? AND is_house = 1)', set.deadline, q.id);
  res.json(detail(req, q.id));
});
r.delete('/requests/:id', (req, res) => {
  const q = ownRequest(req);
  const house = get('SELECT * FROM portal_bids WHERE request_id = ? AND is_house = 1', q.id);
  if (house && q.status === 'angefragt') closeHouseProject(house, false, 'Der Kunde hat die Anfrage im Kundenportal zurückgezogen.');
  run('DELETE FROM portal_requests WHERE id = ?', q.id);
  dropPortalFile(q.file_path);
  res.json({ ok: true });
});
/** „Nochmal anfragen“: Kopie als neuer Entwurf, ohne Händler und Preise. */
r.post('/requests/:id/copy', (req, res) => {
  const q = ownRequest(req);
  const id = insert('portal_requests', { user_id: q.user_id, name: `${q.name} (neu)`.slice(0, 200), site: q.site, note: q.note, format: q.format, parse_method: q.parse_method, meta: q.meta, file_path: q.file_path, file_name: q.file_name, file_mime: q.file_mime });
  addPortalPositions(id, portalPositions(q.id));
  res.json({ id });
});
r.get('/requests/:id/file', (req, res) => {
  const q = ownRequest(req);
  if (!q.file_path) throw new HttpError(404, 'Keine Datei vorhanden');
  sendFile(res, readPortalFile(q.file_path), q.file_name, q.file_mime);
});

// ---------- Auftragsbörse: öffentlich einstellen / zurückziehen ----------
r.post('/requests/:id/publish', (req, res) => {
  const q = open(ownRequest(req));
  const b = req.body || {};
  if (q.public_blocked) throw bad('Diese Ausschreibung wurde vom Betreiber gesperrt');
  if (!get("SELECT id FROM portal_positions WHERE request_id = ? AND pos_type != 'T' LIMIT 1", q.id)) throw bad('Das LV hat noch keine Positionen');
  if (!TENDER_KIND[b.kind]) throw bad('Bitte auswählen, was Sie suchen');
  const set = { public_kind: b.kind, public_title: txt(b.title, 160), public_region: txt(b.region, 120), public_text: txt(b.text, 5000), public_file: b.show_file && q.file_path ? 1 : 0, deadline: isoDate(b.deadline) };
  if (!set.public_title || !set.public_region) throw bad('Bitte Titel und Ort angeben');
  if (!set.deadline || set.deadline < todayIso() || set.deadline > todayIso(120)) throw bad('Bitte eine Frist innerhalb der nächsten vier Monate angeben');
  update('portal_requests', q.id, { ...set, status: 'angefragt', public_code: q.public_code || crypto.randomBytes(9).toString('base64url'), published_at: q.published_at || new Date().toISOString() });
  audit({ userId: req.user.id, entity: 'portal', entityId: q.id, action: 'Öffentlich ausgeschrieben' });
  res.json(detail(req, q.id));
});
/** Aus der Börse nehmen. Schon begonnene Angebote bleiben gültig. */
r.post('/requests/:id/unpublish', (req, res) => { const q = ownRequest(req); update('portal_requests', q.id, { public_code: null, published_at: null }); res.json(detail(req, q.id)); });
/** Eigene Angebote in der Auftragsbörse (viele Kunden sind selbst Betriebe). */
r.get('/my-bids', (req, res) => res.json(all(`SELECT b.token, b.status, b.submitted_at, q.public_title title, q.public_region region, q.status request_status, q.awarded_bid_id = b.id won,
    (SELECT COUNT(*) FROM portal_messages m WHERE m.bid_id = b.id AND m.sender = 'kunde' AND m.id > b.dealer_seen_msg) unread
  FROM portal_bids b JOIN portal_requests q ON q.id = b.request_id WHERE b.bidder_user_id = ? ORDER BY b.id DESC LIMIT 200`, req.user.id)));

// ---------- Positionen ----------
const posInput = (b) => {
  const set = {};
  if ('short_text' in b) { set.short_text = txt(b.short_text, 500); if (!set.short_text) throw bad('Bitte eine Bezeichnung angeben'); }
  if ('long_text' in b) set.long_text = txt(b.long_text, 10000);
  if ('qty' in b) set.qty = number(b.qty, 'Menge');
  if ('unit' in b) set.unit = normalizeUnit(txt(b.unit, 20));
  if ('oz' in b) set.oz = txt(b.oz, 40);
  return set;
};
r.post('/requests/:id/positions', (req, res) => {
  const q = draft(ownRequest(req));
  const items = (Array.isArray(req.body?.items) ? req.body.items : []).slice(0, 500);
  if (!items.length) throw bad('Keine Positionen');
  const n = get('SELECT COUNT(*) n FROM portal_positions WHERE request_id = ?', q.id).n;
  if (n + items.length > MAX_POSITIONS) throw bad(`Höchstens ${MAX_POSITIONS} Positionen je LV`);
  const top = Math.max(0, ...all('SELECT oz FROM portal_positions WHERE request_id = ?', q.id).map((p) => (/^\d+$/.test(p.oz || '') ? Number(p.oz) : 0)), n * 10);
  addPortalPositions(q.id, items.map((i, k) => {
    const p = posInput({ short_text: i.short_text, long_text: i.long_text, qty: i.qty, unit: i.unit });
    return { ...p, oz: txt(i.oz, 40) || String(top + (k + 1) * 10).padStart(4, '0'), group_name: classify(p.short_text, 'galabau', p.long_text || '').group };
  }));
  res.json(detail(req, q.id));
});
const ownPosition = (req) => must(parseJsonCols(get('SELECT p.*, r.status FROM portal_positions p JOIN portal_requests r ON r.id = p.request_id WHERE p.id = ? AND r.user_id = ?', req.params.id, req.user.id)), 'Position');
r.patch('/positions/:id', (req, res) => {
  const p = draft(ownPosition(req));
  const b = req.body || {};
  const set = posInput(b);
  if (set.short_text) set.group_name = classify(set.short_text, 'galabau', set.long_text ?? p.long_text ?? '').group;
  if (b.resolve) set.flags = (p.flags || []).map((f) => (f.key === b.resolve ? { ...f, resolved: true } : f));
  // Wer die Menge selbst einträgt, hat den Hinweis „aus Text gelesen“ geprüft
  else if ('qty' in b || 'unit' in b) set.flags = (p.flags || []).filter((f) => !['qty_from_text', 'qty_unreadable', 'ai_qty_conflict'].includes(f.key));
  update('portal_positions', p.id, set);
  checkPortal(p.request_id);
  update('portal_requests', p.request_id, { status: 'entwurf' });
  res.json(detail(req, p.request_id));
});
r.delete('/positions/:id', (req, res) => {
  const p = draft(ownPosition(req));
  run('DELETE FROM portal_positions WHERE id = ?', p.id);
  checkPortal(p.request_id);
  res.json(detail(req, p.request_id));
});

// ---------- Adressbuch Händler ----------
const dealerInput = (b) => {
  const d = { name: txt(b?.name, 150), contact: txt(b?.contact, 150), email: txt(b?.email, 200), phone: txt(b?.phone, 40) };
  if (!d.name) throw bad('Bitte den Namen des Händlers angeben');
  if (d.email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(d.email)) throw bad(`Die E-Mail von ${d.name} ist ungültig`);
  return d;
};
const dealers = (req) => all('SELECT id, name, contact, email, phone, (SELECT COUNT(*) FROM portal_bids b WHERE b.dealer_id = d.id) requests FROM portal_dealers d WHERE user_id = ? ORDER BY name COLLATE NOCASE', req.user.id);
const ownDealer = (req, id = req.params.id) => must(get('SELECT * FROM portal_dealers WHERE id = ? AND user_id = ?', id, req.user.id), 'Händler');
r.get('/dealers', (req, res) => res.json(dealers(req)));
r.post('/dealers', (req, res) => {
  if (dealers(req).length >= 300) throw bad('Höchstens 300 Händler');
  insert('portal_dealers', { ...dealerInput(req.body), user_id: req.user.id });
  res.json(dealers(req));
});
r.patch('/dealers/:id', (req, res) => { const d = ownDealer(req); update('portal_dealers', d.id, dealerInput({ ...d, ...req.body })); res.json(dealers(req)); });
r.delete('/dealers/:id', (req, res) => { run('DELETE FROM portal_dealers WHERE id = ?', ownDealer(req).id); res.json(dealers(req)); });

// ---------- An Händler schicken ----------
r.post('/requests/:id/send', (req, res) => {
  const q = open(ownRequest(req));
  const b = req.body || {};
  if (!get("SELECT id FROM portal_positions WHERE request_id = ? AND pos_type != 'T' LIMIT 1", q.id)) throw bad('Das LV hat noch keine Positionen');
  const set = {};
  if ('deadline' in b) { set.deadline = isoDate(b.deadline); if (set.deadline && set.deadline < todayIso()) throw bad('Die Frist liegt in der Vergangenheit'); }
  if ('desired_date' in b) set.desired_date = isoDate(b.desired_date);
  if ('site' in b) set.site = txt(b.site);
  if ('note' in b) set.note = txt(b.note, 3000);
  const chosen = [...new Set((b.dealers || []).map(Number))].map((id) => ownDealer(req, id));
  const have = all('SELECT dealer_id, is_house FROM portal_bids WHERE request_id = ?', q.id);
  const fresh = chosen.filter((d) => !have.some((h) => h.dealer_id === d.id));
  const house = Boolean(b.house) && !have.some((h) => h.is_house);
  if (!fresh.length && !house) throw bad('Bitte mindestens einen neuen Händler auswählen');
  if (all('SELECT id FROM portal_bids WHERE request_id = ? AND is_public = 0', q.id).length + fresh.length > 30) throw bad('Höchstens 30 Händler je Anfrage');
  tx(() => {
    update('portal_requests', q.id, { ...set, status: 'angefragt' });
    for (const d of fresh) insert('portal_bids', { request_id: q.id, dealer_id: d.id, name: d.name, email: d.email, phone: d.phone, contact: d.contact, token: crypto.randomBytes(24).toString('base64url') });
  });
  if (house) {
    const s = getSettings();
    const bidId = insert('portal_bids', { request_id: q.id, is_house: 1, name: s.company_name, email: s.company_email || null, phone: s.company_phone || null });
    try { deliverToHouse(ownRequest(req), req.user, bidId); } catch (e) { run('DELETE FROM portal_bids WHERE id = ?', bidId); throw e; }
  }
  res.json(detail(req, q.id));
});
/** Händler wieder entfernen: Der Link funktioniert danach nicht mehr. */
r.delete('/bids/:id', (req, res) => {
  const b = open(ownBid(req));
  if (b.is_house) throw bad('Eine zugestellte Anfrage lässt sich nur insgesamt beenden');
  run('DELETE FROM portal_bids WHERE id = ?', b.id);
  res.json(detail(req, b.request_id));
});
r.post('/bids/:id/messages', (req, res) => {
  const b = ownBid(req);
  addMessage(b.id, 'kunde', message(req.body?.text));
  res.json(detail(req, b.request_id));
});
r.post('/bids/:id/seen', (req, res) => {
  const b = ownBid(req);
  run('UPDATE portal_bids SET customer_seen_msg = COALESCE((SELECT MAX(id) FROM portal_messages WHERE bid_id = ?), 0) WHERE id = ?', b.id, b.id);
  res.json({ ok: true });
});
r.get('/bids/:id/pdf', (req, res) => {
  const b = ownBid(req);
  if (b.status !== 'abgegeben' || !b.offer_document_id) throw new HttpError(404, 'Kein PDF vorhanden');
  const { doc, buf } = readDocument(b.offer_document_id);
  sendFile(res, buf, doc.filename, doc.mime);
});

r.get('/requests/:id/deliveries/:slip/pdf', (req, res) => {
  const q = ownRequest(req);
  const d = must(get('SELECT d.document_id id FROM deliveries d JOIN orders o ON o.id = d.order_id JOIN portal_bids b ON b.project_id = o.project_id WHERE d.id = ? AND b.id = ? AND b.is_house = 1 AND b.request_id = ?', req.params.slip, q.awarded_bid_id, q.id), 'Lieferschein');
  const { doc, buf } = readDocument(d.id);
  sendFile(res, buf, doc.filename, doc.mime);
});

// ---------- Vergleich & Entscheidung ----------
r.post('/requests/:id/seen', (req, res) => { run('UPDATE portal_requests SET seen_at = ? WHERE id = ?', new Date().toISOString(), ownRequest(req).id); res.json({ ok: true }); });
r.post('/requests/:id/award', (req, res) => {
  const q = open(ownRequest(req));
  const bids = all('SELECT * FROM portal_bids WHERE request_id = ?', q.id);
  const win = must(bids.find((b) => b.id === Number(req.body?.bid_id)), 'Angebot');
  if (bidStatus(win) !== 'abgegeben') throw bad('Von diesem Händler liegt noch kein Angebot vor');
  update('portal_requests', q.id, { status: 'vergeben', awarded_bid_id: win.id });
  const house = bids.find((b) => b.is_house);
  if (house) closeHouseProject(house, house.id === win.id, house.id === win.id ? 'Der Kunde hat das Angebot im Kundenportal zugesagt.' : 'Der Kunde hat sich im Kundenportal für ein anderes Angebot entschieden.', 'anderer');
  if (win.bidder_user_id) notify(win.bidder_user_id, { kind: 'zusage', title: `Zusage: ${q.public_title || q.name}`, text: 'Der Kunde hat Ihr Angebot angenommen.', url: '/' });
  audit({ userId: req.user.id, entity: 'portal', entityId: q.id, action: 'Zusage' });
  res.json(detail(req, q.id));
});
r.post('/requests/:id/close', (req, res) => {
  const q = open(ownRequest(req));
  if (q.status !== 'angefragt') throw bad('Diese Anfrage wurde noch nicht verschickt');
  update('portal_requests', q.id, { status: 'beendet' });
  closeHouseProject(get('SELECT * FROM portal_bids WHERE request_id = ? AND is_house = 1', q.id), false, 'Der Kunde hat die Anfrage im Kundenportal ohne Auftrag beendet.');
  res.json(detail(req, q.id));
});
r.get('/requests/:id/export', async (req, res) => {
  const q = ownRequest(req);
  const bids = bidsOf(q.id).filter((b) => b.status === 'abgegeben');
  const cmp = compareBids(portalPositions(q.id), bids);
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Vergleich', { views: [{ state: 'frozen', xSplit: 4, ySplit: 2 }] });
  ws.addRow(['Pos.', 'Bezeichnung', 'Menge', 'Einheit', ...bids.flatMap((b) => [b.name, '', ''])]);
  ws.addRow(['', '', '', '', ...bids.flatMap(() => ['EP netto', 'GP netto', 'Hinweis'])]);
  for (const x of cmp.rows) {
    const row = ws.addRow([x.position.oz, x.position.short_text, x.position.qty, x.position.unit, ...bids.flatMap((b) => { const c = x.cells[b.id]; return [c.price, x.counts ? c.total : null, [x.counts ? null : 'nicht in der Summe', c.price === null ? 'kein Preis' : null, c.note, c.qty !== null ? `Menge im Angebot: ${c.qty}` : null].filter(Boolean).join(' · ')]; })]);
    bids.forEach((b, i) => { if (x.min !== null && bids.length > 1 && x.cells[b.id].price === x.min) row.getCell(5 + i * 3).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFD9F2E3' } }; });
  }
  const line = (label, fn) => { const row = ws.addRow(['', label, null, '', ...cmp.totals.flatMap((t) => ['', fn(t), ''])]); row.font = { bold: true }; };
  line('Summe Positionen netto', (t) => t.goods);
  line('Fracht / Zusatzpositionen', (t) => t.freight + t.extra);
  line('Gesamt netto', (t) => t.sum);
  line('Positionen ohne Preis', (t) => t.missing);
  if (bids.length > 1) line(`Vergleichssumme (${cmp.commonCount} Positionen, die alle angeboten haben)`, (t) => t.common);
  ws.getRow(1).font = ws.getRow(2).font = { bold: true };
  ws.getColumn(2).width = 50;
  bids.forEach((b, i) => { ws.getColumn(5 + i * 3).numFmt = ws.getColumn(6 + i * 3).numFmt = '#,##0.00'; ws.getColumn(5 + i * 3).width = ws.getColumn(6 + i * 3).width = 14; ws.getColumn(7 + i * 3).width = 26; });
  sendFile(res, Buffer.from(await wb.xlsx.writeBuffer()), `Vergleich_${q.name.replace(/[^\p{L}\p{N}\-_ ]/gu, '').slice(0, 80)}.xlsx`, mimeFor('a.xlsx'));
});
export default r;

// ---------- Händler ohne Konto: Preise über den geheimen Link abgeben ----------
export const publicBids = Router();
const byToken = (req) => {
  const b = /^[\w-]{20,60}$/.test(req.params.token) && get('SELECT * FROM portal_bids WHERE token = ?', req.params.token);
  if (!b) throw new HttpError(404, 'Diese Anfrage gibt es nicht mehr. Bitte fragen Sie beim Absender nach.');
  return b;
};
function bidPage(b) {
  const q = get('SELECT * FROM portal_requests WHERE id = ?', b.request_id);
  const won = q.status === 'vergeben' && q.awarded_bid_id === b.id;
  // Bewerber aus der Auftragsbörse kennt niemand: Name, Kontakt und genaue Adresse gibt es erst mit der Zusage
  const hidden = Boolean(b.is_public) && !won;
  const u = hidden ? null : get('SELECT name, company, email, phone FROM users WHERE id = ?', q.user_id);
  const file = Boolean(q.file_path) && (!hidden || Boolean(q.public_file));
  const messages = messagesOf(b.id);
  return {
    request: { name: hidden ? q.public_title : q.name, site: hidden ? q.public_region : q.site, note: b.is_public ? q.public_text : q.note, deadline: q.deadline, desired_date: q.desired_date, has_file: file, file_name: file ? q.file_name : null },
    is_public: Boolean(b.is_public),
    customer: u, dealer: b.name, status: bidStatus(b), open: q.status === 'angefragt',
    result: q.status === 'vergeben' ? (q.awarded_bid_id === b.id ? 'zusage' : 'absage') : q.status === 'beendet' ? 'beendet' : null,
    bid: { freight: b.freight, delivery_time: b.delivery_time, valid_until: b.valid_until, note: b.note, submitted_at: b.submitted_at },
    positions: portalPositions(q.id).map((p) => ({ id: p.id, oz: p.oz, title_path: p.title_path, short_text: p.short_text, long_text: p.long_text, qty: p.qty, unit: p.unit, pos_type: p.pos_type })),
    items: itemsOf(b.id), messages, unread: messages.filter((m) => m.sender === 'kunde' && m.id > b.dealer_seen_msg).length,
  };
}
publicBids.use('/public', (req, res, next) => { res.set({ 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' }); next(); });
publicBids.get('/public/bid/:token', (req, res) => {
  const b = byToken(req);
  // Schaut der Kunde selbst auf seinen Link, gilt die Anfrage nicht als geöffnet
  const own = req.user && get('SELECT id FROM portal_requests WHERE id = ? AND user_id = ?', b.request_id, req.user.id);
  if (!b.viewed_at && !own) { b.viewed_at = new Date().toISOString(); run('UPDATE portal_bids SET viewed_at = ? WHERE id = ?', b.viewed_at, b.id); }
  res.json(bidPage(b));
});
/** Zwischenstand speichern (submit=false, für den Kunden unsichtbar) oder Angebot abgeben. */
publicBids.put('/public/bid/:token', (req, res) => {
  const b = byToken(req);
  const q = get('SELECT * FROM portal_requests WHERE id = ?', b.request_id);
  if (q.status !== 'angefragt') throw bad('Diese Anfrage ist abgeschlossen. Es können keine Preise mehr abgegeben werden.');
  const { submit = false, items = {}, bid = {} } = req.body || {};
  if (b.status === 'abgegeben' && !submit) throw bad('Das Angebot ist abgegeben. Änderungen werden erst mit „Änderungen abgeben“ gültig.');
  const own = portalPositions(q.id).filter((p) => p.pos_type !== 'T');
  const rows = own.map((p) => ({ position_id: p.id, price: number(items[p.id]?.price, `Pos. ${p.oz || p.short_text}`), note: txt(items[p.id]?.note, 500) })).filter((i) => i.price !== null || i.note);
  const head = { freight: number(bid.freight, 'Fracht'), delivery_time: txt(bid.delivery_time, 200), valid_until: isoDate(bid.valid_until), note: txt(bid.note, 3000) };
  if (submit && !rows.some((i) => i.price !== null)) throw bad('Bitte mindestens einen Preis eintragen');
  tx(() => {
    run('DELETE FROM portal_bid_items WHERE bid_id = ?', b.id);
    for (const i of rows) insert('portal_bid_items', { bid_id: b.id, ...i });
    update('portal_bids', b.id, { ...head, ...(submit ? { status: 'abgegeben', submitted_at: new Date().toISOString() } : { status: 'offen' }) });
  });
  if (submit) bidArrived(b);
  if (submit) run('UPDATE portal_requests SET updated_at = CURRENT_TIMESTAMP WHERE id = ?', q.id);
  res.json(submit ? bidPage(byToken(req)) : { ok: true });
});
publicBids.post('/public/bid/:token/decline', (req, res) => {
  const b = byToken(req);
  if (get('SELECT status FROM portal_requests WHERE id = ?', b.request_id).status !== 'angefragt') throw bad('Diese Anfrage ist abgeschlossen');
  tx(() => { run('DELETE FROM portal_bid_items WHERE bid_id = ?', b.id); update('portal_bids', b.id, { status: 'abgesagt', note: txt(req.body?.note, 1000), submitted_at: null, freight: null, delivery_time: null, valid_until: null }); });
  res.json(bidPage(byToken(req)));
});
publicBids.post('/public/bid/:token/messages', (req, res) => {
  const b = byToken(req);
  if (get('SELECT COUNT(*) n FROM portal_messages WHERE bid_id = ?', b.id).n >= 300) throw bad('Zu viele Nachrichten – bitte telefonisch klären');
  addMessage(b.id, 'haendler', message(req.body?.text));
  res.json(bidPage(byToken(req)));
});
publicBids.post('/public/bid/:token/seen', (req, res) => { const b = byToken(req); run('UPDATE portal_bids SET dealer_seen_msg = COALESCE((SELECT MAX(id) FROM portal_messages WHERE bid_id = ?), 0) WHERE id = ?', b.id, b.id); res.json({ ok: true }); });
publicBids.get('/public/bid/:token/file', (req, res) => {
  const b = byToken(req);
  const q = get('SELECT * FROM portal_requests WHERE id = ?', b.request_id);
  if (!bidPage(b).request.has_file) throw new HttpError(404, 'Keine Datei vorhanden');
  sendFile(res, readPortalFile(q.file_path), q.file_name, q.file_mime);
});
