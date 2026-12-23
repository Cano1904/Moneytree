// Auftrag abwickeln, Rechte, Meldungen, Passwort-Links, mehrere Betriebe, Preislisten, Auswertung
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import JSZip from 'jszip';
import { parseDatanorm, readPriceList } from '../server/services/priceList.js';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'emca-auftrag-'));
process.env.DATA_DIR = tmp;
delete process.env.ANTHROPIC_API_KEY;
const { app } = await import('../server/index.js');
const { useWebPush } = await import('../server/services/notify.js');
const pushed = [];
useWebPush({ generateVAPIDKeys: () => ({ publicKey: 'pub', privateKey: 'priv' }), sendNotification: async (sub, msg) => { if (sub.endpoint.endsWith('weg')) throw Object.assign(new Error('gone'), { statusCode: 410 }); pushed.push({ to: sub.endpoint, ...JSON.parse(msg) }); } });
let server, root, admin, field, kunde, project, lvId, stein, rohr, users;
const raw = (ck, method, url, body, origin) => fetch(`${root}/api${url}`, { method, headers: { cookie: ck || '', ...(origin ? { origin } : {}), ...(!body || body instanceof FormData ? {} : { 'content-type': 'application/json' }) }, body: body instanceof FormData ? body : body && JSON.stringify(body) });
const call = async (...a) => { const r = await raw(...a); const d = await r.json(); assert.ok(r.ok, `${a[1]} ${a[2]} → ${r.status} ${d.error || ''}`); return d; };
const status = async (...a) => (await raw(...a)).status;
const jar = (r) => r.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');
const login = async (url, body, ck) => { const r = await raw(ck, 'POST', url, body); assert.ok(r.ok, `${url} ${r.status} ${(await r.clone().json()).error}`); return jar(r); };
const png = `data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==`;
const deliver = (ck, id, data, files = []) => { const fd = new FormData(); fd.append('data', JSON.stringify(data)); for (const f of files) fd.append('files', f, 'foto.png'); return raw(ck, 'POST', `/orders/${id}/deliveries`, fd); };
const pos = (short_text, qty, unit, ek, supplier_id, extra = {}) => ({ pos_type: 'N', short_text, qty, unit, ek, supplier_id, ...extra });

before(async () => {
  server = app.listen(0); await new Promise((r) => server.once('listening', r)); root = `http://127.0.0.1:${server.address().port}`;
  admin = await login('/auth/register', { name: 'Ina Innen', email: 'ina@firma.de', password: 'geheim123' });
  const code = (await call(admin, 'GET', '/settings')).registration_code;
  field = await login('/auth/register', { name: 'Otto Außen', email: 'otto@firma.de', password: 'geheim123', role: 'aussendienst', code });
  kunde = await login('/auth/register-customer', { name: 'Kai Kunde', company: 'Garten Huber', email: 'kai@huber.de', password: 'geheim123' });
  users = await call(admin, 'GET', '/users');
  stein = (await call(admin, 'POST', '/suppliers', { name: 'Geheim Betonwerk', email: 'vk@beton.de' })).id;
  rohr = (await call(admin, 'POST', '/suppliers', { name: 'Geheim Rohrhandel' })).id;
});
after(() => { server.close(); fs.rmSync(tmp, { recursive: true, force: true }); });

