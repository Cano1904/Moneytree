// Auftragsabwicklung: aus dem Angebot Bestellungen je Lieferant, Liefertermine, Lieferschein mit Foto und Unterschrift, Mängel
import { Router } from 'express';
import { all, get, insert, update, run, tx, audit, getSettings } from '../db.js';
import { bad, must, uid, saveDocument, sendFile, todayIso } from '../util.js';
import { buildEml, complaintMail, orderMail } from '../services/mail.js';
import { deliveryPdf } from '../services/deliveryPdf.js';
import { mimeFor } from '../services/extract.js';
import { carers, notify, portalCustomer } from '../services/notify.js';
import { ownProjects, seesEk } from '../rights.js';
import { fixName, upload } from './projects.js';
import { DELIVERY_ISSUES, ORDER_STATUS, SOLUTIONS, openQty, orderProgress, statusAfter } from '../../shared/order.js';
import { fmtDate, normalizeUnit, round } from '../../shared/format.js';

const r = Router();
const cut = (v, n = 300) => String(v ?? '').trim().slice(0, n) || null;
const isoDate = (v) => { if (!v) return null; if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) throw bad('Ungültiges Datum'); return v; };
const amount = (v) => { const n = Number(v); if (v === null || v === '' || !Number.isFinite(n) || n <= 0 || n > 1e7) throw bad('Bitte eine gültige Menge eintragen'); return n; };
const projectOf = (id) => must(get('SELECT p.*, c.name customer_name FROM projects p LEFT JOIN customers c ON c.id = p.customer_id WHERE p.id = ?', id), 'Projekt');
const orderRow = (id) => must(get('SELECT * FROM orders WHERE id = ?', id), 'Bestellung');

const itemsOf = (orderId) => all(`SELECT i.*, COALESCE((SELECT SUM(d.qty) FROM delivery_items d WHERE d.order_item_id = i.id), 0) delivered FROM order_items i WHERE i.order_id = ? ORDER BY i.sort, i.id`, orderId);
const issuesOf = (orderId, openOnly = false) => all(`SELECT di.id, di.issue, di.issue_qty, di.note, di.solved, i.text, i.unit, d.created_at date FROM delivery_items di JOIN deliveries d ON d.id = di.delivery_id JOIN order_items i ON i.id = di.order_item_id
  WHERE d.order_id = ? AND di.issue IN ('fehlt', 'beschaedigt', 'falsch') ${openOnly ? 'AND di.solved IS NULL' : ''} ORDER BY di.id`, orderId);
function orderView(o) {
  const deliveries = all('SELECT d.*, u.name user_name FROM deliveries d LEFT JOIN users u ON u.id = d.created_by WHERE d.order_id = ? ORDER BY d.id', o.id).map((d) => ({ ...d, photos: all('SELECT document_id id FROM delivery_files WHERE delivery_id = ?', d.id).map((x) => x.id) }));
  const s = o.supplier_id && get('SELECT name, phone, email, delivery_days FROM suppliers WHERE id = ?', o.supplier_id);
  return { ...o, supplier_name: s ? s.name : 'Eigenes Lager', supplier_phone: s?.phone, supplier_days: s?.delivery_days, items: itemsOf(o.id).map((i) => ({ ...i, open: openQty(i) })), deliveries, issues: issuesOf(o.id) };
}
/** Alle Bestellungen eines Projekts samt Stand. */
export function projectOrders(projectId) {
  const p = projectOf(projectId);
  const orders = all('SELECT * FROM orders WHERE project_id = ? ORDER BY id', p.id).map(orderView);
  return { orders, done: p.order_done, progress: orderProgress(orders, orders.reduce((n, o) => n + o.issues.filter((i) => !i.solved).length, 0)) };
}
/** Positionen, die beauftragt, aber noch in keiner Bestellung sind. Grundlage ist das LV des letzten Angebots, sonst alle LVs. */
function openPositions(projectId) {
  const offered = get('SELECT lv_id FROM offers WHERE project_id = ? AND lv_id IS NOT NULL ORDER BY (status = \'versendet\') DESC, version DESC LIMIT 1', projectId)?.lv_id;
  const rows = all(`SELECT x.*, q.quote_no FROM lv_positions x JOIN lvs l ON l.id = x.lv_id LEFT JOIN supplier_quote_items qi ON qi.id = x.quote_item_id LEFT JOIN supplier_quotes q ON q.id = qi.quote_id
    WHERE l.project_id = ? ${offered ? 'AND l.id = ?' : ''} AND x.pos_type != 'T' AND NOT EXISTS (SELECT 1 FROM order_items i WHERE i.position_id = x.id) ORDER BY l.id, x.sort, x.id`, projectId, ...(offered ? [offered] : []));
  return { ready: rows.filter((x) => x.pos_type === 'N' && x.qty > 0), skipped: rows.filter((x) => x.pos_type !== 'N' || !(x.qty > 0)) };
}
const view = (projectId) => {
  const o = openPositions(projectId);
  return { ...projectOrders(projectId), unordered: o.ready.length, skipped: o.skipped.map((x) => ({ id: x.id, oz: x.oz, text: x.short_text, pos_type: x.pos_type })) };
};
/** Ist alles geliefert und nichts mehr offen, ist der Auftrag erledigt. */
function settle(projectId) {
  const { orders, progress } = projectOrders(projectId);
  if (orders.length && !progress.step && !openPositions(projectId).ready.length) run('UPDATE projects SET order_done = COALESCE(order_done, CURRENT_TIMESTAMP) WHERE id = ?', projectId);
  else run('UPDATE projects SET order_done = NULL WHERE id = ?', projectId);
}
const reply = (req, res, projectId) => res.json(view(projectId));

