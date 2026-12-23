// Kundenportal ↔ Arbeitsbereich des Händlers: LV als Projekt übergeben, Angebot an den Kunden zurückspielen
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { filesDir, all, get, insert, update, run, tx, audit, parseJsonCols } from '../db.js';
import { saveDocument, advanceProject, nextProjectNumber } from '../util.js';
import { checkLv } from './plausibility.js';
import { createLv, runChecks } from '../routes/lv.js';
import { calcPosition, countsInTotal } from '../../shared/pricing.js';
import { round } from '../../shared/format.js';
import { FINAL_STATUS } from '../../shared/status.js';
import { carers, notify } from './notify.js';

export const portalPositions = (requestId) => all('SELECT * FROM portal_positions WHERE request_id = ? ORDER BY sort, id', requestId).map(parseJsonCols);

/** Hinweise (fehlende Menge, Doppelposition, fehlendes Zubehör) neu bestimmen. */
export function checkPortal(requestId) {
  const res = checkLv(portalPositions(requestId), { mode: 'galabau' });
  tx(() => {
    for (const p of res.positions) run('UPDATE portal_positions SET flags = ? WHERE id = ?', JSON.stringify(p.flags), p.id);
    update('portal_requests', requestId, { issues: res.lvIssues });
  });
}

export function addPortalPositions(requestId, positions) {
  let sort = get('SELECT MAX(sort) m FROM portal_positions WHERE request_id = ?', requestId).m || 0;
  tx(() => {
    for (const p of positions) {
      insert('portal_positions', {
        request_id: requestId, sort: (sort += 10), oz: p.oz ?? null, title_path: p.title_path ?? null, short_text: p.short_text, long_text: p.long_text ?? null, qty: p.qty ?? null, unit: p.unit ?? null,
        pos_type: p.pos_type || 'N', group_name: p.group_name ?? null, confidence: p.confidence ?? null, flags: p.flags || [], layout: p.layout ?? null,
      });
    }
  });
  checkPortal(requestId);
}

// Die Datei gehört dem Kunden: Sie liegt nicht in den Dokumenten des Händlers, bis der Kunde das LV dorthin schickt.
export function storePortalFile(buf, filename) {
  const dir = path.join(filesDir(), 'portal');
  fs.mkdirSync(dir, { recursive: true });
  const rel = path.join('portal', `${crypto.randomUUID()}${path.extname(filename).toLowerCase().replace(/[^.a-z0-9]/g, '')}`);
  fs.writeFileSync(path.join(filesDir(), rel), buf, { flag: 'wx' });
  return rel;
}
export const readPortalFile = (rel) => fs.readFileSync(path.join(filesDir(), rel));
/** Datei löschen, sobald keine Anfrage (auch keine Kopie) sie mehr benutzt. */
export function dropPortalFile(rel) {
  if (!rel || get('SELECT id FROM portal_requests WHERE file_path = ? LIMIT 1', rel)) return;
  try { fs.unlinkSync(path.join(filesDir(), rel)); } catch { /* schon weg */ }
}

/** Kunde schickt sein LV an den Händler, der Emca betreibt → Kunde, Projekt und LV erscheinen dort fertig angelegt. */
export function deliverToHouse(request, user, bidId) {
  let customer = get('SELECT * FROM customers WHERE portal_user_id = ?', user.id);
  if (!customer) {
    const base = user.company || user.name;
    // Gleicher Name reicht nicht als Beweis, dass es derselbe Kunde ist → getrennte Kundenakte
    const name = get('SELECT id FROM customers WHERE name = ?', base) ? `${base} (Kundenportal ${user.id})` : base;
    customer = { id: insert('customers', { name, contact: user.name, email: user.email, phone: user.phone, portal_user_id: user.id }) };
  }
  const projectId = insert('projects', {
    number: nextProjectNumber(), name: request.name, customer_id: customer.id, contact_name: user.name, contact_email: user.email, contact_phone: user.phone,
    site: request.site, mode: 'galabau', due_date: request.deadline, notes: [request.note, request.desired_date && `Liefertermin gewünscht: ${request.desired_date.split('-').reverse().join('.')}`].filter(Boolean).join('\n') || null, source: 'portal',
  });
  const docId = request.file_path ? saveDocument({ buf: readPortalFile(request.file_path), filename: request.file_name, mime: request.file_mime, projectId, category: 'lv_original', note: 'vom Kunden über das Kundenportal' }) : null;
  const positions = portalPositions(request.id);
  const lvId = createLv({ projectId, name: request.name, format: request.format || 'manuell', parseMethod: 'kundenportal', parseInfo: { method: request.parse_method }, sourceDocId: docId, meta: request.meta || {}, positions });
  const created = all('SELECT id FROM lv_positions WHERE lv_id = ? ORDER BY sort, id', lvId);
  tx(() => created.forEach((p, i) => run('UPDATE lv_positions SET portal_position_id = ? WHERE id = ?', positions[i].id, p.id)));
  runChecks(lvId);
  advanceProject(projectId, 'lv_analysiert');
  audit({ projectId, entity: 'project', entityId: projectId, action: 'Anfrage über das Kundenportal eingegangen' });
  run('UPDATE portal_bids SET project_id = ? WHERE id = ?', projectId, bidId);
  notify(carers(projectId), { kind: 'anfrage', title: `Neue Kundenanfrage: ${request.name}`, text: customer.name, url: `/projekte/${projectId}` });
  return projectId;
}

