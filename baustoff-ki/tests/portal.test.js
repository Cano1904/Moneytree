// Kundenportal: Trennung der Zugriffe, LV an Händler schicken, Preise abgeben, vergleichen, zusagen
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { compareBids, knownPrices } from '../shared/compare.js';
import { parseList } from '../shared/listParser.js';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'emca-portal-'));
process.env.DATA_DIR = tmp;
delete process.env.ANTHROPIC_API_KEY;
const { app } = await import('../server/index.js');
let server, base, staff, huber, meier;
const raw = (ck, method, url, body) => fetch(base + url, { method, headers: { cookie: ck || '', ...(!body || body instanceof FormData ? {} : { 'content-type': 'application/json' }) }, body: body instanceof FormData ? body : body && JSON.stringify(body) });
const call = async (...a) => { const r = await raw(...a); const d = await r.json(); assert.ok(r.ok, `${a[1]} ${a[2]} → ${r.status} ${d.error || ''}`); return d; };
const status = async (...a) => (await raw(...a)).status;
const login = async (url, body) => { const r = await raw(null, 'POST', url, body); assert.ok(r.ok, `${url} ${r.status} ${JSON.stringify(await r.clone().json())}`); return r.headers.get('set-cookie').split(';')[0]; };
const kunde = (email, extra = {}) => login('/auth/register-customer', { name: 'Kai Kunde', company: 'Garten Huber', email, password: 'geheim123', ...extra });
const upload = async (ck, rows = ['0010;Betonpflaster 20/10/8 grau;100;m²', '0020;Bordstein 8/20/100;40;m', '0030;Fugensand;5;Sack']) => {
  const fd = new FormData();
  fd.append('name', 'Hofeinfahrt'); fd.append('file', new Blob([`Pos;Kurztext;Menge;Einheit\n${rows.join('\n')}\n`]), 'lv.csv');
  return (await call(ck, 'POST', '/portal/requests', fd)).id;
};
before(async () => {
  server = app.listen(0); await new Promise((r) => server.once('listening', r)); base = `http://127.0.0.1:${server.address().port}/api`;
});
after(() => { server.close(); fs.rmSync(tmp, { recursive: true, force: true }); });

test('Kundenkonto wird nie Administrator und kommt nicht in den Arbeitsbereich', async () => {
  assert.equal(await status(null, 'POST', '/auth/register-customer', { name: 'X', email: 'x@x.de', password: 'geheim123' }), 403, 'ohne eingerichteten Händler keine Kundenkonten');
  staff = await login('/auth/register', { name: 'Anna Admin', email: 'anna@firma.de', password: 'geheim123' });
  huber = await kunde('huber@garten.de', { role: 'admin' });
  meier = await kunde('meier@garten.de');
  assert.equal((await call(huber, 'GET', '/auth/status')).user.role, 'kunde');
  for (const u of ['/dashboard', '/customers', '/projects', '/settings', '/users', '/prices', '/suppliers', '/search?q=a', '/documents/1/download', '/backup', '/portal-users']) assert.equal(await status(huber, 'GET', u), 403, u);
  assert.equal(await status(huber, 'POST', '/projects', { name: 'x' }), 403);
  assert.equal(await status(staff, 'GET', '/portal/overview'), 403, 'Mitarbeiter sehen den Kundenbereich nicht');
  assert.equal(await status(null, 'GET', '/portal/overview'), 401);
  const users = await call(staff, 'GET', '/users');
  assert.equal(users.length, 1, 'Kunden stehen nicht im Team');
  const id = (await call(staff, 'GET', '/portal-users'))[0].id;
  assert.equal(await status(staff, 'PATCH', `/users/${id}`, { role: 'admin' }), 400, 'Kundenkonto lässt sich nicht hochstufen');
});

