// Benachrichtigungen: immer in der App (Glocke), auf Wunsch zusätzlich als Mitteilung auf dem Handy (Web-Push)
import { all, get, inBetrieb, inMain, insert, run, slugNow } from '../db.js';
import { linkBase } from '../betriebe.js';
import { HttpError, bad, todayIso } from '../util.js';
import { TEST } from '../testversion.js';

// Nur die Push-Dienste der Browser-Hersteller: Der Server ruft diese Adressen selbst auf
const HOSTS = [/(^|\.)googleapis\.com$/, /(^|\.)push\.services\.mozilla\.com$/, /(^|\.)push\.apple\.com$/, /(^|\.)notify\.windows\.com$/];
const okEndpoint = (e) => { try { const u = new URL(e); return u.protocol === 'https:' && !u.port && HOSTS.some((h) => h.test(u.hostname)); } catch { return false; } };
const secret = (key) => { const v = inMain(() => get('SELECT value FROM secrets WHERE key = ?', key))?.value; return v ? JSON.parse(v) : null; };
export const readSecret = secret;
export const writeSecret = (key, value) => inMain(() => run('INSERT INTO secrets(key, value) VALUES(?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', key, JSON.stringify(value)));

let lib = null;
const webpush = async () => (lib ||= (await import('web-push')).default);
export const useWebPush = (x) => { lib = x; }; // für Tests
/** Öffentlicher Schlüssel für die Anmeldung eines Geräts; das Schlüsselpaar entsteht beim ersten Mal. */
export async function pushKey() {
  if (TEST) return null;
  let k = secret('vapid');
  if (!k) { k = (await webpush()).generateVAPIDKeys(); if (secret('vapid')) k = secret('vapid'); else writeSecret('vapid', k); }
  return k.publicKey;
}
export function addDevice(userId, sub, origin) {
  if (!okEndpoint(sub?.endpoint) || typeof sub.keys?.p256dh !== 'string' || typeof sub.keys?.auth !== 'string' || JSON.stringify(sub).length > 3000) throw bad('Dieses Gerät kann keine Mitteilungen empfangen');
  if (/^https:\/\//.test(origin || '')) writeSecret('push_origin', origin);
  run('DELETE FROM push_devices WHERE endpoint = ?', sub.endpoint);
  insert('push_devices', { user_id: userId, endpoint: sub.endpoint, p256dh: sub.keys.p256dh, auth: sub.keys.auth });
}
export const dropDevice = (endpoint) => run('DELETE FROM push_devices WHERE endpoint = ?', String(endpoint || ''));

async function push(device, msg) {
  const k = secret('vapid');
  if (!k) return false;
  try {
    await (await webpush()).sendNotification({ endpoint: device.endpoint, keys: { p256dh: device.p256dh, auth: device.auth } }, JSON.stringify(msg), { TTL: 86400, timeout: 10000, vapidDetails: { subject: secret('push_origin') || 'https://emca.example', publicKey: k.publicKey, privateKey: k.privateKey } });
    return true;
  } catch (e) {
    if (e.statusCode === 404 || e.statusCode === 410) dropDevice(device.endpoint); // Gerät hat Mitteilungen abgeschaltet
    else console.warn(`Mitteilung nicht zugestellt (${e.statusCode || e.code || e.message})`);
    return false;
  }
}
const sendTo = (userId, msg) => (TEST ? [] : all('SELECT * FROM push_devices WHERE user_id = ?', userId).map((d) => push(d, { ...msg, url: `${linkBase()}${msg.url || '/'}` })));

/** key: dieselbe Meldung geht je Person nur einmal raus (Erinnerungen). */
export function notify(to, { kind, title, text = null, url = '/', key = null }) {
  for (const id of new Set([].concat(to).filter(Boolean))) {
    if (key && get('SELECT id FROM notifications WHERE user_id = ? AND key = ?', id, key)) continue;
    insert('notifications', { user_id: id, kind, title, text: text && String(text).slice(0, 300), url, key });
    sendTo(id, { title, text: text && String(text).slice(0, 160), url });
  }
}
export async function testPush(userId) {
  const sent = await Promise.all(sendTo(userId, { title: 'Emca', text: 'Mitteilungen funktionieren auf diesem Gerät.', url: '/' }));
  if (!sent.length) throw bad('Für Ihr Konto ist noch kein Gerät angemeldet');
  if (!sent.some(Boolean)) throw new HttpError(502, 'Der Mitteilungsdienst hat die Nachricht nicht angenommen. Bitte Mitteilungen aus- und wieder einschalten.');
}

// ---------- Empfänger ----------
export const office = (except) => all("SELECT id FROM users WHERE active = 1 AND password_hash IS NOT NULL AND role IN ('admin', 'innendienst') AND (own_only = 0 OR role = 'admin') AND id IS NOT ?", except ?? null).map((u) => u.id);
export const admins = () => all("SELECT id FROM users WHERE active = 1 AND password_hash IS NOT NULL AND role = 'admin'").map((u) => u.id);
/** Wer sich um das Projekt kümmert: Zuständiger, sonst das Büro. */
export function carers(projectId, except) {
  const o = get('SELECT u.id FROM projects p JOIN users u ON u.id = p.owner_id AND u.active = 1 WHERE p.id = ?', projectId);
  const list = o ? [o.id] : office();
  return list.filter((id) => id !== except);
}
/** Kunde im Kundenportal, falls das Projekt von dort kam. */
export function portalCustomer(projectId) {
  return get('SELECT r.user_id, r.id request_id, r.name FROM portal_bids b JOIN portal_requests r ON r.id = b.request_id WHERE b.project_id = ? AND b.is_house = 1', projectId);
}

// ---------- Tägliche Erinnerungen ----------
const lastRun = new Map();
/** Termine von heute und morgen. Läuft im Hintergrund und beim Öffnen der Übersicht; jede Erinnerung kommt nur einmal. */
export function remind(force = false) {
  const now = new Date();
  if (!force && (now.getHours() < 6 || now - (lastRun.get(slugNow()) || 0) < 10 * 60e3)) return;
  lastRun.set(slugNow(), now);
  const today = todayIso(); const tomorrow = todayIso(1);
  const word = (d) => (d === today ? 'heute' : 'morgen');
  for (const p of all("SELECT p.id, p.name, p.due_date, c.name customer FROM projects p LEFT JOIN customers c ON c.id = p.customer_id WHERE p.due_date IN (?, ?) AND p.status NOT IN ('versendet', 'nachfassen', 'auftrag', 'verloren')", today, tomorrow)) notify(carers(p.id), { kind: 'termin', title: `Abgabe ${word(p.due_date)}: ${p.name}`, text: p.customer, url: `/projekte/${p.id}`, key: `abgabe:${p.id}:${p.due_date}:${word(p.due_date)}` });
  for (const f of all("SELECT f.id, f.due_date, p.id pid, p.name, c.name customer FROM followups f JOIN projects p ON p.id = f.project_id LEFT JOIN customers c ON c.id = p.customer_id WHERE f.status = 'offen' AND f.due_date = ?", today)) notify(carers(f.pid), { kind: 'termin', title: `Heute nachfassen: ${f.name}`, text: f.customer, url: `/projekte/${f.pid}?tab=angebot`, key: `nachfassen:${f.id}:${f.due_date}` });
  for (const n of all("SELECT * FROM field_notes WHERE status != 'erledigt' AND due_date IN (?, ?)", today, tomorrow)) notify(n.assignee_id || office(), { kind: 'termin', title: `Übergabe bis ${word(n.due_date)}: ${n.customer_name || n.topic}`, text: n.text || n.topic, url: '/uebergaben', key: `uebergabe:${n.id}:${n.due_date}:${word(n.due_date)}` });
  for (const o of all("SELECT o.*, p.name project FROM orders o JOIN projects p ON p.id = o.project_id WHERE o.status IN ('bestellt', 'unterwegs', 'teilweise') AND o.delivery_date IN (?, ?)", today, tomorrow)) notify(carers(o.project_id), { kind: 'lieferung', title: `Lieferung ${word(o.delivery_date)}: ${o.project}`, url: `/projekte/${o.project_id}?tab=auftrag`, key: `lieferung:${o.id}:${o.delivery_date}:${word(o.delivery_date)}` });
  for (const o of all("SELECT o.*, p.name project FROM orders o JOIN projects p ON p.id = o.project_id WHERE o.status IN ('bestellt', 'unterwegs', 'teilweise') AND o.delivery_date < ? AND o.delivery_date >= ?", today, todayIso(-14))) notify(carers(o.project_id), { kind: 'lieferung', title: `Lieferung überfällig: ${o.project}`, url: `/projekte/${o.project_id}?tab=auftrag`, key: `spaet:${o.id}:${o.delivery_date}` });
}
/** Hintergrundlauf für alle Betriebe. */
export function startReminders(slugs) {
  const run1 = () => { for (const s of ['', ...slugs()]) { try { inBetrieb(s, () => remind()); } catch (e) { console.error(e); } } };
  setInterval(run1, 15 * 60e3).unref();
  setTimeout(run1, 5000).unref();
}