test('Auftrag: Bestellungen je Lieferant, Lieferschein mit Mangel, Kunde sieht den Stand ohne Lieferantennamen', async () => {
  // Kunde schickt sein LV, Händler kalkuliert, Kunde sagt zu
  const fd = new FormData();
  fd.append('name', 'Hofeinfahrt'); fd.append('file', new Blob(['Pos;Kurztext;Menge;Einheit\n0010;Betonpflaster 20/10/8 grau;100;m²\n0020;KG-Rohr DN 160;40;m\n0030;Fugensand;5;Sack\n']), 'lv.csv');
  const { id: rid } = await call(kunde, 'POST', '/portal/requests', fd);
  await call(kunde, 'POST', `/portal/requests/${rid}/send`, { house: true, dealers: [] });
  project = (await call(admin, 'GET', '/projects?phase=alle'))[0]?.id ?? (await call(admin, 'GET', '/projects'))[0].id;
  lvId = (await call(admin, 'GET', `/projects/${project}`)).lvs[0].id;
  let lv = await call(admin, 'GET', `/lvs/${lvId}`);
  const [a, b, c] = lv.positions;
  await call(admin, 'PATCH', `/positions/${a.id}`, { ek: 10, supplier_id: stein, discount_pct: 10 });
  await call(admin, 'PATCH', `/positions/${b.id}`, { ek: 4, supplier_id: rohr });
  await call(admin, 'PATCH', `/positions/${c.id}`, { ek: 6 });
  await call(admin, 'POST', `/lvs/${lvId}/markup`, { markup_pct: 20 });
  const off = await call(admin, 'POST', `/projects/${project}/offers`, { lv_id: lvId, parts: [{ type: 'lv_generated' }] });
  await call(admin, 'POST', `/offers/${off.id}/sent`, { portal: true });
  assert.equal(await status(admin, 'POST', `/projects/${project}/orders`), 400, 'ohne Auftrag keine Bestellung');
  let d = await call(kunde, 'GET', `/portal/requests/${rid}`);
  const bid = d.bids.find((x) => x.is_house || x.house) || d.bids[0];
  await call(kunde, 'POST', `/portal/requests/${rid}/award`, { bid_id: bid.id });
  assert.ok((await call(admin, 'GET', '/notifications')).list.some((n) => n.kind === 'zusage'), 'Büro erfährt von der Zusage');

  let o = await call(admin, 'POST', `/projects/${project}/orders`);
  assert.equal(o.orders.length, 3, 'zwei Lieferanten und eigenes Lager');
  assert.equal(o.unordered, 0);
  assert.equal(await status(admin, 'POST', `/projects/${project}/orders`), 400, 'nicht doppelt');
  const oa = o.orders.find((x) => x.supplier_id === stein); const ob = o.orders.find((x) => x.supplier_id === rohr); const lager = o.orders.find((x) => !x.supplier_id);
  assert.equal(oa.items[0].price, 9, 'Rabatt ist abgezogen');
  const mail = await call(admin, 'GET', `/orders/${oa.id}/mail`);
  assert.equal(mail.to, 'vk@beton.de'); assert.match(mail.body, /Betonpflaster[\s\S]*100[\s\S]*9,00/);
  assert.equal((await deliver(admin, oa.id, {})).status, 400, 'noch nicht bestellt');
  assert.equal((await call(kunde, 'GET', `/portal/requests/${rid}`)).deliveries.length, 0, 'Vorbereitetes sieht der Kunde nicht');
  for (const x of [oa, ob, lager]) await call(admin, 'POST', `/orders/${x.id}/status`, { status: 'bestellt', delivery_date: '2030-05-02', ...mail });
  assert.equal(await status(admin, 'PATCH', `/orders/${oa.id}/items/${oa.items[0].id}`, { qty: 5 }), 400, 'nach dem Bestellen fest');
  await call(admin, 'POST', `/orders/${oa.id}/status`, { status: 'unterwegs' });

  // Außendienst: 10 m² fehlen
  const item = oa.items[0].id;
  assert.equal((await deliver(field, oa.id, { items: [{ id: item, issue: 'fehlt', issue_qty: 101 }] })).status, 400, 'mehr als bestellt');
  assert.equal((await deliver(field, oa.id, { signature: png })).status, 400, 'Unterschrift braucht einen Namen');
  const r = await deliver(field, oa.id, { items: [{ id: item, issue: 'fehlt', issue_qty: 10, note: 'eine Palette zu wenig' }], receiver: 'Polier Schmidt', signature: png }, [await (await fetch(png)).blob()]);
  o = await r.json(); assert.ok(r.ok, o.error);
  let x = o.orders.find((y) => y.id === oa.id);
  assert.deepEqual([x.status, x.items[0].delivered, x.items[0].open, x.issues.length, x.deliveries[0].photos.length], ['teilweise', 90, 10, 1, 1]);
  assert.equal(o.progress.step, 'mangel');
  assert.match((await call(admin, 'GET', `/orders/${oa.id}/mail?kind=reklamation`)).body, /10 m² fehlen \(eine Palette zu wenig\)/);
  const slip = x.deliveries[0];
  assert.equal(await status(admin, 'DELETE', `/documents/${slip.document_id}`), 400, 'Lieferschein bleibt in der Akte');

  // Kunde sieht Stand und Lieferschein, aber keine Lieferanten
  d = await call(kunde, 'GET', `/portal/requests/${rid}`);
  assert.equal(d.deliveries.length, 3);
  assert.ok(!/Geheim|price|supplier/.test(JSON.stringify(d.deliveries)));
  const pdf = await raw(kunde, 'GET', `/portal/requests/${rid}/deliveries/${slip.id}/pdf`);
  assert.equal(pdf.status, 200); assert.equal(pdf.headers.get('content-type'), 'application/pdf');
  assert.ok((await call(kunde, 'GET', '/notifications')).list.some((n) => /Teil des Materials/.test(n.text)));
  assert.equal(await status(kunde, 'GET', `/orders/${oa.id}`), 403);

  // Gutschrift: Rest entfällt, die beiden anderen ohne Lieferschein bestätigen → Auftrag erledigt
  o = await call(admin, 'POST', `/delivery-items/${x.issues[0].id}/solve`, { how: 'gutschrift' });
  assert.equal(o.orders.find((y) => y.id === oa.id).status, 'geliefert');
  assert.equal(await status(admin, 'POST', `/delivery-items/${x.issues[0].id}/solve`, { how: 'gutschrift' }), 400, 'nur einmal');
  assert.equal((await call(admin, 'GET', '/orders')).deliveries.length, 2);
  for (const y of [ob, lager]) o = await call(admin, 'POST', `/orders/${y.id}/status`, { status: 'geliefert' });
  assert.ok(o.done); assert.equal(o.progress.label, 'Alles geliefert');
  assert.equal((await call(admin, 'GET', '/orders')).projects.length, 0);
});