test('Ablauf: LV hochladen, an drei Händler schicken, vergleichen, zusagen', async () => {
  const id = await upload(huber);
  let d = await call(huber, 'GET', `/portal/requests/${id}`);
  assert.equal(d.positions.length, 3);
  assert.equal(await status(meier, 'GET', `/portal/requests/${id}`), 404, 'fremdes LV');
  assert.equal(await status(meier, 'PATCH', `/portal/positions/${d.positions[0].id}`, { qty: 1 }), 404);
  assert.ok(!(await call(staff, 'GET', '/search?q=lv.csv')).sections.length, 'Entwurf ist für den Händler unsichtbar');

  await call(huber, 'POST', '/portal/dealers', { name: 'Baustoffe Nord', email: 'info@nord.de' });
  const dealers = await call(huber, 'POST', '/portal/dealers', { name: 'Baustoffe Süd' });
  assert.equal(await status(meier, 'POST', `/portal/requests/${await upload(meier)}/send`, { dealers: [dealers[0].id] }), 404, 'fremde Händleradresse');
  d = await call(huber, 'POST', `/portal/requests/${id}/send`, { house: true, dealers: dealers.map((x) => x.id), deadline: '2999-01-01', note: 'Bitte frei Baustelle' });
  assert.equal(d.status, 'angefragt');
  assert.equal(d.bids.length, 3);
  assert.equal(await status(huber, 'PATCH', `/portal/positions/${d.positions[0].id}`, { qty: 5 }), 400, 'Mengen stehen nach dem Versand fest');
  const [house, nord, sued] = d.bids;
  assert.equal(house.status, 'zugestellt');
  assert.equal(house.token, null);

  // Fremder Händler über Link, ohne Konto
  const page = await call(null, 'GET', `/public/bid/${nord.token}`);
  assert.equal(page.positions.length, 3);
  assert.ok(!JSON.stringify(page).includes('Süd') && !JSON.stringify(page).includes(sued.token), 'Händler erfahren nichts voneinander');
  assert.equal(await status(null, 'GET', '/public/bid/aaaaaaaaaaaaaaaaaaaaaaaaaaaa'), 404);
  const [a, b, c] = d.positions.map((p) => p.id);
  await call(null, 'PUT', `/public/bid/${nord.token}`, { items: { [a]: { price: 18 } } });
  d = await call(huber, 'GET', `/portal/requests/${id}`);
  assert.equal(d.bids[1].status, 'angesehen');
  assert.equal(d.bids[1].items, undefined, 'Zwischenstand bleibt beim Händler');
  assert.equal(await status(null, 'PUT', `/public/bid/${nord.token}`, { submit: true, items: { [a]: { price: -1 } } }), 400);
  await call(null, 'PUT', `/public/bid/${nord.token}`, { submit: true, items: { [a]: { price: 18 }, [b]: { price: 9 }, [c]: { price: 12 }, 999999: { price: 1 } }, bid: { freight: 80, delivery_time: '1 Woche' } });
  await call(null, 'PUT', `/public/bid/${sued.token}`, { submit: true, items: { [a]: { price: 17 }, [b]: { price: 11 } } });

  // Eigenes Haus: kommt als Projekt an, Preise werden erst mit „gesendet“ sichtbar, ohne Einkaufspreise
  const p = (await call(staff, 'GET', '/projects')).find((x) => x.source === 'portal');
  assert.equal(p.customer_name, 'Garten Huber');
  assert.equal(p.due_date, '2999-01-01');
  const proj = await call(staff, 'GET', `/projects/${p.id}`);
  const lvId = proj.lvs[0].id;
  const lv = await call(staff, 'GET', `/lvs/${lvId}`);
  const leer = await call(staff, 'POST', `/projects/${p.id}/offers`, { lv_id: lvId, parts: [{ type: 'lv_generated' }] });
  assert.equal(await status(staff, 'POST', `/offers/${leer.id}/sent`, { portal: true }), 400, 'ohne Preis keine Freigabe');
  await call(staff, 'POST', `/lvs/${lvId}/quick`, { items: lv.positions.map((x, i) => ({ id: x.id, ek: [15, 8, 10][i], markup_pct: 10 })) });
  const offer = await call(staff, 'POST', `/projects/${p.id}/offers`, { lv_id: lvId, parts: [{ type: 'lv_generated' }] });
  await call(staff, 'POST', `/lvs/${lvId}/quick`, { items: [{ id: lv.positions[0].id, ek: 99 }] });
  assert.equal((await call(huber, 'GET', `/portal/requests/${id}`)).bids[0].items, undefined);
  assert.equal((await call(staff, 'POST', `/offers/${offer.id}/sent`, {})).published, true);
  d = await call(huber, 'GET', `/portal/requests/${id}`);
  assert.equal(d.bids[0].items[a].price, 16.5, 'Preis aus dem gesendeten Angebot, nicht aus der späteren Änderung');
  assert.ok(!/"ek"|markup|margin/.test(JSON.stringify(d)));
  assert.equal((await raw(huber, 'GET', `/portal/bids/${house.id}/pdf`)).status, 200);
  assert.equal(await status(meier, 'GET', `/portal/bids/${house.id}/pdf`), 404);
  assert.equal((await raw(huber, 'GET', `/portal/requests/${id}/export`)).status, 200);

  const ov = await call(huber, 'GET', '/portal/overview');
  assert.deepEqual([ov.requests[0].submitted, ov.requests[0].fresh], [3, 3]);
  // Zusage an Nord → beim eigenen Haus verloren, ohne den Namen zu nennen
  assert.equal(await status(meier, 'POST', `/portal/requests/${id}/award`, { bid_id: nord.id }), 404);
  d = await call(huber, 'POST', `/portal/requests/${id}/award`, { bid_id: nord.id });
  assert.equal(d.status, 'vergeben');
  const after = await call(staff, 'GET', `/projects/${p.id}`);
  assert.equal(after.status, 'verloren');
  assert.equal(after.followups.filter((f) => f.status === 'offen').length, 0);
  assert.ok(!JSON.stringify(after).includes('Nord'));
  assert.equal((await call(null, 'GET', `/public/bid/${nord.token}`)).result, 'zusage');
  assert.equal((await call(null, 'GET', `/public/bid/${sued.token}`)).result, 'absage');
  assert.equal(await status(null, 'PUT', `/public/bid/${sued.token}`, { submit: true, items: { [a]: { price: 1 } } }), 400, 'nach der Vergabe keine Preise mehr');

  // Nochmal anfragen: Kopie ist wieder bearbeitbar und kennt die früheren Preise des Kunden
  const copy = await call(huber, 'POST', `/portal/requests/${id}/copy`);
  const n = await call(huber, 'GET', `/portal/requests/${copy.id}`);
  assert.equal(n.status, 'entwurf');
  assert.deepEqual([n.known[n.positions[0].id].min, n.known[n.positions[0].id].max], [16.5, 18]);
});

