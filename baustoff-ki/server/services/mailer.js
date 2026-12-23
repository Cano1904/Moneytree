// Eigener Mailversand, nur für Links zum Zurücksetzen des Passworts. Angebote und Anfragen verschickt weiterhin der Benutzer selbst.
import { readSecret, writeSecret } from './notify.js';
import { bad } from '../util.js';
import { TEST } from '../testversion.js';

export const mailConfig = () => (TEST ? null : readSecret('smtp'));
export const mailReady = () => Boolean(mailConfig()?.host);
export const publicMailConfig = () => { const c = mailConfig(); return c ? { host: c.host, port: c.port, user: c.user, from: c.from, has_pass: Boolean(c.pass) } : null; };

export function saveMailConfig(b, origin) {
  const old = mailConfig();
  const host = String(b.host || '').trim();
  if (!host) return writeSecret('smtp', null);
  if (!/^[a-z0-9.-]+$/i.test(host)) throw bad('Mailserver: bitte nur den Namen eintragen, z. B. smtp.firma.de');
  const port = Number(b.port) || 587;
  if (![25, 465, 587, 2525].includes(port)) throw bad('Port: üblich sind 587 oder 465');
  if (!/^[^@\s<>]+@[^@\s<>]+\.[^@\s<>]+$/.test(String(b.from || ''))) throw bad('Bitte eine gültige Absender-Adresse angeben');
  // Gespeichertes Passwort nur für denselben Server und Benutzer weiterverwenden
  const pass = b.pass || (old && old.host === host && old.user === (b.user || '') ? old.pass : '');
  return writeSecret('smtp', { host, port, user: String(b.user || ''), pass, from: b.from, origin });
}
export async function sendMail({ to, subject, text }) {
  const c = mailConfig();
  if (!c?.host) throw bad('Es ist noch kein Mailversand eingerichtet');
  const nodemailer = (await import('nodemailer')).default;
  const t = nodemailer.createTransport({ host: c.host, port: c.port, secure: c.port === 465, requireTLS: c.port !== 465 && !['localhost', '127.0.0.1'].includes(c.host), auth: c.user ? { user: c.user, pass: c.pass } : undefined, connectionTimeout: 10000, greetingTimeout: 10000, socketTimeout: 15000 });
  try { await t.sendMail({ from: c.from, to, subject, text }); } catch (e) { throw bad(`Der Mailserver hat abgelehnt: ${e.message}`); }
}