test('Rechte: ohne Einkaufspreise und nur eigene Kunden, auch bei Umwegen über die Adresse', async () => {
  const otto = users.find((u) => u.name === 'Otto Außen').id;
  await call(admin, 'PATCH', `/users/${otto}`, { see_ek: 0 });
  await raw(field, 'PATCH', `/users/${otto}`, { see_ek: 1, role: 'admin' });
  const me = (await call(admin, 'GET', '/users')).find((u) => u.id === otto);
  assert.deepEqual([me.see_ek, me.role], [0, 'aussendienst'], 'niemand gibt sich selbst Rechte');
  const lv = await call(field, 'GET', `/lvs/${lvId}`);
  assert.ok(lv.positions.length); assert.ok(!/"(ek|markup_pct|margin_pct|discount_pct)"/.test(JSON.stringify(lv)));
  const ord = JSON.stringify(await call(field, 'GET', `/projects/${project}/orders`));
  assert.ok(!/"price"|"mail_body"/.test(ord));
  for (const u of ['/prices', '/PRICES', '/prices/', '/%70rices', '/price-lists', `/lvs/${lvId}/price-hints`, `/lvs/${lvId}/export/internal`, '/quotes', '/backup']) assert.ok((await status(field, 'GET', u)) >= 400, u);
  assert.ok(!/"price"|"ek"/.test(JSON.stringify(await call(field, 'GET', '/search?q=Betonpflaster'))));
  assert.equal((await call(field, 'GET', '/stats')).won.profit, undefined);

  await call(admin, 'PATCH', `/users/${otto}`, { see_ek: 1, own_only: 1 });
  assert.equal((await call(field, 'GET', '/projects')).length, 0);
  assert.equal((await call(field, 'GET', '/customers')).length, 0);
  assert.equal((await call(field, 'GET', '/stats')).won.n, 0);
  for (const u of [`/projects/${project}`, `/lvs/${lvId}`, `/LVS/${lvId}`, `/%6Cvs/${lvId}`, `/projects/${project}/orders`, `/lvs/0${lvId}`]) assert.equal(await status(field, 'GET', u), 404, u);
  assert.equal((await call(field, 'GET', '/search?q=Betonpflaster')).sections.filter((s) => s.key !== 'prices').length, 0);
  const mine = await call(field, 'POST', '/projects', { name: 'Eigenes Projekt', customer_name: 'Neuer Kunde' });
  assert.deepEqual((await call(field, 'GET', '/projects')).map((p) => p.id), [mine.id]);
  assert.equal((await call(field, 'GET', '/customers')).length, 1);
  await call(admin, 'PATCH', `/projects/${project}`, { owner_id: otto });
  assert.equal(await status(field, 'GET', `/lvs/${lvId}`), 200, 'zugewiesen = sichtbar');
  assert.ok((await call(field, 'GET', '/notifications')).list.some((n) => /Neu für Sie/.test(n.title)));
  await call(admin, 'PATCH', `/users/${otto}`, { own_only: 0 });
});