test('Rückfragen, Absage und Zusage an das eigene Haus', async () => {
  const id = await upload(meier);
  const dealers = await call(meier, 'POST', '/portal/dealers', { name: 'Kies Karl' });
  let d = await call(meier, 'POST', `/portal/requests/${id}/send`, { house: true, dealers: [dealers[0].id] });
  const [house, karl] = d.bids;
  const p = (await call(staff, 'GET', '/projects')).find((x) => x.source === 'portal' && x.status !== 'verloren');
  assert.match(p.customer_name, /Kundenportal/, 'gleicher Firmenname wird nicht ungeprüft zusammengelegt');
  await call(meier, 'POST', `/portal/bids/${house.id}/messages`, { text: 'Geht auch anthrazit?' });
  assert.equal((await call(staff, 'GET', '/dashboard')).todo.find((x) => x.id === p.id).portal_unread, 1);
  const s = await call(staff, 'POST', `/projects/${p.id}/portal/messages`, { text: 'Ja, gleicher Preis.' });
  assert.equal(s.messages.length, 2);
  await call(null, 'POST', `/public/bid/${karl.token}/messages`, { text: 'Welche Körnung?' });
  await call(null, 'POST', `/public/bid/${karl.token}/decline`, { note: 'Keine Kapazität' });
  d = await call(meier, 'GET', `/portal/requests/${id}`);
  assert.deepEqual(d.bids.map((b) => b.unread), [1, 1]);
  assert.equal(d.bids[1].status, 'abgesagt');
  assert.equal(await status(huber, 'POST', `/portal/bids/${house.id}/messages`, { text: 'x' }), 404);
  assert.equal(await status(meier, 'POST', `/portal/requests/${id}/award`, { bid_id: karl.id }), 400);
  const lvId = (await call(staff, 'GET', `/projects/${p.id}`)).lvs[0].id;
  const lv = await call(staff, 'GET', `/lvs/${lvId}`);
  await call(staff, 'POST', `/lvs/${lvId}/quick`, { items: lv.positions.map((x) => ({ id: x.id, ek: 10 })) });
  const o = await call(staff, 'POST', `/projects/${p.id}/offers`, { lv_id: lvId, parts: [{ type: 'lv_generated' }] });
  await call(staff, 'POST', `/offers/${o.id}/sent`, { portal: true });
  await call(meier, 'POST', `/portal/requests/${id}/award`, { bid_id: house.id });
  assert.equal((await call(staff, 'GET', `/projects/${p.id}`)).status, 'auftrag');
});