r.get('/projects/:id/orders', (req, res) => reply(req, res, projectOf(req.params.id).id));

/** Ein Klick: alle beauftragten Positionen auf Bestellungen je Lieferant verteilen. Verschickt wird noch nichts. */
r.post('/projects/:id/orders', (req, res) => {
  const p = projectOf(req.params.id);
  if (p.status !== 'auftrag') throw bad('Bestellt wird erst, wenn der Auftrag da ist');
  const { ready } = openPositions(p.id);
  if (!ready.length) throw bad('Es sind schon alle Positionen in einer Bestellung');
  const wish = portalCustomer(p.id) && get('SELECT desired_date FROM portal_requests WHERE id = ?', portalCustomer(p.id).request_id)?.desired_date;
  tx(() => {
    for (const sid of new Set(ready.map((x) => x.supplier_id ?? null))) {
      let o = get("SELECT * FROM orders WHERE project_id = ? AND supplier_id IS ? AND status = 'vorbereitet'", p.id, sid);
      if (!o) {
        const n = get('SELECT COUNT(*) n FROM orders WHERE project_id = ?', p.id).n + 1;
        o = { id: insert('orders', { project_id: p.id, supplier_id: sid, number: `B-${String(p.number || p.id).replace(/^P-/, '')}-${n}`, delivery_date: wish || null, created_by: uid(req) }) };
      }
      ready.filter((x) => (x.supplier_id ?? null) === sid).forEach((x, i) => insert('order_items', { order_id: o.id, position_id: x.id, sort: i, oz: x.oz, text: x.short_text, qty: x.qty, unit: x.unit, price: sid && x.ek ? round(x.ek * (1 - (x.discount_pct || 0) / 100), 4) : null }));
    }
    run('UPDATE projects SET order_done = NULL WHERE id = ?', p.id);
  });
  audit({ userId: uid(req), projectId: p.id, entity: 'order', action: 'Bestellungen vorbereitet', details: { count: ready.length } });
  reply(req, res, p.id);
});
/** Auftrag ohne (weitere) Bestellung abschließen oder wieder öffnen. */
r.post('/projects/:id/orders/done', (req, res) => {
  const p = projectOf(req.params.id);
  run(`UPDATE projects SET order_done = ${req.body?.done === false ? 'NULL' : 'CURRENT_TIMESTAMP'} WHERE id = ?`, p.id);
  audit({ userId: uid(req), projectId: p.id, entity: 'order', action: req.body?.done === false ? 'Auftrag wieder geöffnet' : 'Auftrag abgeschlossen' });
  reply(req, res, p.id);
});