test('Mitteilungen aufs Handy: nur bekannte Dienste, Übergabe kommt an, abgemeldete Geräte fallen weg', async () => {
  assert.equal((await call(admin, 'GET', '/push/key')).key, 'pub');
  const sub = (endpoint) => ({ subscription: { endpoint, keys: { p256dh: 'x', auth: 'y' } } });
  for (const e of ['http://fcm.googleapis.com/x', 'https://127.0.0.1/x', 'https://googleapis.com.evil.de/x', 'https://evilgoogleapis.com/x']) assert.equal(await status(admin, 'POST', '/push', sub(e)), 400, e);
  await call(admin, 'POST', '/push', sub('https://fcm.googleapis.com/fcm/send/ok'));
  await call(admin, 'POST', '/push', sub('https://web.push.apple.com/weg'));
  const fd = new FormData(); fd.append('data', JSON.stringify({ customer_name: 'Bauer', topic: 'Angebot', text: 'Terrasse 40 m²' }));
  for (const [k, v] of Object.entries({ customer_name: 'Bauer', topic: 'Preis anfragen', text: 'Terrasse 40 m²' })) fd.append(k, v);
  await call(field, 'POST', '/field-notes', fd);
  await new Promise((r) => setTimeout(r, 50));
  assert.equal(pushed.length, 1); assert.match(pushed[0].title, /Übergabe von Otto/); assert.equal(pushed[0].url, '/uebergaben');
  assert.equal((await call(admin, 'GET', '/notifications')).devices, 1);
  await call(admin, 'POST', '/notifications/read', {});
  assert.equal((await call(admin, 'GET', '/notifications')).unread, 0);
  assert.equal(await status(null, 'GET', '/notifications'), 401);
});

test('Passwort zurücksetzen: Link gilt einmal, alte Sitzungen enden', async () => {
  const otto = users.find((u) => u.name === 'Otto Außen').id;
  assert.equal(await status(field, 'POST', `/users/${otto}/reset-link`), 403);
  assert.deepEqual(await call(null, 'POST', '/auth/forgot', { email: 'gibtesnicht@x.de' }), await call(null, 'POST', '/auth/forgot', { email: 'otto@firma.de' }), 'verrät nicht, ob es das Konto gibt');
  const { link } = await call(admin, 'POST', `/users/${otto}/reset-link`);
  const token = link.split('/').pop();
  assert.equal((await call(null, 'GET', `/auth/reset/${token}`)).name, 'Otto Außen');
  assert.equal(await status(null, 'POST', '/auth/reset', { token, password: 'kurz' }), 400);
  const fresh = await login('/auth/reset', { token, password: 'neuesPasswort1' });
  assert.equal((await call(fresh, 'GET', '/auth/status')).user.name, 'Otto Außen');
  assert.equal((await call(field, 'GET', '/auth/status')).user, null, 'alte Sitzung ist beendet');
  assert.equal(await status(null, 'POST', '/auth/reset', { token, password: 'neuesPasswort2' }), 404, 'nur einmal');
  assert.equal(await status(null, 'POST', '/auth/login', { email: 'otto@firma.de', password: 'geheim123' }), 401);
  field = fresh;
});

