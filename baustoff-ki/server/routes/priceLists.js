// Preislisten der Lieferanten: Datei prüfen (Vorschau), nach Bestätigung speichern, wieder löschen
import { Router } from 'express';
import { all, get, insert, run, tx, audit } from '../db.js';
import { bad, must, uid } from '../util.js';
import { fixName, upload } from './projects.js';
import { COLUMNS, readPriceList } from '../services/priceList.js';

const r = Router();
const LIST = 'SELECT l.*, s.name supplier_name FROM price_lists l JOIN suppliers s ON s.id = l.supplier_id';
r.get('/price-lists', (req, res) => res.json(all(`${LIST} ORDER BY s.name, l.id DESC`)));
r.get('/price-lists/:id/items', (req, res) => res.json(all('SELECT * FROM price_list_items WHERE list_id = ? AND (text LIKE ? OR article_no LIKE ?) ORDER BY id LIMIT 200', req.params.id, ...Array(2).fill(`%${req.query.q || ''}%`))));
/** save=1 speichert, sonst nur Vorschau. Die Datei kommt beide Male mit, damit nichts halb Fertiges liegen bleibt. */
r.post('/price-lists', upload.array('files', 12), async (req, res) => {
  const b = req.body || {};
  if (!req.files?.length) throw bad('Bitte eine Datei auswählen');
  let map; try { map = b.map ? JSON.parse(b.map) : undefined; } catch { throw bad('Ungültige Spaltenauswahl'); }
  let out;
  try { out = await readPriceList(req.files.map((f) => ({ name: fixName(f), buf: f.buffer })), { map }); } catch (e) { throw bad(/zip|central directory/i.test(e.message) ? 'Die Datei konnte nicht geöffnet werden' : e.message); }
  if (b.save !== '1') return res.json({ ...out, items: out.items.slice(0, 12), count: out.items.length, labels: COLUMNS });
  const s = must(get('SELECT id, name FROM suppliers WHERE id = ?', b.supplier_id), 'Lieferant');
  if (!out.items.length) throw bad('In der Datei wurden keine Preise gefunden');
  for (const d of [b.valid_until, b.valid_from]) if (d && !/^\d{4}-\d{2}-\d{2}$/.test(d)) throw bad('Ungültiges Datum');
  const id = tx(() => {
    if (b.replace === '1') run('DELETE FROM price_lists WHERE supplier_id = ?', s.id);
    const lid = insert('price_lists', { supplier_id: s.id, name: String(b.name || '').trim().slice(0, 150) || fixName(req.files[0]), format: out.format, valid_from: b.valid_from || out.info.valid_from || null, valid_until: b.valid_until || null, count: out.items.length, created_by: uid(req) });
    for (const i of out.items) run('INSERT INTO price_list_items (list_id, article_no, text, unit, price, group_name) VALUES (?,?,?,?,?,?)', lid, i.article_no, i.text, i.unit || null, i.price, i.group_name);
    return lid;
  });
  audit({ userId: uid(req), entity: 'price_list', entityId: id, action: 'Preisliste eingelesen', details: { supplier: s.name, count: out.items.length } });
  return res.json({ id, count: out.items.length });
});
r.delete('/price-lists/:id', (req, res) => { run('DELETE FROM price_lists WHERE id = ?', req.params.id); res.json({ ok: true }); });
export default r;
