// Übergaben: Der Außendienst meldet von unterwegs (Foto, Sprache, Text), der Innendienst arbeitet ab und fragt zurück.
import { Router } from 'express';
import { all, get, insert, update, run, tx, audit } from '../db.js';
import { bad, must, uid, saveDocument, readDocument, nextProjectNumber } from '../util.js';
import { mimeFor } from '../services/extract.js';
import { fixName, upload } from './projects.js';
import { createLv, importLv } from './lv.js';
import { NOTE_STATUS, TOPICS } from '../../shared/fieldNote.js';
import { phaseOf } from '../../shared/status.js';

import { notify, office } from '../services/notify.js';
import { ownNotes } from '../rights.js';

const r = Router();
const cut = (v, n) => String(v ?? '').trim().slice(0, n) || null;
const note = (id) => must(get('SELECT * FROM field_notes WHERE id = ?', id), 'Übergabe');
const BASE = `SELECT n.*, a.name author_name, a.phone author_phone, s.name assignee_name, COALESCE(c.name, n.customer_name) customer, c.phone customer_phone, p.name project_name, p.status project_status
  FROM field_notes n LEFT JOIN users a ON a.id = n.user_id LEFT JOIN users s ON s.id = n.assignee_id LEFT JOIN customers c ON c.id = n.customer_id LEFT JOIN projects p ON p.id = n.project_id`;
function view(n, me) {
  const mine = n.user_id === me;
  const messages = all('SELECT m.id, m.user_id, m.text, m.created_at, u.name FROM field_messages m LEFT JOIN users u ON u.id = m.user_id WHERE m.note_id = ? ORDER BY m.id', n.id);
  const { project_status: ps, ...rest } = n;
  return {
    ...rest, mine, messages, project_phase: ps ? phaseOf(ps) : null,
    unread: messages.filter((m) => m.user_id !== me && (mine ? m.id > n.author_seen : m.user_id === n.user_id && m.id > n.office_seen)).length,
    files: all('SELECT d.id, d.filename, d.mime, d.size FROM field_note_files f JOIN documents d ON d.id = f.document_id WHERE f.note_id = ? ORDER BY d.id', n.id),
  };
}
const one = (req, id) => view(get(`${BASE} WHERE n.id = ?`, id), req.user.id);