test('Einladung verbindet das Konto mit der vorhandenen Kundenakte; Konto löschen räumt auf', async () => {
  const c = await call(staff, 'POST', '/customers', { name: 'Stadtgrün GmbH', email: 'info@stadtgruen.de' });
  const { code } = await call(staff, 'POST', `/customers/${c.id}/invite`);
  assert.equal((await call(null, 'GET', `/auth/invite/${code}`)).name, 'Stadtgrün GmbH');
  const ck = await kunde('info@stadtgruen.de', { company: 'Stadtgrün GmbH', invite: code });
  assert.equal(await status(null, 'GET', `/auth/invite/${code}`), 404, 'Einladung gilt nur einmal');
  const { id } = await call(ck, 'POST', '/portal/requests', { name: 'Liste', text: '80 m² Betonpflaster 20/10/8 grau\nRandstein 8/20/100 - 40 m' });
  const d = await call(ck, 'POST', `/portal/requests/${id}/send`, { house: true });
  assert.deepEqual(d.positions.map((p) => [p.qty, p.unit]), [[80, 'm²'], [40, 'm']]);
  assert.equal((await call(staff, 'GET', `/customers/${c.id}`)).projects.length, 1);
  assert.equal(await status(ck, 'DELETE', '/portal/me', { password: 'falsch' }), 400);
  await call(ck, 'DELETE', '/portal/me', { password: 'geheim123' });
  assert.equal(await status(ck, 'GET', '/portal/overview'), 401);
  assert.equal((await call(staff, 'GET', `/customers/${c.id}`)).projects.length, 1, 'Vorgang beim Händler bleibt');
});

test('Abgeschaltetes Portal', async () => {
  await call(staff, 'PUT', '/settings', { portal_enabled: false });
  assert.equal(await status(huber, 'GET', '/portal/overview'), 403);
  assert.equal(await status(null, 'POST', '/auth/register-customer', { name: 'N', email: 'n@n.de', password: 'geheim123' }), 403);
  await call(staff, 'PUT', '/settings', { portal_enabled: true });
});

test('Vergleich rechnet fair: fehlende Preise zählen nicht als billig', () => {
  const pos = [{ id: 1, qty: 10, pos_type: 'N' }, { id: 2, qty: 2, pos_type: 'N' }, { id: 3, qty: 1, pos_type: 'B' }, { id: 4, qty: null, pos_type: 'N' }, { id: 5, pos_type: 'T' }];
  const c = compareBids(pos, [
    { id: 'a', name: 'A', freight: 10, items: { 1: { price: 5 }, 2: { price: 100 }, 3: { price: 7 } } },
    { id: 'b', name: 'B', items: { 1: { price: 4 } } },
    { id: 'c', name: 'C', extra_net: 5, items: { 1: { price: 6 }, 2: { price: 80 } } },
  ]);
  const t = Object.fromEntries(c.totals.map((x) => [x.id, x]));
  assert.deepEqual([t.a.sum, t.b.sum, t.c.sum], [260, 40, 225]);
  assert.equal(t.b.complete, false);
  assert.equal(c.best, 'c', 'unvollständiges Angebot gewinnt nicht');
  assert.deepEqual([t.a.common, t.b.common, t.c.common], [50, 40, 60]);
  assert.equal(c.mix.sum, 40 + 160 + 5);
  assert.equal(c.mix.saving, 20);
  assert.equal(c.noQty, 1);
  assert.equal(compareBids(pos, []).best, null);
  assert.deepEqual(knownPrices([{ id: 1, short_text: 'KG-Rohr DN 160', unit: 'm', pos_type: 'N' }], [{ text: 'KG-Rohr DN 100', unit: 'm', price: 5, date: '2026-01-01' }]), {}, 'andere Maße sind kein Richtwert');
});

test('Einfache Materialliste', () => {
  const l = parseList('- 80 m² Betonpflaster 20/10/8 grau\nRandstein 8/20/100 – 40 m\n12 Fahrradbügel\n5 Säcke Fugensand 25 kg\n1.250,5 m2 Rasengitter\nSplitt 2/5\n\n---');
  assert.deepEqual(l.map((p) => [p.qty, p.unit]), [[80, 'm²'], [40, 'm'], [12, 'St'], [5, 'Sack'], [1250.5, 'm²'], [null, null]]);
  assert.equal(l[1].short_text, 'Randstein 8/20/100');
  assert.ok(l[2].flags.length, 'angenommene Einheit ist markiert');
});
