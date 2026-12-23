// Vereinfachte Bedienung: nächster Schritt, Arbeitsliste, bekannte Preise, Anfragen mit einem Klick, sichere Dokumentanzeige
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { nextStep, phaseOf, PHASES, PROJECT_STATUS } from '../shared/status.js';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'emca-'));
process.env.DATA_DIR = tmp;
delete process.env.ANTHROPIC_API_KEY;
const { app } = await import('../server/index.js');
let server, base, cookie;
const raw = (method, url, body, ck = cookie) => fetch(base + url, { method, headers: { cookie: ck || '', ...(!body || body instanceof FormData ? {} : { 'content-type': 'application/json' }) }, body: body instanceof FormData ? body : body && JSON.stringify(body) });
const call = async (...a) => { const r = await raw(...a); const d = await r.json(); assert.ok(r.ok, `${a[0]} ${a[1]} → ${r.status} ${d.error || ''}`); return d; };
const lvFrom = async (name, rows) => {
  const p = await call('POST', '/projects', { name, customer_name: 'Kunde' });
  const fd = new FormData();
  fd.append('file', new Blob([`Pos;Kurztext;Menge;Einheit\n${rows.join('\n')}\n`]), 'lv.csv');
  const { lvId } = await call('POST', `/projects/${p.id}/lvs/upload`, fd);
  return { p, lvId, pos: (await call('GET', `/lvs/${lvId}`)).positions };
};
before(async () => {
  server = app.listen(0); await new Promise((r) => server.once('listening', r)); base = `http://127.0.0.1:${server.address().port}/api`;
  const res = await raw('POST', '/auth/register', { name: 'Anna Admin', email: 'anna@firma.de', password: 'geheim123' });
  cookie = res.headers.get('set-cookie').split(';')[0];
});
after(() => { server.close(); fs.rmSync(tmp, { recursive: true, force: true }); });

test('nächster Schritt führt durch den Ablauf', () => {
  const step = (o) => nextStep({ status: 'kalkulation', positions: 5, missing: 0, openRequests: 0, offer: null, followup: null, today: '2026-01-10', ...o })?.id;
  assert.equal(step({ positions: 0 }), 'lv');
  assert.equal(step({ missing: 2 }), 'preise');
  assert.equal(step({ missing: 2, openRequests: 1 }), 'warten');
  assert.equal(step({ openRequests: 1 }), 'angebot', 'alle Preise da → nicht mehr auf Lieferanten warten');
  assert.equal(step({ offer: { sent: false, stale: true } }), 'angebot_neu');
  assert.equal(step({ offer: { sent: false, stale: false } }), 'senden');
  assert.equal(step({ status: 'versendet', offer: { sent: true }, followup: '2026-01-09' }), 'nachfassen');
  assert.equal(step({ status: 'auftrag' }), undefined);
  for (const s of PROJECT_STATUS) assert.ok(PHASES.includes(phaseOf(s.id)), `${s.id} gehört zu genau einer Phase`);
});

test('bekannte Preise: nur bei gleicher Leistung, mit altem Datum, ohne doppelte Historie', async () => {
  const a = await lvFrom('Alt', ['1;KG-Rohr DN 160 SN 8;10;m', '2;Betonpflaster 20/10/8 grau;50;m²']);
  await call('POST', `/lvs/${a.lvId}/quick`, { items: [{ id: a.pos[0].id, ek: 9.5 }, { id: a.pos[1].id, ek: 11 }] });
  const b = await lvFrom('Neu', ['1;KG-Rohr DN 100 SN 8;10;m', '2;KG-Rohr DN 160 SN 8;20;m', '3;Betonpflaster 20/10/8 grau;5;St']);
  const hints = await call('GET', `/lvs/${b.lvId}/price-hints`);
  assert.deepEqual(hints.map((h) => [h.position_id, h.price]), [[b.pos[1].id, 9.5]], 'DN 100 ≠ DN 160, andere Einheit zählt nicht');
  const before = (await call('GET', '/prices')).length;
  await call('POST', `/lvs/${b.lvId}/quick`, { items: [{ id: b.pos[1].id, ek: 9.5, from_history: '2025-03-01' }] });
  const pos = (await call('GET', `/lvs/${b.lvId}`)).positions[1];
  assert.deepEqual([pos.ek, pos.price_source, pos.price_date], [9.5, 'historie', '2025-03-01']);
  assert.equal((await call('GET', '/prices')).length, before);
  assert.equal((await raw('POST', `/lvs/${b.lvId}/quick`, { items: [{ id: b.pos[0].id, ek: 'abc' }] })).status, 400);
});