const prepared = (o) => { if (o.status !== 'vorbereitet') throw bad('Diese Bestellung ist schon raus. Änderungen bitte mit dem Lieferanten klären.'); return o; };
r.patch('/orders/:id', (req, res) => {
  const o = orderRow(req.params.id);
  const b = req.body || {};
  const set = {};
  if ('supplier_id' in b) { prepared(o); set.supplier_id = b.supplier_id ? must(get('SELECT id FROM suppliers WHERE id = ?', b.supplier_id), 'Lieferant').id : null; set.mail_body = null; set.mail_subject = null; }
  if ('delivery_date' in b) set.delivery_date = isoDate(b.delivery_date);
  if ('note' in b) set.note = cut(b.note, 1000);
  update('orders', o.id, set);
  if (set.supplier_id !== undefined) for (const i of all('SELECT position_id FROM order_items WHERE order_id = ? AND position_id IS NOT NULL', o.id)) run('UPDATE lv_positions SET supplier_id = ? WHERE id = ? AND supplier_id IS NULL', set.supplier_id, i.position_id);
  if (o.status !== 'vorbereitet' && 'delivery_date' in set && set.delivery_date !== o.delivery_date) {
    audit({ userId: uid(req), projectId: o.project_id, entity: 'order', entityId: o.id, action: `Liefertermin ${set.delivery_date ? fmtDate(set.delivery_date) : 'offen'}` });
    tellCustomer(o, set.delivery_date ? `Neuer Liefertermin: ${fmtDate(set.delivery_date)}` : 'Liefertermin wird neu abgestimmt');
  }
  reply(req, res, o.project_id);
});
r.delete('/orders/:id', (req, res) => { const o = prepared(orderRow(req.params.id)); run('DELETE FROM orders WHERE id = ?', o.id); reply(req, res, o.project_id); });
r.post('/orders/:id/items', (req, res) => {
  const o = prepared(orderRow(req.params.id));
  const b = req.body || {};
  const pos = b.position_id ? must(get('SELECT x.* FROM lv_positions x JOIN lvs l ON l.id = x.lv_id WHERE x.id = ? AND l.project_id = ?', b.position_id, o.project_id), 'Position') : null;
  const text = cut(b.text, 500) || pos?.short_text;
  if (!text) throw bad('Bitte das Material benennen');
  insert('order_items', { order_id: o.id, position_id: pos?.id ?? null, oz: pos?.oz, sort: 9999, text, qty: amount(b.qty ?? pos?.qty), unit: normalizeUnit(cut(b.unit, 20) || pos?.unit), price: null });
  reply(req, res, o.project_id);
});
r.patch('/orders/:id/items/:item', (req, res) => {
  const o = prepared(orderRow(req.params.id));
  run('UPDATE order_items SET qty = ? WHERE id = ? AND order_id = ?', amount(req.body?.qty), req.params.item, o.id);
  reply(req, res, o.project_id);
});
r.delete('/orders/:id/items/:item', (req, res) => {
  const o = prepared(orderRow(req.params.id));
  run('DELETE FROM order_items WHERE id = ? AND order_id = ?', req.params.item, o.id);
  if (!get('SELECT id FROM order_items WHERE order_id = ? LIMIT 1', o.id)) run('DELETE FROM orders WHERE id = ?', o.id);
  reply(req, res, o.project_id);
});

function mailFor(req, o, complaint = false) {
  const supplier = o.supplier_id && get('SELECT * FROM suppliers WHERE id = ?', o.supplier_id);
  if (!supplier) throw bad('Bitte zuerst einen Lieferanten auswählen');
  const contact = get('SELECT * FROM supplier_contacts WHERE supplier_id = ? ORDER BY id LIMIT 1', supplier.id);
  const base = { project: projectOf(o.project_id), order: o, supplier, contact, user: req.user, settings: getSettings() };
  if (complaint) return complaintMail({ ...base, issues: issuesOf(o.id, true) });
  const quoteNos = all('SELECT DISTINCT q.quote_no FROM order_items i JOIN lv_positions x ON x.id = i.position_id JOIN supplier_quote_items qi ON qi.id = x.quote_item_id JOIN supplier_quotes q ON q.id = qi.quote_id WHERE i.order_id = ? AND q.supplier_id = ? AND q.quote_no IS NOT NULL', o.id, supplier.id).map((q) => q.quote_no);
  const m = orderMail({ ...base, items: itemsOf(o.id), quoteNos });
  return { to: o.mail_to || m.to, subject: o.mail_subject || m.subject, body: o.mail_body || m.body };
}
r.get('/orders/:id/mail', (req, res) => res.json(mailFor(req, orderRow(req.params.id), req.query.kind === 'reklamation')));
r.get('/orders/:id/eml', (req, res) => {
  const o = orderRow(req.params.id);
  const m = mailFor(req, o, req.query.kind === 'reklamation');
  if (/[\r\n]/.test(m.to + m.subject)) throw bad('Empfänger und Betreff dürfen keine Zeilenumbrüche enthalten');
  sendFile(res, Buffer.from(buildEml({ ...m, from: getSettings().company_email })), `Bestellung_${o.number}.eml`, 'message/rfc822');
});