test('Mehrere Betriebe: Daten sind getrennt, jeder hat seinen eigenen Administrator', async () => {
  assert.equal(await status(field, 'POST', '/betriebe', { name: 'X', admin_name: 'Y', email: 'a@b.de' }), 403);
  const b = await call(admin, 'POST', '/betriebe', { name: 'Schütz Baustoffe', admin_name: 'Sina Schütz', email: 'sina@schuetz.de' });
  assert.equal(b.slug, 'schuetz-baustoffe');
  const open = await fetch(root + b.link, { redirect: 'manual' });
  assert.equal(open.status, 302); assert.match(open.headers.get('location'), /^\/passwort\//);
  const second = `${jar(open)}; ${await login('/auth/reset', { token: b.link.split('/').pop(), password: 'geheim123' }, jar(open))}`;
  const st = await call(second, 'GET', '/auth/status');
  assert.deepEqual([st.user.name, st.user.role, st.company, st.base], ['Sina Schütz', 'admin', 'Schütz Baustoffe', '/b/schuetz-baustoffe']);
  assert.equal((await call(second, 'GET', '/projects')).length, 0);
  assert.equal(await status(second, 'GET', `/projects/${project}`), 404);
  assert.equal(await status(second, 'GET', '/betriebe'), 403, 'Betriebe verwaltet nur der Hauptbetrieb');
  await call(second, 'POST', '/projects', { name: 'Nur bei Schütz', customer_name: 'S' });
  assert.ok(!JSON.stringify(await call(admin, 'GET', '/projects')).includes('Nur bei Schütz'));
  // Sitzung des einen Betriebs gilt nicht im anderen
  const session = admin.match(/bk_session=([^;]+)/)[1];
  assert.equal((await call(`bk_betrieb=schuetz-baustoffe; bk_session=${session}; bk_session_schuetz-baustoffe=${session}`, 'GET', '/auth/status')).user, null);
  // Anmelden ohne Link findet den richtigen Betrieb
  const again = await login('/auth/login', { email: 'sina@schuetz.de', password: 'geheim123' });
  assert.equal((await call(again, 'GET', '/projects'))[0].name, 'Nur bei Schütz');
  // Hochgeladene Datei landet im richtigen Betrieb (Upload läuft über mehrere asynchrone Schritte)
  const pid = (await call(second, 'GET', '/projects'))[0].id;
  const fd = new FormData(); fd.append('file', new Blob(['Pos;Kurztext;Menge;Einheit\n1;Splitt 2/5;10;t\n']), 'lv.csv');
  await call(second, 'POST', `/projects/${pid}/lvs/upload`, fd);
  assert.ok(fs.readdirSync(path.join(tmp, 'betriebe', 'schuetz-baustoffe', 'files')).length);
  await call(admin, 'PATCH', '/betriebe/schuetz-baustoffe', { active: 0 });
  assert.equal((await call(second, 'GET', '/auth/status')).user, null, 'gesperrt');
});

test('Preislisten: Excel/CSV mit Spaltenzuordnung und DATANORM 4', async () => {
  const csv = 'Preisliste 2026\n\nArtikel-Nr.;Bezeichnung;Einheit;Listenpreis;Netto;PE\n4711;"Rasengitterstein 60/40/8; grau";St;4,00;320,00;100\n4712;Fugensand 0/2;Sack;9,00;6,50;1\n4713;ohne Preis;St;;;1\n';
  const r = await readPriceList([{ name: 'preise.csv', buf: Buffer.from(csv) }], {});
  assert.deepEqual(r.items.map((i) => [i.article_no, i.text, i.unit, i.price]), [['4711', 'Rasengitterstein 60/40/8; grau', 'St', 3.2], ['4712', 'Fugensand 0/2', 'Sack', 6.5]]);
  assert.match(r.warnings.join(), /1 Zeile ohne/);
  const V = `V 010126${'Musterwerk'.padEnd(40)}${''.padEnd(40)}${''.padEnd(35)}04EUR`;
  const A = [V, 'A;N;A1;00;KG-Rohr DN 160;1 m, SN4;1;0;m;1000;RG1;HW1;;', 'A;N;A2;00;Winkel \x81ber Eck;;2;2;Stck;25000;;;;', 'A;N;A3;00;Muffe;;1;0;Stck;500;;;;', 'A;N;A4;00;weg;;2;0;St;100;;;;', 'A;L;A4;;;;;;;;;;;'].join('\r\n');
  const zip = new JSZip(); zip.file('DATANORM.001', Buffer.from(A, 'latin1')); zip.file('DATANORM.RAB', 'R;;RG1;1;2500;Rohre;'); zip.file('DATPREIS.001', `${V}\r\nP;A;A3;2;400;;;;;;;A2;1;30000;1;1000;;;;;`);
  const d = await readPriceList([{ name: 'katalog.zip', buf: await zip.generateAsync({ type: 'nodebuffer' }) }], {});
  assert.deepEqual(d.items.map((i) => [i.article_no, i.text, i.unit, i.price]), [['A1', 'KG-Rohr DN 160 1 m, SN4', 'm', 7.5], ['A2', 'Winkel über Eck', 'St', 2.7], ['A3', 'Muffe', 'St', 4]]);
  assert.equal(d.info.valid_from, '2026-01-01');
  assert.throws(() => parseDatanorm([{ name: 'DATANORM.001', buf: Buffer.from('V;050;A;20260101;EUR;;;;\r\nA;N;1;x') }]), /DATANORM 5/);

  // Einlesen und als Vorschlag bekommen
  const form = (extra) => { const fd = new FormData(); fd.append('files', new Blob([csv]), 'preise.csv'); for (const [k, v] of Object.entries(extra)) fd.append(k, v); return fd; };
  const prev = await call(admin, 'POST', '/price-lists', form({}));
  assert.deepEqual([prev.count, prev.map.price, prev.map.per], [2, 4, 5]);
  assert.equal((await call(admin, 'GET', '/price-lists')).length, 0, 'Vorschau speichert nichts');
  await call(admin, 'POST', '/price-lists', form({ save: '1', supplier_id: stein }));
  const p = await call(admin, 'POST', '/projects', { name: 'Gitter' });
  const up = await call(admin, 'POST', `/projects/${p.id}/lvs`, { positions: [pos('Rasengitterstein 60/40/8 grau', 50, 'St'), pos('Rasengitterstein 60/40/10 grau', 50, 'St'), pos('Rasengitterstein 60/40/8 grau', 50, 'm²')] });
  const hints = await call(admin, 'GET', `/lvs/${up.lvId}/price-hints`);
  assert.equal(hints.length, 1, 'nur gleiche Maße und gleiche Einheit');
  assert.deepEqual([hints[0].price, hints[0].supplier_id, hints[0].article_no], [3.2, stein, '4711']);
  await call(admin, 'POST', '/price-lists', form({ save: '1', supplier_id: stein, replace: '1' }));
  assert.equal((await call(admin, 'GET', '/price-lists')).length, 1, 'ersetzt die alte Liste');
});

test('Auswertung: Quote, Verlustgründe, Kunden', async () => {
  const p = await call(admin, 'POST', '/projects', { name: 'Verloren', customer_name: 'Meier' });
  const up = await call(admin, 'POST', `/projects/${p.id}/lvs`, { positions: [pos('Splitt 2/5', 10, 't', 20, null)] });
  const off = await call(admin, 'POST', `/projects/${p.id}/offers`, { lv_id: up.lvId, parts: [{ type: 'lv_generated' }] });
  await call(admin, 'POST', `/offers/${off.id}/sent`, {});
  assert.equal(await status(admin, 'PATCH', `/projects/${p.id}`, { status: 'verloren', lost_reason: 'quatsch' }), 400);
  await call(admin, 'PATCH', `/projects/${p.id}`, { status: 'verloren', lost_reason: 'preis' });
  const s = await call(admin, 'GET', '/stats');
  assert.deepEqual([s.won.n, s.lost.n, s.rate, s.reasons[0].id], [1, 1, 50, 'preis']);
  assert.equal(s.customers[0].won, 1);
  assert.ok(s.won.value > 0 && s.won.profit > 0);
  assert.equal(s.months.length, 1);
  assert.equal(await status(admin, 'GET', '/stats?from=x'), 400);
});