/** Neue Antwort für diesen Benutzer (drei Platzhalter: jeweils seine Id). */
const UNREAD = 'EXISTS (SELECT 1 FROM field_messages m WHERE m.note_id = n.id AND m.user_id IS NOT ? AND ((n.user_id = ? AND m.id > n.author_seen) OR (n.user_id IS NOT ? AND m.user_id = n.user_id AND m.id > n.office_seen)))';
r.get('/field-notes', (req, res) => {
  const done = req.query.done === '1';
  res.json(all(`${BASE} WHERE ${done ? "n.status = 'erledigt'" : `(n.status != 'erledigt' OR ${UNREAD})`} ${req.query.mine === '1' ? 'AND n.user_id = ?' : ''} AND ${ownNotes(req.user)} ORDER BY ${done ? 'n.done_at DESC' : "COALESCE(n.due_date, '9999'), n.id"} LIMIT 200`, ...(done ? [] : [req.user.id, req.user.id, req.user.id]), ...(req.query.mine === '1' ? [req.user.id] : [])).map((n) => view(n, req.user.id)));
});
/** Zahlen für Menü und Übersicht: offene Arbeit fürs Büro, neue Antworten für den Absender. */
export const fieldCounts = (u) => ({
  open: get(`SELECT COUNT(*) n FROM field_notes n WHERE n.status = 'offen' AND n.user_id IS NOT ? AND ${ownNotes(u)}`, u.id).n,
  replies: get(`SELECT COUNT(*) n FROM field_notes n WHERE ${UNREAD} AND ${ownNotes(u)}`, u.id, u.id, u.id).n,
});
r.get('/field-counts', (req, res) => res.json(fieldCounts(req.user)));
r.post('/field-notes', upload.array('files', 12), (req, res) => {
  const b = req.body || {};
  const files = req.files || [];
  const text = cut(b.text, 5000);
  if (!text && !files.length) throw bad('Bitte ein Foto, eine Sprachnachricht oder kurzen Text hinzufügen');
  if (b.due_date && !/^\d{4}-\d{2}-\d{2}$/.test(b.due_date)) throw bad('Ungültiges Datum');
  const name = cut(b.customer_name, 200);
  const cust = b.customer_id ? must(get('SELECT id, name FROM customers WHERE id = ?', b.customer_id), 'Kunde') : name && get('SELECT id, name FROM customers WHERE name = ? COLLATE NOCASE', name);
  const project = b.project_id ? must(get('SELECT id FROM projects WHERE id = ?', b.project_id), 'Projekt') : null;
  const id = insert('field_notes', { user_id: uid(req), customer_id: cust?.id ?? null, customer_name: cust?.name ?? name, topic: TOPICS.includes(b.topic) ? b.topic : 'Sonstiges', text, due_date: b.due_date || null, project_id: project?.id ?? null });
  for (const f of files) {
    const filename = fixName(f);
    const mime = f.mimetype && f.mimetype !== 'application/octet-stream' ? f.mimetype : mimeFor(filename);
    insert('field_note_files', { note_id: id, document_id: saveDocument({ buf: f.buffer, filename, mime, projectId: project?.id ?? null, category: 'anhang', note: 'vom Außendienst', userId: uid(req) }) });
  }
  audit({ userId: uid(req), projectId: project?.id ?? null, entity: 'field_note', entityId: id, action: 'Übergabe ans Büro' });
  notify(office(uid(req)), { kind: 'uebergabe', title: `Neue Übergabe von ${req.user.name}`, text: [cust?.name ?? name, b.topic, text].filter(Boolean).join(' · '), url: '/uebergaben' });
  res.json(one(req, id));
});
const markSeen = (n, req) => run(`UPDATE field_notes SET ${n.user_id === req.user.id ? 'author_seen' : 'office_seen'} = COALESCE((SELECT MAX(id) FROM field_messages WHERE note_id = ?), 0) WHERE id = ?`, n.id, n.id);
r.patch('/field-notes/:id', (req, res) => {
  const n = note(req.params.id);
  const { status, assignee_id: who } = req.body || {};
  const set = {};
  if (status !== undefined) { if (!NOTE_STATUS[status]) throw bad('Unbekannter Status'); set.status = status; set.done_at = status === 'erledigt' ? new Date().toISOString() : null; }
  if (who !== undefined) { set.assignee_id = who ? must(get("SELECT id FROM users WHERE id = ? AND active = 1 AND role != 'kunde'", who), 'Mitarbeiter').id : null; if (who && n.status === 'offen' && !set.status) set.status = 'in_arbeit'; }
  update('field_notes', n.id, set);
  if (status === 'erledigt') markSeen(n, req);
  if (who && Number(who) !== uid(req) && Number(who) !== n.assignee_id) notify(who, { kind: 'uebergabe', title: `Übergabe für Sie: ${n.customer_name || n.topic}`, text: n.text, url: '/uebergaben' });
  if (status === 'erledigt' && n.status !== 'erledigt' && n.user_id !== uid(req)) notify(n.user_id, { kind: 'uebergabe', title: `Erledigt: ${n.customer_name || n.topic}`, text: `${req.user.name} hat Ihre Übergabe abgeschlossen.`, url: '/uebergaben' });
  res.json(one(req, n.id));
});
r.post('/field-notes/:id/messages', (req, res) => {
  const n = note(req.params.id);
  const text = cut(req.body?.text, 2000);
  if (!text) throw bad('Bitte Text eingeben');
  const id = insert('field_messages', { note_id: n.id, user_id: uid(req), text });
  run(`UPDATE field_notes SET ${n.user_id === req.user.id ? 'author_seen' : 'office_seen'} = ? WHERE id = ?`, id, n.id);
  notify(n.user_id === uid(req) ? n.assignee_id || office(uid(req)) : n.user_id, { kind: 'uebergabe', title: `Antwort von ${req.user.name}`, text, url: '/uebergaben' });
  res.json(one(req, n.id));
});
r.post('/field-notes/:id/seen', (req, res) => {
  markSeen(note(req.params.id), req);
  res.json({ ok: true });
});
/** Aus der Übergabe wird ein LV: Kunde, Fotos und Notiz wandern in die Projektakte, auf Wunsch wird eine Datei gleich eingelesen. */
r.post('/field-notes/:id/project', async (req, res) => {
  const n = note(req.params.id);
  if (n.project_id) throw bad('Dazu gibt es schon ein LV');
  const b = req.body || {};
  const name = cut(b.name, 200);
  if (!name) throw bad('Bitte das Bauvorhaben benennen');
  const docs = all('SELECT document_id id FROM field_note_files WHERE note_id = ?', n.id).map((d) => d.id);
  const lvDoc = b.document_id ? docs.find((d) => d === Number(b.document_id)) : null;
  if (b.document_id && !lvDoc) throw bad('Datei gehört nicht zu dieser Übergabe');
  const custName = n.customer_name || cut(b.customer_name, 200);
  if (!n.customer_id && !custName) throw bad('Bitte den Kunden angeben');
  const projectId = tx(() => {
    const customer = n.customer_id || get('SELECT id FROM customers WHERE name = ? COLLATE NOCASE', custName)?.id || insert('customers', { name: custName });
    const c = get('SELECT * FROM customers WHERE id = ?', customer);
    const pid = insert('projects', { number: nextProjectNumber(), name, customer_id: customer, contact_name: c.contact, contact_email: c.email, contact_phone: c.phone, mode: 'galabau', due_date: n.due_date, owner_id: uid(req) });
    if (n.text) insert('notes', { project_id: pid, kind: 'notiz', text: `Außendienst: ${n.text}`, created_by: n.user_id });
    for (const d of docs) run('UPDATE documents SET project_id = ? WHERE id = ?', pid, d);
    update('field_notes', n.id, { project_id: pid, customer_id: customer, status: 'erledigt', done_at: new Date().toISOString(), assignee_id: n.assignee_id || uid(req) });
    return pid;
  });
  markSeen(n, req);
  audit({ userId: uid(req), projectId, entity: 'project', entityId: projectId, action: 'aus Übergabe des Außendienstes angelegt' });
  if (n.user_id !== uid(req)) notify(n.user_id, { kind: 'uebergabe', title: `LV angelegt: ${name}`, text: `${req.user.name} arbeitet an Ihrer Übergabe.`, url: `/projekte/${projectId}` });
  let error = null; let out = {};
  if (lvDoc) {
    const { doc, buf } = readDocument(lvDoc);
    run("UPDATE documents SET category = 'lv_original' WHERE id = ?", lvDoc);
    try { out = await importLv({ projectId, buf, filename: doc.filename, mime: doc.mime, docId: lvDoc, userId: uid(req) }); } catch (e) { error = e.message; }
  }
  if (!out.lvId) createLv({ projectId, name: 'LV', format: 'manuell', parseMethod: 'manuell', parseInfo: {}, positions: [], userId: uid(req) });
  res.json({ project_id: projectId, count: out.count ?? 0, warnings: [...(out.info?.warnings || []), ...(error ? [error] : [])] });
});
r.delete('/field-notes/:id', (req, res) => {
  const n = note(req.params.id);
  if (n.user_id !== req.user.id && req.user.role !== 'admin') throw bad('Nur der Absender kann eine Übergabe löschen');
  if (n.project_id) throw bad('Dazu gibt es schon ein LV');
  tx(() => { run('DELETE FROM documents WHERE project_id IS NULL AND id IN (SELECT document_id FROM field_note_files WHERE note_id = ?)', n.id); run('DELETE FROM field_notes WHERE id = ?', n.id); });
  res.json({ ok: true });
});
export default r;