function tellCustomer(o, text) {
  const c = portalCustomer(o.project_id);
  if (c) notify(c.user_id, { kind: 'lieferung', title: `Ihre Lieferung: ${c.name}`, text, url: `/lv/${c.request_id}` });
}
const SAY = { bestellt: 'Das Material ist bestellt', unterwegs: 'Die Lieferung ist unterwegs', geliefert: 'Das Material ist geliefert' };
/** Der Benutzer bestätigt: bestellt, unterwegs oder ohne Lieferschein geliefert. */
r.post('/orders/:id/status', (req, res) => {
  const o = orderRow(req.params.id);
  const b = req.body || {};
  if (!SAY[b.status]) throw bad('Unbekannter Status');
  if (b.status !== 'bestellt' && o.status === 'vorbereitet') throw bad('Bitte zuerst bestellen');
  if (b.status === 'bestellt' && o.status !== 'vorbereitet' && o.status !== 'unterwegs') throw bad('Diese Bestellung ist schon weiter');
  if (o.status === 'geliefert') throw bad('Schon geliefert');
  if (!seesEk(req.user) && b.status === 'bestellt' && o.status === 'vorbereitet') throw bad('Bestellen kann nur, wer Einkaufspreise sehen darf');
  const set = { status: b.status };
  if ('delivery_date' in b) set.delivery_date = isoDate(b.delivery_date);
  tx(() => {
    if (b.status === 'bestellt' && o.status === 'vorbereitet') {
      set.ordered_at = new Date().toISOString();
      if (o.supplier_id) {
        for (const k of ['to', 'subject', 'body']) if (typeof b[k] === 'string') set[`mail_${k}`] = b[k].slice(0, 20000);
        insert('notes', { project_id: o.project_id, kind: b.channel === 'telefon' ? 'telefon' : 'mail', text: `Bestellung ${o.number} ${b.channel === 'telefon' ? 'telefonisch aufgegeben' : `gesendet${b.to ? ` an ${b.to}` : ''}`}.${b.body && b.channel !== 'telefon' ? `\n\n${b.body}` : ''}`, created_by: uid(req) });
      }
    }
    if (b.status === 'geliefert') {
      set.delivered_at = new Date().toISOString();
      const did = insert('deliveries', { order_id: o.id, note: 'ohne Lieferschein bestätigt', created_by: uid(req) });
      for (const i of itemsOf(o.id)) if (openQty(i)) insert('delivery_items', { delivery_id: did, order_item_id: i.id, qty: openQty(i) });
      // Was bestätigt angekommen ist, kann kein offener Mangel mehr sein
      run("UPDATE delivery_items SET solved = 'nachlieferung' WHERE solved IS NULL AND issue IS NOT NULL AND delivery_id IN (SELECT id FROM deliveries WHERE order_id = ?)", o.id);
    }
    update('orders', o.id, set);
  });
  audit({ userId: uid(req), projectId: o.project_id, entity: 'order', entityId: o.id, action: `Bestellung ${o.number}: ${ORDER_STATUS[b.status].label}` });
  const date = 'delivery_date' in set ? set.delivery_date : o.delivery_date;
  tellCustomer(o, `${SAY[b.status]}${b.status !== 'geliefert' && date ? `, Termin ${fmtDate(date)}` : ''}.`);
  if (b.status !== 'bestellt') notify(carers(o.project_id, uid(req)), { kind: 'lieferung', title: `${SAY[b.status]}: ${projectOf(o.project_id).name}`, text: o.number, url: `/projekte/${o.project_id}?tab=auftrag` });
  settle(o.project_id);
  reply(req, res, o.project_id);
});

