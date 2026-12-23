// Meldungen (Glocke) und Mitteilungen aufs Handy – für Mitarbeiter und Kunden gleich
import { Router } from 'express';
import { all, get, run } from '../db.js';
import { bad } from '../util.js';
import { limitPerHour, requireAuth } from '../auth.js';
import { addDevice, dropDevice, pushKey, testPush } from '../services/notify.js';

const r = Router();
r.get('/notifications', requireAuth, (req, res) => res.json({
  unread: get('SELECT COUNT(*) n FROM notifications WHERE user_id = ? AND read_at IS NULL', req.user.id).n,
  list: all('SELECT id, kind, title, text, url, created_at, read_at FROM notifications WHERE user_id = ? ORDER BY id DESC LIMIT 60', req.user.id),
  devices: get('SELECT COUNT(*) n FROM push_devices WHERE user_id = ?', req.user.id).n,
}));
r.post('/notifications/read', requireAuth, (req, res) => {
  const id = Number(req.body?.id) || null;
  run(`UPDATE notifications SET read_at = CURRENT_TIMESTAMP WHERE user_id = ? AND read_at IS NULL ${id ? 'AND id = ?' : ''}`, req.user.id, ...(id ? [id] : []));
  res.json({ ok: true });
});
r.get('/push/key', requireAuth, async (req, res) => res.json({ key: await pushKey() }));
r.post('/push', requireAuth, (req, res) => {
  if (get('SELECT COUNT(*) n FROM push_devices WHERE user_id = ?', req.user.id).n >= 10) throw bad('Zu viele Geräte. Bitte auf einem anderen Gerät ausschalten.');
  addDevice(req.user.id, req.body?.subscription, req.get('origin'));
  res.json({ ok: true });
});
r.delete('/push', requireAuth, (req, res) => { if (get('SELECT id FROM push_devices WHERE endpoint = ? AND user_id = ?', String(req.body?.endpoint || ''), req.user.id)) dropDevice(req.body.endpoint); res.json({ ok: true }); });
r.post('/push/test', requireAuth, async (req, res) => { limitPerHour(`push:${req.user.id}`, 10); await testPush(req.user.id); res.json({ ok: true }); });
export default r;