test('Anfragen mit einem Klick: zuordnen, vorbereiten, Warten endet mit dem letzten Preis', async () => {
  await call('POST', '/suppliers', { name: 'Kieswerk', groups: ['Schüttgüter'], email: 'k@w.de' });
  const { p, lvId, pos } = await lvFrom('Klick', ['1;Frostschutzschicht 0/32;60;m³', '2;Sonderleistung xyz;1;psch']);
  const r = await call('POST', `/projects/${p.id}/requests/prepare-all`, { assign: true });
  assert.deepEqual([r.requests.length, r.assigned, r.unassigned], [1, 1, 1]);
  const rq = r.requests[0];
  const eml = await raw('GET', `/requests/${rq}/eml`); assert.ok(eml.ok); await eml.arrayBuffer();
  assert.equal((await call('GET', `/requests/${rq}`)).status, 'vorbereitet', 'Entwurf laden ist noch kein Versand');
  await call('PATCH', `/requests/${rq}`, { status: 'angefragt', channel: 'mail' });
  const todo = async () => (await call('GET', '/dashboard')).todo.find((x) => x.id === p.id);
  assert.equal((await todo()).step.id, 'warten');
  assert.equal((await call('GET', '/requests?waiting=1')).length, 1);
  await call('POST', `/lvs/${lvId}/quick`, { items: pos.map((x) => ({ id: x.id, ek: 10 })) });
  assert.equal((await todo()).step.id, 'angebot');
  assert.equal((await call('GET', '/requests?waiting=1')).length, 0);
});

test('Auftrag/Verloren erledigt offene Wiedervorlagen', async () => {
  const p = await call('POST', '/projects', { name: 'Entscheidung' });
  await call('POST', `/projects/${p.id}/followups`, { due_date: '2020-01-01', note: 'x' });
  assert.equal((await call('GET', '/followups?scope=open')).length, 1);
  await call('PATCH', `/projects/${p.id}`, { status: 'auftrag' });
  assert.equal((await call('GET', '/followups?scope=open')).length, 0);
});

test('Projekt löschen nur für Admins, hochgeladenes HTML wird nie im Browser ausgeführt', async () => {
  const p = await call('POST', '/projects', { name: 'Löschen' });
  const fd = new FormData();
  fd.append('files', new Blob(['<script>alert(1)</script>'], { type: 'text/html' }), 'x.html');
  await call('POST', `/projects/${p.id}/documents`, fd);
  const doc = (await call('GET', `/projects/${p.id}`)).documents[0];
  const res = await raw('GET', `/documents/${doc.id}/download?inline=1`);
  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-disposition'), /^attachment/); await res.arrayBuffer();
  const code = (await call('GET', '/settings')).registration_code;
  const reg = await raw('POST', '/auth/register', { name: 'Ina Innen', email: 'ina@firma.de', password: 'geheim123', code, role: 'innendienst' }, '');
  const ina = reg.headers.get('set-cookie').split(';')[0];
  assert.equal((await raw('DELETE', `/projects/${p.id}`, undefined, ina)).status, 403);
  assert.equal((await raw('DELETE', `/projects/${p.id}`)).status, 200);
});