/** Lieferschein von der Baustelle: Mengen, Abweichungen, Fotos, Unterschrift → PDF in der Projektakte. */
r.post('/orders/:id/deliveries', upload.array('files', 12), async (req, res) => {
  const o = orderRow(req.params.id);
  let b; try { b = JSON.parse(req.body?.data || '{}'); } catch { throw bad('Ungültige Daten'); }
  if (o.status === 'vorbereitet') throw bad('Diese Ware ist noch nicht bestellt');
  if (o.status === 'geliefert') throw bad('Diese Bestellung ist schon vollständig geliefert');
  const items = itemsOf(o.id).filter(openQty);
  const rows = items.map((i) => {
    const open = openQty(i);
    const x = (b.items || []).find((y) => Number(y.id) === i.id);
    if (!x?.issue) return { item: i, qty: open, issue: null, issue_qty: null, note: null };
    if (!DELIVERY_ISSUES.some((d) => d.id === x.issue)) throw bad('Unbekannte Abweichung');
    const q = amount(x.issue_qty ?? open);
    if (q > open + 1e-6) throw bad(`${i.text}: Es stehen nur noch ${open} ${i.unit || ''} aus`);
    return { item: i, qty: round(open - q, 4), issue: x.issue, issue_qty: q, note: cut(x.note, 300) };
  });
  if (!rows.some((x) => x.qty > 0 || x.issue !== 'spaeter')) throw bad('Es ist noch nichts angekommen');
  let signature = null;
  if (b.signature) {
    const m = /^data:image\/png;base64,([A-Za-z0-9+/=]+)$/.exec(b.signature);
    signature = m && Buffer.from(m[1], 'base64');
    if (!signature || signature.length > 1e6 || signature.subarray(1, 4).toString('latin1') !== 'PNG') throw bad('Unterschrift konnte nicht gelesen werden');
  }
  const receiver = cut(b.receiver, 150);
  if (signature && !receiver) throw bad('Bitte den Namen zur Unterschrift eintragen');
  const files = (req.files || []).map((f) => ({ name: fixName(f), buf: f.buffer, mime: f.mimetype || mimeFor(fixName(f)) }));
  if (files.some((f) => !/^image\//.test(f.mime))) throw bad('Bitte nur Fotos hinzufügen');
  const p = projectOf(o.project_id);
  const number = `L-${o.number.replace(/^B-/, '')}-${get('SELECT COUNT(*) n FROM deliveries WHERE order_id = ?', o.id).n + 1}`;
  const pdf = await deliveryPdf({ number, project: p, customer: p.customer_name, settings: getSettings(), items: rows.map((x) => ({ text: x.item.text, unit: x.item.unit, qty: x.qty, issue: x.issue, issue_qty: x.issue_qty, note: x.note })), note: cut(b.note, 2000), receiver, signature, photos: files.filter((f) => /^image\/(jpeg|png)$/.test(f.mime)).map((f) => f.buf) });
  if (orderRow(o.id).status === 'geliefert') throw bad('Diese Bestellung ist schon vollständig geliefert');
  const docId = saveDocument({ buf: pdf, filename: `Lieferschein_${number}.pdf`, mime: 'application/pdf', projectId: p.id, category: 'lieferschein', userId: uid(req) });
  const photos = files.map((f) => saveDocument({ buf: f.buf, filename: f.name, mime: f.mime, projectId: p.id, category: 'lieferfoto', note: number, userId: uid(req) }));
  tx(() => {
    const did = insert('deliveries', { order_id: o.id, number, receiver, note: cut(b.note, 2000), document_id: docId, created_by: uid(req) });
    for (const x of rows) insert('delivery_items', { delivery_id: did, order_item_id: x.item.id, qty: x.qty, issue: x.issue, issue_qty: x.issue_qty, note: x.note });
    for (const d of photos) insert('delivery_files', { delivery_id: did, document_id: d });
    const status = statusAfter(itemsOf(o.id));
    update('orders', o.id, { status, ...(status === 'geliefert' ? { delivered_at: new Date().toISOString() } : {}) });
    // Alles angekommen: frühere Mängel sind damit durch die Nachlieferung geklärt
    if (status === 'geliefert') run("UPDATE delivery_items SET solved = 'nachlieferung' WHERE solved IS NULL AND issue IS NOT NULL AND delivery_id IN (SELECT id FROM deliveries WHERE order_id = ?)", o.id);
  });
  const trouble = rows.filter((x) => x.issue && x.issue !== 'spaeter').length;
  audit({ userId: uid(req), projectId: p.id, entity: 'order', entityId: o.id, action: `Lieferschein ${number}${trouble ? ` mit ${trouble} ${trouble === 1 ? 'Mangel' : 'Mängeln'}` : ''}` });
  notify(carers(p.id, uid(req)), { kind: trouble ? 'mangel' : 'lieferung', title: trouble ? `Mangel bei der Lieferung: ${p.name}` : `Geliefert: ${p.name}`, text: trouble ? rows.filter((x) => x.issue && x.issue !== 'spaeter').map((x) => x.item.text).join(', ') : receiver && `Angenommen von ${receiver}`, url: `/projekte/${p.id}?tab=auftrag` });
  tellCustomer(o, orderRow(o.id).status === 'geliefert' ? 'Das Material ist geliefert.' : 'Ein Teil des Materials ist geliefert.');
  settle(p.id);
  reply(req, res, p.id);
});
/** Mangel klären: Es kommt Ersatz, oder der Lieferant schreibt gut und die Menge ist damit erledigt. */
r.post('/delivery-items/:id/solve', (req, res) => {
  const d = must(get('SELECT di.*, d.order_id FROM delivery_items di JOIN deliveries d ON d.id = di.delivery_id WHERE di.id = ?', req.params.id), 'Mangel');
  if (!SOLUTIONS[req.body?.how]) throw bad('Bitte auswählen, wie es weitergeht');
  if (d.solved || !['fehlt', 'beschaedigt', 'falsch'].includes(d.issue)) throw bad('Dieser Mangel ist schon geklärt');
  const o = orderRow(d.order_id);
  tx(() => {
    run('UPDATE delivery_items SET solved = ? WHERE id = ?', req.body.how, d.id);
    if (req.body.how === 'gutschrift') run('UPDATE order_items SET credited = credited + ? WHERE id = ?', d.issue_qty, d.order_item_id);
    const status = statusAfter(itemsOf(o.id));
    update('orders', o.id, { status, ...(status === 'geliefert' ? { delivered_at: new Date().toISOString() } : {}), ...(isoDate(req.body.delivery_date) ? { delivery_date: req.body.delivery_date } : {}) });
  });
  audit({ userId: uid(req), projectId: o.project_id, entity: 'order', entityId: o.id, action: `Mangel geklärt: ${SOLUTIONS[req.body.how]}` });
  settle(o.project_id);
  reply(req, res, o.project_id);
});

/** Laufende Aufträge und anstehende Lieferungen. */
export function runningOrders(user) {
  const projects = all(`SELECT p.id, p.name, p.number, p.site, p.owner_id, p.status_changed_at, c.name customer_name, u.name owner_name FROM projects p LEFT JOIN customers c ON c.id = p.customer_id LEFT JOIN users u ON u.id = p.owner_id
    WHERE p.status = 'auftrag' AND p.order_done IS NULL AND ${ownProjects(user)} ORDER BY p.status_changed_at DESC LIMIT 200`);
  const rows = all(`SELECT o.id, o.project_id, o.supplier_id, o.number, o.status, o.delivery_date, s.name supplier_name, (SELECT COUNT(*) FROM order_items i WHERE i.order_id = o.id) items,
      (SELECT COUNT(*) FROM delivery_items di JOIN deliveries d ON d.id = di.delivery_id WHERE d.order_id = o.id AND di.issue IN ('fehlt', 'beschaedigt', 'falsch') AND di.solved IS NULL) issues
    FROM orders o LEFT JOIN suppliers s ON s.id = o.supplier_id JOIN projects p ON p.id = o.project_id WHERE p.status = 'auftrag' AND p.order_done IS NULL ORDER BY COALESCE(o.delivery_date, '9999'), o.id`);
  const list = projects.map((p) => {
    const orders = rows.filter((o) => o.project_id === p.id);
    return { ...p, orders, progress: orderProgress(orders, orders.reduce((n, o) => n + o.issues, 0)) };
  });
  const byId = new Map(list.map((p) => [p.id, p]));
  const deliveries = rows.filter((o) => byId.has(o.project_id) && ['bestellt', 'unterwegs', 'teilweise'].includes(o.status)).map((o) => ({ ...o, supplier_name: o.supplier_name || 'Eigenes Lager', project_name: byId.get(o.project_id).name, customer_name: byId.get(o.project_id).customer_name, site: byId.get(o.project_id).site, late: Boolean(o.delivery_date && o.delivery_date < todayIso()) }));
  return { projects: list, deliveries };
}
r.get('/orders', (req, res) => res.json(runningOrders(req.user)));
r.get('/orders/:id', (req, res) => {
  const o = orderView(orderRow(req.params.id));
  const p = projectOf(o.project_id);
  res.json({ ...o, project: { id: p.id, name: p.name, site: p.site, customer_name: p.customer_name, contact_name: p.contact_name } });
});
export default r;