/** Verkaufspreise zum Zeitpunkt der Angebotserstellung festhalten. Einkaufspreise und Aufschläge verlassen den Händler nie. */
export function portalSnapshot(projectId, positions, minMargin) {
  if (!get('SELECT id FROM portal_bids WHERE project_id = ?', projectId)) return null;
  const items = [];
  let extra = 0;
  for (const p of positions) {
    if (p.pos_type === 'T') continue;
    const c = p.calc || calcPosition(p, minMargin);
    if (p.portal_position_id) items.push({ id: p.portal_position_id, price: c.vk, qty: p.qty, note: p.offer_note || null });
    else if (countsInTotal(p)) extra += c.total ?? 0;
  }
  return JSON.stringify({ items, extra: round(extra) });
}

/** Kunde erfährt, dass Preise da sind. */
export function bidArrived(bid) {
  const q = get('SELECT id, name, user_id FROM portal_requests WHERE id = ?', bid.request_id);
  if (q) notify(q.user_id, { kind: 'angebot', title: `Neues Angebot: ${q.name}`, text: `${bid.name} hat Preise abgegeben.`, url: `/lv/${q.id}` });
}
/** Angebot wurde als gesendet bestätigt → im Vergleich des Kunden sichtbar machen. */
export function publishOffer(offer) {
  if (!offer.portal_prices) return false;
  const bid = get('SELECT b.*, r.status request_status FROM portal_bids b JOIN portal_requests r ON r.id = b.request_id WHERE b.project_id = ?', offer.project_id);
  if (!bid || bid.request_status !== 'angefragt') return false;
  const snap = JSON.parse(offer.portal_prices);
  const parts = parseJsonCols({ parts: offer.parts }).parts;
  const own = new Map(portalPositions(bid.request_id).map((p) => [p.id, p]));
  tx(() => {
    run('DELETE FROM portal_bid_items WHERE bid_id = ?', bid.id);
    for (const i of snap.items) {
      const p = own.get(i.id);
      if (p) insert('portal_bid_items', { bid_id: bid.id, position_id: i.id, price: i.price, qty: i.qty !== p.qty ? i.qty : null, note: i.note });
    }
    update('portal_bids', bid.id, { status: 'abgegeben', submitted_at: new Date().toISOString(), extra_net: snap.extra || null, valid_until: parts?.validUntil || null, offer_document_id: offer.document_id });
  });
  bidArrived(bid);
  return true;
}

/** Status eines Händlers; beim eigenen Haus aus dem Projekt abgeleitet, damit nichts doppelt gepflegt wird. */
export function bidStatus(bid) {
  if (!bid.is_house) return bid.status === 'offen' && bid.viewed_at ? 'angesehen' : bid.status;
  if (bid.status === 'abgegeben') return 'abgegeben';
  const p = bid.project_id && get('SELECT status FROM projects WHERE id = ?', bid.project_id);
  if (!p || p.status === 'verloren') return 'abgesagt';
  return ['neu', 'lv_analysiert'].includes(p.status) ? 'zugestellt' : 'angesehen';
}

/** Entscheidung des Kunden ins Projekt des Händlers übernehmen. Der Name anderer Händler wird nicht genannt. */
export function closeHouseProject(bid, won, text, reason = 'entfallen') {
  const p = bid?.project_id && get('SELECT * FROM projects WHERE id = ?', bid.project_id);
  if (!p) return;
  insert('notes', { project_id: p.id, kind: 'notiz', text });
  if (FINAL_STATUS.includes(p.status)) return;
  const status = won ? 'auftrag' : 'verloren';
  notify(carers(p.id), { kind: won ? 'zusage' : 'absage', title: won ? `Zusage: ${p.name}` : `Leider nicht bekommen: ${p.name}`, text, url: `/projekte/${p.id}${won ? '?tab=auftrag' : ''}` });
  if (!won) run('UPDATE projects SET lost_reason = ? WHERE id = ?', reason, p.id);
  run('UPDATE projects SET status = ?, status_changed_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP WHERE id = ?', status, p.id);
  run("UPDATE followups SET status = 'erledigt', result = ?, done_at = ? WHERE project_id = ? AND status = 'offen'", status, new Date().toISOString(), p.id);
  audit({ projectId: p.id, entity: 'project', entityId: p.id, action: 'status', details: { from: p.status, to: status, auto: true } });
}

/** Rückfragen: ungelesene Nachrichten der Gegenseite */
export const messagesOf = (bidId) => all('SELECT id, sender, text, created_at FROM portal_messages WHERE bid_id = ? ORDER BY id', bidId);
export function addMessage(bidId, sender, text) {
  const id = insert('portal_messages', { bid_id: bidId, sender, text });
  run(`UPDATE portal_bids SET ${sender === 'kunde' ? 'customer_seen_msg' : 'dealer_seen_msg'} = ? WHERE id = ?`, id, bidId);
  const b = get('SELECT b.*, r.user_id owner, r.name request_name FROM portal_bids b JOIN portal_requests r ON r.id = b.request_id WHERE b.id = ?', bidId);
  if (sender === 'haendler') notify(b.owner, { kind: 'nachricht', title: `Nachricht von ${b.name}`, text: `${b.request_name}: ${text}`, url: `/lv/${b.request_id}` });
  else if (b.project_id) notify(carers(b.project_id), { kind: 'nachricht', title: `Nachricht vom Kunden: ${b.request_name}`, text, url: `/projekte/${b.project_id}` });
  else if (b.bidder_user_id) notify(b.bidder_user_id, { kind: 'nachricht', title: 'Nachricht zu Ihrem Angebot', text, url: '/' });
  return id;
}
